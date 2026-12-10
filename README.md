<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
    <img src="docs/logo-light.svg" width="72" height="72" alt="Cited logo: a citation marker, two brackets around a dot">
  </picture>
</p>

<h1 align="center">Cited</h1>

<p align="center"><strong>Answers from your documents, traced to the page.</strong></p>

<p align="center"><a href="https://cited-web.vercel.app"><strong>Live demo: cited-web.vercel.app</strong></a></p>

## Overview

Cited is a web app where anyone can sign up, upload their own documents, and ask questions about them in plain language. It was built from scratch for the ViralLens take-home using retrieval-augmented generation (RAG).

It is built for people who make real decisions from the answers. So it does three things a generic chatbot does not:

- **It only answers from your documents.** If the answer is not there, it says so.
- **It shows its source.** Every fact carries a citation that opens the document at the cited page, with the passage highlighted.
- **It keeps your documents yours.** No other account can see or search them, a new upload replaces the old version, and delete removes everything.

## Summary

| | |
|---|---|
| **Stack** | TypeScript throughout. Next.js 16 + Tailwind CSS 4 (`web/`), Express 5 (`api/`) |
| **Database** | Neon Postgres with pgvector: accounts, files, passages, embeddings and chats in one place |
| **AI** | Google Gemini, free tier: `gemini-embedding-001` for embeddings, Gemini Flash models for answers |
| **File types** | PDF, Word (.docx), PowerPoint (.pptx), TXT, Markdown |
| **Auth** | Email and password, bcrypt hashes, httpOnly session cookie |
| **Hosting** | Vercel: one project for the web app, one for the API |
| **Live** | https://cited-web.vercel.app (API: https://cited-api.vercel.app) |
| **Status** | Deployed and runs end to end. Tested: sign-up, upload, cited answers, refusals, privacy between two accounts, version replace, delete |

What you can do in the app:

- Drop a file anywhere on the screen to add it to your knowledge base.
- Ask by typing or by voice.
- Watch a thought chain of what the app did: understood, searched, read, checked.
- Click a citation to open the document at that page.
- See your knowledge base as a map, where each dot is a passage placed by meaning.
- Switch between light and dark.

## How to set it up

