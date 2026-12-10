# Versions and deletes: "I can't have answers from the old one" / "I expect it to be gone"

- Same filename = next version. The new version is built beside the old one and activated by a single `UPDATE documents SET version`. Retrieval joins on `chunks.version = documents.version`, so an answer never mixes versions.
- A failed re-upload leaves the previous version active and says so.
- Delete is one Postgres transaction: redact answers that cited the document, then delete the document. Passages, embeddings and the stored original cascade. The route then counts remaining passages and returns the number.
- Keep everything derived from a document in Postgres, reachable by cascade from `documents`. Anything stored elsewhere (a cache, a bucket, an external index) breaks the single-transaction delete and needs its own verified cleanup.
