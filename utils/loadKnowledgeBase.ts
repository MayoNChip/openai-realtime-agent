import fs from "node:fs/promises";
import path from "node:path";
import { PDFParse } from "pdf-parse";
import OpenAI from "openai";
import dotenv from "dotenv";

dotenv.config();

interface KbChunk {
  id: string;
  docName: string;
  pageHint: number | null; // pdf-parse doesn't reliably expose pages; keep null or implement page split later
  text: string;
  embedding: number[];
}

function chunkText(input: string) {
  const cleaned = input.replace(/\s+/g, " ").trim();
  if (!cleaned) return [];

  const chunkSize = 1200; // chars (simple + works fine for 2 PDFs)
  const overlap = 200;

  const chunks: string[] = [];
  let start = 0;

  while (start < cleaned.length) {
    const end = Math.min(cleaned.length, start + chunkSize);
    const slice = cleaned.slice(start, end).trim();
    if (slice) chunks.push(slice);
    start += chunkSize - overlap;
  }

  return chunks;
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

async function main() {
  const apiKey = process.env.OPENAI_API_KEY_GENTRIX;
  if (!apiKey) throw new Error("Missing OPENAI_API_KEY_GENTRIX");

  const openai = new OpenAI({ apiKey });

  const pdfDir = path.join(process.cwd(), "data", "pdfs");
  const outFile = path.join(process.cwd(), "data", "kb.json");

  const fileNames = (await fs.readdir(pdfDir)).filter((f) =>
    f.toLowerCase().endsWith(".pdf")
  );
  if (fileNames.length === 0) throw new Error(`No PDFs found in ${pdfDir}`);

  const chunks: Omit<KbChunk, "embedding">[] = [];

  for (const fileName of fileNames) {
    const filePath = path.join(pdfDir, fileName);
    const buffer = await fs.readFile(filePath);
    const parsed = new PDFParse({ url: filePath });
    const result = await parsed.getText();
    const docChunks = chunkText(result.text);

    for (let i = 0; i < docChunks.length; i++) {
      chunks.push({
        id: `${fileName}#${i}`,
        docName: fileName,
        pageHint: null,
        text: docChunks[i],
      });
    }
  }

  const embedded: KbChunk[] = [];
  for (const chunk of chunks) {
    const emb = await openai.embeddings.create({
      model: "text-embedding-3-small",
      input: chunk.text,
    });

    embedded.push({
      ...chunk,
      embedding: emb.data[0].embedding,
    });
  }

  await fs.mkdir(path.dirname(outFile), { recursive: true });
  await fs.writeFile(
    outFile,
    JSON.stringify(
      { createdAt: new Date().toISOString(), chunks: embedded },
      null,
      2
    ),
    "utf8"
  );

  // quick sanity check: self-query against first chunk
  const testQuery = embedded[0]?.text.slice(0, 200) ?? "test";
  const qEmb = await openai.embeddings.create({
    model: "text-embedding-3-small",
    input: testQuery,
  });
  const scored = embedded
    .map((c) => ({
      id: c.id,
      score: cosineSimilarity(qEmb.data[0].embedding, c.embedding),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  console.log("Wrote", outFile);
  console.log("Sanity top hits:", scored);
}

void main();
