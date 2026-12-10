import { CELL, type Page } from "./parse.js";

export type Chunk = { idx: number; content: string; pageStart: number; pageEnd: number };

type Line = { text: string; page: number; header?: string };

const TARGET = 1200;
const OVERLAP = 160;

/** Splits one over-long line at word boundaries so no chunk exceeds the target by much. */
function splitLong(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const out: string[] = [];
  let cur = "";
  for (const word of text.split(" ")) {
    if (cur && cur.length + word.length + 1 > max) {
      out.push(cur);
      cur = "";
    }
    cur = cur ? `${cur} ${word}` : word;
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * Page-aware chunking. Lines are never cut, so a table row always stays whole, and a chunk
 * that starts in the middle of a table repeats that table's header row so its numbers keep
 * their column names. Consecutive chunks overlap by a few lines of prose.
 */
export function chunkPages(pages: Page[], target = TARGET): Chunk[] {
  const lines: Line[] = [];
  let header: string | undefined;
  for (const page of pages) {
    for (const raw of page.lines) {
      const isRow = raw.includes(CELL);
      if (!isRow) header = undefined;
      else if (!header) header = raw;
      for (const text of splitLong(raw, target)) {
        lines.push({ text, page: page.page, header: isRow && text !== header ? header : undefined });
      }
    }
  }

  const chunks: Chunk[] = [];
  let cur: Line[] = [];
  let size = 0;
  const flush = () => {
    if (!cur.length) return;
    chunks.push({
      idx: chunks.length,
      content: cur.map((l) => l.text).join("\n"),
      pageStart: cur[0]!.page,
      pageEnd: cur[cur.length - 1]!.page,
    });
  };

  for (const line of lines) {
    if (size + line.text.length > target && cur.length) {
      flush();
      const tail: Line[] = [];
      let tailSize = 0;
      for (let i = cur.length - 1; i >= 0; i--) {
        const prev = cur[i]!;
        if (prev.header || tailSize + prev.text.length > OVERLAP) break;
        tail.unshift(prev);
        tailSize += prev.text.length;
      }
      cur = tail;
      size = tailSize;
      if (line.header && !cur.some((l) => l.text === line.header)) {
        cur.push({ text: line.header, page: line.page });
        size += line.header.length;
      }
    }
    cur.push(line);
    size += line.text.length + 1;
  }
  flush();
  return chunks;
}
