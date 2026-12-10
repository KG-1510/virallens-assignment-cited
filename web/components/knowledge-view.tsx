"use client";

import { AlertTriangle, Loader2, MessageSquare, Trash2, UploadCloud } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, formatBytes, plural, type Doc, type MapPoint } from "@/lib/api";
import { ACCEPT, FORMATS, useApp } from "./app-shell";
import { FileIcon } from "./file-icon";

const PALETTE = ["#0070f3", "#f5a623", "#17a34a", "#e5484d", "#8e4ec6", "#12a594", "#e93d82", "#978365"];
const unitLabel = (d: Doc) => (d.kind === "pdf" ? "page" : d.kind === "pptx" ? "slide" : "section");

function EmbeddingMap({ docs, colors, focus }: { docs: Doc[]; colors: Map<string, string>; focus: string | null }) {
  const [points, setPoints] = useState<MapPoint[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hover, setHover] = useState<MapPoint | null>(null);
  // Refetch whenever the set of ready document versions changes.
  const signature = docs.filter((d) => d.status === "ready").map((d) => `${d.id}:${d.version}`).join(",");

  useEffect(() => {
    if (!signature) return setPoints([]);
    let cancelled = false;
    api<{ points: MapPoint[] }>("/documents/map")
      .then((res) => !cancelled && (setPoints(res.points), setError(null)))
      .catch((err) => !cancelled && setError(err instanceof ApiError ? err.message : "The map could not be loaded."));
    return () => {
      cancelled = true;
    };
  }, [signature]);

  const W = 640;
  const H = 380;
  const PAD = 28;
  const names = new Map(docs.map((d) => [d.id, d.filename]));

  return (
    <section className="overflow-hidden rounded-xl border border-line">
      <div className="border-b border-line px-4 py-3">
        <h2 className="text-sm font-medium">Knowledge map</h2>
        <p className="mt-0.5 text-[13px] text-muted">
          Each dot is one passage, placed by meaning. Passages about similar things sit close together; this is how questions find them.
        </p>
      </div>
      <div className="relative bg-subtle">
        <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={`Map of ${points?.length ?? 0} embedded passages`}>
          <defs>
            <pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse">
              <path d="M32 0H0V32" fill="none" stroke="var(--border)" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width={W} height={H} fill="url(#grid)" />
          {points?.map((p) => {
            const dim = focus !== null && p.documentId !== focus;
            const active = hover?.id === p.id;
            return (
              <circle
                key={p.id}
                cx={PAD + ((p.x + 1) / 2) * (W - PAD * 2)}
                cy={PAD + ((1 - p.y) / 2) * (H - PAD * 2)}
                r={active ? 7 : 4.5}
                fill={colors.get(p.documentId) ?? "var(--muted)"}
                opacity={dim ? 0.12 : active ? 1 : 0.75}
                stroke="var(--bg)"
                strokeWidth={1}
                className="cursor-pointer transition-[r,opacity] duration-150"
                onMouseEnter={() => setHover(p)}
                onMouseLeave={() => setHover(null)}
              />
            );
          })}
        </svg>
        {points === null && !error && (
          <div className="absolute inset-0 grid place-items-center text-muted">
            <Loader2 size={18} className="animate-spin" />
          </div>
        )}
        {(error || points?.length === 0) && (
          <p className="absolute inset-0 grid place-items-center px-6 text-center text-sm text-muted">{error ?? "Upload a document to see its passages appear here."}</p>
        )}
      </div>
      <div className="min-h-[76px] border-t border-line px-4 py-3 text-[13px]">
        {hover ? (
          <>
            <p className="flex items-center gap-2 font-medium">
              <span className="size-2 rounded-full" style={{ background: colors.get(hover.documentId) }} />
              <span className="truncate">{names.get(hover.documentId)}</span>
              <span className="shrink-0 font-normal text-muted">
                {hover.unit} {hover.page}
              </span>
            </p>
            <p className="mt-1 line-clamp-2 text-muted">{hover.preview}</p>
          </>
        ) : (
          <p className="text-muted">{points?.length ? `${plural(points.length, "passage")} embedded. Hover a dot to read it.` : " "}</p>
        )}
      </div>
    </section>
  );
}

