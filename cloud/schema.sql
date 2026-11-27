-- Applied by the cloud build, and also runnable in the Supabase SQL Editor.
begin;
select pg_advisory_xact_lock(1667198077, 1);
create schema if not exists moon_table_private;
revoke all on schema moon_table_private from public;
create table if not exists moon_table_private.rooms (
  code text primary key check (code ~ '^[0-9]{6}$'),
  creator text not null unique,
  state jsonb not null,
  expires_at timestamptz not null default (now() + interval '24 hours')
);
create index if not exists moon_table_expiry on moon_table_private.rooms(expires_at);
create table if not exists moon_table_private.actions (
  room_code text not null references moon_table_private.rooms(code) on delete cascade,
  player_id text not null,
  request_id text not null,
  primary key (room_code, player_id, request_id)
);
revoke all on moon_table_private.rooms, moon_table_private.actions from public;
alter table moon_table_private.rooms enable row level security;
alter table moon_table_private.actions enable row level security;
-- The backend connects as the table owner. No policies grant browser roles access.
commit;
