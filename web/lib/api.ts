export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = init?.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : undefined;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { ...init, headers, credentials: "same-origin" });
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your connection and try again.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error ?? "Something went wrong. Please try again.");
  return data as T;
}

export type User = { id: string; email: string };

export type Doc = {
  id: string;
  filename: string;
  kind: "pdf" | "pptx" | "docx" | "txt" | "md";
  sizeBytes: number;
  version: number;
  status: "processing" | "ready" | "failed";
  error: string | null;
  pageCount: number;
  chunkCount: number;
  summary: string | null;
  suggestedQuestions: string[];
  updatedAt: string;
};

export type Conversation = { id: string; title: string; updatedAt: string };

export type Citation = {
  n: number;
  chunkId: string;
  documentId: string;
  filename: string;
  version: number;
  unit: string;
  page: number;
  snippet: string;
  superseded?: boolean;
};

export type Step = { label: string; detail?: string };

export type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  status?: "answered" | "not_found" | "redacted" | "error";
  citations?: Citation[];
  steps?: Step[];
  streaming?: boolean;
};

export type MapPoint = { id: string; x: number; y: number; documentId: string; unit: string; page: number; preview: string };

/** Reads a server-sent-event response body and calls onEvent for each event. */
export async function readEvents(res: Response, onEvent: (event: string, data: any) => void) {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let cut: number;
    while ((cut = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      const event = /^event: (.*)$/m.exec(block)?.[1];
      const data = /^data: (.*)$/m.exec(block)?.[1];
      if (event && data) onEvent(event, JSON.parse(data));
    }
  }
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const formatBytes = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
