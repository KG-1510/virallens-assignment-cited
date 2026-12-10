# Cited

Sign up, upload your documents, and ask questions in plain language. Every answer comes only from your documents and shows the page it came from. If the answer is not there, it says so.

Built for the ViralLens take-home. TypeScript throughout: Next.js + Tailwind (`web/`), Express (`api/`).

## Run it

Needs Node 20.9+ and three free accounts: [Neon](https://neon.tech) (Postgres), [Qdrant Cloud](https://cloud.qdrant.io) (vectors), [Google AI Studio](https://aistudio.google.com/apikey) (Gemini key).

```bash
npm install
```

```bash
cp api/.env.example api/.env
```

Fill in `DATABASE_URL`, `JWT_SECRET`, `GEMINI_API_KEY`, `QDRANT_URL` and `QDRANT_API_KEY` in `api/.env`, then:

```bash
npm run db:migrate
```

```bash
npm run dev
```

Open http://localhost:3300. `npm test` runs the unit tests.

## How it works

```
Browser ──/api/*──▶ Next.js (proxy) ──▶ Express
                                          ├─ Neon Postgres: users, documents, passage text, chats   (source of truth)
                                          ├─ Qdrant: passage vectors + ids only                     (search index)
                                          └─ Gemini: embeddings and answers
```

**Upload.** The file is parsed in memory into pages of lines (PDF, Word, PowerPoint, TXT, MD), split into passages of about 1,200 characters, embedded, and stored: passage text and the original file in Postgres, vectors in Qdrant. A two-sentence summary and three suggested questions are generated so you can see what a document covers before asking.

**Ask.** A follow-up is first rewritten into a standalone question. The question is searched two ways, by meaning (Qdrant) and by keyword (Postgres full-text), and the two rankings are merged with reciprocal rank fusion. The top eight passages go to the model with instructions to answer only from them and cite each fact. The answer streams to the screen with a thought chain showing each step, and is checked before it is saved.

**Verify.** Every citation opens the document in a new tab at the cited page, with the cited passage highlighted. For PDFs you see the real file beside the text that was read from it, so a misread table is visible.

## Decisions and trade-offs

Each user quote in the brief maps to one mechanism.

**"A wrong answer is worse than no answer, and I need to see where each answer came from."**
Three gates. If retrieval finds nothing close, the model is never called. The model is told to reply `NOT_FOUND` when the passages lack the answer. Finally, code checks the citations: markers pointing at no real source are stripped, and an answer left with no valid citation is replaced by "I couldn't find that in your documents." Trade-off: the app will sometimes refuse a question it could have answered, and small talk gets the same refusal. That is the right way to be wrong for someone making decisions on these answers.

**"My documents are private."**
The user id comes only from the signed session cookie, and it is in every SQL query and every vector filter. The vector index is not trusted on its own: each hit is re-loaded from Postgres with the user id and dropped if it does not match. Qdrant stores vectors and ids, never text, so a leak there exposes no content. Passwords are hashed with bcrypt (cost 12).

**"I can't have answers coming from the old one."**
Uploading a file with the same name creates the next version. The new version is built beside the old one and activated by one `UPDATE`; retrieval only reads the active version, so no answer mixes the two. Old passages and vectors are then deleted. If the new upload fails, the old version stays live and the UI says so. Old answers that cited a replaced version are flagged.

**"Long PDFs full of tables."**
PDF text comes with coordinates. Lines are rebuilt from them, and wide horizontal gaps become cell separators, so a table row stays one line with its columns. The chunker never cuts a line, and a passage that starts mid-table repeats the header row so numbers keep their column names. Citations carry page numbers.

**"I don't always know what's in them."**
Each document gets a summary and suggested questions. Because the author is unknown, document text is treated as untrusted input: it is fenced in tags it cannot close, and the model is told not to follow instructions inside it.

**"When I delete something, I expect it to be gone."**
Delete removes the vectors, the passages, the stored original, the document row, and any saved answer that quoted it, then counts what remains in the vector index and returns that number (it should be 0). The original lives in Postgres, not object storage, precisely so it is removed in the same transaction as everything derived from it.

**Stack choices**
- *Qdrant plus Postgres, not pgvector alone.* A dedicated vector database is the more realistic production shape, but two stores can disagree. I made Postgres the single source of truth and Qdrant a disposable index, so a stale vector can never surface: at worst a search returns fewer results.
- *Gemini free tier.* Reviewers can run this at no cost. The price is rate limits, hence the upload caps and sequential uploads.
- *Express on Vercel serverless.* One platform, zero servers. The price is a 4.5 MB request limit, so uploads are capped at 4 MB, and ingestion must finish within one function invocation.
- *No RAG framework.* The pipeline is about 500 lines I can explain line by line. From the "RAG from scratch" material I kept three ideas that earn their cost: query rewriting for follow-ups, rank fusion, and a corrective gate that abstains. I left out multi-query, HyDE and re-ranking: each adds a model call per question, which the free tier cannot afford, and none fixes a failure I observed.

## What I chose not to build

- **OCR for scanned PDFs.** Detected and refused with a clear message, not silently indexed as empty.
- **Highlighting inside the PDF itself.** The viewer opens the PDF at the cited page and highlights the passage in the extracted text beside it. Drawing the highlight on the page needs a custom PDF renderer.
- **Legacy .doc and .ppt.** DOCX and PPTX are supported; the old binary formats get a message asking for the newer one.
- **Object storage.** Originals sit in Postgres as bytes. Fine at 4 MB per file; at scale they belong in private object storage with a delete that is still verified.
- **Sharing, teams, password reset by email.** Each widens the privacy surface; none is needed to test the core promise.
- **A re-ranking model and an evaluation suite.** With more time, the first thing I would add is a small set of question/answer pairs per document type to measure retrieval instead of eyeballing it.

## Biggest risks

1. **A confident wrong answer with a real citation.** The gates prove an answer cites a real passage, not that the passage supports the claim. A misread table cell would pass. Mitigation today: the cited passage is one click away. Next: a second model pass that checks each sentence against its source.
2. **Table extraction is heuristic.** Merged cells, rotated text and multi-line cells will come out wrong, and the failure is silent. The embedded-passage map and source snippets make it inspectable, but not obvious.
3. **Two data stores.** If Qdrant is down, deletes fail safe (nothing is removed) but uploads fail too. Orphan vectors after a crash are harmless to privacy, since Postgres re-checks every hit, but they cost space.
4. **Free-tier quotas.** A reviewer uploading several long PDFs quickly can exhaust the embedding quota. The app retries, then reports it plainly.
5. **Rate limiting is per serverless instance.** It slows password guessing but does not stop a distributed attempt. Production needs a shared limiter.
6. **Voice input** uses the browser's speech recognition, which in Chrome sends audio to Google. It only runs when the mic button is pressed.

## AI setup

See [docs/ai-setup.md](docs/ai-setup.md): tools, `CLAUDE.md`, `AGENTS.md`, the rule files in `.claude/rules/`, the main prompts, and three places the AI was wrong and how each was caught.
