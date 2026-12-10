import { QdrantClient } from "@qdrant/js-client-rest";
import { config } from "../config";
import { AppError } from "../errors";

/**
 * Qdrant holds vectors and three ids, nothing else. No document text is stored here, and
 * every hit is re-checked against Postgres before use (see retrieve.ts).
 */
let client: QdrantClient | undefined;
let ready: Promise<void> | undefined;
const COLLECTION = config.QDRANT_COLLECTION;

function qdrant(): QdrantClient {
  if (!config.QDRANT_URL) throw new AppError(503, "The vector database is not configured yet. Add QDRANT_URL to api/.env.");
  return (client ??= new QdrantClient({ url: config.QDRANT_URL, apiKey: config.QDRANT_API_KEY, checkCompatibility: false }));
}

async function ensureCollection(): Promise<void> {
  ready ??= (async () => {
    const q = qdrant();
    const { exists } = await q.collectionExists(COLLECTION);
    if (exists) return;
    await q.createCollection(COLLECTION, { vectors: { size: config.EMBED_DIM, distance: "Cosine" } });
    await q.createPayloadIndex(COLLECTION, { field_name: "user_id", field_schema: { type: "keyword", is_tenant: true }, wait: true });
    await q.createPayloadIndex(COLLECTION, { field_name: "document_id", field_schema: "keyword", wait: true });
  })().catch((err) => {
    ready = undefined;
    throw err;
  });
  return ready;
}

type Condition = { key: string; match: { value: string | number } };

/** The only way a filter is built. user_id is not optional, so no query can omit it. */
function tenantFilter(userId: string, must: Condition[] = [], mustNot: Condition[] = []) {
  return { must: [{ key: "user_id", match: { value: userId } }, ...must], must_not: mustNot };
}

export type VectorPoint = { id: string; vector: number[]; documentId: string; version: number };

export async function upsertVectors(userId: string, points: VectorPoint[]): Promise<void> {
  await ensureCollection();
  for (let i = 0; i < points.length; i += 64) {
    await qdrant().upsert(COLLECTION, {
      wait: true,
      points: points.slice(i, i + 64).map((p) => ({
        id: p.id,
        vector: p.vector,
        payload: { user_id: userId, document_id: p.documentId, version: p.version },
      })),
    });
  }
}

export async function searchVectors(userId: string, vector: number[], limit: number): Promise<{ id: string; score: number }[]> {
  await ensureCollection();
  const res = await qdrant().query(COLLECTION, { query: vector, filter: tenantFilter(userId), limit, with_payload: false });
  return res.points.map((p) => ({ id: String(p.id), score: p.score }));
}

/** Deletes a document's vectors. With keepVersion, deletes every version except that one. */
export async function deleteDocumentVectors(userId: string, documentId: string, keepVersion?: number): Promise<void> {
  await ensureCollection();
  const mustNot = keepVersion === undefined ? [] : [{ key: "version", match: { value: keepVersion } }];
  await qdrant().delete(COLLECTION, {
    wait: true,
    filter: tenantFilter(userId, [{ key: "document_id", match: { value: documentId } }], mustNot),
  });
}

export async function countDocumentVectors(userId: string, documentId: string): Promise<number> {
  await ensureCollection();
  const res = await qdrant().count(COLLECTION, {
    exact: true,
    filter: tenantFilter(userId, [{ key: "document_id", match: { value: documentId } }]),
  });
  return res.count;
}

export async function scrollUserVectors(userId: string, limit: number): Promise<{ id: string; vector: number[] }[]> {
  await ensureCollection();
  const res = await qdrant().scroll(COLLECTION, { filter: tenantFilter(userId), limit, with_vector: true, with_payload: false });
  return res.points.map((p) => ({ id: String(p.id), vector: p.vector as number[] }));
}
