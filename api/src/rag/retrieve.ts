import { config } from "../config.js";
import { query } from "../db.js";
import { rrf } from "./fusion.js";
import { embed } from "./gemini.js";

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

/** pgvector's text form of a vector. */
export const toVector = (v: number[]) => `[${v.join(",")}]`;

/**
 * Loads chunks by id, but only those that belong to this user AND to the active version of a
 * document. Both searches already filter the same way; this re-checks at the point where text
 * is handed to the model, so a bug in a search query cannot leak another user's passage.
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

/**
 * Nearest passages by cosine distance, restricted to this user's active versions. This is an
 * exact scan over one user's rows, not an approximate index: it has perfect recall, and a user
 * filter can never be applied "after" the search and silently drop results.
 */
async function vectorSearch(userId: string, vector: number[], limit: number): Promise<{ id: string; score: number }[]> {
  return query<{ id: string; score: number }>(
    `select c.id, (1 - (c.embedding <=> $2::vector))::float8 as score
       from chunks c
       join documents d on d.id = c.document_id and d.version = c.version
      where c.user_id = $1
      order by c.embedding <=> $2::vector
      limit $3`,
    [userId, toVector(vector), limit],
  );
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
  const [dense, keyword] = await Promise.all([vectorSearch(userId, vector!, 24), keywordSearch(userId, question, 24)]);
  const fused = rrf([dense.map((d) => d.id), keyword]).slice(0, k).map((f) => f.id);
  const chunks = await hydrate(userId, fused);

  const live = new Set(chunks.map((c) => c.id));
  const bestScore = Math.max(0, ...dense.filter((d) => live.has(d.id)).map((d) => d.score));
  const keywordHit = keyword.some((id) => live.has(id));
  // Nothing semantically close and no keyword overlap: do not even ask the model.
  const confident = chunks.length > 0 && (bestScore >= config.RETRIEVAL_MIN_SCORE || keywordHit);
  return { chunks, confident };
}
