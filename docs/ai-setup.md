# AI setup

## Tools
- **Claude Code** (desktop app) did most of the typing. I set direction, made the product calls and reviewed the output.
- **CLAUDE.md** at the repo root holds the rules, and imports three files from `.claude/rules/`, one per hard requirement from the brief (grounding, isolation, versions and deletes). Splitting them means each rule file is short enough to be read every session, and each maps to a user quote.
- **AGENTS.md** is the flattened mirror for tools that do not expand `@imports` (Cursor, Codex). Same pattern I use in my team's main repo.
- **Plugins**: Superpowers (brainstorm before build, verify before claiming done), Context7 (current library docs instead of model memory), Impeccable and frontend-design (UI review), the Neon plugin (database), and a response-shaping plugin for short, action-first replies.
- **Graphify** is part of my usual setup for navigating large repos by knowledge graph. This repo is small enough to hold in context, so no graph was generated for it.
- **Org security baseline**: a managed CLAUDE.md that forbids reading secrets into context, requires approval for new dependencies and enforces a 7-day release cooldown. It shaped real choices here (see below).

## Main prompts
1. The brief PDF plus: build it like my earlier assistant project, Express + Next.js, Neon, email and password auth, free vector database, borrow the best ideas from a RAG-from-scratch tutorial, and ask questions first.
2. After a design proposal mapped each of the six user quotes to a mechanism, I approved it and added: single-screen chat with drag and drop, a sidebar with chat, knowledge base and history, a visual of the embeddings, Vercel's design language, light and dark.
3. Then: a specific Three.js shader for sign-in, password-only login, a thought chain, and browser voice input.

## Decisions I overrode or made
- The AI recommended pgvector inside Neon. I chose Qdrant, a dedicated vector database, and the AI built it that way. When I went to create the cluster, Qdrant had paused new free-tier clusters, so we moved to pgvector after all. The swap took one file because vector access sat behind a small module.
- The AI recommended Claude with native citations. I chose Gemini's free tier so reviewers can run it at no cost; citations are enforced in our own code instead.
- The AI recommended Railway for the API. I chose Vercel serverless, which led to the upload cap below.

## Where the AI was wrong, and how it was caught
1. **Upload limit.** The approved design said 10 MB per file. Vercel serverless functions reject request bodies over 4.5 MB, so a 10 MB upload would have worked locally and failed in production. Caught when wiring the upload route through the Vercel proxy and checking the platform limit before writing the cap. The limit is now 4 MB and configurable.
2. **A wrong test, right code.** The AI wrote a rank-fusion test asserting that for lists `[a, b, c]` and `[c, b, d]`, `b` ranks first. The test failed. Working the formula by hand showed the code was right: `c` scores 1/63 + 1/61, which beats `b` at 2/62. The AI's intuition ("the one both lists agree on wins") was wrong about its own example. The test was rewritten with an unambiguous case. Lesson: a failing test is a claim to check, not automatically a bug in the code.
3. **Test setup.** The AI set environment variables at the top of a test file, after its imports. ES imports are hoisted, so config validation ran first and every test failed to load. Caught by running the tests rather than trusting them; fixed with a Vitest config.

4. **A browser API changed under it.** The AI wrote `useEffect(() => el.scrollIntoView())`. In current Chromium `scrollIntoView` returns a Promise, React treats an effect's return value as a cleanup function, and the chat page crashed with "destroy is not a function". Typecheck and the production build both passed. It was only caught by opening the page in a browser.
5. **A model that exists but does not answer.** The AI took the chat model name from current docs. The model was real, but the free tier returned 503 "high demand" on every call, and because summaries are allowed to fail quietly, uploads looked fine while chat was broken. Caught by the first end-to-end question. Fixed with a fallback chain of models.

6. **Code that builds but does not start.** The AI wrote the API's imports without file extensions (`from "./auth"`). The local runner and the type check both accept that. Vercel runs the compiled files as native Node modules, which require `./auth.js`, so the deployed API built successfully and then crashed on its first request. Caught by calling `/api/health` on the live URL and reading the function log.

7. **A shell script that behaved differently than assumed.** The AI generated the README logo files with a loop that relied on word splitting, which zsh does not do by default. The files were written with the wrong names, so the logo at the top of the README was a broken image. The AI had reported the README as done without looking at it rendered. Caught by me, on GitHub.

The pattern in all seven: each mistake was caught by running the thing or checking a primary source. Nothing here was caught by re-reading the AI's own explanation.
