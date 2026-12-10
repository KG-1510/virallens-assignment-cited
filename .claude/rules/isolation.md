# Isolation: "Nobody else should ever see them"

- The user id comes only from the signed session cookie (`requireAuth`). Never from a body, query string or header.
- Every SQL statement that touches documents, chunks, conversations or messages includes `user_id = $n`.
- Qdrant filters are built only by `tenantFilter` in `api/src/rag/vectors.ts`, where `user_id` is a required argument.
- Postgres is the source of truth. Whatever Qdrant returns is passed through `hydrate`, which drops any chunk that is not this user's or not the active version. Qdrant stores vectors and ids, never text.
- The original uploaded file is not stored anywhere.
