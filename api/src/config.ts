import { z } from "zod";

const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim() : undefined));

const schema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  GEMINI_API_KEY: optional,
  GEMINI_CHAT_MODEL: z.string().default("gemini-3.8-flash"),
  GEMINI_EMBED_MODEL: z.string().default("gemini-embedding-001"),
  EMBED_DIM: z.coerce.number().int().positive().default(768),
  QDRANT_URL: optional,
  QDRANT_API_KEY: optional,
  QDRANT_COLLECTION: z.string().default("chunks"),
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
