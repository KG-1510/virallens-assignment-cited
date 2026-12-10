import { unzipSync, strFromU8 } from "fflate";
import { extractTextItems, getDocumentProxy } from "unpdf";
import { config } from "../config.js";
import { AppError } from "../errors.js";

export type Unit = "page" | "slide" | "section";
export type Page = { page: number; lines: string[] };
export type Parsed = { kind: "pdf" | "pptx" | "docx" | "txt" | "md"; unit: Unit; pages: Page[] };

/** Column separator used when a PDF line has wide horizontal gaps, i.e. looks like a table row. */
export const CELL = " | ";

type Item = { str: string; x: number; y: number; width: number; fontSize: number };

/**
 * Rebuilds reading-order lines from positioned PDF text. Items on one baseline form a line;
 * a wide gap between neighbours becomes a cell separator so table rows keep their columns.
 */
export function itemsToLines(items: Item[]): string[] {
  const rows: { y: number; size: number; items: Item[] }[] = [];
  const sorted = items.filter((i) => i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
  for (const item of sorted) {
    const size = item.fontSize || 10;
    const row = rows.find((r) => Math.abs(r.y - item.y) < Math.max(r.size, size) * 0.45);
    if (row) row.items.push(item);
    else rows.push({ y: item.y, size, items: [item] });
  }
  return rows
    .map((row) => {
      row.items.sort((a, b) => a.x - b.x);
      let line = "";
      let prev: Item | undefined;
      for (const item of row.items) {
        if (prev) {
          const gap = item.x - (prev.x + prev.width);
          const size = prev.fontSize || 10;
          if (gap > Math.max(size * 1.6, 14)) line += CELL;
          else if (gap > size * 0.12 && !line.endsWith(" ") && !item.str.startsWith(" ")) line += " ";
        }
        line += item.str;
        prev = item;
      }
      return line.replace(/\s+/g, " ").trim();
    })
    .filter(Boolean);
}

async function parsePdf(buf: Buffer): Promise<Page[]> {
  let result: Awaited<ReturnType<typeof extractTextItems>>;
  try {
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    if (pdf.numPages > config.MAX_PAGES) {
      throw new AppError(413, `This PDF has ${pdf.numPages} pages. The limit is ${config.MAX_PAGES}.`);
    }
    result = await extractTextItems(pdf);
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(422, "This PDF could not be read. It may be corrupted or password-protected.");
  }
  return result.items.map((items, i) => ({ page: i + 1, lines: itemsToLines(items) }));
}

const decodeXml = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");

const runs = (xml: string) => [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => decodeXml(m[1] ?? "")).join("");

/** Text of one slide: tables become rows of cells, everything else one line per paragraph. */
export function slideXmlToLines(xml: string): string[] {
  const lines: string[] = [];
  const rest = xml.replace(/<a:tbl>[\s\S]*?<\/a:tbl>/g, (table) => {
    for (const row of table.match(/<a:tr[\s>][\s\S]*?<\/a:tr>/g) ?? []) {
      const cells = (row.match(/<a:tc[\s>][\s\S]*?<\/a:tc>/g) ?? []).map((c) => runs(c).trim());
      if (cells.some(Boolean)) lines.push(cells.join(CELL));
    }
    return "";
  });
  const paragraphs = (rest.match(/<a:p[\s>][\s\S]*?<\/a:p>/g) ?? []).map((p) => runs(p).trim()).filter(Boolean);
  return [...paragraphs, ...lines];
}

function parsePptx(buf: Buffer): Page[] {
  const SLIDE = /^ppt\/slides\/slide(\d+)\.xml$/;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(buf), {
      // Only slides are inflated, and each is size-capped, so a zip bomb cannot expand.
      filter: (f) => SLIDE.test(f.name) && f.originalSize < 5_000_000,
    });
  } catch {
    throw new AppError(422, "This file is not a valid .pptx presentation.");
  }
  const slides = Object.entries(files)
    .map(([name, data]) => ({ n: Number(SLIDE.exec(name)?.[1]), data }))
    .sort((a, b) => a.n - b.n);
  if (slides.length > config.MAX_PAGES) {
    throw new AppError(413, `This deck has ${slides.length} slides. The limit is ${config.MAX_PAGES}.`);
  }
  return slides.map((s) => ({ page: s.n, lines: slideXmlToLines(strFromU8(s.data)) }));
}

