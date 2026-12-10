import { readFile } from "node:fs/promises";
import { pool } from "../src/db.js";

const sql = await readFile(new URL("../src/schema.sql", import.meta.url), "utf8");
await pool.query(sql);
console.log("Schema is up to date.");
await pool.end();
