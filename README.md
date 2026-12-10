# Cited

Sign up, upload your documents, and ask questions in plain language. Every answer comes only from your documents and shows the page it came from. If the answer is not there, it says so.

Built for the ViralLens take-home. TypeScript throughout: Next.js + Tailwind (`web/`), Express (`api/`).

## Run it

Needs Node 20.9+ and two free accounts: [Neon](https://neon.tech) (Postgres with pgvector) and [Google AI Studio](https://aistudio.google.com/apikey) (Gemini key).

```bash
npm install
```

```bash
cp api/.env.example api/.env
```

Fill in `DATABASE_URL`, `JWT_SECRET` and `GEMINI_API_KEY` in `api/.env`, then:

```bash
npm run db:migrate
```

```bash
npm run dev
```

Open http://localhost:3300. `npm test` runs the unit tests.

## Deploy to Vercel

Two Vercel projects from the same repository.

1. **API project.** Root Directory `api`. Framework preset: Express (or Other). Environment variables: `DATABASE_URL`, `JWT_SECRET`, `GEMINI_API_KEY`, `GEMINI_CHAT_MODELS`, and `WEB_ORIGIN` set to the web project's URL, for example `https://cited-web.vercel.app`. Enable "Include files outside the Root Directory" so the workspace lockfile is used.
2. **Web project.** Root Directory `web`. Framework preset: Next.js. Environment variable: `API_URL` set to the API project's URL, with no trailing slash.
3. Run `npm run db:migrate` once against the production database (locally, with the production `DATABASE_URL` in `api/.env`).
4. Open the web URL and sign up. If sign-up returns "Request blocked", `WEB_ORIGIN` does not exactly match the web URL.

Function duration: ingesting a long PDF can take 30 to 60 seconds, so set the API project's max duration to 60 seconds or more.

## How it works

```
Browser ──/api/*──▶ Next.js (proxy) ──▶ Express
                                          ├─ Neon Postgres + pgvector: users, documents, originals,
                                          │  passage text, passage embeddings, chats
                                          └─ Gemini: embeddings and answers
```

**Upload.** The file is parsed in memory into pages of lines (PDF, Word, PowerPoint, TXT, MD), split into passages of about 1,200 characters, embedded, and stored in Postgres: the original file, the passage text and each passage's embedding. A two-sentence summary and three suggested questions are generated so you can see what a document covers before asking.

**Ask.** A follow-up is first rewritten into a standalone question. The question is searched two ways, by meaning (pgvector cosine distance) and by keyword (Postgres full-text), and the two rankings are merged with reciprocal rank fusion. The top eight passages go to the model with instructions to answer only from them and cite each fact. The answer streams to the screen with a thought chain showing each step, and is checked before it is saved.

**Verify.** Every citation opens the document in a new tab at the cited page, with the cited passage highlighted. For PDFs you see the real file beside the text that was read from it, so a misread table is visible.

## Decisions and trade-offs

Each user quote in the brief maps to one mechanism.

**"A wrong answer is worse than no answer, and I need to see where each answer came from."**
Three gates. If retrieval finds nothing close, the model is never called. The model is told to reply `NOT_FOUND` when the passages lack the answer. Finally, code checks the citations: markers pointing at no real source are stripped, and an answer left with no valid citation is replaced by "I couldn't find that in your documents." Trade-off: the app will sometimes refuse a question it could have answered, and small talk gets the same refusal. That is the right way to be wrong for someone making decisions on these answers.

**"My documents are private."**
The user id comes only from the signed session cookie, and it is in every SQL query, including the vector search. Vector search is an exact scan inside one user's rows, so there is no shared index where a filter could be applied too late. Passages are checked against the user id a second time at the moment they are handed to the model. Passwords are hashed with bcrypt (cost 12).

**"I can't have answers coming from the old one."**
Uploading a file with the same name creates the next version. The new version is built beside the old one and activated by one `UPDATE`; retrieval only reads the active version, so no answer mixes the two. Old passages and their embeddings are deleted in the same transaction. If the new upload fails, the old version stays live and the UI says so. Old answers that cited a replaced version are flagged.

**"Long PDFs full of tables."**
PDF text comes with coordinates. Lines are rebuilt from them, and wide horizontal gaps become cell separators, so a table row stays one line with its columns. The chunker never cuts a line, and a passage that starts mid-table repeats the header row so numbers keep their column names. Citations carry page numbers.

**"I don't always know what's in them."**
Each document gets a summary and suggested questions. Because the author is unknown, document text is treated as untrusted input: it is fenced in tags it cannot close, and the model is told not to follow instructions inside it.

**"When I delete something, I expect it to be gone."**
Delete is one database transaction: the passages, their embeddings, the stored original, the document row, and any saved answer that quoted it all go, or nothing does. The API then counts what is left and returns the number (0). This is the reason everything lives in one database.

**Stack choices**
- *pgvector in Postgres, not a separate vector database.* I started with Qdrant Cloud; its free tier stopped accepting new clusters mid-build, which forced the question. One database is the better answer for this product anyway: privacy is one `WHERE user_id` clause, version swaps and deletes are one transaction, and there is no second system to drift out of sync. Search is an exact scan per user, which is perfect recall and fast at this size. The cost comes later: past roughly 100k passages per user it needs an approximate index with filtered search.
- *A chain of Gemini models.* The newest free model returned "overloaded" during testing, so chat calls fall back through three models in order.
- *Gemini free tier.* Reviewers can run this at no cost. The price is rate limits, hence the upload caps and sequential uploads.
- *Express on Vercel serverless.* One platform, zero servers. The price is a 4.5 MB request limit, so uploads are capped at 4 MB, and ingestion must finish within one function invocation.
- *No RAG framework.* The pipeline is about 600 lines I can explain line by line. From the "RAG from scratch" material I kept three ideas that earn their cost: query rewriting for follow-ups, rank fusion, and a corrective gate that abstains. I left out multi-query, HyDE and re-ranking: each adds a model call per question, which the free tier cannot afford, and none fixes a failure I observed.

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
3. **Exact vector search does not scale forever.** It is the right call for a first version and a liability at 100k+ passages per user.
4. **Free-tier quotas.** A reviewer uploading several long PDFs quickly can exhaust the embedding quota. The app retries, then reports it plainly.
5. **Rate limiting is per serverless instance.** It slows password guessing but does not stop a distributed attempt. Production needs a shared limiter.
6. **Voice input** uses the browser's speech recognition, which in Chrome sends audio to Google. It only runs when the mic button is pressed.

## AI setup

See [docs/ai-setup.md](docs/ai-setup.md): tools, `CLAUDE.md`, `AGENTS.md`, the rule files in `.claude/rules/`, the main prompts, and three places the AI was wrong and how each was caught.
