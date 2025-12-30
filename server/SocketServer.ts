import next from "next";
import { WebSocketServer, WebSocket } from "ws";
import { createServer } from "http";
import { parse } from "url";
import { RealtimeAgent, RealtimeSession } from "@openai/agents/realtime";
import { searchKnowledgeBase } from "../utils/tools";

const PORT = 3000;
const app = next({ dev: process.env.NODE_ENV !== "production" });
const handle = app.getRequestHandler();
const clients: Set<WebSocket> = new Set();

const Agent = new RealtimeAgent({
  name: "Agent",
  instructions:
    "You are a helpful assistant that can answer questions from a knowledge base. You will speak in the same language as the user.",
  tools: [searchKnowledgeBase],
});

app.prepare().then(() => {
  const server = createServer(handle);
  const wss = new WebSocketServer({ noServer: true });

  wss.on("connection", async (ws) => {
    console.log("Client connected");
    clients.add(ws);

    const session = new RealtimeSession(Agent, {
      model: "gpt-realtime",
      transport: "websocket",
      config: {
        audio: {
          input: {
            turnDetection: {
              type: "server_vad",
              prefixPaddingMs: 1000,
              interruptResponse: true,
              createResponse: true,
            },
          },
        },
      },
    });

    await session.connect({ apiKey: process.env.OPENAI_API_KEY_GENTRIX! });
    console.log("Session connected");

    session.on("audio", (event) => {
      //   console.log("audio event", event);

      ws.send(Buffer.from(event.data));
    });

    session.on("audio_interrupted", (event) => {
      console.log("audio interrupted");
      const interrupted = {
        type: "audio_interrupted",
        data: event,
      };
      ws.send(JSON.stringify(interrupted));
    });

    ws.on("message", (data, isBinary) => {
      if (!isBinary) {
        console.log("message is not binary");
        return;
      }
      const arrayBuffer =
        data instanceof Buffer
          ? data.buffer.slice(
              data.byteOffset,
              data.byteOffset + data.byteLength
            )
          : (data as ArrayBuffer);

      session.sendAudio(arrayBuffer as ArrayBuffer);
    });

    ws.on("close", () => {
      console.log("Client disconnected");
      clients.delete(ws);
    });
    ws.on("error", (error) => {
      console.error(error);
    });
  });

  server.on("upgrade", (request, socket, head) => {
    const pathName = parse(request.url || "/", true);
    if (pathName.pathname === "/_next/webpack-hmr") {
      app.getUpgradeHandler()(request, socket, head);
    }
    if (pathName.pathname === "/api/ws") {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit("connection", ws, request);
      });
    }
  });

  server.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
  });
});
