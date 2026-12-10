# Versions and deletes: "I can't have answers from the old one" / "I expect it to be gone"

- Same filename = next version. The new version is built beside the old one and activated by a single `UPDATE documents SET version`. Retrieval joins on `chunks.version = documents.version`, so an answer never mixes versions.
- A failed re-upload leaves the previous version active and says so.
- Delete order: Qdrant vectors first, then one Postgres transaction that redacts answers which cited the document and deletes the document (chunks and the stored original cascade). Then count remaining vectors and return the number.
- If the vector delete fails, nothing is deleted and the user can retry. Never delete Postgres rows first: that would orphan vectors with no record of them.
