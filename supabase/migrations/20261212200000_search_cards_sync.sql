-- Ask Ghosty search, business-card captures and live sync.
--
-- 1. contact_search: one searchable document per contact, with an embedding
--    (meaning) and a full-text vector (keywords), protected by RLS.
-- 2. search_contacts(): hybrid search that merges both rankings with
--    reciprocal rank fusion (RRF), always limited to the caller's own rows.
-- 3. captures.source gains 'card' for scanned business cards.
-- 4. The user's tables are added to the Realtime publication, so a change made
--    on one device reaches the user's other devices.

create extension if not exists vector with schema extensions;

-- ---------------------------------------------------------------------------
-- contact_search
-- ---------------------------------------------------------------------------

create table public.contact_search (
  contact_id uuid primary key references public.contacts (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  content text not null,
  -- Fingerprint of `content`; the embedding is recomputed only when it changes.
  content_hash text not null,
  -- openai te3s through ASU CreateAI
  embedding extensions.vector(1536) not null,
  fts tsvector generated always as (to_tsvector('english', content)) stored,
  updated_at timestamptz not null default now()
);

create index contact_search_user_idx on public.contact_search (user_id);
create index contact_search_fts_idx on public.contact_search using gin (fts);
create index contact_search_embedding_idx on public.contact_search
  using hnsw (embedding extensions.vector_cosine_ops);

create trigger contact_search_set_updated_at
  before update on public.contact_search
  for each row execute function public.set_updated_at();

alter table public.contact_search enable row level security;

create policy "contact_search: read own" on public.contact_search
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "contact_search: insert own" on public.contact_search
  for insert to authenticated with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.contacts c where c.id = contact_id and c.user_id = (select auth.uid())
    )
  );
create policy "contact_search: update own" on public.contact_search
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.contacts c where c.id = contact_id and c.user_id = (select auth.uid())
    )
  );
create policy "contact_search: delete own" on public.contact_search
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- search_contacts: hybrid keyword + semantic search with RRF
-- ---------------------------------------------------------------------------
--
-- Keyword leg: the question's words are OR-ed (a natural question rarely has
-- every word in one document), ranked by ts_rank_cd.
-- Semantic leg: cosine distance between embeddings (HNSW index).
-- Each contact scores sum(weight / (rrf_k + rank)) over the legs it appears in.
-- Setting a weight to 0 turns that leg off (the eval suite uses this to
-- compare keyword-only, semantic-only and hybrid).
--
-- SECURITY INVOKER: it runs with the caller's rights, so RLS applies, and the
-- explicit user_id filter keeps it to the caller's rows as well.

create or replace function public.search_contacts(
  query_text text,
  query_embedding extensions.vector(1536),
  match_count integer default 8,
  full_text_weight double precision default 1,
  semantic_weight double precision default 1,
  rrf_k integer default 60
)
returns table (contact_id uuid, keyword_rank integer, semantic_rank integer, score double precision)
language sql
stable
security invoker
set search_path = ''
as $$
  with q as (
    select nullif(replace(plainto_tsquery('english', query_text)::text, '&', '|'), '')::tsquery as tsq
  ),
  full_text as (
    select cs.contact_id,
           row_number() over (order by ts_rank_cd(cs.fts, q.tsq) desc, cs.contact_id) as rank_ix
    from public.contact_search cs, q
    where full_text_weight > 0
      and q.tsq is not null
      and cs.user_id = (select auth.uid())
      and cs.fts @@ q.tsq
    order by rank_ix
    limit least(match_count, 30) * 2
  ),
  semantic as (
    select cs.contact_id,
           row_number() over (order by cs.embedding operator(extensions.<=>) query_embedding, cs.contact_id) as rank_ix
    from public.contact_search cs
    where semantic_weight > 0
      and cs.user_id = (select auth.uid())
    order by rank_ix
    limit least(match_count, 30) * 2
  )
  select coalesce(f.contact_id, s.contact_id) as contact_id,
         f.rank_ix::integer as keyword_rank,
         s.rank_ix::integer as semantic_rank,
         coalesce(full_text_weight / (rrf_k + f.rank_ix), 0)
           + coalesce(semantic_weight / (rrf_k + s.rank_ix), 0) as score
  from full_text f
  full outer join semantic s on f.contact_id = s.contact_id
  order by score desc, contact_id
  limit least(match_count, 30);
$$;

revoke execute on function public.search_contacts from public, anon;
grant execute on function public.search_contacts to authenticated;

-- ---------------------------------------------------------------------------
-- Business-card captures
-- ---------------------------------------------------------------------------

alter table public.captures drop constraint captures_source_check;
alter table public.captures add constraint captures_source_check
  check (source in ('voice', 'text', 'qr', 'card'));

-- ---------------------------------------------------------------------------
-- Live sync (Supabase Realtime)
-- ---------------------------------------------------------------------------
-- Realtime checks each change against the subscriber's RLS policies before
-- sending it, so a user only receives changes to their own rows.

alter publication supabase_realtime
  add table public.profiles, public.events, public.contacts, public.follow_ups, public.captures;
