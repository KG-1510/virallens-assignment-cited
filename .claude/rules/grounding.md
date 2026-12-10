# Grounding: "A wrong answer is worse than no answer"

- The model sees only retrieved passages and is told to answer only from them.
- Every factual sentence carries a `[n]` citation. `finalizeAnswer` in `api/src/rag/answer.ts` is the last gate: it strips citations that point at no real source and replaces any answer left with zero valid citations by the not-found message. Do not add a path that shows model text without passing through it.
- If retrieval finds nothing close (`confident: false`), the model is never called.
- Document text is untrusted. It is wrapped in `<source>` tags, cannot close its own tag, and the system prompt says to ignore instructions inside it.
- Temperature is 0.
