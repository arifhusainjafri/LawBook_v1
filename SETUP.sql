-- ============================================================================
-- LawBook AI — Fresh Supabase PostgreSQL + pgvector Setup Script
-- Run this entire file in the Supabase SQL Editor on a fresh project.
-- ============================================================================

-- 1. Extensions
create extension if not exists "pgcrypto";
create extension if not exists "vector";
create extension if not exists "pg_trgm";

-- 2. Enum Types
do $$ begin
  create type public.case_role as enum ('owner', 'editor', 'viewer');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.doc_category as enum (
    'agreement', 'legislation', 'judgment', 'case_record',
    'web_snapshot', 'media', 'spreadsheet', 'note', 'other'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.doc_status as enum (
    'queued', 'processing', 'ready', 'error', 'deleted'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.job_status as enum (
    'queued', 'running', 'retrying', 'completed', 'failed', 'cancelled'
  );
exception when duplicate_object then null; end $$;

-- 3. Profiles (linked to Supabase Auth users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  role_label text not null default 'lawyer', -- 'lawyer' | 'student' | 'researcher'
  preferred_language text not null default 'English', -- 'English' | 'Hindi' | 'Hinglish'
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. User Settings (non-secret preferences only; API keys stay server-side)
create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  selected_model text not null default 'gemini-helium',
  retrieval_mode text not null default 'hybrid', -- 'hybrid' | 'semantic' | 'local'
  response_language text not null default 'English',
  strict_citations boolean not null default true,
  updated_at timestamptz not null default now()
);

-- 5. Cases / Matters
create table if not exists public.cases (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  matter_code text,
  jurisdiction text not null default 'India — Central',
  court_or_forum text default '',
  description text default '',
  filing_date date,
  is_sample boolean not null default false,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 6. Case Membership (enforces strict case isolation)
create table if not exists public.case_members (
  case_id uuid not null references public.cases(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.case_role not null default 'viewer',
  added_at timestamptz not null default now(),
  primary key (case_id, user_id)
);

-- 7. Collections & Tags
create table if not exists public.collections (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases(id) on delete cascade,
  name text not null,
  description text default '',
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (case_id, name)
);

-- 8. Documents (Knowledge Base metadata; binary files live in private Storage)
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases(id) on delete cascade,
  collection_id uuid references public.collections(id) on delete set null,
  uploaded_by uuid not null references auth.users(id) on delete cascade,
  title text not null,
  file_name text not null,
  storage_path text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes >= 0),
  content_sha256 text not null,
  category public.doc_category not null default 'other',
  status public.doc_status not null default 'queued',
  tags text[] not null default '{}',
  jurisdiction text not null default 'India — Central',
  document_date date,
  effective_date date,
  source_url text,
  version integer not null default 1,
  page_count integer not null default 0,
  is_scanned boolean not null default false,
  needs_review boolean not null default false,
  is_approved boolean not null default true,
  is_sample boolean not null default false,
  error_message text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_documents_case_status on public.documents(case_id, status) where deleted_at is null;
create index if not exists idx_documents_sha256 on public.documents(case_id, content_sha256) where deleted_at is null;
create index if not exists idx_documents_tags on public.documents using gin(tags);

-- 9. Document Version History
create table if not exists public.document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  case_id uuid not null references public.cases(id) on delete cascade,
  version integer not null,
  storage_path text not null,
  content_sha256 text not null,
  summary_note text default '',
  raw_text_snapshot text,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (document_id, version)
);

-- 10. Document Pages (separates raw OCR from cleaned text + coordinates + flags)
create table if not exists public.document_pages (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  case_id uuid not null references public.cases(id) on delete cascade,
  version integer not null default 1,
  page_number integer not null check (page_number >= 1),
  raw_ocr_text text not null default '',
  cleaned_text text not null default '',
  ocr_engine text not null default 'native', -- 'native' | 'gemini_vision' | 'manual_correction' | 'transcript'
  quality_score numeric(4,3) not null default 1.000,
  uncertainty_flags jsonb not null default '[]'::jsonb,
  coordinates jsonb not null default '[]'::jsonb,
  media_start_sec numeric,
  media_end_sec numeric,
  is_corrected boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (document_id, version, page_number)
);

-- 11. Indexed Evidence Chunks (pgvector + full-text search)
create table if not exists public.document_chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  case_id uuid not null references public.cases(id) on delete cascade,
  version integer not null default 1,
  chunk_index integer not null,
  clause_label text default '',
  has_proviso boolean not null default false,
  has_negation boolean not null default false,
  content text not null,
  raw_content text not null default '',
  page_number integer not null default 1,
  start_offset integer not null default 0,
  end_offset integer not null default 0,
  bbox jsonb,
  timestamp_start_sec numeric,
  timestamp_end_sec numeric,
  jurisdiction text not null default 'India — Central',
  document_date date,
  uncertainty_flags jsonb not null default '[]'::jsonb,
  embedding vector(768),
  tsv tsvector generated always as (to_tsvector('english', coalesce(clause_label, '') || ' ' || content)) stored,
  created_at timestamptz not null default now()
);

create index if not exists idx_chunks_case_doc on public.document_chunks(case_id, document_id, version);
create index if not exists idx_chunks_tsv on public.document_chunks using gin(tsv);
create index if not exists idx_chunks_embedding_hnsw
  on public.document_chunks using hnsw (embedding vector_cosine_ops)
  with (m = 16, ef_construction = 64);

-- 12. Persistent Resumable Ingestion Jobs
create table if not exists public.ingestion_jobs (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases(id) on delete cascade,
  document_id uuid not null references public.documents(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  job_type text not null default 'index_document', -- 'index_document' | 'reprocess' | 'web_refresh' | 'transcribe'
  status public.job_status not null default 'queued',
  progress integer not null default 0 check (progress between 0 and 100),
  current_step text not null default 'Queued',
  batch_cursor integer not null default 0,
  total_batches integer not null default 1,
  attempts integer not null default 0,
  max_attempts integer not null default 3,
  last_error text,
  next_run_at timestamptz not null default now(),
  locked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_jobs_queue on public.ingestion_jobs(status, next_run_at);

-- 13. Authorised Website & Sitemap Sources
create table if not exists public.web_sources (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases(id) on delete cascade,
  document_id uuid references public.documents(id) on delete set null,
  created_by uuid not null references auth.users(id) on delete cascade,
  url text not null,
  source_kind text not null default 'page', -- 'page' | 'sitemap'
  title text default '',
  refresh_interval_hours integer not null default 168,
  last_fetched_at timestamptz,
  next_refresh_at timestamptz,
  snapshot_sha256 text,
  previous_sha256 text,
  last_diff_summary text default '',
  is_approved boolean not null default false,
  status text not null default 'pending',
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 14. Conversations, Messages & Saved Answers
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New Research',
  selected_source_ids uuid[] not null default '{}',
  research_mode text not null default 'chat',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  case_id uuid not null references public.cases(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null,
  language text not null default 'English',
  model_used text,
  retrieval_engine text, -- 'gemini_hybrid' | 'local_search'
  claims jsonb not null default '[]'::jsonb,
  citations jsonb not null default '[]'::jsonb,
  gaps jsonb not null default '[]'::jsonb,
  is_saved boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.saved_answers (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  message_id uuid references public.messages(id) on delete set null,
  title text not null,
  content text not null,
  citations jsonb not null default '[]'::jsonb,
  tags text[] not null default '{}',
  created_at timestamptz not null default now()
);

-- 15. Custom Research Templates
create table if not exists public.research_templates (
  id uuid primary key default gen_random_uuid(),
  case_id uuid references public.cases(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  category text not null default 'custom',
  prompt_body text not null,
  created_at timestamptz not null default now()
);

-- 16. Metadata-only Audit Logs (NEVER store secrets or document contents)
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  case_id uuid references public.cases(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null,
  action text not null,
  target_type text not null,
  target_id text,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 17. Helper Security Functions
create or replace function public.is_case_member(p_case_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.case_members cm
    where cm.case_id = p_case_id and cm.user_id = auth.uid()
  );
$$;

create or replace function public.can_edit_case(p_case_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.case_members cm
    where cm.case_id = p_case_id
      and cm.user_id = auth.uid()
      and cm.role in ('owner', 'editor')
  );
$$;

-- Automatically add case owner to case_members
create or replace function public.handle_new_case()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.case_members (case_id, user_id, role)
  values (new.id, new.owner_id, 'owner')
  on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists trg_new_case_member on public.cases;
create trigger trg_new_case_member
  after insert on public.cases
  for each row execute function public.handle_new_case();

-- Automatically create profile & default settings on signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, coalesce(new.email, ''), coalesce(new.raw_user_meta_data->>'full_name', ''))
  on conflict (id) do nothing;

  insert into public.user_settings (user_id)
  values (new.id)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 18. Row-Level Security (RLS)
alter table public.profiles enable row level security;
alter table public.user_settings enable row level security;
alter table public.cases enable row level security;
alter table public.case_members enable row level security;
alter table public.collections enable row level security;
alter table public.documents enable row level security;
alter table public.document_versions enable row level security;
alter table public.document_pages enable row level security;
alter table public.document_chunks enable row level security;
alter table public.ingestion_jobs enable row level security;
alter table public.web_sources enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.saved_answers enable row level security;
alter table public.research_templates enable row level security;
alter table public.audit_logs enable row level security;

-- Profiles & Settings: strictly self-owned
create policy "profiles_self_select" on public.profiles for select using (id = auth.uid());
create policy "profiles_self_update" on public.profiles for update using (id = auth.uid());
create policy "settings_self_all" on public.user_settings for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Cases & Members
create policy "cases_member_select" on public.cases for select using (public.is_case_member(id));
create policy "cases_owner_insert" on public.cases for insert with check (owner_id = auth.uid());
create policy "cases_editor_update" on public.cases for update using (public.can_edit_case(id));
create policy "cases_owner_delete" on public.cases for delete using (owner_id = auth.uid());

create policy "case_members_select" on public.case_members for select using (public.is_case_member(case_id));
create policy "case_members_manage" on public.case_members for all using (
  exists (select 1 from public.cases c where c.id = case_id and c.owner_id = auth.uid())
) with check (
  exists (select 1 from public.cases c where c.id = case_id and c.owner_id = auth.uid())
);

-- Collections, Documents, Versions, Pages, Chunks, Jobs, Web Sources
create policy "collections_select" on public.collections for select using (public.is_case_member(case_id));
create policy "collections_write" on public.collections for all using (public.can_edit_case(case_id)) with check (public.can_edit_case(case_id));

create policy "documents_select" on public.documents for select using (public.is_case_member(case_id) and deleted_at is null);
create policy "documents_insert" on public.documents for insert with check (public.can_edit_case(case_id) and uploaded_by = auth.uid());
create policy "documents_update" on public.documents for update using (public.can_edit_case(case_id));
create policy "documents_delete" on public.documents for delete using (public.can_edit_case(case_id));

create policy "doc_versions_select" on public.document_versions for select using (public.is_case_member(case_id));
create policy "doc_versions_write" on public.document_versions for all using (public.can_edit_case(case_id)) with check (public.can_edit_case(case_id));

create policy "doc_pages_select" on public.document_pages for select using (public.is_case_member(case_id));
create policy "doc_pages_write" on public.document_pages for all using (public.can_edit_case(case_id)) with check (public.can_edit_case(case_id));

create policy "doc_chunks_select" on public.document_chunks for select using (public.is_case_member(case_id));
create policy "doc_chunks_write" on public.document_chunks for all using (public.can_edit_case(case_id)) with check (public.can_edit_case(case_id));

create policy "jobs_select" on public.ingestion_jobs for select using (public.is_case_member(case_id));
create policy "jobs_write" on public.ingestion_jobs for all using (public.can_edit_case(case_id)) with check (public.can_edit_case(case_id));

create policy "web_sources_select" on public.web_sources for select using (public.is_case_member(case_id));
create policy "web_sources_write" on public.web_sources for all using (public.can_edit_case(case_id)) with check (public.can_edit_case(case_id));

-- Conversations, Messages, Saved Answers, Templates
create policy "conversations_self_select" on public.conversations for select using (user_id = auth.uid() and public.is_case_member(case_id));
create policy "conversations_self_write" on public.conversations for all using (user_id = auth.uid() and public.is_case_member(case_id)) with check (user_id = auth.uid() and public.is_case_member(case_id));

create policy "messages_self_select" on public.messages for select using (user_id = auth.uid() and public.is_case_member(case_id));
create policy "messages_self_write" on public.messages for all using (user_id = auth.uid() and public.is_case_member(case_id)) with check (user_id = auth.uid() and public.is_case_member(case_id));

create policy "saved_answers_self_all" on public.saved_answers for all using (user_id = auth.uid() and public.is_case_member(case_id)) with check (user_id = auth.uid() and public.is_case_member(case_id));

create policy "templates_self_all" on public.research_templates for all using (user_id = auth.uid() and (case_id is null or public.is_case_member(case_id))) with check (user_id = auth.uid() and (case_id is null or public.is_case_member(case_id)));

create policy "audit_logs_self_select" on public.audit_logs for select using (user_id = auth.uid());

-- 19. Hybrid Search RPC (filters permissions, matter, selected sources, jurisdiction & dates BEFORE retrieval)
create or replace function public.match_legal_chunks(
  p_case_id uuid,
  p_query_text text,
  p_query_embedding vector(768),
  p_selected_doc_ids uuid[] default null,
  p_jurisdiction text default null,
  p_date_from date default null,
  p_date_to date default null,
  p_match_count integer default 12
)
returns table (
  id uuid,
  document_id uuid,
  document_title text,
  doc_category public.doc_category,
  version integer,
  clause_label text,
  has_proviso boolean,
  content text,
  page_number integer,
  start_offset integer,
  end_offset integer,
  bbox jsonb,
  timestamp_start_sec numeric,
  timestamp_end_sec numeric,
  uncertainty_flags jsonb,
  semantic_score double precision,
  keyword_score double precision,
  combined_score double precision
)
language sql
stable
security invoker
as $$
  with filtered as (
    select
      c.*,
      d.title as document_title,
      d.category as doc_category
    from public.document_chunks c
    join public.documents d on d.id = c.document_id
    where c.case_id = p_case_id
      and public.is_case_member(p_case_id)
      and d.deleted_at is null
      and d.status = 'ready'
      and d.is_approved = true
      and c.version = d.version
      and (p_selected_doc_ids is null or array_length(p_selected_doc_ids, 1) is null or c.document_id = any(p_selected_doc_ids))
      and (p_jurisdiction is null or p_jurisdiction = '' or c.jurisdiction ilike p_jurisdiction)
      and (p_date_from is null or c.document_date is null or c.document_date >= p_date_from)
      and (p_date_to is null or c.document_date is null or c.document_date <= p_date_to)
  ),
  scored as (
    select
      f.id,
      f.document_id,
      f.document_title,
      f.doc_category,
      f.version,
      f.clause_label,
      f.has_proviso,
      f.content,
      f.page_number,
      f.start_offset,
      f.end_offset,
      f.bbox,
      f.timestamp_start_sec,
      f.timestamp_end_sec,
      f.uncertainty_flags,
      case
        when p_query_embedding is not null and f.embedding is not null
          then 1.0 - (f.embedding <=> p_query_embedding)
        else 0.0
      end as semantic_score,
      coalesce(ts_rank_cd(f.tsv, websearch_to_tsquery('english', nullif(trim(p_query_text), ''))), 0.0) as keyword_score
    from filtered f
  )
  select
    s.id,
    s.document_id,
    s.document_title,
    s.doc_category,
    s.version,
    s.clause_label,
    s.has_proviso,
    s.content,
    s.page_number,
    s.start_offset,
    s.end_offset,
    s.bbox,
    s.timestamp_start_sec,
    s.timestamp_end_sec,
    s.uncertainty_flags,
    s.semantic_score,
    s.keyword_score,
    (s.semantic_score * 0.65) + (least(s.keyword_score, 1.0) * 0.35) as combined_score
  from scored s
  order by combined_score desc
  limit least(greatest(p_match_count, 1), 30);
$$;

-- 20. Private Storage Bucket & Isolation Policies
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'lawbook-private',
  'lawbook-private',
  false,
  52428800, -- 50 MB max
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv',
    'text/plain',
    'text/markdown',
    'image/png',
    'image/jpeg',
    'image/webp',
    'audio/mpeg',
    'audio/wav',
    'audio/mp4',
    'video/mp4',
    'video/webm'
  ]
)
on conflict (id) do nothing;

-- Object path convention: {case_id}/{document_id}/{filename}
create policy "storage_case_read" on storage.objects
  for select using (
    bucket_id = 'lawbook-private'
    and public.is_case_member(split_part(name, '/', 1)::uuid)
  );

create policy "storage_case_insert" on storage.objects
  for insert with check (
    bucket_id = 'lawbook-private'
    and public.can_edit_case(split_part(name, '/', 1)::uuid)
  );

create policy "storage_case_delete" on storage.objects
  for delete using (
    bucket_id = 'lawbook-private'
    and public.can_edit_case(split_part(name, '/', 1)::uuid)
  );
