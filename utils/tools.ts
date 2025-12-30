import fs from "node:fs/promises";
import path from "node:path";
import OpenAI from "openai";
import { tool } from "@openai/agents/realtime";
import { z } from "zod";

interface KbChunk {
  id: string;
  docName: string;
  pageHint: number | null;
  text: string;
  embedding: number[];
}

function cosineSimilarity(a: number[], b: number[]) {
  let dot = 0;
  let a2 = 0;
  let b2 = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    a2 += a[i] * a[i];
    b2 += b[i] * b[i];
  }
  const denom = Math.sqrt(a2) * Math.sqrt(b2);
  return denom === 0 ? 0 : dot / denom;
}

const kbFilePath = path.join(process.cwd(), "data", "kb.json");
const kbPromise = fs.readFile(kbFilePath, "utf8").then((raw) => {
  const parsed = JSON.parse(raw) as { chunks: KbChunk[] };
  return parsed.chunks;
});

const searchParams = z.object({
  query: z.string().min(1),
});

export const searchKnowledgeBase = tool<typeof searchParams>({
  name: "searchKnowledgeBase",
  description: "Search the local PDF knowledge base for relevant passages.",
  parameters: searchParams,
  execute: async ({ query }) => {
    const apiKey = process.env.OPENAI_API_KEY_GENTRIX;
    if (!apiKey) throw new Error("Missing OPENAI_API_KEY_GENTRIX");

    const openai = new OpenAI({ apiKey });
    const kb = await kbPromise;

    const qEmb = await openai.embeddings.create({
      model: "text-embedding-3-small",
      input: query,
    });

    const queryVector = qEmb.data[0].embedding;

    const top = kb
      .map((chunk) => ({
        chunk,
        score: cosineSimilarity(queryVector, chunk.embedding),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);

    return JSON.stringify(
      top.map(({ chunk, score }) => ({
        score,
        text: chunk.text,
        source: `${chunk.docName}${
          chunk.pageHint ? ` p.${chunk.pageHint}` : ""
        }`,
      })),
      null,
      2
    );
  },
});
