# AGENTS.md

For Codex, Cursor and other agents. Claude Code reads `CLAUDE.md`, which imports the same rules from `.claude/rules/`. Read those three rule files before changing anything in `api/src/rag` or `api/src/ingest`.

## Map
| Path | What it does |
|---|---|
| `api/src/index.ts` | Express app, CSRF origin check, error handler. Default export for Vercel. |
| `api/src/auth.ts` | Signup, login, logout, `requireAuth`. bcrypt + httpOnly JWT cookie. |
| `api/src/ingest/parse.ts` | PDF, DOCX, PPTX, TXT, MD to pages of lines. Rebuilds table rows from PDF text positions. |
| `api/src/ingest/chunk.ts` | Page-aware chunks. Never splits a row; repeats table headers. |
| `api/src/ingest/pipeline.ts` | Parse, chunk, embed, store, swap version, summarise. |
| `api/src/rag/retrieve.ts` | Vector + keyword search, rank fusion, `hydrate` (the isolation boundary). |
| `api/src/rag/answer.ts` | Prompt, follow-up rewriting, `finalizeAnswer` (the grounding gate). |
| `api/src/rag/vectors.ts` | All Qdrant access. `tenantFilter` is the only filter builder. |
| `api/src/routes/` | `documents.ts` (upload, list, delete, map, original file, passages), `chat.ts` (SSE chat, history). |
| `api/src/schema.sql` | The whole database schema, idempotent. |
| `web/components/app-shell.tsx` | Sidebar, session check, drag-and-drop uploads, shared state. |
| `web/components/chat-view.tsx` | Chat, thought chain, citations, voice input. |
| `web/components/knowledge-view.tsx` | Document list and the embedding map. |
| `web/components/document-viewer.tsx` | Opens a document at a cited page with the cited passage highlighted. |

## Rules in one screen
- Answers without a valid citation are never shown. Retrieval misses return "not found" without calling the model.
- `user_id` is in every query and every vector filter. It comes from the session cookie only.
- Postgres decides what is visible; Qdrant is a disposable index.
- Deletes remove vectors, chunks, the stored original, the document row and answers that cited it.
- No RAG frameworks. No new dependencies without asking. No secrets in the repo. No document text in logs.

## Checks before you say done
`npm run typecheck && npm test`, then exercise the change in the browser at http://localhost:3300.