const wordRuns = (xml: string) =>
  [...xml.replace(/<w:tab\/>/g, "<w:t> </w:t>").matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => decodeXml(m[1] ?? "")).join("");

/** Text of a Word document body, in reading order: paragraphs as lines, table rows as cells. */
export function docxXmlToLines(xml: string): string[] {
  const lines: string[] = [];
  for (const [block] of xml.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>|<w:p[\s>][\s\S]*?<\/w:p>/g)) {
    if (block.startsWith("<w:tbl>")) {
      for (const row of block.match(/<w:tr[\s>][\s\S]*?<\/w:tr>/g) ?? []) {
        const cells = (row.match(/<w:tc[\s>][\s\S]*?<\/w:tc>/g) ?? []).map((c) => wordRuns(c).trim());
        if (cells.some(Boolean)) lines.push(cells.join(CELL));
      }
    } else {
      const text = wordRuns(block).trim();
      if (text) lines.push(text);
    }
  }
  return lines;
}

/** Word and text files have no fixed pages, so lines are grouped into numbered sections. */
function toSections(lines: string[]): Page[] {
  const pages: Page[] = [];
  const PER_SECTION = 40;
  for (let i = 0; i < lines.length; i += PER_SECTION) {
    pages.push({ page: pages.length + 1, lines: lines.slice(i, i + PER_SECTION).filter((l) => l.trim()) });
  }
  return pages;
}

function parseDocx(buf: Buffer): Page[] {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(buf), { filter: (f) => f.name === "word/document.xml" && f.originalSize < 40_000_000 });
  } catch {
    throw new AppError(422, "This file is not a valid Word document.");
  }
  const body = files["word/document.xml"];
  if (!body) throw new AppError(422, "This file is not a valid Word document.");
  return toSections(docxXmlToLines(strFromU8(body)));
}

function parseText(buf: Buffer): Page[] {
  if (buf.includes(0)) throw new AppError(422, "This file does not look like plain text.");
  return toSections(buf.toString("utf8").split(/\r?\n/).map((l) => l.trimEnd()));
}

/** Chooses a parser from the extension, then checks the bytes actually match it. */
export async function parseFile(buf: Buffer, filename: string): Promise<Parsed> {
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  const magic = buf.subarray(0, 4).toString("latin1");
  let parsed: Parsed;
  if (ext === "pdf") {
    if (!magic.startsWith("%PDF")) throw new AppError(422, "This file is not a valid PDF.");
    parsed = { kind: "pdf", unit: "page", pages: await parsePdf(buf) };
  } else if (ext === "pptx") {
    if (!magic.startsWith("PK")) throw new AppError(422, "This file is not a valid .pptx presentation.");
    parsed = { kind: "pptx", unit: "slide", pages: parsePptx(buf) };
  } else if (ext === "docx") {
    if (!magic.startsWith("PK")) throw new AppError(422, "This file is not a valid Word document.");
    parsed = { kind: "docx", unit: "section", pages: parseDocx(buf) };
  } else if (ext === "doc") {
    throw new AppError(415, "Old .doc files are not supported. Save the file as .docx and upload that.");
  } else if (ext === "txt" || ext === "md") {
    parsed = { kind: ext, unit: "section", pages: parseText(buf) };
  } else if (ext === "ppt") {
    throw new AppError(415, "Old .ppt files are not supported. Save the deck as .pptx and upload that.");
  } else {
    throw new AppError(415, "Supported files: PDF, Word (.docx), PowerPoint (.pptx), TXT and MD.");
  }
  parsed.pages = parsed.pages.filter((p) => p.lines.length);
  if (!parsed.pages.length) {
    throw new AppError(
      422,
      parsed.kind === "pdf"
        ? "No text could be extracted. This looks like a scanned PDF, and OCR is not supported yet."
        : "This file has no text to index.",
    );
  }
  return parsed;
}
