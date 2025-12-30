export function clampToUnitRange(value: number) {
  if (value < -1) return -1;
  if (value > 1) return 1;
  return value;
}

export function pcm16ToFloat32(pcm16: Int16Array) {
  const float32 = new Float32Array(pcm16.length);
  for (let i = 0; i < pcm16.length; i++) float32[i] = pcm16[i] / 32768;
  return float32;
}

export function float32ToPcm16ArrayBuffer(buffer: Float32Array) {
  const pcm16 = new Int16Array(buffer.length);
  for (let i = 0; i < buffer.length; i++) {
    const sample = clampToUnitRange(buffer[i]);
    pcm16[i] = Math.round(sample * 32767);
  }
  return pcm16.buffer;
}

export function downsample48kTo24k(input: Float32Array) {
  const outputLength = Math.floor(input.length / 2);
  const output = new Float32Array(outputLength);

  for (let i = 0; i < outputLength; i++) {
    const a = input[i * 2] ?? 0;
    const b = input[i * 2 + 1] ?? 0;
    output[i] = (a + b) * 0.5;
  }

  return output;
}
