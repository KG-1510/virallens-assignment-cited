import { Router } from "express";
import multer from "multer";
import { config } from "../config";
import { userId } from "../auth";
import { query, transaction } from "../db";
import { AppError } from "../errors";
import { ingestDocument } from "../ingest/pipeline";
import { pca2d } from "../rag/pca";
import { hydrate } from "../rag/retrieve";
import { countDocumentVectors, deleteDocumentVectors, scrollUserVectors } from "../rag/vectors";

// Files are held in memory, parsed, and dropped. The original file is never stored.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.MAX_UPLOAD_MB * 1024 * 1024, files: 1 } });

const DOC_COLUMNS = `id, filename, kind, size_bytes as "sizeBytes", version, status, error, page_count as "pageCount",
  chunk_count as "chunkCount", summary, suggested_questions as "suggestedQuestions", updated_at as "updatedAt"`;

export const documentsRouter = Router();

documentsRouter.get("/", async (_req, res) => {
  const documents = await query(`select ${DOC_COLUMNS} from documents where user_id = $1 order by updated_at desc`, [userId(res)]);
  res.json({ documents, limits: { maxUploadMb: config.MAX_UPLOAD_MB, maxPages: config.MAX_PAGES } });
});

documentsRouter.post("/", upload.single("file"), async (req, res) => {
  if (!req.file) throw new AppError(400, "Choose a file to upload.");
  // Browsers send the name as latin1 bytes; recover UTF-8, then keep only the base name.
  const name = Buffer.from(req.file.originalname, "latin1").toString("utf8").split(/[\\/]/).pop()!.trim().slice(0, 200);
  if (!name) throw new AppError(400, "The file needs a name.");
  const result = await ingestDocument(userId(res), name, req.file.buffer);
  const rows = await query(`select ${DOC_COLUMNS} from documents where id = $1 and user_id = $2`, [result.id, userId(res)]);
  res.status(result.unchanged ? 200 : 201).json({ document: rows[0], unchanged: result.unchanged });
});

documentsRouter.delete("/:id", async (req, res) => {
  const uid = userId(res);
  const id = String(req.params.id);
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new AppError(404, "Document not found.");
  const owned = await query("select 1 from documents where id = $1 and user_id = $2", [id, uid]);
  if (!owned.length) throw new AppError(404, "Document not found.");

  // Vectors go first. If this fails, nothing has been deleted and the user can retry.
  await deleteDocumentVectors(uid, id);
  const redacted = await transaction(async (q) => {
    // Answers that quoted this document are derived from it, so they go too.
    const hit = await q<{ id: string }>(
      `update messages set content = 'This answer was removed because a document it cited was deleted.',
              citations = '[]', status = 'redacted'
        where user_id = $1 and citations @> $2::jsonb returning id`,
      [uid, JSON.stringify([{ documentId: id }])],
    );
    await q("delete from documents where id = $1 and user_id = $2", [id, uid]); // chunks cascade
    return hit.length;
  });
  const vectorsRemaining = await countDocumentVectors(uid, id);
  res.json({ deleted: true, vectorsRemaining, answersRemoved: redacted });
});

/** A 2D projection of the user's chunk embeddings, for the knowledge-base map. */
documentsRouter.get("/map", async (_req, res) => {
  const uid = userId(res);
  const points = await scrollUserVectors(uid, 1500);
  const chunks = await hydrate(uid, points.map((p) => p.id));
  const live = new Map(chunks.map((c) => [c.id, c]));
  const kept = points.filter((p) => live.has(p.id));
  const coords = pca2d(kept.map((p) => p.vector));
  res.json({
    points: kept.map((p, i) => {
      const c = live.get(p.id)!;
      return { id: p.id, x: coords[i]![0], y: coords[i]![1], documentId: c.documentId, unit: c.unit, page: c.pageStart, preview: c.content.slice(0, 220) };
    }),
  });
});