function DocumentRow({ doc, color, onFocus }: { doc: Doc; color: string; onFocus: (id: string | null) => void }) {
  const { deleteDoc } = useApp();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setDeleting(true);
    setError(null);
    try {
      await deleteDoc(doc.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Delete failed. Nothing was removed; try again.");
      setDeleting(false);
      setConfirming(false);
    }
  }

  return (
    <li className="px-4 py-4" onMouseEnter={() => onFocus(doc.id)} onMouseLeave={() => onFocus(null)}>
      <div className="flex items-start gap-3">
        <FileIcon kind={doc.kind} size={30} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="size-2 shrink-0 rounded-full" style={{ background: color }} title="Colour on the knowledge map" />
            {doc.status === "ready" ? (
              <a href={`/view/${doc.id}`} target="_blank" rel="noopener" className="truncate text-sm font-medium underline-offset-4 hover:underline">
                {doc.filename}
              </a>
            ) : (
              <span className="truncate text-sm font-medium">{doc.filename}</span>
            )}
            {doc.version > 1 && <span className="rounded border border-line px-1.5 text-[11px] text-muted">version {doc.version}</span>}
            {doc.status === "processing" && (
              <span className="flex items-center gap-1 text-xs text-muted">
                <Loader2 size={11} className="animate-spin" /> Processing
              </span>
            )}
            {doc.status === "failed" && <span className="text-xs text-danger">Failed</span>}
          </p>
          <p className="mt-0.5 text-xs text-muted">
            {doc.status === "ready" ? `${plural(doc.pageCount, unitLabel(doc))} · ${plural(doc.chunkCount, "passage")} · ` : ""}
            {formatBytes(doc.sizeBytes)} · updated {new Date(doc.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
          </p>
          {(doc.error || error) && (
            <p className="mt-2 flex items-start gap-1.5 text-[13px] text-danger">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" /> {error ?? doc.error}
            </p>
          )}
          {doc.summary && <p className="mt-2 text-[13px] leading-relaxed text-muted">{doc.summary}</p>}
          {doc.suggestedQuestions.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {doc.suggestedQuestions.map((q) => (
                <Link
                  key={q}
                  href={`/?q=${encodeURIComponent(q)}`}
                  className="flex items-center gap-1.5 rounded-md border border-line px-2 py-1 text-xs text-muted transition-colors hover:border-line-strong hover:text-fg"
                >
                  <MessageSquare size={11} className="shrink-0" /> {q}
                </Link>
              ))}
            </div>
          )}
        </div>
        {confirming ? (
          <span className="flex shrink-0 items-center gap-1.5">
            <button onClick={() => setConfirming(false)} disabled={deleting} className="h-8 rounded-md px-2.5 text-xs text-muted hover:bg-hover">
              Cancel
            </button>
            <button onClick={remove} disabled={deleting} className="flex h-8 items-center gap-1.5 rounded-md bg-danger px-2.5 text-xs font-medium text-white disabled:opacity-60">
              {deleting && <Loader2 size={12} className="animate-spin" />} Delete forever
            </button>
          </span>
        ) : (
          <button
            onClick={() => setConfirming(true)}
            aria-label={`Delete ${doc.filename}`}
            className="grid size-8 shrink-0 place-items-center rounded-md text-faint transition-colors hover:bg-hover hover:text-danger"
          >
            <Trash2 size={15} />
          </button>
        )}
      </div>
      {confirming && (
        <p className="ml-11 mt-2 text-xs text-muted">This removes the document, its passages, its embeddings and any answers that quoted it. It cannot be undone.</p>
      )}
    </li>
  );
}

export function KnowledgeView() {
  const { docs, limits, uploadFiles, uploading } = useApp();
  const fileInput = useRef<HTMLInputElement>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const colors = useMemo(() => new Map(docs.map((d, i) => [d.id, PALETTE[i % PALETTE.length]!])), [docs]);

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Knowledge base</h1>
            <p className="mt-1 text-[15px] text-muted">Only you can see or search these. Upload a file with the same name to replace it with a new version.</p>
          </div>
          <input ref={fileInput} type="file" accept={ACCEPT} multiple hidden onChange={(e) => e.target.files?.length && (void uploadFiles(e.target.files), (e.target.value = ""))} />
          <button
            onClick={() => fileInput.current?.click()}
            disabled={uploading}
            className="flex h-9 items-center gap-2 rounded-md bg-fg px-3.5 text-sm font-medium text-bg transition-opacity hover:opacity-85 disabled:opacity-50"
          >
            {uploading ? <Loader2 size={15} className="animate-spin" /> : <UploadCloud size={15} />} Upload
          </button>
        </div>

        <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1fr_1.1fr]">
          <section className="overflow-hidden rounded-xl border border-line">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 className="text-sm font-medium">Documents</h2>
              <span className="text-xs text-muted">{docs.length}</span>
            </div>
            {docs.length === 0 ? (
              <button onClick={() => fileInput.current?.click()} className="flex w-full flex-col items-center gap-2 px-6 py-14 text-center transition-colors hover:bg-subtle">
                <UploadCloud size={22} className="text-muted" />
                <span className="text-sm font-medium">Drop files here or click to upload</span>
                <span className="text-xs text-muted">
                  {FORMATS} · up to {limits.maxUploadMb} MB and {limits.maxPages} pages each
                </span>
              </button>
            ) : (
              <ul className="divide-y divide-line">
                {docs.map((d) => (
                  <DocumentRow key={d.id} doc={d} color={colors.get(d.id)!} onFocus={setFocus} />
                ))}
              </ul>
            )}
          </section>
          <EmbeddingMap docs={docs} colors={colors} focus={focus} />
        </div>
      </div>
    </div>
  );
}
