-- Lou reads the database through a role of its own.
--
-- The server reaches the database as service_role, which skips row security, so
-- "which workspace" is a filter every query has to remember. That is fine for a
-- route a person wrote and a test covers. It is not fine for a helper that picks
-- its own lookups: one forgotten filter would hand one workspace's rows to
-- another.
--
-- lou_reader can only read, only the tables and columns listed here, and only
-- the rows of the one workspace named in the signed pass the server sets for
-- the transaction. A query that forgets the workspace still gets one workspace
-- back. A pass that names no workspace gets nothing. Postgres ends any query of
-- this role after two seconds, so a lookup can never hold the database.
--
-- The database checks the pass itself, with plain Postgres and pgcrypto: no
-- gateway stands between Lou and these rules, so they hold wherever this
-- database is hosted. Lou signs in as lou_reader over a connection of its own.
-- This file gives the role no login. Each environment turns that on with a
-- password of its own when the database is set up, never from the repository.

-- A policy takes its table for a moment. Fail fast rather than queue behind a
-- long reader and hold everybody else up: see 20260806090000.
set lock_timeout = '5s';

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'lou_reader') then
    create role lou_reader nologin noinherit nobypassrls;
  end if;
end $$;

-- Applied when the role signs in, which is why Lou signs in as this role and
-- does not switch to it from another.
alter role lou_reader set statement_timeout = '2s';

grant usage on schema public to lou_reader;

-- The keys a pass may be signed with. One row in normal running, two while a
-- key is being changed. Rows are put here when an environment is set up, never
-- by a migration. No role but the owner can enter this schema.
create schema lou_private;
revoke all on schema lou_private from public;

create table lou_private.pass_keys (
  id smallint generated always as identity primary key,
  key bytea not null check (octet_length(key) >= 32),
  added_at timestamptz not null default now()
);
alter table lou_private.pass_keys enable row level security;
revoke all on table lou_private.pass_keys from public;

-- What the pass of this transaction says, or null when there is no pass, it is
-- not signed with one of our keys, or its time is up.
--
-- The server sets the pass with set_config('lou.pass', ..., true). Anybody who
-- can run a query can set that too, which is why the value is only believed
-- when its signature checks out: a workspace cannot be named by hand.
--
-- A pass is 'v1.<claims>.<signature>', both parts base64url. The claims are
-- {"c": workspace, "h": [hidden phone numbers], "exp": seconds}. The signature
-- is HMAC-SHA256 over 'v1.<claims>'.
--
-- This runs with its owner's rights because it has to read the keys, and it is
-- the only such function lou_reader may run. It takes no argument and gives
-- back only what the caller sent.
create function public.lou_pass()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  raw text := current_setting('lou.pass', true);
  parts text[];
  signed bytea;
  given bytea;
  claims jsonb;
  ends numeric;
begin
  if raw is null or length(raw) > 60000
     or raw !~ '^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$' then
    return null;
  end if;
  parts := string_to_array(raw, '.');
  signed := convert_to(parts[1] || '.' || parts[2], 'utf8');
  given := decode(translate(parts[3], '-_', '+/') || '=', 'base64');
  -- Hashed on both sides so the comparison tells nothing about how close a
  -- guess came.
  if not exists (
    select 1
    from lou_private.pass_keys k
    where sha256(extensions.hmac(signed, k.key, 'sha256')) = sha256(given)
  ) then
    return null;
  end if;
  claims := convert_from(
    decode(
      translate(parts[2], '-_', '+/') || repeat('=', (4 - length(parts[2]) % 4) % 4),
      'base64'
    ),
    'utf8'
  )::jsonb;
  if jsonb_typeof(claims -> 'exp') is distinct from 'number' then
    return null;
  end if;
  ends := (claims ->> 'exp')::numeric;
  -- Over, or good for longer than any pass the server makes.
  if ends <= extract(epoch from now()) or ends > extract(epoch from now()) + 300 then
    return null;
  end if;
  return claims;
exception when others then
  return null;
end $$;

-- The workspace a pass names. Null without a good pass, so the policy below
-- compares against null and no row matches.
create function public.lou_company_id()
returns uuid
language sql
stable
set search_path = ''
as $$
  select nullif(public.lou_pass() ->> 'c', '')::uuid
$$;

-- Supabase hands new functions to its API roles by default. Take that back
-- wherever those roles exist.
do $$
declare
  r text;
begin
  revoke all on function public.lou_pass() from public;
  revoke all on function public.lou_company_id() from public;
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on function public.lou_pass() from %I', r);
      execute format('revoke all on function public.lou_company_id() from %I', r);
    end if;
  end loop;
end $$;
grant execute on function public.lou_pass() to lou_reader;
grant execute on function public.lou_company_id() to lou_reader;

do $$
declare
  t text;
  cols text;
begin
  foreach t in array array[
    'attachments',
    'call_records',
    'calls',
    'company_members',
    'contact_addresses',
    'contact_phones',
    'contact_tags',
    'contacts',
    'conversation_events',
    'conversation_summaries',
    'conversations',
    'job_ratings',
    'lead_sources',
    'member_time_off',
    'message_attachments',
    'messages',
    'number_access',
    'opt_outs',
    'payment_requests',
    'phone_numbers',
    'quotes',
    'scheduled_messages',
    'tags',
    'task_assignees',
    'task_comments',
    'task_events',
    'task_schedule_blocks',
    'task_series',
    'task_tags',
    'tasks',
    'templates'
  ]
  loop
    if not exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = t and column_name = 'company_id'
    ) then
      raise exception 'lou_reader: public.% has no company_id to fence it by', t;
    end if;
    if not (
      select c.relrowsecurity from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = t
    ) then
      raise exception 'lou_reader: public.% has row security off', t;
    end if;

    -- Column by column, so a column added later is not Lou's to read until a
    -- migration says so, and nothing that looks like a key or a provider's
    -- reference is ever granted.
    select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
      into cols
    from information_schema.columns
    where table_schema = 'public'
      and table_name = t
      and column_name !~ '(token|secret|password|credential|signature|idempotency|call_control|call_session|call_leg|_hash$|_key$|_path$|_url$|^stripe_|^telnyx_|^provider_)';

    execute format('grant select (%s) on public.%I to lou_reader', cols, t);
    execute format(
      'create policy lou_reads_one_workspace on public.%I for select to lou_reader '
      'using (company_id = (select public.lou_company_id()))',
      t
    );
  end loop;
end $$;

reset lock_timeout;
