import { Router } from "express";
import multer from "multer";
import { config } from "../config.js";
import { userId } from "../auth.js";
import { query, transaction } from "../db.js";
import { AppError } from "../errors.js";
import { ingestDocument } from "../ingest/pipeline.js";
import { pca2d } from "../rag/pca.js";
import { hydrate } from "../rag/retrieve.js";

// Files are parsed in memory. The original is kept in Postgres (not object storage) so that
// deleting a document removes it in the same transaction as everything derived from it.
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
  if (!isUuid(id)) throw new AppError(404, "Document not found.");
  const owned = await query("select 1 from documents where id = $1 and user_id = $2", [id, uid]);
  if (!owned.length) throw new AppError(404, "Document not found.");

  // One transaction: the document, its passages, their embeddings, the stored original and
  // any answer that quoted it are all removed, or none of them are.
  const redacted = await transaction(async (q) => {
    // Answers that quoted this document are derived from it, so they go too.
    const hit = await q<{ id: string }>(
      `update messages set content = 'This answer was removed because a document it cited was deleted.',
              citations = '[]', status = 'redacted'
        where user_id = $1 and citations @> $2::jsonb returning id`,
      [uid, JSON.stringify([{ documentId: id }])],
    );
    await q("delete from documents where id = $1 and user_id = $2", [id, uid]); // chunks, embeddings and the stored file cascade
    return hit.length;
  });
  const left = await query<{ n: number }>("select count(*)::int as n from chunks where document_id = $1", [id]);
  res.json({ deleted: true, passagesRemaining: left[0]?.n ?? 0, answersRemoved: redacted });
});

const MIME: Record<string, string> = {
  pdf: "application/pdf",
  txt: "text/plain; charset=utf-8",
  md: "text/plain; charset=utf-8",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

const isUuid = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

/** The document's passages in order, for the viewer that shows where a citation came from. */
documentsRouter.get("/:id/passages", async (req, res) => {
  const uid = userId(res);
  const id = String(req.params.id);
  if (!isUuid(id)) throw new AppError(404, "Document not found.");
  const doc = (await query(`select ${DOC_COLUMNS} from documents where id = $1 and user_id = $2`, [id, uid]))[0];
  if (!doc) throw new AppError(404, "Document not found.");
  const passages = await query(
    `select c.id, c.page_start as "page", c.content
       from chunks c join documents d on d.id = c.document_id and d.version = c.version
      where c.document_id = $1 and c.user_id = $2 order by c.idx`,
    [id, uid],
  );
  res.json({ document: doc, passages });
});

/** The original file. PDFs and text open in the browser; Office files download. */
documentsRouter.get("/:id/file", async (req, res) => {
  const uid = userId(res);
  const id = String(req.params.id);
  if (!isUuid(id)) throw new AppError(404, "Document not found.");
  const row = (
    await query<{ bytes: Buffer; kind: string; filename: string }>(
      `select f.bytes, d.kind, d.filename from document_files f join documents d on d.id = f.document_id
        where f.document_id = $1 and f.user_id = $2 and d.user_id = $2`,
      [id, uid],
    )
  )[0];
  if (!row) throw new AppError(404, "Document not found.");
  const inline = row.kind === "pdf" || row.kind === "txt" || row.kind === "md";
  res.setHeader("Content-Type", MIME[row.kind] ?? "application/octet-stream");
  res.setHeader("Content-Disposition", `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(row.filename)}`);
  // An uploaded file must never run as a page on our origin.
  if (row.kind !== "pdf") res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
  res.setHeader("Cache-Control", "private, no-store");
  res.send(row.bytes);
});

/** A 2D projection of the user's chunk embeddings, for the knowledge-base map. */
documentsRouter.get("/map", async (_req, res) => {
  const uid = userId(res);
  const rows = await query<{ id: string; embedding: string }>(
    `select c.id, c.embedding::text as embedding
       from chunks c join documents d on d.id = c.document_id and d.version = c.version
      where c.user_id = $1 order by c.document_id, c.idx limit 1500`,
    [uid],
  );
  const points = rows.map((r) => ({ id: r.id, vector: JSON.parse(r.embedding) as number[] }));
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
