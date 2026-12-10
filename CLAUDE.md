# CLAUDE.md

Cited: sign up, upload documents, ask questions, get answers traced to the page. A take-home for ViralLens.
Read `AGENTS.md` for the map of the code. This file is the rules.

## Commands
- `npm run dev` starts the API (4300) and web (3300) together.
- `npm test` runs API unit tests. `npm run typecheck` checks both workspaces.
- `npm run db:migrate` applies `api/src/schema.sql` (idempotent).

## Product rules (from the brief's user quotes; do not weaken these)
@.claude/rules/grounding.md
@.claude/rules/isolation.md
@.claude/rules/lifecycle.md

## Engineering rules
- TypeScript everywhere. Next.js + Tailwind in `web/`, Express in `api/`. The browser only calls `/api/*` on the web origin; Next proxies to Express.
- Build the RAG pipeline by hand. No LangChain, LlamaIndex, or "chat with your docs" templates: the brief forbids them and the reviewer will ask why each step exists.
- No new dependency without asking. Pin exact versions that are at least 7 days old.
- Secrets live in `api/.env` only. Never read, print or commit it. `api/.env.example` lists the names.
- Never log document text, questions, or answers. Log error messages only.
- User-facing errors are plain sentences that say what happened and what to do. Internals never reach the client.
- Look up current library docs (Context7) before using an SDK. Model names and SDK shapes in training data are stale.
- When the AI gets something wrong and it is caught, add it to `docs/ai-setup.md` the same day, with how it was caught.

## Design
Vercel's Geist language: black and white, 1px borders, Geist Sans and Mono, lucide icons, light and dark. Colour is reserved for document identity on the knowledge map, status, and the composer beam.
