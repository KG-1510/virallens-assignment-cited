import express, { type NextFunction, type Request, type Response } from "express";
import { MulterError } from "multer";
import { authRouter, requireAuth } from "./auth";
import { config } from "./config";
import { AppError } from "./errors";
import { chatRouter } from "./routes/chat";
import { documentsRouter } from "./routes/documents";

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(express.json({ limit: "100kb" }));

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");
  // CSRF: the session cookie is SameSite=Lax, and state-changing requests must come from our own web origin.
  const origin = req.headers.origin;
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && origin && origin !== config.WEB_ORIGIN) {
    return next(new AppError(403, "Request blocked."));
  }
  next();
});

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, configured: { ai: Boolean(config.GEMINI_API_KEY), vectors: Boolean(config.QDRANT_URL) } });
});
app.use("/api/auth", authRouter);
app.use("/api/documents", requireAuth, documentsRouter);
app.use("/api", requireAuth, chatRouter);

app.use((_req, _res, next) => next(new AppError(404, "Not found.")));

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (res.headersSent) return res.end();
  if (err instanceof AppError) return res.status(err.status).json({ error: err.message });
  if (err instanceof MulterError) {
    const message = err.code === "LIMIT_FILE_SIZE" ? `Files can be up to ${config.MAX_UPLOAD_MB} MB.` : "The upload could not be read.";
    return res.status(err.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ error: message });
  }
  // Log the message only: never request bodies or document text.
  console.error("unhandled:", (err as Error)?.message ?? err);
  res.status(500).json({ error: "Something went wrong. Please try again." });
});

// Vercel imports the app; locally we listen.
if (!process.env.VERCEL) {
  app.listen(config.PORT, () => console.log(`API listening on http://localhost:${config.PORT}`));
}

export default app;