You need Node 20.9 or later and two free accounts: [Neon](https://neon.tech) for Postgres and [Google AI Studio](https://aistudio.google.com/apikey) for a Gemini key.

1. Install dependencies.

```bash
npm install
```

2. Create the env file.

```bash
cp api/.env.example api/.env
```

3. Fill in three values in `api/.env`:
   - `DATABASE_URL`: the pooled connection string from your Neon project's **Connect** button.
   - `JWT_SECRET`: 32 or more random characters. `openssl rand -base64 48` prints one.
   - `GEMINI_API_KEY`: from Google AI Studio. No billing is needed.

4. Create the tables. Safe to run more than once.

```bash
npm run db:migrate
```

5. Start the API and the web app together.

```bash
npm run dev
```

6. Open http://localhost:3300 and sign up.

Other commands: `npm test` runs the unit tests, `npm run typecheck` checks both apps, `npm run build` makes a production build.

### Deploy to Vercel

Two Vercel projects from the same repository.

1. **API project.** Root Directory `api`. Environment variables: `DATABASE_URL`, `JWT_SECRET`, `GEMINI_API_KEY`, `GEMINI_CHAT_MODELS`, and `WEB_ORIGIN` set to the web project's URL. Enable "Include files outside the Root Directory" so the workspace lockfile is used. Set the max function duration to 60 seconds or more.
2. **Web project.** Root Directory `web`. Environment variable: `API_URL` set to the API project's URL, with no trailing slash.
3. Open the web URL and sign up. If sign-up returns "Request blocked", `WEB_ORIGIN` does not exactly match the web URL.

## The process

### What happens when you upload a file

1. **Check.** The file's extension and first bytes must agree, and it must be under 4 MB.
2. **Parse.** The file is read in memory into pages of lines. For PDFs, each piece of text comes with its position on the page; lines are rebuilt from those positions, and wide gaps become cell separators so a table row stays one line.
3. **Chunk.** Lines are grouped into passages of about 1,200 characters. A line is never cut.
4. **Embed.** Each passage is turned into a 768-number vector by Gemini.
5. **Store.** Passages, vectors and the original file are written to Postgres as a new version.
6. **Swap.** One `UPDATE` makes the new version the active one and removes the old.
7. **Describe.** A two-sentence summary and three suggested questions are generated, so you can see what a document covers before asking.

### What happens when you ask a question

1. **Rewrite.** A follow-up like "what about the second one?" is rewritten into a question that stands alone.
2. **Search twice.** By meaning (vector distance) and by keyword (Postgres full-text), both limited to your account.
3. **Merge.** The two result lists are combined with reciprocal rank fusion, and the top 8 passages are kept.
4. **Gate.** If nothing is close to the question, the app stops and says so. The model is not called.
5. **Answer.** The model sees only those passages, with instructions to use nothing else and cite every fact.
6. **Check.** Code verifies every citation points at a real passage. An answer with no valid citation is replaced by "I couldn't find that in your documents."
7. **Save.** The answer, its citations and the thought chain are stored with the conversation.

### How it was built

Brief, then a design that mapped each user quote in the brief to one mechanism, then approval, then build, then end-to-end tests against a real database and model. The design changed twice along the way, and both changes are recorded in [the spec](docs/superpowers/specs/2026-12-10-cited-design.md): originals are now stored so citations can open the real file, and vectors moved from Qdrant to pgvector when Qdrant paused its free tier.

## Architecture

```mermaid
flowchart LR
    B["Browser<br/>Next.js UI"]
    subgraph Vercel
        W["Next.js app<br/>proxies /api/*"]
        A["Express API<br/>auth · ingest · retrieve · answer"]
    end
    subgraph Neon["Neon Postgres + pgvector"]
        U[("users")]
        D[("documents<br/>document_files")]
        C[("chunks<br/>text + embedding + tsvector")]
        M[("conversations<br/>messages")]
    end
    G["Google Gemini<br/>embeddings + answers"]

    B -->|"same-origin requests<br/>httpOnly session cookie"| W
    W -->|"/api/*"| A
    A --> U
    A --> D
    A --> C
    A --> M
    A -->|"passage text, questions"| G
```

```mermaid
flowchart TB
    subgraph Ingest["Upload"]
        direction LR
        F["File"] --> P["Parse to<br/>pages of lines"] --> K["Chunk<br/>~1,200 chars"] --> E["Embed<br/>768 dims"] --> S["Store as<br/>new version"] --> X["Swap active<br/>version"]
    end
    subgraph Ask["Question"]
        direction LR
        Q["Question"] --> R["Rewrite<br/>follow-ups"] --> V["Vector search"] & T["Keyword search"]
        V --> RRF["Rank fusion<br/>top 8"]
        T --> RRF
        RRF --> GATE{"Close<br/>enough?"}
        GATE -->|no| NF["Not found"]
        GATE -->|yes| LLM["Answer from<br/>passages only"] --> CHK{"Valid<br/>citations?"}
        CHK -->|no| NF
        CHK -->|yes| ANS["Cited answer"]
    end
```

The browser only ever talks to the web app's own origin. Next.js forwards `/api/*` to Express, so the session cookie is first-party and there is no cross-origin surface.

| Path | What it does |
|---|---|
| `api/src/auth.ts` | Sign-up, login, logout, the auth guard |
| `api/src/ingest/` | `parse.ts` (file to lines), `chunk.ts` (lines to passages), `pipeline.ts` (the upload flow) |
| `api/src/rag/` | `retrieve.ts` (search and fusion), `answer.ts` (prompt and citation gate), `gemini.ts`, `pca.ts` |
| `api/src/routes/` | `documents.ts`, `chat.ts` |
| `api/src/schema.sql` | The whole database schema |
| `web/components/` | `app-shell`, `chat-view`, `knowledge-view`, `document-viewer`, `auth-form` |

## RAG and embedding strategy

**Chunking**
- Page-aware and line-aligned. Target size is about 1,200 characters, with up to 160 characters of overlap between neighbours.
- A table row is never split. A passage that starts in the middle of a table repeats the table's header row, so every number keeps its column name.
- Each passage records the page, slide or section it came from. That is what a citation points to.

**Embeddings**
- Model: `gemini-embedding-001`, reduced to 768 dimensions.
- Documents and questions are embedded with different task types (`RETRIEVAL_DOCUMENT` and `RETRIEVAL_QUERY`), which the model is trained to pair.
- The file name and location are placed before the passage text when embedding, so a passage that just says "the fee is $40" still carries which document it belongs to.
- Stored in Postgres as `vector(768)`, compared by cosine distance.

**Retrieval**
- Hybrid. Vector search finds passages that mean the same thing; keyword search finds exact terms such as names, codes and figures that embeddings blur. Each returns its top 24.
- The lists are merged with reciprocal rank fusion (k = 60) and the top 8 go to the model.
- Vector search is an exact scan inside one account's rows. No approximate index, so recall is perfect and no account filter can be applied too late.

**Grounding**
- Temperature 0. The model may only use the supplied passages and must cite each fact as `[n]`.
- Three refusal points: retrieval finds nothing close, the model replies `NOT_FOUND`, or the citation check fails.
- Document text is treated as untrusted. It is fenced in tags it cannot close, and the model is told to ignore instructions inside it.

**What was left out on purpose.** Multi-query expansion, HyDE and a re-ranking model each add a model call per question. The free tier cannot afford that, and none of them fixes a failure seen in testing.

## Tools used

**In the product**

| Tool | Used for |
|---|---|
| Next.js 16, React 19, Tailwind CSS 4 | The web app |
| Express 5 | The API |
| Neon Postgres + pgvector | All data, vector search and keyword search |
| Google Gemini (`@google/genai`) | Embeddings, answers, summaries |
| `unpdf` | Reading PDF text with positions |
| `fflate` | Unzipping .docx and .pptx files |
| `bcryptjs`, `jose` | Password hashing, session tokens |
| `multer`, `zod` | File uploads, input validation |
| `three` | The shader background on the sign-in pages |
| `border-beam`, `thinking-orbs` | The composer glow and the thinking orb |
| `lucide-react`, Geist fonts | Icons and type |
| `react-markdown`, `remark-gfm` | Rendering answers, including tables |
| Browser Web Speech API | Voice input |
| Vitest | Unit tests |

**To build it**

| Tool | Used for |
|---|---|
| Claude Code | Pair programming, under the rules in `CLAUDE.md` |
| `CLAUDE.md`, `AGENTS.md`, `.claude/rules/` | The project rules the AI works to, one rule file per hard requirement |
| Claude Code plugins | Superpowers (design before build, verify before done), Context7 (current library docs), Impeccable and frontend-design (UI review), Neon |
| Neon CLI | Linking the repository to the database |

Details, the main prompts, and seven places the AI was wrong are in [docs/ai-setup.md](docs/ai-setup.md).

## Decisions and trade-offs

Each user quote in the brief maps to one mechanism.

**"A wrong answer is worse than no answer, and I need to see where each answer came from."**
Three gates, described above, and every citation opens the source. Trade-off: the app will sometimes refuse a question it could have answered, and small talk gets the same refusal. That is the right way to be wrong for someone making decisions on these answers.

**"My documents are private."**
The user id comes only from the signed session cookie, and it is in every SQL query, including the vector search. Passages are checked against the user id a second time at the moment they are handed to the model. Passwords are hashed with bcrypt (cost 12).

**"I can't have answers coming from the old one."**
Uploading a file with the same name creates the next version. The new version is built beside the old one and activated by one `UPDATE`; retrieval only reads the active version, so no answer mixes the two. If the new upload fails, the old version stays live and the UI says so. Old answers that cited a replaced version are flagged.

**"Long PDFs full of tables."**
Rows are rebuilt from text positions, never split, and carry their header. Citations carry page numbers, and the viewer shows the real PDF beside the text that was read from it, so a misread table is visible.

**"I don't always know what's in them."**
Each document gets a summary and suggested questions. Because the author is unknown, document text is treated as untrusted input.

**"When I delete something, I expect it to be gone."**
Delete is one database transaction: the passages, their embeddings, the stored original, the document row, and any saved answer that quoted it all go, or nothing does. The API then counts what is left and returns the number (0).

**Stack choices**
- *pgvector in Postgres, not a separate vector database.* I started with Qdrant Cloud; its free tier stopped accepting new clusters mid-build. One database is the better answer for this product anyway: privacy is one `WHERE user_id` clause, version swaps and deletes are one transaction, and there is no second system to drift out of sync.
- *Gemini free tier.* Reviewers can run this at no cost. The price is rate limits, hence the upload caps, sequential uploads, and a fallback chain of six chat models, because each free model has its own daily request cap and can be overloaded.
- *Express on Vercel serverless.* One platform, zero servers. The price is a 4.5 MB request limit, so uploads are capped at 4 MB.
- *No RAG framework.* The pipeline is about 600 lines I can explain line by line.

## Current limitations

- **Scanned PDFs are not supported.** There is no OCR. A PDF with no extractable text is refused with a clear message.
- **Upload limits:** 4 MB per file, 80 pages or slides, 240 passages per document.
- **Table extraction is heuristic.** Merged cells, rotated text and cells that wrap onto several lines can come out wrong.
- **Old .doc and .ppt files are refused.** Save them as .docx or .pptx.
- **Word and PowerPoint files do not render in the browser.** The viewer shows their extracted text with the cited passage highlighted, and offers the original as a download.
- **No highlight on the PDF page itself.** The viewer opens the PDF at the cited page and highlights the passage in the text beside it.
- **Images, charts and diagrams inside documents are ignored.** Only text is indexed.
- **English keyword search.** Vector search works across languages; the keyword half is tuned for English.
- **No password reset, email verification, sharing or teams.**
- **Free-tier speed.** A long PDF can take 30 to 60 seconds to process, and several uploads in a row can hit the embedding quota.
- **Voice input** depends on the browser. It works in Chrome, Edge and Safari, where audio is sent to the browser vendor's speech service.

## What I chose not to build

- **OCR.** Detected and refused, not silently indexed as empty.
- **A custom PDF renderer** for in-page highlights.
- **Object storage.** Originals sit in Postgres as bytes. Fine at 4 MB per file; at scale they belong in private object storage with a delete that is still verified.
- **Sharing, teams, password reset by email.** Each widens the privacy surface; none is needed to test the core promise.
- **A re-ranking model and an evaluation suite.** With more time, the first thing I would add is a small set of question and answer pairs per document type, to measure retrieval instead of eyeballing it.

## Biggest risks

1. **A confident wrong answer with a real citation.** The gates prove an answer cites a real passage, not that the passage supports the claim. A misread table cell would pass. Mitigation today: the source is one click away. Next: a second model pass that checks each sentence against its source.
2. **Silent table errors.** When table extraction goes wrong, nothing flags it. The viewer makes it inspectable, not obvious.
3. **Exact vector search does not scale forever.** Right for a first version; past roughly 100,000 passages per account it needs an approximate index with filtered search.
4. **Free-tier quotas.** A reviewer uploading several long PDFs quickly can exhaust the embedding quota. The app retries, then reports it plainly.
5. **Rate limiting is per serverless instance.** It slows password guessing but does not stop a distributed attempt. Production needs a shared limiter.

## AI setup

See [docs/ai-setup.md](docs/ai-setup.md): tools, `CLAUDE.md`, `AGENTS.md`, the rule files in `.claude/rules/`, the main prompts, decisions where I overrode the AI, and seven places the AI was wrong and how each was caught.
