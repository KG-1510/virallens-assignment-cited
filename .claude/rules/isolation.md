# Isolation: "Nobody else should ever see them"

- The user id comes only from the signed session cookie (`requireAuth`). Never from a body, query string or header.
- Every SQL statement that touches documents, chunks, conversations or messages includes `user_id = $n`. That includes the vector search and the keyword search in `api/src/rag/retrieve.ts`.
- Vector search is an exact scan inside one user's rows. Do not add an approximate index (HNSW, IVFFlat) without also handling filtered search: an index that filters after searching can return fewer rows than asked, silently.
- `hydrate` re-checks user and active version at the point text is handed to the model. Keep it even though the searches already filter: it is the second lock.
- The original file is stored in Postgres (`document_files`), never in a public bucket. It is served only by `GET /api/documents/:id/file`, which checks the session user, and non-PDF files are sent with a sandboxing CSP so an upload can never run as a page on our origin.
