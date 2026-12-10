"use client";

import { AlertTriangle, Check, Database, Loader2, LogOut, Menu, MessageSquare, Plus, Trash2, UploadCloud, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { api, ApiError, type Conversation, type Doc, type User } from "@/lib/api";
import { Wordmark } from "./logo";
import { ThemeToggle } from "./theme";

type UploadItem = { key: string; name: string; state: "working" | "done" | "error"; note?: string };
type Health = { ai: boolean; vectors: boolean };

type Ctx = {
  user: User;
  docs: Doc[];
  conversations: Conversation[];
  limits: { maxUploadMb: number; maxPages: number };
  uploading: boolean;
  refreshDocs: () => Promise<void>;
  refreshConversations: () => Promise<void>;
  uploadFiles: (files: FileList | File[]) => Promise<void>;
  deleteDoc: (id: string) => Promise<void>;
};

const AppContext = createContext<Ctx | null>(null);
export const useApp = () => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppShell");
  return ctx;
};

export const ACCEPT = ".pdf,.docx,.pptx,.txt,.md";
export const FORMATS = "PDF, Word, PowerPoint, TXT or MD";

export function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<User | null>(null);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [limits, setLimits] = useState({ maxUploadMb: 4, maxPages: 80 });
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [health, setHealth] = useState<Health | null>(null);
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [dragging, setDragging] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const dragDepth = useRef(0);

  const refreshDocs = useCallback(async () => {
    const res = await api<{ documents: Doc[]; limits: Ctx["limits"] }>("/documents");
    setDocs(res.documents);
    setLimits(res.limits);
  }, []);
  const refreshConversations = useCallback(async () => {
    setConversations((await api<{ conversations: Conversation[] }>("/conversations")).conversations);
  }, []);

  useEffect(() => {
    api<{ user: User }>("/auth/me")
      .then(({ user }) => {
        setUser(user);
        void refreshDocs();
        void refreshConversations();
        api<{ configured: Health }>("/health").then((h) => setHealth(h.configured)).catch(() => {});
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
        else setHealth({ ai: false, vectors: false });
      });
  }, [router, refreshDocs, refreshConversations]);

  useEffect(() => setMenuOpen(false), [pathname]);

  const uploadFiles = useCallback(
    async (list: FileList | File[]) => {
      const files = [...list];
      const stamp = Date.now();
      setUploads((u) => [...u, ...files.map((f, i) => ({ key: `${stamp}-${i}`, name: f.name, state: "working" as const }))]);
      const settle = (key: string, patch: Partial<UploadItem>) => setUploads((u) => u.map((x) => (x.key === key ? { ...x, ...patch } : x)));
      // One at a time: the free embedding quota is per minute.
      for (const [i, file] of files.entries()) {
        const key = `${stamp}-${i}`;
        if (file.size > limits.maxUploadMb * 1024 * 1024) {
          settle(key, { state: "error", note: `Files can be up to ${limits.maxUploadMb} MB.` });
          continue;
        }
        const form = new FormData();
        form.append("file", file);
        try {
          const res = await api<{ document: Doc; unchanged: boolean }>("/documents", { method: "POST", body: form });
          settle(key, {
            state: "done",
            note: res.unchanged ? "Already up to date" : res.document.version > 1 ? `Replaced with version ${res.document.version}` : "Ready to chat",
          });
        } catch (err) {
          settle(key, { state: "error", note: err instanceof ApiError ? err.message : "Upload failed." });
        }
        await refreshDocs().catch(() => {});
      }
    },
    [limits.maxUploadMb, refreshDocs],
  );

  const deleteDoc = useCallback(
    async (id: string) => {
      await api(`/documents/${id}`, { method: "DELETE" });
      await Promise.all([refreshDocs(), refreshConversations()]);
    },
    [refreshDocs, refreshConversations],
  );

  // Drop a file anywhere in the app to add it to the knowledge base.
  useEffect(() => {
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepth.current++;
      setDragging(true);
    };
    const leave = () => {
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (!dragDepth.current) setDragging(false);
    };
    const over = (e: DragEvent) => hasFiles(e) && e.preventDefault();
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      if (e.dataTransfer?.files.length) void uploadFiles(e.dataTransfer.files);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [uploadFiles]);

  async function logout() {
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
  }

  async function removeConversation(id: string) {
    await api(`/conversations/${id}`, { method: "DELETE" }).catch(() => {});
    await refreshConversations();
    if (pathname === `/c/${id}`) router.replace("/");
  }

  if (!user) {
    return (
      <div className="grid min-h-dvh place-items-center text-muted">
        {health ? <p className="text-sm">Can't reach the server. Is the API running?</p> : <Loader2 className="animate-spin" size={18} />}
      </div>
    );
  }

  const uploading = uploads.some((u) => u.state === "working");
  const navItem = (href: string, label: string, Icon: typeof MessageSquare, active: boolean, badge?: number) => (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors ${active ? "bg-hover text-fg" : "text-muted hover:bg-hover hover:text-fg"}`}
    >
      <Icon size={15} />
      <span className="flex-1">{label}</span>
      {badge ? <span className="rounded-full border border-line px-1.5 text-[11px] tabular-nums text-muted">{badge}</span> : null}
    </Link>
  );

  return (
    <AppContext.Provider value={{ user, docs, conversations, limits, uploading, refreshDocs, refreshConversations, uploadFiles, deleteDoc }}>
      <div className="flex h-dvh overflow-hidden bg-bg">
        {menuOpen && <button aria-label="Close menu" className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={() => setMenuOpen(false)} />}
        <aside
          className={`fixed inset-y-0 left-0 z-40 flex w-[264px] flex-col border-r border-line bg-subtle transition-transform md:static md:translate-x-0 ${menuOpen ? "translate-x-0" : "-translate-x-full"}`}
        >
          <div className="flex h-14 items-center justify-between px-4">
            <Link href="/" aria-label="Cited home">
              <Wordmark className="text-[15px]" />
            </Link>
            <ThemeToggle />
          </div>

          <div className="px-3">
            <Link
              href="/"
              className="flex h-9 items-center justify-center gap-2 rounded-md border border-line bg-bg text-sm font-medium transition-colors hover:border-line-strong"
            >
              <Plus size={15} /> New chat
            </Link>
          </div>

          <nav className="mt-3 space-y-0.5 px-3" aria-label="Main">
            {navItem("/", "Chat", MessageSquare, pathname === "/" || pathname.startsWith("/c/"))}
            {navItem("/knowledge", "Knowledge base", Database, pathname === "/knowledge", docs.length)}
          </nav>

          <div className="mt-5 flex min-h-0 flex-1 flex-col">
            <p className="px-5 pb-1.5 text-xs font-medium text-faint">History</p>
            <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-3 pb-3">
              {conversations.length === 0 && <li className="px-2.5 py-1.5 text-sm text-faint">Your conversations appear here.</li>}
              {conversations.map((c) => {
                const active = pathname === `/c/${c.id}`;
                return (
                  <li key={c.id} className="group relative">
                    <Link
                      href={`/c/${c.id}`}
                      className={`block truncate rounded-md py-1.5 pl-2.5 pr-8 text-sm transition-colors ${active ? "bg-hover text-fg" : "text-muted hover:bg-hover hover:text-fg"}`}
                    >
                      {c.title}
                    </Link>
                    <button
                      onClick={() => removeConversation(c.id)}
                      aria-label={`Delete conversation: ${c.title}`}
                      className="absolute right-1 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded text-faint opacity-0 hover:text-danger focus-visible:opacity-100 group-hover:opacity-100"
                    >
                      <Trash2 size={13} />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="flex items-center gap-2 border-t border-line px-4 py-3">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-fg text-xs font-medium uppercase text-bg">{user.email[0]}</span>
            <span className="min-w-0 flex-1 truncate text-sm text-muted" title={user.email}>
              {user.email}
            </span>
            <button onClick={logout} aria-label="Sign out" className="grid size-8 place-items-center rounded-md text-muted hover:bg-hover hover:text-fg">
              <LogOut size={15} />
            </button>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-12 items-center gap-2 border-b border-line px-3 md:hidden">
            <button onClick={() => setMenuOpen(true)} aria-label="Open menu" className="grid size-8 place-items-center rounded-md hover:bg-hover">
              <Menu size={17} />
            </button>
            <Wordmark className="text-sm" />
          </header>
          {health && (!health.ai || !health.vectors) && (
            <div role="status" className="flex items-center gap-2 border-b border-line bg-subtle px-4 py-2 text-sm text-muted">
              <AlertTriangle size={14} className="shrink-0 text-danger" />
              Setup needed: add {[!health.ai && "GEMINI_API_KEY", !health.vectors && "QDRANT_URL"].filter(Boolean).join(" and ")} to api/.env, then restart.
            </div>
          )}
          <main className="min-h-0 flex-1">{children}</main>
        </div>

        {dragging && (
          <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-bg/80 backdrop-blur-sm">
            <div className="rise flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-fg px-14 py-12">
              <UploadCloud size={30} />
              <p className="text-lg font-medium">Drop to add to your knowledge base</p>
              <p className="text-sm text-muted">{FORMATS}, up to {limits.maxUploadMb} MB each</p>
            </div>
          </div>
        )}

        {uploads.length > 0 && (
          <div className="fixed bottom-4 right-4 z-40 w-80 overflow-hidden rounded-xl border border-line bg-bg shadow-xl" role="status" aria-live="polite">
            <div className="flex items-center justify-between border-b border-line px-3.5 py-2">
              <p className="text-sm font-medium">{uploading ? "Adding documents" : "Uploads"}</p>
              {!uploading && (
                <button onClick={() => setUploads([])} aria-label="Dismiss uploads" className="grid size-6 place-items-center rounded text-muted hover:bg-hover">
                  <X size={14} />
                </button>
              )}
            </div>
            <ul className="max-h-60 divide-y divide-line overflow-y-auto">
              {uploads.map((u) => (
                <li key={u.key} className="flex items-start gap-2.5 px-3.5 py-2.5">
                  <span className="mt-0.5">
                    {u.state === "working" && <Loader2 size={14} className="animate-spin text-muted" />}
                    {u.state === "done" && <Check size={14} className="text-success" />}
                    {u.state === "error" && <AlertTriangle size={14} className="text-danger" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{u.name}</span>
                    <span className={`block text-xs ${u.state === "error" ? "text-danger" : "text-muted"}`}>
                      {u.state === "working" ? "Reading, splitting and embedding" : u.note}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </AppContext.Provider>
  );
}
