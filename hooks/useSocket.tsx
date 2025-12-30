import {
  downsample48kTo24k,
  float32ToPcm16ArrayBuffer,
  pcm16ToFloat32,
} from "@/utils/audio";
import { useState, useRef } from "react";

export function useSocket() {
  const [connected, setConnected] = useState(false);
  const processorRef = useRef<AudioWorkletNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const captureContextRef = useRef<AudioContext | null>(null);
  const playbackContextRef = useRef<AudioContext | null>(null);

  const nextStartTimeRef = useRef<number>(0);
  const activePlaybackSourcesRef = useRef<Set<AudioBufferSourceNode>>(
    new Set()
  );

  const connectToWebSocket = async () => {
    if (connected) {
      await cleanUp();
      return;
    }
    const socket = new WebSocket("ws://localhost:3000/api/ws");
    socket.binaryType = "arraybuffer";
    socketRef.current = socket;

    socket.onopen = async () => {
      console.log("Connected to WebSocket");
      setConnected(true);
      await recordAndprocessAudio();
    };

    socket.onmessage = async (event) => {
      //   console.log("event", event);
      try {
        const data = JSON.parse(event.data as string);
        if (data.type === "audio_interrupted") {
          console.log("audio interrupted");
          stopPlayback();
          return;
        }
      } catch (error) {
        const audio = event.data;
        await playPcm16(audio);
      }
    };

    socket.onclose = async () => {
      console.log("Disconnected from WebSocket");
      await cleanUp();
    };
    socket.onerror = async (error) => {
      console.error("Error connecting to WebSocket:", error);
      await cleanUp();
    };
    return socket;
  };

  const recordAndprocessAudio = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        noiseSuppression: true,
        echoCancellation: true,
        autoGainControl: true,
      },
    });
    streamRef.current = stream;
    const audioContext = new AudioContext();
    captureContextRef.current = audioContext;

    await audioContext.audioWorklet.addModule("/audio-processor.js");

    const processor = new AudioWorkletNode(audioContext, "pcm-processor");

    processorRef.current = processor;

    const source = audioContext.createMediaStreamSource(stream);
    source.connect(processor);

    processor.port.onmessage = (event) => {
      const chunk = event.data as Float32Array;

      const pcm16_24hz =
        audioContext.sampleRate === 48000 ? downsample48kTo24k(chunk) : chunk;
      socketRef.current?.send(float32ToPcm16ArrayBuffer(pcm16_24hz));
    };

    const zeroGain = audioContext.createGain();
    zeroGain.gain.value = 0;
    processor.connect(zeroGain);
    zeroGain.connect(audioContext.destination);
  };

  const cleanUp = async () => {
    try {
      processorRef.current?.disconnect();
      processorRef.current = null;

      captureContextRef.current?.close();
      captureContextRef.current = null;

      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;

      socketRef.current?.close();
      socketRef.current = null;
      nextStartTimeRef.current = 0;
    } finally {
      setConnected(false);
    }
  };

  function stopPlayback() {
    const ctx = playbackContextRef.current;

    for (const source of activePlaybackSourcesRef.current) {
      try {
        source.stop();
      } catch {
        // ignore
      }
    }
    activePlaybackSourcesRef.current.clear();

    if (ctx) nextStartTimeRef.current = ctx.currentTime;
  }

  const playPcm16 = async (pcm16Buffer: ArrayBuffer) => {
    const ctx = playbackContextRef.current ?? new AudioContext();
    playbackContextRef.current = ctx;

    const sampleRate = 24000;

    const pcm16 = new Int16Array(pcm16Buffer);
    const float32 = pcm16ToFloat32(pcm16);

    const audioBuffer = new AudioBuffer({
      length: float32.length,
      numberOfChannels: 1,
      sampleRate,
    });

    audioBuffer.getChannelData(0).set(float32);

    const now = ctx.currentTime;
    const startAt = Math.max(now, nextStartTimeRef.current);

    const source = new AudioBufferSourceNode(ctx, { buffer: audioBuffer });
    activePlaybackSourcesRef.current.add(source);
    source.onended = () => {
      activePlaybackSourcesRef.current.delete(source);
    };
    source.connect(ctx.destination);
    source.start(startAt);
    nextStartTimeRef.current = startAt + audioBuffer.duration;
  };

  return {
    connected,
    setConnected,
    startConversation: connectToWebSocket,
    cleanUp,
  };
}
