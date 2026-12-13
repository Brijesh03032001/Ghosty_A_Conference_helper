-- Ghosty schema
--
-- Five data areas, each owned by exactly one signed-in user and protected by
-- Row-Level Security (RLS):
--   profiles    the user's own profile (one row per auth user, created on sign-up)
--   events      conferences the user attends, with the AI-built company plan
--   contacts    people the user met, with the transparent Connection Value Score
--   follow_ups  drafted follow-up messages and whether they were sent
--   captures    conversation captures (voice, text, QR) and their AI review
--
-- Row ids can be generated on the device, so a capture that is retried after a
-- dropped connection upserts the same row instead of creating a duplicate.
-- (gen_random_uuid() is built into Postgres 13+, so no extension is needed.)

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null default '',
  full_name text not null default '',
  title text not null default '',
  school text not null default '',
  linkedin text not null default '',
  bio text not null default '',
  career_goal text not null default '',
  graduation text not null default '',
  resume_summary text not null default '',
  account_role text not null default 'student'
    check (account_role in ('student', 'recruiter')),
  skills text[] not null default '{}',
  target_roles text[] not null default '{}',
  links jsonb not null default '[]'::jsonb,
  onboarded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Create an empty profile row whenever someone signs up.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email)
  values (new.id, coalesce(new.email, ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- events
-- ---------------------------------------------------------------------------

create table public.events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (length(title) between 1 and 200),
  location text not null default '',
  starts_on date,
  time_label text not null default '',
  homepage_url text not null default '',
  exhibitor_url text not null default '',
  notes text not null default '',
  companies jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index events_user_starts_on_idx on public.events (user_id, starts_on desc);

create trigger events_set_updated_at
  before update on public.events
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- contacts
-- ---------------------------------------------------------------------------

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  event_id uuid references public.events (id) on delete set null,
  name text not null check (length(name) between 1 and 200),
  company text not null default '',
  role text not null default '',
  email text not null default '',
  linkedin text not null default '',
  intent_tag text not null default 'peer'
    check (intent_tag in ('recruiting', 'mentor', 'collaborator', 'amplifier', 'peer')),
  seniority text not null default 'unknown'
    check (seniority in ('junior', 'mid', 'senior', 'director', 'vp', 'c-suite', 'unknown')),
  company_tier text not null default 'unknown'
    check (company_tier in ('big_tech', 'enterprise', 'growth', 'startup', 'nonprofit_or_academic', 'unknown')),
  context_snippet text not null default '',
  key_details text[] not null default '{}',
  uncertain_fields text[] not null default '{}',
  follow_up_date date,
  value_score numeric(3, 1) not null default 0 check (value_score between 0 and 10),
  value_breakdown jsonb not null default '[]'::jsonb,
  estimated_career_value integer not null default 0 check (estimated_career_value >= 0),
  salary_band jsonb,
  followed_up_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index contacts_user_created_idx on public.contacts (user_id, created_at desc);
create index contacts_event_idx on public.contacts (event_id);

create trigger contacts_set_updated_at
  before update on public.contacts
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- follow_ups (one row of drafts per contact)
-- ---------------------------------------------------------------------------

create table public.follow_ups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  contact_id uuid not null unique references public.contacts (id) on delete cascade,
  linkedin_draft text not null default '',
  email_draft text not null default '',
  cover_letter_draft text not null default '',
  status text not null default 'draft' check (status in ('draft', 'sent', 'skipped')),
  sent_channel text check (sent_channel in ('linkedin', 'email', 'coverLetter')),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index follow_ups_user_idx on public.follow_ups (user_id);

create trigger follow_ups_set_updated_at
  before update on public.follow_ups
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- captures (conversation logs; the raw audio is never stored)
-- ---------------------------------------------------------------------------

create table public.captures (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  event_id uuid references public.events (id) on delete set null,
  contact_id uuid references public.contacts (id) on delete set null,
  company text not null default '',
  source text not null check (source in ('voice', 'text', 'qr')),
  transcript text not null default '',
  summary text not null default '',
  key_points text[] not null default '{}',
  action_items text[] not null default '{}',
  captured_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index captures_user_captured_idx on public.captures (user_id, captured_at desc);
create index captures_contact_idx on public.captures (contact_id);

-- ---------------------------------------------------------------------------
-- Row-Level Security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.events enable row level security;
alter table public.contacts enable row level security;
alter table public.follow_ups enable row level security;
alter table public.captures enable row level security;

-- profiles: a user can read and edit only their own row. Rows are created by
-- the sign-up trigger and removed with the auth user, so no insert/delete policy.
create policy "profiles: read own" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy "profiles: update own" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- events
create policy "events: read own" on public.events
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "events: insert own" on public.events
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "events: update own" on public.events
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "events: delete own" on public.events
  for delete to authenticated using ((select auth.uid()) = user_id);

-- contacts: may only point at the user's own event
create policy "contacts: read own" on public.contacts
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "contacts: insert own" on public.contacts
  for insert to authenticated with check (
    (select auth.uid()) = user_id
    and (event_id is null or exists (
      select 1 from public.events e where e.id = event_id and e.user_id = (select auth.uid())
    ))
  );
create policy "contacts: update own" on public.contacts
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and (event_id is null or exists (
      select 1 from public.events e where e.id = event_id and e.user_id = (select auth.uid())
    ))
  );
create policy "contacts: delete own" on public.contacts
  for delete to authenticated using ((select auth.uid()) = user_id);

-- follow_ups: must belong to one of the user's own contacts
create policy "follow_ups: read own" on public.follow_ups
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "follow_ups: insert own" on public.follow_ups
  for insert to authenticated with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.contacts c where c.id = contact_id and c.user_id = (select auth.uid())
    )
  );
create policy "follow_ups: update own" on public.follow_ups
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.contacts c where c.id = contact_id and c.user_id = (select auth.uid())
    )
  );
create policy "follow_ups: delete own" on public.follow_ups
  for delete to authenticated using ((select auth.uid()) = user_id);

-- captures: may only point at the user's own event and contact
create policy "captures: read own" on public.captures
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "captures: insert own" on public.captures
  for insert to authenticated with check (
    (select auth.uid()) = user_id
    and (event_id is null or exists (
      select 1 from public.events e where e.id = event_id and e.user_id = (select auth.uid())
    ))
    and (contact_id is null or exists (
      select 1 from public.contacts c where c.id = contact_id and c.user_id = (select auth.uid())
    ))
  );
create policy "captures: update own" on public.captures
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and (event_id is null or exists (
      select 1 from public.events e where e.id = event_id and e.user_id = (select auth.uid())
    ))
    and (contact_id is null or exists (
      select 1 from public.contacts c where c.id = contact_id and c.user_id = (select auth.uid())
    ))
  );
create policy "captures: delete own" on public.captures
  for delete to authenticated using ((select auth.uid()) = user_id);
