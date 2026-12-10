import { z } from "zod";

const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim() : undefined));

const schema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  GEMINI_API_KEY: optional,
  // Tried in order. The free tier often answers 503 "high demand" for the newest model.
  GEMINI_CHAT_MODELS: z
    .string()
    .default("gemini-3.8-flash,gemini-3.7-flash,gemini-3.6-flash,gemini-3.5-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite")
    .transform((v) => v.split(",").map((m) => m.trim()).filter(Boolean)),
  GEMINI_EMBED_MODEL: z.string().default("gemini-embedding-001"),
  // The chunks.embedding column is vector(768); change both together.
  EMBED_DIM: z.literal(768).default(768),
  WEB_ORIGIN: z.string().default("http://localhost:3300"),
  PORT: z.coerce.number().int().default(4300),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(4),
  MAX_PAGES: z.coerce.number().int().positive().default(80),
  MAX_CHUNKS: z.coerce.number().int().positive().default(240),
  RETRIEVAL_MIN_SCORE: z.coerce.number().default(0.45),
  NODE_ENV: z.string().default("development"),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // Names only: never print values.
  const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
  throw new Error(`Invalid environment:\n  ${problems.join("\n  ")}\nSee api/.env.example.`);
}

export const config = parsed.data;
export const isProd = config.NODE_ENV === "production";
