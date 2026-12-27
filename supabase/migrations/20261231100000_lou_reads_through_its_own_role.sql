-- Lou reads the database through a role of its own.
--
-- The server reaches the database as service_role, which skips row security, so
-- "which workspace" is a filter every query has to remember. That is fine for a
-- route a person wrote and a test covers. It is not fine for a helper that picks
-- its own lookups: one forgotten filter would hand one workspace's rows to
-- another.
--
-- lou_reader can only read, only the tables and columns listed here, and only
-- the rows of the one workspace named in the signed pass the server sends with
-- the request. A query that forgets the workspace still gets one workspace back.
-- A pass that names no workspace gets nothing. Postgres ends any query of this
-- role after two seconds, so a lookup can never hold the database.
--
-- What a member may see inside their own workspace (their role, the numbers
-- they are allowed on) is still decided by the server, as it is for the app.

-- A policy takes its table for a moment. Fail fast rather than queue behind a
-- long reader and hold everybody else up: see 20260806090000.
set lock_timeout = '5s';

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'lou_reader') then
    create role lou_reader nologin noinherit nobypassrls;
  end if;
end $$;

-- PostgREST signs in as authenticator and becomes the role a request's pass
-- names, which it may only do for roles it has been granted.
grant lou_reader to authenticator;

alter role lou_reader set statement_timeout = '2s';

grant usage on schema public to lou_reader;

-- The workspace a pass names. Null for a request with no pass, so the policy
-- below compares against null and no row matches.
create function public.lou_company_id()
returns uuid
language sql
stable
set search_path = ''
as $$
  select nullif(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'lou_company',
    ''
  )::uuid
$$;

revoke all on function public.lou_company_id() from public;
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
