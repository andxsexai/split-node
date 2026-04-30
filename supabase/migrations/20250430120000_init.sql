-- Mirrors supabase/schema.sql for Supabase CLI (`supabase db push` after `supabase link`).
create extension if not exists pgcrypto;

create table if not exists public.travel_nodes (
  id uuid primary key default gen_random_uuid(),
  tg_id bigint not null unique,
  first_name text not null,
  username text,
  photo_url text,
  route_code text not null default '',
  destination text not null default '',
  status text not null default '',
  latitude double precision not null,
  longitude double precision not null,
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '2 hours',
  created_at timestamptz not null default now()
);

create index if not exists travel_nodes_route_idx
  on public.travel_nodes (route_code, last_seen_at desc);

create index if not exists travel_nodes_expiry_idx
  on public.travel_nodes (expires_at desc);

create table if not exists public.taxi_missions (
  id uuid primary key default gen_random_uuid(),
  creator_tg_id bigint not null,
  creator_name text not null,
  creator_username text,
  creator_photo_url text,
  title text not null,
  destination text not null,
  budget_per_seat integer not null default 0,
  seats_needed integer not null default 1,
  route_code text,
  latitude double precision not null,
  longitude double precision not null,
  expires_at timestamptz not null default now() + interval '2 hours',
  created_at timestamptz not null default now()
);

create index if not exists taxi_missions_expiry_idx
  on public.taxi_missions (expires_at desc);

create table if not exists public.room_messages (
  id uuid primary key default gen_random_uuid(),
  room_id text not null,
  author_tg_id bigint not null,
  author_name text not null,
  author_photo_url text,
  text text not null,
  created_at timestamptz not null default now()
);

create index if not exists room_messages_room_idx
  on public.room_messages (room_id, created_at asc);

create or replace view public.active_travel_nodes as
select *
from public.travel_nodes
where expires_at > now();

create or replace view public.active_taxi_missions as
select *
from public.taxi_missions
where expires_at > now();

alter table public.travel_nodes enable row level security;
alter table public.taxi_missions enable row level security;
alter table public.room_messages enable row level security;

drop policy if exists "travel_nodes_select_active" on public.travel_nodes;
create policy "travel_nodes_select_active"
on public.travel_nodes
for select
using (expires_at > now());

drop policy if exists "travel_nodes_insert_any" on public.travel_nodes;
create policy "travel_nodes_insert_any"
on public.travel_nodes
for insert
with check (true);

drop policy if exists "travel_nodes_update_any" on public.travel_nodes;
create policy "travel_nodes_update_any"
on public.travel_nodes
for update
using (true)
with check (true);

drop policy if exists "taxi_missions_select_active" on public.taxi_missions;
create policy "taxi_missions_select_active"
on public.taxi_missions
for select
using (expires_at > now());

drop policy if exists "taxi_missions_insert_any" on public.taxi_missions;
create policy "taxi_missions_insert_any"
on public.taxi_missions
for insert
with check (true);

drop policy if exists "room_messages_select_any" on public.room_messages;
create policy "room_messages_select_any"
on public.room_messages
for select
using (true);

drop policy if exists "room_messages_insert_any" on public.room_messages;
create policy "room_messages_insert_any"
on public.room_messages
for insert
with check (true);
