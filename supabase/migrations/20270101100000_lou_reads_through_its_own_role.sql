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
-- back. A pass that names no workspace gets nothing. The role's own settings
-- end a query after two seconds and a transaction left open after five, and the
-- role can hold only a few connections, so a lookup does not hold the database.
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
-- does not switch to it from another. They are the role's defaults: the reader
-- on the server never changes a setting, and it is the only thing that signs in
-- as this role.
alter role lou_reader set statement_timeout = '2s';
alter role lou_reader set idle_in_transaction_session_timeout = '5s';
alter role lou_reader connection limit 10;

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

-- What Lou may read, table by table and column by column. A column is Lou's
-- only when it is written here, so one added later is not read until a
-- migration says so. The rule for a column: every member who may open the inbox
-- already sees it in the app. Settings, who is kept off which line, what a
-- provider sent back, anything about a sign-in, and which teammate a rating
-- was for are not on the list.
do $$
declare
  r record;
begin
  for r in
    select l.t, string_to_array(l.cols, ' ') as cols
    from (values
    ('attachments',
      'id company_id owner_type owner_id conversation_id file_name content_type '
      'size_bytes uploaded_by_user_id created_at quarantined_at'),
    ('calls',
      'id company_id phone_number_id caller_e164 caller_name contact_id '
      'conversation_id direction outcome state started_at answered_at ended_at '
      'answered_by_user_id forward_seconds voicemail_seconds voicemail_transcript '
      'voicemail_intake screening_result created_at'),
    ('company_members',
      'id company_id user_id role deactivated_at created_at'),
    ('contact_addresses',
      'id company_id contact_id label address is_primary created_at updated_at'),
    ('contact_phones',
      'id company_id contact_id phone_e164 label created_at'),
    ('contact_tags',
      'company_id contact_id tag_id created_at'),
    ('contacts',
      'id company_id phone_e164 name business_name email address notes '
      'custom_values timezone locale primary_number_label consent_source consent_at '
      'created_by_user_id created_at updated_at'),
    ('conversation_events',
      'id company_id conversation_id actor_user_id type created_at'),
    ('conversation_summaries',
      'conversation_id company_id lines created_at'),
    ('conversations',
      'id company_id contact_id phone_number_id contact_phone_e164 status is_spam '
      'assigned_user_id last_message_at awaiting_reply_since closed_at pinned_at '
      'emergency_at lead_source_id last_outbound_failed_at created_at updated_at'),
    ('job_ratings',
      'id company_id task_id conversation_id contact_id score asked_at answered_at '
      'created_at'),
    ('lead_sources',
      'id company_id name archived_at created_at'),
    ('member_time_off',
      'id company_id user_id starts_on ends_on created_at'),
    ('message_attachments',
      'id message_id company_id content_type size_bytes created_at quarantined_at'),
    ('messages',
      'id company_id conversation_id direction body status sent_by_user_id '
      'automated source media_count task_id work_phase done_at done_by_user_id '
      'pinned_at reaction_to_message_id reaction_emoji reaction_removed '
      'error_reason edited_at created_at'),
    ('opt_outs',
      'id company_id phone_e164 source created_at revoked_at'),
    ('payment_requests',
      'id company_id conversation_id contact_id message_id amount_cents currency '
      'description status amount_received_cents amount_refunded_cents paid_at '
      'paid_by refunded_at disputed_at cancelled_at expires_at reminded_at '
      'created_by created_at updated_at'),
    ('phone_numbers',
      'id company_id status number_e164 label country timezone created_at'),
    ('quotes',
      'id company_id conversation_id contact_id message_id amount_cents currency '
      'description status expires_at sent_at viewed_at decided_at decided_by_name '
      'decline_reason replaces_quote_id reminded_at created_by created_at '
      'updated_at'),
    ('scheduled_messages',
      'id company_id conversation_id task_id body send_at clock_timezone status '
      'held_reason held_at expires_at sent_message_id canceled_at canceled_by '
      'created_by origin reminder_offset_minutes created_at updated_at'),
    ('tags',
      'id company_id name color pipeline_stage description created_at updated_at'),
    ('task_assignees',
      'company_id task_id user_id added_at added_by'),
    ('task_comments',
      'id company_id task_id author_user_id body work_phase created_at edited_at'),
    ('task_events',
      'id company_id task_id actor_user_id kind from_value to_value origin '
      'created_at'),
    ('task_schedule_blocks',
      'id company_id task_id assignee_id starts_at ends_at locked'),
    ('task_series',
      'id company_id kind unit every weekdays month_day nth nth_weekday ends_kind '
      'ends_on ends_after paused stopped_at time_zone due_time due_time_set '
      'anchor_on title description assigned_user_id assignee_ids priority '
      'addr_street addr_unit addr_city addr_state addr_postal_code addr_country '
      'contact_id conversation_id label_ids remind_customer visits checklist '
      'created_by_user_id created_at updated_at'),
    ('task_tags',
      'company_id task_id tag_id created_at'),
    ('tasks',
      'id company_id number title description priority assigned_user_id due_at '
      'due_on due_time_set visit_at done_at done_by_user_id confirmed_at '
      'confirmed_by reminders_off conversation_id contact_id message_id '
      'source_call_id series_id occurrence_no occurrence_on addr_street addr_unit '
      'addr_city addr_state addr_postal_code addr_country lat lng checklist '
      'dispatch_estimate dispatch_windows created_by_user_id created_at updated_at'),
    ('templates',
      'id company_id name body category created_by created_at updated_at')
    ) as l(t, cols)
  loop
    if not exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = r.t and column_name = 'company_id'
    ) then
      raise exception 'lou_reader: public.% has no company_id to fence it by', r.t;
    end if;
    if not (
      select c.relrowsecurity from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = r.t
    ) then
      raise exception 'lou_reader: public.% has row security off', r.t;
    end if;
    if not ('company_id' = any (r.cols)) then
      raise exception 'lou_reader: the list for public.% leaves out company_id', r.t;
    end if;

    execute format(
      'grant select (%s) on public.%I to lou_reader',
      (select string_agg(quote_ident(c), ', ') from unnest(r.cols) c),
      r.t
    );
    execute format(
      'create policy lou_reads_one_workspace on public.%I for select to lou_reader '
      'using (company_id = (select public.lou_company_id()))',
      r.t
    );
  end loop;
end $$;

reset lock_timeout;
