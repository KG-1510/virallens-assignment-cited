import { GoogleGenAI } from "@google/genai";
import { config } from "../config.js";
import { AppError } from "../errors.js";

let client: GoogleGenAI | undefined;
function ai(): GoogleGenAI {
  if (!config.GEMINI_API_KEY) throw new AppError(503, "The AI model is not configured yet. Add GEMINI_API_KEY to api/.env.");
  return (client ??= new GoogleGenAI({ apiKey: config.GEMINI_API_KEY }));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Retries rate-limit and overload responses, which the free tier returns often. */
async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  const delays = [1500, 5000, 12000];
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const status = (err as { status?: number }).status;
      const delay = delays[attempt];
      if ((status === 429 || status === 503) && delay) {
        await sleep(delay);
        continue;
      }
      if (status === 429) throw new AppError(429, "The free AI quota is exhausted for now. Try again in a minute.");
      throw err;
    }
  }
}

/**
 * Runs a chat call against each configured model in turn. An overloaded or rate-limited model
 * (503) gets one short retry; a model that is out of quota (429) is skipped at once, because each
 * free model has its own daily cap. One busy or exhausted model does not fail the answer.
 */
async function withChatModel<T>(fn: (model: string) => Promise<T>): Promise<T> {
  let last: unknown;
  for (const model of config.GEMINI_CHAT_MODELS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await fn(model);
      } catch (err) {
        last = err;
        const status = (err as { status?: number }).status;
        if (status !== 429 && status !== 503) throw err;
        if (status === 429) break;
        if (attempt === 0) await sleep(1200);
      }
    }
  }
  const status = (last as { status?: number }).status;
  throw new AppError(503, status === 429 ? "The free AI quota for today is used up on every model. Try again later." : "The AI model is overloaded right now. Try again in a moment.");
}

export type EmbedTask = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

export async function embed(texts: string[], taskType: EmbedTask): Promise<number[][]> {
  const out: number[][] = [];
  const BATCH = 24;
  for (let i = 0; i < texts.length; i += BATCH) {
    const batch = texts.slice(i, i + BATCH);
    const res = await withRetry(() =>
      ai().models.embedContent({
        model: config.GEMINI_EMBED_MODEL,
        contents: batch,
        config: { taskType, outputDimensionality: config.EMBED_DIM },
      }),
    );
    const vectors = (res.embeddings ?? []).map((e) => e.values ?? []);
    if (vectors.length !== batch.length || vectors.some((v) => v.length !== config.EMBED_DIM)) {
      throw new Error("Embedding response did not match the request");
    }
    out.push(...vectors);
  }
  return out;
}

type Prompt = { system: string; prompt: string; json?: boolean };

export async function generateText({ system, prompt, json }: Prompt): Promise<string> {
  const res = await withChatModel((model) =>
    ai().models.generateContent({
      model,
      contents: prompt,
      config: { systemInstruction: system, temperature: 0, ...(json ? { responseMimeType: "application/json" } : {}) },
    }),
  );
  return res.text ?? "";
}

export async function* streamText({ system, prompt }: Prompt): AsyncGenerator<string> {
  const stream = await withChatModel((model) =>
    ai().models.generateContentStream({
      model,
      contents: prompt,
      config: { systemInstruction: system, temperature: 0 },
    }),
  );
  for await (const part of stream) {
    if (part.text) yield part.text;
  }
}
