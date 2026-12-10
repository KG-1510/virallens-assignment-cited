-- Idempotent schema. Everything lives in one Postgres database: accounts, documents, passage
-- text and passage embeddings (pgvector).
create extension if not exists vector;
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  filename text not null,
  kind text not null,
  size_bytes integer not null,
  content_hash text not null,
  -- The active version. Chunks whose version differs are never retrieved.
  version integer not null default 0,
  status text not null default 'processing',
  error text,
  page_count integer not null default 0,
  chunk_count integer not null default 0,
  summary text,
  suggested_questions jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, filename)
);

create table if not exists chunks (
  id uuid primary key,
  document_id uuid not null references documents(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  version integer not null,
  idx integer not null,
  page_start integer not null,
  page_end integer not null,
  content text not null,
  -- Must match EMBED_DIM. Searched with an exact scan inside one user's rows (see retrieve.ts).
  embedding vector(768) not null,
  tsv tsvector generated always as (to_tsvector('english', content)) stored
);
create index if not exists chunks_user_idx on chunks (user_id);
create index if not exists chunks_doc_idx on chunks (document_id, version);
create index if not exists chunks_tsv_idx on chunks using gin (tsv);

create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  title text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists conversations_user_idx on conversations (user_id, updated_at desc);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null,
  content text not null,
  status text not null default 'answered',
  citations jsonb not null default '[]',
  created_at timestamptz not null default now()
);
create index if not exists messages_conv_idx on messages (conversation_id, created_at);
create index if not exists messages_citations_idx on messages using gin (citations jsonb_path_ops);

-- The original file, kept so a citation can open the real document. One row per document:
-- replaced when a new version is activated, removed with the document.
create table if not exists document_files (
  document_id uuid primary key references documents(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  bytes bytea not null
);

-- The retrieval steps shown as the "thought chain" under an answer.
alter table messages add column if not exists steps jsonb not null default '[]';
