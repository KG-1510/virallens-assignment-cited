# Cited: design (approved 2026-12-10)

## Goal
The first shippable version of "chat with your documents" for the ViralLens brief: sign up, upload, ask, get answers traced to a page.

## Stack
Next.js 16 + Tailwind 4 (`web/`), Express 5 (`api/`), Neon Postgres, Qdrant Cloud, Gemini (chat + embeddings, free tier). Both apps deploy to Vercel. The web app proxies `/api/*` to Express so the session cookie is first-party.

## Requirements to mechanisms
| User quote | Mechanism |
|---|---|
| Wrong answer worse than none; show the source | Retrieval gate, sources-only prompt, mandatory citations, `finalizeAnswer` rejects uncited answers |
| Private | Cookie-derived user id in every SQL query and vector filter; Postgres re-checks every vector hit |
| Newer version replaces old | Same filename = new version, atomic swap, retrieval joins on active version |
| Long PDFs with tables | Position-based row reconstruction; rows never split; header repeated per chunk; page citations |
| Unknown contents | Auto summary and three suggested questions; document text treated as untrusted |
| Delete means gone | Vectors, chunks, row and citing answers removed; remaining vector count returned |

## Pipeline
Ingest: parse to pages of lines, chunk (about 1,200 characters, line-aligned, small overlap), embed with file name and location prefixed, store text in Postgres and vectors in Qdrant, swap version, summarise.
Ask: rewrite follow-ups to standalone, embed, vector search + Postgres keyword search, reciprocal rank fusion, hydrate through Postgres, gate, stream answer, verify citations, save with the thought chain.

## UI
One screen. Sidebar: new chat, Chat, Knowledge base, history. Drop a file anywhere. Knowledge base lists documents and shows a 2D map (PCA) of passage embeddings. Sign-in pages use a Three.js shader. Light and dark. Voice input via the browser's speech recognition.

## Limits
4 MB per file (Vercel body limit), 80 pages, 240 passages per document. PDF, DOCX, PPTX, TXT, MD.

## Amendment 2 (same day)
Qdrant Cloud paused new free clusters, so vectors moved into Neon with pgvector (`chunks.embedding vector(768)`, exact cosine scan per user). References to Qdrant above describe the first draft. Delete and version swap are now single transactions.

## Amendment (same day)
Original files are stored (Postgres `document_files`) so a citation can open the real document at the cited page in a new tab. This reverses the first draft, which discarded originals. Deletion still happens in one transaction.

## Out of scope
OCR for scanned PDFs, legacy .doc and .ppt, sharing between users, password reset by email.
