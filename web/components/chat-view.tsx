"use client";

import { BorderBeam } from "border-beam";
import { ArrowUp, Check, ChevronDown, CircleSlash, ExternalLink, Mic, Paperclip, Square } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ThinkingOrb } from "thinking-orbs";
import { api, readEvents, type Citation, type Message, type Step } from "@/lib/api";
import { useDictation } from "@/lib/speech";
import { ACCEPT, FORMATS, useApp } from "./app-shell";
import { FileIcon, kindOf } from "./file-icon";
import { useTheme } from "./theme";

// Lets a brand-new conversation move to its own URL without refetching what is already on screen.
const seeded = new Map<string, Message[]>();

function ThoughtChain({ steps, live }: { steps: Step[]; live: boolean }) {
  const [open, setOpen] = useState(false);
  const [theme] = useTheme();
  if (!steps.length && !live) return null;
  const shown = live || open;
  return (
    <div className="mb-3">
      <button
        onClick={() => setOpen((o) => !o)}
        disabled={live}
        aria-expanded={shown}
        className="flex items-center gap-2 text-[13px] text-muted transition-colors enabled:hover:text-fg"
      >
        {live ? <ThinkingOrb state="searching" size={20} theme={theme} aria-hidden="true" /> : <Check size={13} />}
        {live ? (steps[steps.length - 1]?.label ?? "Thinking") : `How this was answered · ${steps.length} ${steps.length === 1 ? "step" : "steps"}`}
        {!live && <ChevronDown size={13} className={`transition-transform ${open ? "rotate-180" : ""}`} />}
      </button>
      {shown && steps.length > 0 && (
        <ol className="ml-[9px] mt-2 space-y-2.5 border-l border-line pl-4">
          {steps.map((s, i) => (
            <li key={i} className="rise relative text-[13px] leading-snug">
              <span className="absolute -left-[20.5px] top-[5px] size-2 rounded-full border border-line-strong bg-bg" />
              <span className="text-fg">{s.label}</span>
              {s.detail && <span className="block text-muted">{s.detail}</span>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Sources({ citations, open, onToggle }: { citations: Citation[]; open: number | null; onToggle: (n: number) => void }) {
  if (!citations.length) return null;
  return (
    <div className="mt-4">
      <p className="mb-2 text-xs font-medium text-faint">Sources</p>
      <div className="flex flex-wrap gap-1.5">
        {citations.map((c) => (
          <button
            key={c.n}
            onClick={() => onToggle(c.n)}
            aria-expanded={open === c.n}
            className={`flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors ${open === c.n ? "border-fg bg-hover" : "border-line hover:border-line-strong"}`}
          >
            <span className="font-mono text-[11px] text-muted">{c.n}</span>
            <FileIcon kind={kindOf(c.filename)} size={16} />
            <span className="truncate">{c.filename}</span>
            <span className="shrink-0 text-muted">
              {c.unit} {c.page}
            </span>
          </button>
        ))}
      </div>
      {citations
        .filter((c) => c.n === open)
        .map((c) => (
          <figure key={c.n} className="rise mt-2 rounded-lg border border-line bg-subtle p-3.5">
            <figcaption className="mb-2.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-muted">
              <FileIcon kind={kindOf(c.filename)} size={20} />
              <span className="font-medium text-fg">{c.filename}</span>
              <span>
                {c.unit} {c.page} · version {c.version}
              </span>
              {c.superseded && <span className="rounded border border-danger/40 px-1.5 text-danger">A newer version has replaced this</span>}
              <a
                href={`/view/${c.documentId}?c=${c.chunkId}&p=${c.page}`}
                target="_blank"
                rel="noopener"
                className="ml-auto flex items-center gap-1 rounded-md border border-line bg-bg px-2 py-1 font-medium text-fg transition-colors hover:border-line-strong"
              >
                Open at {c.unit} {c.page} <ExternalLink size={11} />
              </a>
            </figcaption>
            <blockquote className="max-h-56 overflow-y-auto whitespace-pre-wrap font-mono text-[12px] leading-relaxed text-muted">{c.snippet}</blockquote>
          </figure>
        ))}
    </div>
  );
}

function AssistantMessage({ message }: { message: Message }) {
  const [open, setOpen] = useState<number | null>(null);
  const citations = message.citations ?? [];
  const valid = useMemo(() => new Set(citations.map((c) => c.n)), [citations]);
  // [2] becomes a link so the markdown renderer can turn it into a citation button.
  const body = message.content.replace(/\[(\d+)\]/g, (m, n) => (valid.has(Number(n)) || message.streaming ? `[${n}](#cite-${n})` : m));
  const plain = message.status === "not_found" || message.status === "redacted" || message.status === "error";

  return (
    <div className="rise">
      <ThoughtChain steps={message.steps ?? []} live={Boolean(message.streaming && !message.content)} />
      {plain ? (
        <p className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-3 text-sm ${message.status === "error" ? "border-danger/40 text-danger" : "border-line bg-subtle text-muted"}`}>
          <CircleSlash size={15} className="mt-0.5 shrink-0" />
          {message.content}
        </p>
      ) : (
        <div className={`prose-answer ${message.streaming && message.content ? "caret" : ""}`}>
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              a: ({ href, children }) => {
                const n = href?.startsWith("#cite-") ? Number(href.slice(6)) : null;
                if (n === null) return <a href={href} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">{children}</a>;
                return (
                  <button
                    onClick={() => setOpen(open === n ? null : n)}
                    aria-label={`Show source ${n}`}
                    className="mx-0.5 inline-grid h-[18px] min-w-[18px] -translate-y-px place-items-center rounded border border-line bg-subtle px-1 align-middle font-mono text-[11px] text-muted transition-colors hover:border-fg hover:text-fg"
                  >
                    {n}
                  </button>
                );
              },
            }}
          >
            {body}
          </ReactMarkdown>
        </div>
      )}
      {!message.streaming && <Sources citations={citations} open={open} onToggle={(n) => setOpen(open === n ? null : n)} />}
    </div>
  );
}

export function ChatView({ conversationId, initialQuestion }: { conversationId?: string; initialQuestion?: string }) {
  const router = useRouter();
  const { docs, uploadFiles, uploading, refreshConversations } = useApp();
  const [theme] = useTheme();
  const [messages, setMessages] = useState<Message[]>(() => (conversationId ? (seeded.get(conversationId) ?? []) : []));
  const [loading, setLoading] = useState(Boolean(conversationId && !seeded.has(conversationId)));
  const [input, setInput] = useState(initialQuestion ?? "");
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const beforeDictation = useRef("");
  const dictation = useDictation((text) => setInput(`${beforeDictation.current}${beforeDictation.current ? " " : ""}${text}`));

  useEffect(() => {
    if (!conversationId || seeded.has(conversationId)) return;
    api<{ messages: Message[] }>(`/conversations/${conversationId}`)
      .then((res) => setMessages(res.messages))
      .catch(() => router.replace("/"))
      .finally(() => setLoading(false));
  }, [conversationId, router]);

  useEffect(() => {
    // Braces matter: scrollIntoView returns a Promise in newer browsers, and an effect must not return one.
    void bottom.current?.scrollIntoView({ block: "end" });
  }, [messages]);
  useEffect(() => {
    const el = textarea.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [input]);

  const ready = docs.filter((d) => d.status === "ready");
  const suggestions = useMemo(() => ready.flatMap((d) => d.suggestedQuestions).slice(0, 4), [ready]);

  async function ask(question: string) {
    const text = question.trim();
    if (!text || busy) return;
    setInput("");
    setBusy(true);
    const pending: Message = { id: `a-${Date.now()}`, role: "assistant", content: "", steps: [], streaming: true };
    const next = [...messages, { id: `u-${Date.now()}`, role: "user" as const, content: text }, pending];
    setMessages(next);
    const patch = (fn: (m: Message) => Message) => setMessages((all) => all.map((m) => (m.id === pending.id ? fn(m) : m)));

    let newId: string | undefined;
    let final: Message = pending;
    abort.current = new AbortController();
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId, message: text }),
        signal: abort.current.signal,
      });
      if (res.status === 401) return router.replace("/login");
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => null))?.error ?? "Something went wrong. Please try again.");
      await readEvents(res, (event, data) => {
        if (event === "conversation" && !conversationId) newId = data.id;
        if (event === "step") patch((m) => ({ ...m, steps: [...(m.steps ?? []), data] }));
        if (event === "token") patch((m) => ({ ...m, content: m.content + data.text }));
        if (event === "done") {
          final = { ...pending, content: data.content, status: data.status, citations: data.citations, steps: data.steps, streaming: false };
          patch(() => final);
        }
        if (event === "error") {
          final = { ...pending, content: data.message, status: "error", streaming: false };
          patch((m) => ({ ...final, steps: m.steps }));
        }
      });
    } catch (err) {
      const stopped = (err as Error).name === "AbortError";
      final = { ...pending, content: stopped ? "Stopped." : (err as Error).message, status: "error", streaming: false };
      patch((m) => ({ ...final, steps: m.steps }));
    } finally {
      setBusy(false);
      void refreshConversations();
      if (newId) {
        seeded.set(newId, [...next.slice(0, -1), final]);
        router.replace(`/c/${newId}`);
      }
      textarea.current?.focus();
    }
  }

  const empty = !loading && messages.length === 0;

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-4 py-8 sm:px-6">
          {empty ? (
            <div className="rise m-auto flex w-full max-w-xl flex-col items-center py-10 text-center">
              <ThinkingOrb state="breathing" size={64} theme={theme} aria-hidden="true" />
              <h1 className="mt-6 text-2xl font-semibold tracking-tight">{ready.length ? "Ask your documents" : "Start with a document"}</h1>
              <p className="mt-2 text-[15px] text-muted">
                {ready.length
                  ? "Every answer comes only from what you uploaded, with the page it came from. If it isn't there, you'll be told."
                  : `Drop a ${FORMATS} file anywhere on this page. It becomes your private knowledge base.`}
              </p>
              {ready.length === 0 && (
                <button
                  onClick={() => fileInput.current?.click()}
                  className="mt-6 flex h-10 items-center gap-2 rounded-md bg-fg px-4 text-sm font-medium text-bg transition-opacity hover:opacity-85"
                >
                  <Paperclip size={15} /> Upload a document
                </button>
              )}
              {suggestions.length > 0 && (
                <div className="mt-8 grid w-full gap-2 sm:grid-cols-2">
                  {suggestions.map((q) => (
                    <button
                      key={q}
                      onClick={() => ask(q)}
                      className="rounded-lg border border-line p-3 text-left text-sm text-muted transition-colors hover:border-line-strong hover:text-fg"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              )}
              {ready.length > 0 && (
                <Link href="/knowledge" className="mt-6 text-sm text-muted underline-offset-4 hover:text-fg hover:underline">
                  {ready.length} {ready.length === 1 ? "document" : "documents"} in your knowledge base
                </Link>
              )}
            </div>
          ) : (
            <div className="space-y-8">
              {messages.map((m) =>
                m.role === "user" ? (
                  <div key={m.id} className="rise flex justify-end">
                    <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-hover px-4 py-2.5 text-[15px]">{m.content}</p>
                  </div>
                ) : (
                  <AssistantMessage key={m.id} message={m} />
                ),
              )}
            </div>
          )}
          <div ref={bottom} />
        </div>
      </div>

      <div className="mx-auto w-full max-w-3xl px-4 pb-5 sm:px-6">
        <BorderBeam className="rounded-2xl" size="md" colorVariant="colorful" theme={theme} strength={busy || input.trim() ? 1 : 0.45} duration={busy ? 1.8 : 3.6}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void ask(input);
            }}
            className="flex items-end gap-1.5 rounded-2xl border border-line bg-bg p-2 shadow-sm"
          >
            <input ref={fileInput} type="file" accept={ACCEPT} multiple hidden onChange={(e) => e.target.files?.length && (void uploadFiles(e.target.files), (e.target.value = ""))} />
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={uploading}
              aria-label="Upload documents"
              className="grid size-9 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-hover hover:text-fg disabled:opacity-50"
            >
              <Paperclip size={17} />
            </button>
            <label className="sr-only" htmlFor="question">
              Ask a question
            </label>
            <textarea
              id="question"
              ref={textarea}
              rows={1}
              autoFocus
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void ask(input);
                }
              }}
              maxLength={2000}
              placeholder={dictation.listening ? "Listening..." : "Ask a question about your documents"}
              className="max-h-[180px] min-h-9 flex-1 resize-none bg-transparent px-1.5 py-2 text-[15px] leading-snug outline-none placeholder:text-faint"
            />
            {dictation.supported && (
              <button
                type="button"
                onClick={() => {
                  beforeDictation.current = input.trim();
                  dictation.toggle();
                }}
                aria-label={dictation.listening ? "Stop dictation" : "Dictate your question"}
                aria-pressed={dictation.listening}
                className={`grid size-9 shrink-0 place-items-center rounded-lg transition-colors ${dictation.listening ? "bg-danger/15 text-danger" : "text-muted hover:bg-hover hover:text-fg"}`}
              >
                <Mic size={17} className={dictation.listening ? "animate-pulse" : ""} />
              </button>
            )}
            {busy ? (
              <button type="button" onClick={() => abort.current?.abort()} aria-label="Stop" className="grid size-9 shrink-0 place-items-center rounded-lg bg-fg text-bg">
                <Square size={13} fill="currentColor" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                aria-label="Send"
                className="grid size-9 shrink-0 place-items-center rounded-lg bg-fg text-bg transition-opacity disabled:opacity-25"
              >
                <ArrowUp size={17} />
              </button>
            )}
          </form>
        </BorderBeam>
        <p className="mt-2 text-center text-xs text-faint">Answers come only from your documents. Check the cited page before you rely on one.</p>
      </div>
    </div>
  );
}
