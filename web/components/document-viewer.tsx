"use client";

import { ArrowLeft, Download, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, plural, type Doc } from "@/lib/api";
import { FileIcon } from "./file-icon";
import { Wordmark } from "./logo";
import { ThemeToggle } from "./theme";

type Passage = { id: string; page: number; content: string };

/**
 * Opens a document where a citation points. PDFs show the real file at the cited page next to
 * the cited passage; other formats show the extracted text with the passage highlighted.
 */
export function DocumentViewer({ id, chunkId, page }: { id: string; chunkId?: string; page?: number }) {
  const router = useRouter();
  const [data, setData] = useState<{ document: Doc; passages: Passage[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cited = useRef<HTMLElement>(null);

  useEffect(() => {
    api<{ document: Doc; passages: Passage[] }>(`/documents/${id}/passages`)
      .then(setData)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
        else setError(err instanceof ApiError && err.status === 404 ? "This document no longer exists. It may have been deleted." : "The document could not be loaded.");
      });
  }, [id, router]);

  useEffect(() => {
    void cited.current?.scrollIntoView({ block: "center" });
  }, [data]);

  if (error) return <p className="grid min-h-dvh place-items-center px-6 text-center text-muted">{error}</p>;
  if (!data) {
    return (
      <div className="grid min-h-dvh place-items-center text-muted">
        <Loader2 size={18} className="animate-spin" />
      </div>
    );
  }

  const { document: doc, passages } = data;
  const unit = doc.kind === "pdf" ? "Page" : doc.kind === "pptx" ? "Slide" : "Section";
  const fileUrl = `/api/documents/${doc.id}/file`;
  const found = passages.some((p) => p.id === chunkId);
  const isPdf = doc.kind === "pdf";

  const list = (
    <ol className="space-y-3">
      {passages.map((p, i) => {
        const active = p.id === chunkId;
        const newPage = i === 0 || passages[i - 1]!.page !== p.page;
        return (
          <li key={p.id}>
            {newPage && <p className="mb-2 mt-5 text-xs font-medium text-faint first:mt-0">{unit} {p.page}</p>}
            <article
              ref={active ? cited : undefined}
              className={`whitespace-pre-wrap rounded-lg border p-3.5 font-mono text-[12.5px] leading-relaxed ${active ? "border-accent bg-accent/8 text-fg" : "border-line text-muted"}`}
            >
              {active && <p className="mb-2 font-sans text-xs font-medium text-accent">Cited passage</p>}
              {p.content}
            </article>
          </li>
        );
      })}
    </ol>
  );

  return (
    <div className="flex h-dvh flex-col bg-bg">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-4">
        <Link href="/" aria-label="Back to chat" className="grid size-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-fg">
          <ArrowLeft size={16} />
        </Link>
        <FileIcon kind={doc.kind} size={26} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-medium">{doc.filename}</h1>
          <p className="text-xs text-muted">
            Version {doc.version} · {plural(doc.pageCount, unit.toLowerCase())} · {plural(passages.length, "passage")}
          </p>
        </div>
        <a href={fileUrl} download={doc.filename} className="flex h-8 items-center gap-1.5 rounded-md border border-line px-2.5 text-xs font-medium hover:border-line-strong">
          <Download size={13} /> Original
        </a>
        <ThemeToggle />
        <Wordmark className="hidden text-sm sm:inline-flex" />
      </header>

      {chunkId && !found && (
        <p role="status" className="border-b border-line bg-subtle px-4 py-2 text-sm text-muted">
          The cited passage is from an older version of this document. You are viewing the current version.
        </p>
      )}

      {isPdf ? (
        <div className="grid min-h-0 flex-1 lg:grid-cols-[1fr_380px]">
          <iframe key={page} src={`${fileUrl}#page=${page ?? 1}`} title={doc.filename} className="h-full min-h-[50dvh] w-full border-0 bg-subtle" />
          <aside className="min-h-0 overflow-y-auto border-t border-line p-4 lg:border-l lg:border-t-0">
            <h2 className="mb-3 text-sm font-medium">Text read from this PDF</h2>
            {list}
          </aside>
        </div>
      ) : (
        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-3xl px-4 py-6">{list}</div>
        </main>
      )}
    </div>
  );
}
