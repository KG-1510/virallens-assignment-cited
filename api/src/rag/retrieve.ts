import { config } from "../config";
import { query } from "../db";
import { rrf } from "./fusion";
import { embed } from "./gemini";
import { searchVectors } from "./vectors";

export type Retrieved = {
  id: string;
  documentId: string;
  filename: string;
  unit: string;
  version: number;
  pageStart: number;
  pageEnd: number;
  content: string;
};

/**
 * Loads chunks by id, but only those that belong to this user AND to the active version of a
 * ready document. This is the isolation boundary: whatever the vector index returns, a chunk
 * that fails this query is never shown to the model or the user.
 */
export async function hydrate(userId: string, ids: string[]): Promise<Retrieved[]> {
  if (!ids.length) return [];
  const rows = await query<Retrieved>(
    `select c.id, c.document_id as "documentId", d.filename, d.kind, c.version,
            c.page_start as "pageStart", c.page_end as "pageEnd", c.content,
            case d.kind when 'pdf' then 'page' when 'pptx' then 'slide' else 'section' end as unit
       from chunks c
       join documents d on d.id = c.document_id and d.version = c.version
      where c.id = any($2::uuid[]) and c.user_id = $1 and d.user_id = $1`,
    [userId, ids],
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

async function keywordSearch(userId: string, text: string, limit: number): Promise<string[]> {
  // plainto_tsquery ANDs every word, which almost never matches a full question; OR them instead.
  const rows = await query<{ id: string }>(
    `with q as (select nullif(replace(plainto_tsquery('english', $2)::text, '&', '|'), '')::tsquery as tsq)
     select c.id
       from chunks c
       join documents d on d.id = c.document_id and d.version = c.version, q
      where c.user_id = $1 and q.tsq is not null and c.tsv @@ q.tsq
      order by ts_rank_cd(c.tsv, q.tsq) desc
      limit $3`,
    [userId, text, limit],
  );
  return rows.map((r) => r.id);
}

export type RetrievalResult = { chunks: Retrieved[]; confident: boolean };

/** Hybrid retrieval: vector search and keyword search, merged by reciprocal rank fusion. */
export async function retrieve(userId: string, question: string, k = 8): Promise<RetrievalResult> {
  const [vector] = await embed([question], "RETRIEVAL_QUERY");
  const [dense, keyword] = await Promise.all([searchVectors(userId, vector!, 24), keywordSearch(userId, question, 24)]);
  const fused = rrf([dense.map((d) => d.id), keyword]).slice(0, k).map((f) => f.id);
  const chunks = await hydrate(userId, fused);

  const live = new Set(chunks.map((c) => c.id));
  const bestScore = Math.max(0, ...dense.filter((d) => live.has(d.id)).map((d) => d.score));
  const keywordHit = keyword.some((id) => live.has(id));
  // Nothing semantically close and no keyword overlap: do not even ask the model.
  const confident = chunks.length > 0 && (bestScore >= config.RETRIEVAL_MIN_SCORE || keywordHit);
  return { chunks, confident };
}
