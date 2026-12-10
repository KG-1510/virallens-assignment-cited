import { Pool } from "@neondatabase/serverless";
import { config } from "./config.js";

export const pool = new Pool({ connectionString: config.DATABASE_URL });

export async function query<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const res = await pool.query(text, params);
  return res.rows as T[];
}

/** Runs fn inside one transaction; rolls back if it throws. */
export async function transaction<T>(fn: (q: typeof query) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const q = (async (text: string, params: unknown[] = []) => (await client.query(text, params)).rows) as typeof query;
    const out = await fn(q);
    await client.query("commit");
    return out;
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
