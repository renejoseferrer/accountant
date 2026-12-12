create table if not exists public.household_state (
  id text primary key check (id = 'household'),
  state jsonb not null,
  version bigint not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.household_restore_upload (
  upload_id text not null,
  session_hash text not null,
  part integer not null,
  data text not null,
  created_at timestamptz not null default now(),
  primary key (upload_id, part)
);
