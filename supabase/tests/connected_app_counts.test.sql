-- What an app used is counted in the database (D275): whose count it is, which
-- day it is and what the limit is are the database's to say.
--
-- Run with:
--   docker exec -i supabase_db_Loonext psql -U postgres -d postgres \
--     -v ON_ERROR_STOP=1 -f - < supabase/tests/connected_app_counts.test.sql
\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email) values
  ('c0ae0000-0000-4000-8000-000000000001', 'counts-owner@example.com'),
  ('c0ae0000-0000-4000-8000-000000000002', 'counts-crew@example.com'),
  ('c0ae0000-0000-4000-8000-000000000004', 'counts-other-owner@example.com'),
  ('c0ae0000-0000-4000-8000-000000000005', 'counts-admin@example.com');
-- The first workspace has paid; the second signed up today and has not.
insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at,
                              timezone, subscription_status, subscription_started_at) values
  ('c0ae0000-0000-4000-8000-0000000000c1', 'Sample Heating',
   'c0ae0000-0000-4000-8000-000000000001', 'US', '415', now(), 'America/Toronto', 'active', now()),
  ('c0ae0000-0000-4000-8000-0000000000c2', 'Sample Plumbing',
   'c0ae0000-0000-4000-8000-000000000004', 'US', '415', now(), 'America/Toronto', 'incomplete', null),
  ('c0ae0000-0000-4000-8000-0000000000c3', 'Sample Roofing',
   'c0ae0000-0000-4000-8000-000000000004', 'US', '415', now(), 'America/Toronto', 'incomplete', null);
insert into public.company_members (company_id, user_id, role) values
  ('c0ae0000-0000-4000-8000-0000000000c1', 'c0ae0000-0000-4000-8000-000000000001', 'owner'),
  ('c0ae0000-0000-4000-8000-0000000000c1', 'c0ae0000-0000-4000-8000-000000000002', 'member'),
  ('c0ae0000-0000-4000-8000-0000000000c1', 'c0ae0000-0000-4000-8000-000000000005', 'admin'),
  ('c0ae0000-0000-4000-8000-0000000000c2', 'c0ae0000-0000-4000-8000-000000000004', 'owner');
-- These workspaces let crew connect apps of their own, and hold the highest
-- numbers of how many one person connects, so the tests below can reach them.
update public.companies set crew_apps_enabled = true
 where id in ('c0ae0000-0000-4000-8000-0000000000c1', 'c0ae0000-0000-4000-8000-0000000000c2', 'c0ae0000-0000-4000-8000-0000000000c3');
insert into public.app_limit_rows (limit_id, applies_to, company_id, value, reason)
select l, 'company', w.id, public.app_limit_highest(l), 'sample: a workspace that counts to the highest number'
  from unnest(array['new_connections', 'ai_connections_at_once']) l, public.companies w
 where w.id in ('c0ae0000-0000-4000-8000-0000000000c1', 'c0ae0000-0000-4000-8000-0000000000c2', 'c0ae0000-0000-4000-8000-0000000000c3');


create function pg_temp.refused(p_sql text) returns boolean
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception
    when check_violation or unique_violation or foreign_key_violation or not_null_violation
      or insufficient_privilege or restrict_violation then
      return true;
  end;
  return false;
end $$;

create function pg_temp.must_refuse(p_name text, p_sql text) returns void
language plpgsql as $$
begin
  if not pg_temp.refused(p_sql) then
    raise exception '% FAILED: the database took it', p_name;
  end if;
end $$;

create function pg_temp.must(p_name text, p_holds boolean) returns void
language plpgsql as $$
begin
  if p_holds is not true then
    raise exception '% FAILED', p_name;
  end if;
end $$;

-- The server cannot read the counts, so the test looks, and sets the scene, as their owner.
create function pg_temp.owner_counts(p_sql text) returns bigint
language plpgsql security definer as $$
declare
  v bigint;
begin
  execute p_sql into v;
  return v;
end $$;

create function pg_temp.owner_does(p_sql text) returns void
language plpgsql security definer as $$
begin
  execute p_sql;
end $$;

-- Runs a sweep with the database made to choose the rows one of two ways: once
-- for the statement, or once more for every row it looks at. Left to itself it
-- picks by how full it thinks the tables are, which a test cannot hold still,
-- and it keeps the way it picked for a statement it has run before, so what it
-- kept is thrown away first and again afterwards.
create function pg_temp.sweeps(p_sweep text, p_way text) returns integer
language plpgsql as $$
declare
  v_once constant boolean := p_way = 'once';
  v_took integer;
begin
  perform set_config('plan_cache_mode', 'force_custom_plan', true);
  perform set_config('enable_nestloop', case when v_once then 'off' else 'on' end, true);
  perform set_config(g, case when v_once then 'on' else 'off' end, true)
     from unnest(array['enable_hashjoin', 'enable_mergejoin', 'enable_hashagg', 'enable_sort', 'enable_material']) g;
  discard plans;
  execute format('select %s()', p_sweep::regproc) into v_took;
  perform set_config(g, 'on', true)
     from unnest(array['enable_nestloop', 'enable_hashjoin', 'enable_mergejoin', 'enable_hashagg', 'enable_sort', 'enable_material']) g;
  perform set_config('plan_cache_mode', 'auto', true);
  discard plans;
  return v_took;
end $$;

-- The helper shown to do what it says, on a delete that chooses its rows
-- inside itself, as the sweeps once did. Chosen once it keeps to its ten;
-- chosen for every row it takes more. If a later database stops running it the
-- second way, this fails here and says that the sweeps' own tests hold nothing.
create temp table careless_rows (id integer primary key) on commit drop;
insert into careless_rows select generate_series(1, 200);
create function pg_temp.careless_sweep() returns integer
language plpgsql as $$
declare
  v_count integer;
begin
  delete from careless_rows gone
   where gone.id in (select r.id from careless_rows r limit 10 for update skip locked);
  get diagnostics v_count = row_count;
  return v_count;
end $$;
do $$
declare
  v_once integer := pg_temp.sweeps('pg_temp.careless_sweep', 'once');
  v_every integer := pg_temp.sweeps('pg_temp.careless_sweep', 'for every row');
begin
  if v_once is distinct from 10 or v_every is null or v_every <= 10 then
    raise exception 'the helper no longer makes the database choose both ways: once took %, for every row took %', v_once, v_every;
  end if;
end $$;

-- Does the table itself refuse this, with no grant in the way?
create function pg_temp.owner_is_refused(p_sql text) returns boolean
language plpgsql security definer as $$
begin
  begin
    execute p_sql;
  exception
    when check_violation or unique_violation or foreign_key_violation or not_null_violation then
      return true;
  end;
  return false;
end $$;

-- Does this fail, for whatever reason?
create function pg_temp.fails(p_sql text) returns boolean
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    return true;
  end;
  return false;
end $$;

create function pg_temp.hash_of(p_word text) returns text
language sql as $$ select encode(sha256(convert_to(p_word, 'UTF8')), 'hex') $$;

-- Proof for a press: an emailed code typed now, by the one sign-in these tests have.
create function pg_temp.proves(p_person uuid) returns void
language sql as $$
  insert into public.sign_in_proofs as p (user_id, session_id, code_hash, expires_at, proved_at)
  values (p_person, '5e550000-0000-4000-8000-000000000001', 'sample', now() + interval '10 minutes', clock_timestamp())
  on conflict (user_id, session_id) do update set proved_at = excluded.proved_at
$$;

-- A workspace presses twenty times an hour, and these tests more often.
create function pg_temp.forgets_presses() returns void
language sql security definer as $$ delete from public.app_counts where limit_id = 'proof_changes' $$;

-- The press on Allow as the server makes it, by somebody who has just given
-- proof, in a workspace that has not pressed this hour.
create function pg_temp.press(p_request uuid, p_person uuid, p_company uuid, p_all_numbers boolean,
                              p_number_ids uuid[], p_code_hash text)
returns table (connection_id uuid, redirect_uri text, state text)
language plpgsql as $$
begin
  perform pg_temp.forgets_presses();
  perform pg_temp.proves(p_person);
  return query select * from public.app_allow(
    p_request, p_person, p_company, '5e550000-0000-4000-8000-000000000001', p_all_numbers, p_number_ids, p_code_hash);
end $$;

-- One take from one limit: was it refused?
create function pg_temp.take_is_refused(p_connection uuid, p_limit text, p_amount integer) returns boolean
language sql as $$
  select bool_or(t.refused) from public.app_count_take(p_connection, array[p_limit], p_amount) as t
$$;

-- A workspace's own app, and where it stands. The step that makes one is run by the press
-- `company_app_make` (20270102193000) and no longer by the server, so it is run here as its owner.
create function pg_temp.bot(p_company uuid, p_person uuid, p_name text) returns uuid
language sql security definer as $$
  select connection_id from public.company_app_create(p_company, p_person, p_name, array['contacts:read'], true, null, null,
    pg_temp.hash_of('counts ' || p_name || p_company::text), 'lnx_app_1_Sample')
$$;

-- An app for one person.
create function pg_temp.ai(p_company uuid, p_person uuid, p_app text, p_word text default '') returns uuid
language plpgsql as $$
declare
  v_connection uuid;
begin
  perform pg_temp.press(
    public.app_allow_open(p_app, 'https://' || p_app || '.example/client.json', 'https://' || p_app || '.example/callback',
      array['contacts:read'], repeat('a', 43), 'mcp', 'sample-state', true, p_person, p_company,
      pg_temp.hash_of('ticket ' || gen_random_uuid()::text), clock_timestamp()),
    p_person, p_company, true, null, pg_temp.hash_of('counts code ' || p_app || p_person::text || p_word));
  select c.id into v_connection from public.app_connections c
   where c.company_id = p_company and c.person_id = p_person and c.registered_app = p_app and c.disconnected_at is null;
  return v_connection;
end $$;

-- A bot we registered, allowed for the workspace.
create function pg_temp.registered_bot(p_company uuid, p_person uuid, p_app text, p_word text) returns uuid
language plpgsql as $$
declare
  v_connection uuid;
begin
  perform pg_temp.press(
    public.app_allow_open(p_app, 'https://' || p_app || '.example/client.json', 'https://' || p_app || '.example/callback',
      array['contacts:read'], repeat('a', 43), 'public_api', 'sample-state', false, p_person, p_company,
      pg_temp.hash_of('ticket ' || gen_random_uuid()::text), clock_timestamp()),
    p_person, p_company, true, null, pg_temp.hash_of('counts code ' || p_app || p_word));
  select c.id into v_connection from public.app_connections c
   where c.company_id = p_company and c.person_id is null and c.registered_app = p_app and c.disconnected_at is null;
  return v_connection;
end $$;

set local role service_role;

-- ===========================================================================
-- CN-1. The server asks; it holds nothing on the counts.
-- ===========================================================================
do $$
begin
  perform pg_temp.must('CN-1 the server holds nothing on the counts',
    not has_table_privilege('service_role', 'public.app_counts', 'select')
    and not has_table_privilege('service_role', 'public.app_counts', 'insert')
    and not has_table_privilege('service_role', 'public.app_counts', 'update')
    and not has_table_privilege('service_role', 'public.app_counts', 'delete')
    and not has_table_privilege('service_role', 'public.app_counts', 'truncate')
    and not has_any_column_privilege('service_role', 'public.app_counts', 'select')
    and not has_any_column_privilege('service_role', 'public.app_counts', 'insert')
    and not has_any_column_privilege('service_role', 'public.app_counts', 'update'));
  perform pg_temp.must('CN-1 nor does anybody signed in, or nobody at all',
    not has_any_column_privilege('authenticated', 'public.app_counts', 'select')
    and not has_any_column_privilege('authenticated', 'public.app_counts', 'insert')
    and not has_any_column_privilege('authenticated', 'public.app_counts', 'update')
    and not has_table_privilege('authenticated', 'public.app_counts', 'delete')
    and not has_any_column_privilege('anon', 'public.app_counts', 'select')
    and not has_any_column_privilege('anon', 'public.app_counts', 'insert')
    and not has_any_column_privilege('anon', 'public.app_counts', 'update')
    and not has_table_privilege('anon', 'public.app_counts', 'delete'));
  perform pg_temp.must('CN-1 the two steps underneath are nobody''s to call',
    not has_function_privilege('service_role', 'public.app_count_do(uuid, text[], integer, text)', 'execute')
    and not has_function_privilege('service_role', 'public.app_count_standing(uuid, text, text, timestamptz)', 'execute')
    and not has_function_privilege('authenticated', 'public.app_count_do(uuid, text[], integer, text)', 'execute')
    and not has_function_privilege('anon', 'public.app_count_do(uuid, text[], integer, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.app_count_standing(uuid, text, text, timestamptz)', 'execute')
    and not has_function_privilege('anon', 'public.app_count_standing(uuid, text, text, timestamptz)', 'execute'));
  perform pg_temp.must('CN-1 the server may ask',
    has_function_privilege('service_role', 'public.app_count_count(uuid, text[], integer)', 'execute')
    and has_function_privilege('service_role', 'public.app_count_read(uuid, text[])', 'execute')
    and has_function_privilege('service_role', 'public.app_count_take(uuid, text[], integer)', 'execute')
    and has_function_privilege('service_role', 'public.app_limit_in_force(text, uuid, uuid)', 'execute')
    and has_function_privilege('service_role', 'public.app_counts_sweep()', 'execute'));
  perform pg_temp.must('CN-1 nobody signed in, and nobody at all, may ask',
    not has_function_privilege('authenticated', 'public.app_count_take(uuid, text[], integer)', 'execute')
    and not has_function_privilege('anon', 'public.app_count_take(uuid, text[], integer)', 'execute')
    and not has_function_privilege('authenticated', 'public.app_count_count(uuid, text[], integer)', 'execute')
    and not has_function_privilege('anon', 'public.app_count_count(uuid, text[], integer)', 'execute')
    and not has_function_privilege('authenticated', 'public.app_count_read(uuid, text[])', 'execute')
    and not has_function_privilege('anon', 'public.app_count_read(uuid, text[])', 'execute')
    and not has_function_privilege('authenticated', 'public.purge_workspace_step(uuid, int)', 'execute')
    and not has_function_privilege('anon', 'public.purge_workspace_step(uuid, int)', 'execute')
    and not has_function_privilege('authenticated', 'public.app_limit_in_force(text, uuid, uuid)', 'execute')
    and not has_function_privilege('anon', 'public.app_limit_in_force(text, uuid, uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.app_counts_sweep()', 'execute')
    and not has_function_privilege('anon', 'public.app_counts_sweep()', 'execute')
    and not has_function_privilege('authenticated', 'public.app_company_established(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.app_company_established(uuid)', 'execute'));
  perform pg_temp.must('CN-1 taking and counting wait two seconds for another''s count and no longer',
    (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in ('app_count_take', 'app_count_count')
        and p.proconfig @> array['lock_timeout=2s']) = 2);
  raise notice 'CN-1 PASSED: the server asks, and holds nothing on the counts';
end $$;

-- ===========================================================================
-- CN-2. What a limit is: the starting value, a row of ours by how close it is,
--       the lower number of the first 14 days, and a workspace's own lower row.
-- ===========================================================================
do $$
declare
  v_owner constant uuid := 'c0ae0000-0000-4000-8000-000000000001';
  v_other constant uuid := 'c0ae0000-0000-4000-8000-000000000004';
  v_c1    constant uuid := 'c0ae0000-0000-4000-8000-0000000000c1';
  v_c2    constant uuid := 'c0ae0000-0000-4000-8000-0000000000c2';
  v_bot uuid;
  v_bot_two uuid;
  v_new_bot uuid;
begin
  v_bot := pg_temp.bot(v_c1, v_owner, 'Dispatch');
  v_bot_two := pg_temp.bot(v_c1, v_owner, 'Reminders');
  v_new_bot := pg_temp.bot(v_c2, v_other, 'Dispatch');

  perform pg_temp.must('CN-2 with no row, the starting value',
    public.app_limit_in_force('app_texts', v_c1, v_bot) = 200
    and public.app_limit_in_force('company_app_texts', v_c1, null) = 500
    and public.app_limit_in_force('company_record_changes', v_c1, null) = 5000);
  perform pg_temp.must('CN-2 a workspace that signed up today and has not paid gets the lower number',
    public.app_limit_in_force('app_texts', v_c2, v_new_bot) = 50
    and public.app_limit_in_force('company_app_texts', v_c2, null) = 100
    and public.app_limit_in_force('company_record_changes', v_c2, null) = 500
    and public.app_limit_in_force('app_record_changes', v_c2, v_new_bot) = 2000);
  perform pg_temp.must('CN-2 a fixed limit has its one number',
    public.app_limit_in_force('allow_page_opens', v_c1, null) = 10);
  perform pg_temp.must_refuse('CN-2 a name that is not a limit',
    format($q$select public.app_limit_in_force('everything', %L, null)$q$, v_c1));
  perform pg_temp.must_refuse('CN-2 no name', format($q$select public.app_limit_in_force(null, %L, null)$q$, v_c1));
  perform pg_temp.must_refuse('CN-2 no workspace', $q$select public.app_limit_in_force('app_texts', null, null)$q$);

  -- Ours: for everyone, then a plan, then the workspace, then the app. The closest wins,
  -- also when it is the lower one.
  perform pg_temp.owner_does($q$insert into public.app_limit_rows (limit_id, applies_to, value, reason) values ('app_texts', 'everyone', 300, 'sample')$q$);
  perform pg_temp.must('CN-2 ours for everyone', public.app_limit_in_force('app_texts', v_c1, v_bot) = 300);
  perform pg_temp.owner_does(format($q$update public.companies set plan = 'pro' where id = %L$q$, v_c1));
  perform pg_temp.owner_does($q$insert into public.app_limit_rows (limit_id, applies_to, plan, value, reason) values ('app_texts', 'plan', 'pro', 400, 'sample')$q$);
  perform pg_temp.owner_does($q$insert into public.app_limit_rows (limit_id, applies_to, plan, value, reason) values ('app_texts', 'plan', 'starter', 150, 'sample')$q$);
  perform pg_temp.must('CN-2 ours for its plan, and not another plan''s',
    public.app_limit_in_force('app_texts', v_c1, v_bot) = 400);
  perform pg_temp.owner_does(format($q$insert into public.app_limit_rows (limit_id, applies_to, company_id, value, reason) values ('app_texts', 'company', %L, 250, 'sample')$q$, v_c1));
  perform pg_temp.must('CN-2 ours for the workspace, though it is lower than its plan''s',
    public.app_limit_in_force('app_texts', v_c1, v_bot) = 250);
  perform pg_temp.owner_does(format($q$insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, reason) values ('app_texts', 'connection', %L, %L, 1000, 'sample')$q$, v_c1, v_bot));
  perform pg_temp.must('CN-2 ours for the app, and for that app only',
    public.app_limit_in_force('app_texts', v_c1, v_bot) = 1000
    and public.app_limit_in_force('app_texts', v_c1, v_bot_two) = 250);
  perform pg_temp.must('CN-2 another workspace is told nothing by a workspace''s row',
    public.app_limit_in_force('app_texts', v_c2, v_new_bot) = 50);

  -- A workspace that has not paid stays at the lower number whatever a row for everyone says.
  perform pg_temp.must('CN-2 the first 14 days hold under a row of ours',
    public.app_limit_in_force('app_texts', v_c2, v_new_bot) = 50);
  -- Paid, approved by the carriers, or 14 days old: each ends it.
  perform pg_temp.must('CN-2 not yet past its first 14 days', not public.app_company_established(v_c2));
  perform pg_temp.owner_does(format($q$update public.companies set subscription_status = 'active', subscription_started_at = now() where id = %L$q$, v_c2));
  perform pg_temp.must('CN-2 paid', public.app_company_established(v_c2)
    and public.app_limit_in_force('app_texts', v_c2, v_new_bot) = 300);
  perform pg_temp.owner_does(format($q$update public.companies set subscription_status = 'past_due' where id = %L$q$, v_c2));
  perform pg_temp.must('CN-2 a subscription that is not paid up does not count', not public.app_company_established(v_c2));
  perform pg_temp.owner_does(format($q$update public.companies set subscription_status = 'incomplete', subscription_started_at = null, created_at = now() - interval '13 days 23 hours' where id = %L$q$, v_c2));
  perform pg_temp.must('CN-2 an hour short of 14 days', not public.app_company_established(v_c2));
  perform pg_temp.owner_does(format($q$update public.companies set created_at = now() - interval '14 days 1 minute' where id = %L$q$, v_c2));
  perform pg_temp.must('CN-2 14 days old', public.app_company_established(v_c2));
  perform pg_temp.owner_does(format($q$update public.companies set created_at = now() where id = %L$q$, v_c2));
  perform pg_temp.owner_does(format($q$insert into public.messaging_registrations (company_id, kind, status) values (%L, 'brand', 'pending')$q$, v_c2));
  perform pg_temp.must('CN-2 a registration still waiting', not public.app_company_established(v_c2));
  perform pg_temp.owner_does(format($q$alter table public.messaging_registrations disable trigger user;
    update public.messaging_registrations set status = 'approved' where company_id = %L;
    alter table public.messaging_registrations enable trigger user$q$, v_c2));
  perform pg_temp.must('CN-2 approved by the carriers', public.app_company_established(v_c2));
  perform pg_temp.must('CN-2 another workspace''s approval says nothing about one that has none',
    not public.app_company_established('c0ae0000-0000-4000-8000-0000000000c3'));
  perform pg_temp.owner_does($q$update public.companies set subscription_status = 'active', subscription_started_at = null where id = 'c0ae0000-0000-4000-8000-0000000000c3'$q$);
  perform pg_temp.must('CN-2 a subscription with no day it started does not count',
    not public.app_company_established('c0ae0000-0000-4000-8000-0000000000c3'));
  -- Under a lower row of ours, the first 14 days raise nothing.
  perform pg_temp.owner_does($q$insert into public.app_limit_rows (limit_id, applies_to, company_id, value, reason) values ('company_app_texts', 'company', 'c0ae0000-0000-4000-8000-0000000000c3', 30, 'sample')$q$);
  perform pg_temp.must('CN-2 a row of ours under the first 14 days'' number stays',
    public.app_limit_in_force('company_app_texts', 'c0ae0000-0000-4000-8000-0000000000c3', null) = 30);
  perform pg_temp.must('CN-2 a workspace nobody knows is not past anything',
    not public.app_company_established('c0ae0000-0000-4000-8000-0000000000ff'));

  -- A workspace's own row only lowers: for the app, or for the whole workspace.
  insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, set_by_owner, set_by)
  values ('app_texts', 'connection', v_c1, v_bot, 40, true, v_owner);
  perform pg_temp.must('CN-2 the workspace''s own lower number for the app',
    public.app_limit_in_force('app_texts', v_c1, v_bot) = 40
    and public.app_limit_in_force('app_texts', v_c1, v_bot_two) = 250);
  update public.app_limit_rows set ended_at = now(), ended_by = v_owner
   where limit_id = 'app_texts' and set_by_owner and connection_id = v_bot and ended_at is null;
  insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, set_by_owner, set_by)
  values ('app_texts', 'connection', v_c1, v_bot, 1000, true, v_owner);
  perform pg_temp.must('CN-2 a workspace''s own row above ours raises nothing',
    public.app_limit_in_force('app_texts', v_c1, v_bot) = 1000);
  perform pg_temp.owner_does(format($q$update public.app_limit_rows set ended_at = now() where limit_id = 'app_texts' and not set_by_owner and connection_id = %L$q$, v_bot));
  perform pg_temp.must('CN-2 a row that ended says nothing any more',
    public.app_limit_in_force('app_texts', v_c1, v_bot) = 250);
  -- The workspace's own row for all its apps, beside one for the app: the lower of the two.
  insert into public.app_limit_rows (limit_id, applies_to, company_id, value, set_by_owner, set_by)
  values ('app_texts', 'company', v_c1, 120, true, v_owner);
  perform pg_temp.must('CN-2 the workspace''s own row for all its apps is read',
    public.app_limit_in_force('app_texts', v_c1, v_bot) = 120
    and public.app_limit_in_force('app_texts', v_c1, v_bot_two) = 120);
  update public.app_limit_rows set ended_at = now(), ended_by = v_owner
   where limit_id = 'app_texts' and set_by_owner and connection_id = v_bot and ended_at is null;
  insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, set_by_owner, set_by)
  values ('app_texts', 'connection', v_c1, v_bot, 90, true, v_owner);
  perform pg_temp.must('CN-2 of two rows of its own, the lower',
    public.app_limit_in_force('app_texts', v_c1, v_bot) = 90
    and public.app_limit_in_force('app_texts', v_c1, v_bot_two) = 120);
  insert into public.app_limit_rows (limit_id, applies_to, company_id, value, set_by_owner, set_by)
  values ('app_texts', 'company', v_c2, 7, true, v_other);
  perform pg_temp.must('CN-2 another workspace''s own row lowers nothing here',
    public.app_limit_in_force('app_texts', v_c1, v_bot) = 90);
  -- Back to ours for the workspace, 250, for what follows.
  update public.app_limit_rows set ended_at = now(), ended_by = v_owner
   where limit_id = 'app_texts' and set_by_owner and company_id = v_c1 and ended_at is null;
  -- A limit counted for a person or for the workspace takes no row for one connection.
  perform pg_temp.must_refuse('CN-2 the workspace''s count lowered for one connection', format(
    $q$insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, set_by_owner, set_by)
       values ('company_app_texts', 'connection', %L, %L, 10, true, %L)$q$, v_c1, v_bot, v_owner));
  perform pg_temp.must('CN-2 a person''s count set for one connection, by us', pg_temp.owner_is_refused(format(
    $q$insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, reason)
       values ('ai_drafts', 'connection', %L, %L, 200, 'sample')$q$, v_c1, v_bot)));
  raise notice 'CN-2 PASSED: a limit is its starting value, the closest row of ours, the first 14 days and the workspace''s own lower row';
end $$;

-- ===========================================================================
-- CN-3. Taking: counted to the number and no further, all of the limits or none.
-- ===========================================================================
do $$
declare
  v_owner constant uuid := 'c0ae0000-0000-4000-8000-000000000001';
  v_c1    constant uuid := 'c0ae0000-0000-4000-8000-0000000000c1';
  v_crew  constant uuid := 'c0ae0000-0000-4000-8000-000000000002';
  v_bot uuid;
  v_bot_two uuid;
  v_stopped uuid;
  v_row record;
begin
  select c.id into v_bot from public.app_connections c join public.company_apps a on a.id = c.company_app_id
   where a.company_id = v_c1 and a.name = 'Dispatch';
  select c.id into v_bot_two from public.app_connections c join public.company_apps a on a.id = c.company_app_id
   where a.company_id = v_c1 and a.name = 'Reminders';

  -- What cannot be asked.
  perform pg_temp.must_refuse('CN-3 nothing to count', format($q$select * from public.app_count_take(%L, array['app_texts'], 0)$q$, v_bot));
  perform pg_temp.must_refuse('CN-3 a count given back', format($q$select * from public.app_count_take(%L, array['app_texts'], -1)$q$, v_bot));
  perform pg_temp.must_refuse('CN-3 no amount', format($q$select * from public.app_count_take(%L, array['app_texts'], null)$q$, v_bot));
  perform pg_temp.must_refuse('CN-3 an amount beyond any limit', format($q$select * from public.app_count_take(%L, array['app_texts'], 100001)$q$, v_bot));
  perform pg_temp.must_refuse('CN-3 no limit named', format($q$select * from public.app_count_take(%L, array[]::text[], 1)$q$, v_bot));
  perform pg_temp.must_refuse('CN-3 no list', format($q$select * from public.app_count_take(%L, null, 1)$q$, v_bot));
  perform pg_temp.must_refuse('CN-3 a list with a hole', format($q$select * from public.app_count_take(%L, array['app_texts', null], 1)$q$, v_bot));
  perform pg_temp.must_refuse('CN-3 one limit named twice', format($q$select * from public.app_count_take(%L, array['app_texts', 'app_texts'], 1)$q$, v_bot));
  perform pg_temp.must_refuse('CN-3 a name that is not a limit', format($q$select * from public.app_count_take(%L, array['everything'], 1)$q$, v_bot));
  perform pg_temp.must_refuse('CN-3 a limit counted somewhere else', format($q$select * from public.app_count_take(%L, array['connection_requests'], 1)$q$, v_bot));
  perform pg_temp.must_refuse('CN-3 a limit counted from the connections themselves', format($q$select * from public.app_count_take(%L, array['new_connections'], 1)$q$, v_bot));
  perform pg_temp.must_refuse('CN-3 no connection', $q$select * from public.app_count_take(null, array['app_texts'], 1)$q$);
  perform pg_temp.must_refuse('CN-3 a connection nobody made', $q$select * from public.app_count_take('c0ae0000-0000-4000-8000-0000000000ee', array['app_texts'], 1)$q$);
  perform pg_temp.must_refuse('CN-3 a person''s limit for a connection that is nobody''s', format($q$select * from public.app_count_take(%L, array['ai_drafts'], 1)$q$, v_bot));
  perform pg_temp.must('CN-3 nothing was counted by any of those',
    pg_temp.owner_counts('select count(*) from public.app_counts') = 0);

  -- Its own 250 a day, and the workspace's 500 for all its apps together.
  select * into v_row from public.app_count_take(v_bot, array['app_texts'], 1);
  perform pg_temp.must('CN-3 one text says where the count stands and when it starts again',
    v_row.limit_id = 'app_texts' and v_row.allowed = 250 and v_row.used = 1 and not v_row.refused
    and v_row.resets_at = (date_trunc('day', clock_timestamp() at time zone 'America/Toronto') + interval '1 day') at time zone 'America/Toronto');
  perform public.app_count_take(v_bot, array['app_texts', 'company_app_texts'], 249);
  perform pg_temp.must('CN-3 one more than its number is refused', pg_temp.take_is_refused(v_bot, 'app_texts', 1));
  perform pg_temp.must('CN-3 a refusal counts nothing',
    pg_temp.owner_counts(format($q$select used from public.app_counts where limit_id = 'app_texts' and counted_for = 'connection:%s'$q$, v_bot)) = 250
    and pg_temp.owner_counts($q$select used from public.app_counts where limit_id = 'company_app_texts' and counted_for = 'company'$q$) = 249);

  -- The second app has its own count, and shares the workspace's.
  perform public.app_count_take(v_bot_two, array['company_app_texts', 'app_texts'], 250);
  perform pg_temp.must('CN-3 two apps do not add up to more than their workspace may',
    pg_temp.owner_counts($q$select used from public.app_counts where limit_id = 'company_app_texts'$q$) = 499);
  -- All or none: the workspace has room for one, the app has none.
  select count(*) filter (where t.refused) as refused_rows, count(*) as all_rows,
         max(t.used) filter (where t.limit_id = 'company_app_texts') as company_used
    into v_row
    from public.app_count_take(v_bot_two, array['app_texts', 'company_app_texts'], 1) as t;
  perform pg_temp.must('CN-3 one limit with no room: its row says refused, the other says where it stands',
    v_row.refused_rows = 1 and v_row.all_rows = 2 and v_row.company_used = 499);
  perform pg_temp.must('CN-3 and neither was counted',
    pg_temp.owner_counts($q$select used from public.app_counts where limit_id = 'company_app_texts'$q$) = 499
    and pg_temp.owner_counts(format($q$select used from public.app_counts where limit_id = 'app_texts' and counted_for = 'connection:%s'$q$, v_bot_two)) = 250);
  -- An amount that does not fit is refused whole, not in part.
  perform pg_temp.must('CN-3 two where one is left', pg_temp.take_is_refused(v_bot_two, 'company_app_texts', 2));
  perform pg_temp.must('CN-3 the one that is left', not pg_temp.take_is_refused(v_bot_two, 'company_app_texts', 1));
  perform pg_temp.must('CN-3 then none', pg_temp.take_is_refused(v_bot_two, 'company_app_texts', 1));

  -- A limit set to nothing refuses everything.
  insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, set_by_owner, set_by)
  values ('app_record_changes', 'connection', v_c1, v_bot, 0, true, v_owner);
  perform pg_temp.must('CN-3 a limit at nothing', pg_temp.take_is_refused(v_bot, 'app_record_changes', 1));

  -- Reading says where a count stands, counts nothing and asks for no amount.
  select * into v_row from public.app_count_read(v_bot, array['app_texts']);
  perform pg_temp.must('CN-3 reading a count that is used up',
    v_row.allowed = 250 and v_row.used = 250 and v_row.refused
    and pg_temp.owner_counts(format($q$select used from public.app_counts where limit_id = 'app_texts' and counted_for = 'connection:%s'$q$, v_bot)) = 250);
  select * into v_row from public.app_count_read(v_bot, array['company_record_changes']);
  perform pg_temp.must('CN-3 reading a count nobody has taken from yet',
    v_row.allowed = 5000 and v_row.used = 0 and not v_row.refused and v_row.resets_at > clock_timestamp()
    and pg_temp.owner_counts($q$select count(*) from public.app_counts where limit_id = 'company_record_changes'$q$) = 0);

  -- Counting what already happened goes past the number, and the next take is refused.
  perform public.app_count_take(v_bot, array['company_record_changes'], 4999);
  select * into v_row from public.app_count_count(v_bot, array['company_record_changes'], 50);
  perform pg_temp.must('CN-3 what already happened is counted past the number',
    v_row.used = 5049 and v_row.allowed = 5000 and v_row.refused
    and pg_temp.take_is_refused(v_bot, 'company_record_changes', 1));
  perform pg_temp.must_refuse('CN-3 counting nothing', format($q$select * from public.app_count_count(%L, array['app_texts'], 0)$q$, v_bot));
  perform pg_temp.must_refuse('CN-3 counting backwards', format($q$select * from public.app_count_count(%L, array['app_texts'], -5)$q$, v_bot));
  perform pg_temp.must_refuse('CN-3 counting no amount', format($q$select * from public.app_count_count(%L, array['app_texts'], null)$q$, v_bot));

  -- A connection that is not at work counts nothing and is told nothing: each of
  -- these is an app of its own, stopped in one way.
  v_stopped := pg_temp.bot(v_c1, v_owner, 'Paused app');
  perform pg_temp.owner_does(format(
    $q$update public.app_connections set paused_at = now(), paused_by = %L where id = %L$q$, v_owner, v_stopped));
  perform pg_temp.must_refuse('CN-3 a paused connection takes', format($q$select * from public.app_count_take(%L, array['app_record_changes'], 1)$q$, v_stopped));
  -- What it did before the pause is still counted, and its page can still say where it stands.
  perform public.app_count_count(v_stopped, array['app_record_changes'], 3);
  select * into v_row from public.app_count_read(v_stopped, array['app_record_changes']);
  perform pg_temp.must('CN-3 a paused connection is counted and read, and takes nothing', v_row.used = 3 and not v_row.refused);
  perform pg_temp.must_refuse('CN-3 a connection nobody made counts', $q$select * from public.app_count_count('c0ae0000-0000-4000-8000-0000000000ee', array['app_texts'], 1)$q$);
  perform pg_temp.must_refuse('CN-3 a connection nobody made reads', $q$select * from public.app_count_read('c0ae0000-0000-4000-8000-0000000000ee', array['app_texts'])$q$);


  -- A count never runs past what a number can hold: it stays at the top, refused.
  v_stopped := pg_temp.bot(v_c1, v_owner, 'Busy app');
  perform public.app_count_count(v_stopped, array['app_record_changes'], 1);
  perform pg_temp.owner_does(format($q$update public.app_counts set used = 2147483600 where limit_id = 'app_record_changes' and counted_for = 'connection:%s'$q$, v_stopped));
  select * into v_row from public.app_count_count(v_stopped, array['app_record_changes'], 100000);
  perform pg_temp.must('CN-3 a count at the top of what a number holds stays there', v_row.used = 2147483647 and v_row.refused);
  perform pg_temp.must('CN-3 and a take there is refused, not an error', pg_temp.take_is_refused(v_stopped, 'app_record_changes', 100000));

  v_stopped := pg_temp.bot(v_c1, v_owner, 'Removed app');
  update public.company_apps set removed_at = now(), removed_by = v_owner
   where id = (select company_app_id from public.app_connections where id = v_stopped);
  perform pg_temp.must_refuse('CN-3 a removed app', format($q$select * from public.app_count_take(%L, array['app_record_changes'], 1)$q$, v_stopped));

  v_stopped := pg_temp.registered_bot(v_c1, v_owner, 'sample_bot_ended', 'one');
  update public.app_connections set disconnected_at = now(), disconnected_by = v_owner where id = v_stopped;
  perform pg_temp.must_refuse('CN-3 a disconnected connection', format($q$select * from public.app_count_take(%L, array['app_record_changes'], 1)$q$, v_stopped));

  v_stopped := pg_temp.bot(v_c1, v_owner, 'Ended app');
  perform pg_temp.owner_does(format($q$alter table public.app_connections disable trigger user;
    update public.app_connections set expires_at = clock_timestamp() - interval '1 second' where id = %L;
    alter table public.app_connections enable trigger user$q$, v_stopped));
  perform pg_temp.must_refuse('CN-3 a connection past its end', format($q$select * from public.app_count_take(%L, array['app_record_changes'], 1)$q$, v_stopped));

  v_stopped := pg_temp.ai(v_c1, v_crew, 'sample_ai');
  perform pg_temp.must('CN-3 a crew member''s app counts while they are in the crew',
    not pg_temp.take_is_refused(v_stopped, 'ai_drafts', 1));
  -- With crew apps switched off, a crew member's app is held the way a paused one is.
  perform pg_temp.owner_does(format($q$update public.companies set crew_apps_enabled = false where id = %L$q$, v_c1));
  perform pg_temp.must_refuse('CN-3 a crew member''s app takes, with crew apps off', format($q$select * from public.app_count_take(%L, array['ai_drafts'], 1)$q$, v_stopped));
  perform public.app_count_count(v_stopped, array['ai_drafts'], 2);
  select * into v_row from public.app_count_read(v_stopped, array['ai_drafts']);
  perform pg_temp.must('CN-3 it is counted and read there, and takes nothing', v_row.used = 3 and not v_row.refused);
  perform pg_temp.owner_does(format($q$update public.companies set crew_apps_enabled = true where id = %L$q$, v_c1));
  perform pg_temp.must('CN-3 switched on again, it takes again',
    not pg_temp.take_is_refused(v_stopped, 'ai_drafts', 1));
  perform pg_temp.owner_does(format($q$update public.company_members set deactivated_at = now() where company_id = %L and user_id = %L$q$, v_c1, v_crew));
  perform pg_temp.must_refuse('CN-3 the app of somebody who left', format($q$select * from public.app_count_take(%L, array['ai_drafts'], 1)$q$, v_stopped));
  raise notice 'CN-3 PASSED: a count goes to its number and no further, for all the limits named or none';
end $$;

-- ===========================================================================
-- CN-4. Whose count: a person's across their apps, each person their own, and
--       each workspace its own.
-- ===========================================================================
do $$
declare
  v_owner constant uuid := 'c0ae0000-0000-4000-8000-000000000001';
  v_crew  constant uuid := 'c0ae0000-0000-4000-8000-000000000002';
  v_admin constant uuid := 'c0ae0000-0000-4000-8000-000000000005';
  v_other constant uuid := 'c0ae0000-0000-4000-8000-000000000004';
  v_c1    constant uuid := 'c0ae0000-0000-4000-8000-0000000000c1';
  v_c2    constant uuid := 'c0ae0000-0000-4000-8000-0000000000c2';
  v_ai uuid;
  v_ai_two uuid;
  v_theirs uuid;
  v_new_bot uuid;
  v_registered uuid;
  v_again uuid;
  v_ai_crew uuid;
begin
  v_ai := pg_temp.ai(v_c1, v_owner, 'sample_ai');
  v_ai_two := pg_temp.ai(v_c1, v_owner, 'sample_ai_two');
  v_theirs := pg_temp.ai(v_c2, v_other, 'sample_ai');
  select c.id into v_new_bot from public.app_connections c where c.company_id = v_c2 and c.company_app_id is not null;

  perform public.app_count_take(v_ai, array['ai_drafts'], 30);
  perform public.app_count_take(v_ai_two, array['ai_drafts'], 20);
  perform pg_temp.must('CN-4 a person''s 50 drafts a day are across their apps',
    pg_temp.take_is_refused(v_ai, 'ai_drafts', 1) and pg_temp.take_is_refused(v_ai_two, 'ai_drafts', 1)
    and pg_temp.owner_counts(format($q$select count(*) from public.app_counts where limit_id = 'ai_drafts' and counted_for = 'person:%s' and used = 50$q$, v_owner)) = 1);
  perform pg_temp.must('CN-4 somebody else, in another workspace, has their own',
    not pg_temp.take_is_refused(v_theirs, 'ai_drafts', 50));
  perform pg_temp.must('CN-4 a row of the workspace''s own count never names another workspace',
    pg_temp.owner_counts(format($q$select count(*) from public.app_counts where company_id = %L and counted_for = 'person:%s'$q$, v_c2, v_owner)) = 0);

  -- By the hour, for the workspace. The presses above were counted too: from none.
  perform pg_temp.forgets_presses();
  perform public.app_count_take(v_ai, array['proof_changes'], 20);
  perform pg_temp.must('CN-4 changes that ask for proof, 20 in an hour for the workspace',
    pg_temp.take_is_refused(v_ai_two, 'proof_changes', 1)
    and pg_temp.owner_counts($q$select count(*) from public.app_counts where limit_id = 'proof_changes'
          and period_start = date_trunc('hour', period_start) and period_end = period_start + interval '1 hour'$q$) = 1);

  -- The second workspace's app is counted in the second workspace.
  perform public.app_count_take(v_new_bot, array['app_record_changes', 'company_record_changes'], 100);
  perform pg_temp.must('CN-4 each workspace its own count',
    pg_temp.owner_counts(format($q$select count(*) from public.app_counts where company_id = %L and limit_id = 'company_record_changes' and used = 100$q$, v_c2)) = 1
    and pg_temp.owner_counts(format($q$select used from public.app_counts where company_id = %L and limit_id = 'company_record_changes'$q$, v_c1)) = 5049);

  -- An app we registered is counted by its name in the workspace, so ending its
  -- connection and allowing it again starts no new count.
  v_registered := pg_temp.registered_bot(v_c1, v_owner, 'sample_bot', 'one');
  perform public.app_count_take(v_registered, array['app_record_changes'], 2000);
  perform pg_temp.must('CN-4 a registered app at its number', pg_temp.take_is_refused(v_registered, 'app_record_changes', 1));
  update public.app_connections set disconnected_at = now(), disconnected_by = v_owner where id = v_registered;
  v_again := pg_temp.registered_bot(v_c1, v_owner, 'sample_bot', 'two');
  perform pg_temp.must('CN-4 allowed again, it is another connection with the same count',
    v_again is distinct from v_registered
    and pg_temp.take_is_refused(v_again, 'app_record_changes', 1)
    and pg_temp.owner_counts($q$select count(*) from public.app_counts where limit_id = 'app_record_changes' and counted_for = 'app:sample_bot' and used = 2000$q$) = 1);
  perform pg_temp.must('CN-4 the same app in another workspace has that workspace''s count',
    not pg_temp.take_is_refused(pg_temp.registered_bot(v_c2, v_other, 'sample_bot', 'three'), 'app_record_changes', 400));

  -- A row for one of a registered app's connections is a row for the app in that
  -- workspace: for everybody's connection to it, and after it is allowed again.
  v_ai_crew := pg_temp.ai(v_c1, v_admin, 'sample_ai');
  insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, set_by_owner, set_by)
  values ('app_texts', 'connection', v_c1, v_ai, 100, true, v_owner);
  perform pg_temp.must('CN-4 a workspace''s lower number for an app holds for each person''s connection to it',
    public.app_limit_in_force('app_texts', v_c1, v_ai) = 100
    and public.app_limit_in_force('app_texts', v_c1, v_ai_crew) = 100
    and public.app_limit_in_force('app_texts', v_c1, v_ai_two) = 250);
  perform pg_temp.owner_does(format($q$insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, reason)
    values ('app_record_changes', 'connection', %L, %L, 9000, 'sample')$q$, v_c1, v_ai));
  perform pg_temp.owner_does(format($q$insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, reason)
    values ('app_record_changes', 'connection', %L, %L, 6000, 'sample')$q$, v_c1, v_ai_crew));
  perform pg_temp.must('CN-4 of two rows of ours for one app, the lower, for both',
    public.app_limit_in_force('app_record_changes', v_c1, v_ai) = 6000
    and public.app_limit_in_force('app_record_changes', v_c1, v_ai_crew) = 6000);
  update public.app_connections set disconnected_at = now(), disconnected_by = v_owner where id = v_ai;
  perform pg_temp.owner_does(format($q$alter table public.app_connections disable trigger user;
    update public.app_connections set disconnected_at = clock_timestamp() - interval '1 minute' where id = %L;
    alter table public.app_connections enable trigger user$q$, v_ai));
  perform pg_temp.must_refuse('CN-4 a new row for a connection that has ended', format(
    $q$insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, set_by_owner, set_by)
       values ('app_texts', 'connection', %L, %L, 7, true, %L)$q$, v_c1, v_ai, v_owner));
  perform pg_temp.must('CN-4 nor one of ours', pg_temp.owner_is_refused(format(
    $q$insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, reason)
       values ('app_texts', 'connection', %L, %L, 7, 'sample')$q$, v_c1, v_ai)));
  v_ai := pg_temp.ai(v_c1, v_owner, 'sample_ai', 'again');
  perform pg_temp.must('CN-4 allowed again, the app keeps the number the workspace gave it',
    public.app_limit_in_force('app_texts', v_c1, v_ai) = 100);
  -- The second workspace's own number for all its apps is 7, set above.
  perform pg_temp.must('CN-4 the same app in another workspace is told nothing by it',
    public.app_limit_in_force('app_texts', v_c2, v_theirs) = 7);
  perform pg_temp.must('CN-4 a connection of another workspace brings no row with it',
    public.app_limit_in_force('app_texts', v_c2, v_ai) = 7);

  -- A closed workspace counts nothing.
  perform pg_temp.owner_does(format($q$update public.companies set deleted_at = now() where id = %L$q$, v_c2));
  perform pg_temp.must_refuse('CN-4 an app of a closed workspace', format($q$select * from public.app_count_take(%L, array['app_record_changes'], 1)$q$, v_new_bot));
  perform pg_temp.owner_does(format($q$update public.companies set deleted_at = null where id = %L$q$, v_c2));
  raise notice 'CN-4 PASSED: a person''s count is across their apps, and each person and workspace has their own';
end $$;

-- ===========================================================================
-- CN-5. A day is the workspace's own. A count is never cut short and never
--       started early, whatever the time zone becomes.
-- ===========================================================================
do $$
declare
  v_c1 constant uuid := 'c0ae0000-0000-4000-8000-0000000000c1';
  v_bot uuid;
  v_key text;
  v_row record;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_locks bigint;
  v_quiet uuid;
  v_way text;
begin
  select c.id into v_bot from public.app_connections c join public.company_apps a on a.id = c.company_app_id
   where a.company_id = v_c1 and a.name = 'Dispatch';
  v_key := 'connection:' || v_bot::text;

  -- Its texts stand at 250 of 250. Another time zone starts no new count while the day runs.
  perform pg_temp.owner_does(format($q$update public.companies set timezone = 'Pacific/Auckland' where id = %L$q$, v_c1));
  perform pg_temp.must('CN-5 a change of time zone does not start a running day again',
    pg_temp.take_is_refused(v_bot, 'app_texts', 1)
    and pg_temp.owner_counts(format($q$select count(*) from public.app_counts where limit_id = 'app_texts' and counted_for = %L$q$, v_key)) = 1);

  -- The day that was running has just ended, and the new zone's day began before
  -- it did: that day carries the count on, and gives nothing.
  v_day_start := date_trunc('day', clock_timestamp() at time zone 'Pacific/Auckland') at time zone 'Pacific/Auckland';
  v_day_end := (date_trunc('day', clock_timestamp() at time zone 'Pacific/Auckland') + interval '1 day') at time zone 'Pacific/Auckland';
  perform pg_temp.owner_does(format($q$update public.app_counts
       set period_start = clock_timestamp() - interval '23 hours 59 minutes', period_end = clock_timestamp() - interval '1 second'
     where limit_id = 'app_texts' and counted_for = %L$q$, v_key));
  select * into v_row from public.app_count_read(v_bot, array['app_texts']);
  perform pg_temp.must('CN-5 a day of the new zone that began before the old one ended carries the count on',
    v_row.used = 250 and v_row.refused and v_row.resets_at = v_day_end
    and pg_temp.take_is_refused(v_bot, 'app_texts', 1));
  -- What already happened is still counted, on a row for the new day.
  perform public.app_count_count(v_bot, array['app_texts'], 1);
  perform pg_temp.must('CN-5 the carried count is written for the new day',
    pg_temp.owner_counts(format($q$select used from public.app_counts where limit_id = 'app_texts' and counted_for = %L and period_start = %L and period_end = %L$q$,
      v_key, v_day_start, v_day_end)) = 251);

  -- The same start as the row that is over, and a later end (Toronto, then
  -- Panama, on the day the clocks change): that row carries on, with its end moved.
  perform pg_temp.owner_does(format($q$delete from public.app_counts where limit_id = 'app_texts' and counted_for = %L;
    insert into public.app_counts values (%L, 'app_texts', %L, %L, clock_timestamp() - interval '1 second', 250)$q$,
    v_key, v_c1, v_key, v_day_start));
  perform public.app_count_count(v_bot, array['app_texts'], 1);
  perform pg_temp.must('CN-5 a day with the same start carries on in the same row',
    pg_temp.owner_counts(format($q$select count(*) from public.app_counts where limit_id = 'app_texts' and counted_for = %L$q$, v_key)) = 1
    and pg_temp.owner_counts(format($q$select used from public.app_counts where limit_id = 'app_texts' and counted_for = %L and period_end = %L$q$, v_key, v_day_end)) = 251
    and pg_temp.take_is_refused(v_bot, 'app_texts', 1));

  -- A day that begins after the last one ended starts at nothing.
  perform pg_temp.owner_does(format($q$update public.app_counts
       set period_start = %L::timestamptz - interval '1 day', period_end = %L
     where limit_id = 'app_texts' and counted_for = %L$q$, v_day_start, v_day_start, v_key));
  select * into v_row from public.app_count_take(v_bot, array['app_texts'], 1);
  perform pg_temp.must('CN-5 a new day starts at nothing, in the workspace''s zone',
    v_row.used = 1 and not v_row.refused and v_row.resets_at = v_day_end
    and pg_temp.owner_counts(format($q$select count(*) from public.app_counts where limit_id = 'app_texts' and counted_for = %L$q$, v_key)) = 2);

  -- A zone the database does not know is counted as UTC: nothing stops, nothing is let through.
  perform pg_temp.owner_does(format($q$update public.companies set timezone = 'Nowhere/At_All' where id = %L$q$, v_c1));
  perform pg_temp.owner_does($q$delete from public.app_counts where limit_id = 'company_app_texts'$q$);
  select * into v_row from public.app_count_take(v_bot, array['company_app_texts'], 1);
  perform pg_temp.must('CN-5 a zone nobody knows counts by the UTC day',
    v_row.used = 1 and not v_row.refused
    and v_row.resets_at = date_trunc('day', clock_timestamp(), 'UTC') + interval '1 day');
  perform pg_temp.owner_does(format($q$update public.companies set timezone = 'America/Toronto' where id = %L$q$, v_c1));

  -- The hour is the clock's, whatever zone the session is in.
  set local time zone 'Asia/Kathmandu';
  perform pg_temp.owner_does($q$delete from public.app_counts where limit_id = 'proof_changes'$q$);
  select * into v_row from public.app_count_take(v_bot, array['proof_changes'], 1);
  perform pg_temp.must('CN-5 the hour does not follow the session''s zone',
    v_row.resets_at = date_trunc('hour', clock_timestamp(), 'UTC') + interval '1 hour');
  set local time zone 'UTC';

  -- Of yesterday's row and today's, today's is the count.
  perform pg_temp.owner_does($q$delete from public.app_counts where limit_id = 'ai_drafts'$q$);
  perform pg_temp.owner_does(format($q$insert into public.app_counts values
    (%L, 'ai_drafts', 'person:c0ae0000-0000-4000-8000-000000000001', clock_timestamp() - interval '30 hours', clock_timestamp() - interval '6 hours', 50),
    (%L, 'ai_drafts', 'person:c0ae0000-0000-4000-8000-000000000001', clock_timestamp() - interval '6 hours', clock_timestamp() + interval '18 hours', 7)$q$, v_c1, v_c1));
  perform pg_temp.must('CN-5 with two rows for one count, the later one is read',
    pg_temp.owner_counts(format($q$select used from public.app_count_standing(%L, 'ai_drafts', 'person:c0ae0000-0000-4000-8000-000000000001', clock_timestamp())$q$, v_c1)) = 7);

  -- At fixed moments. Toronto's 14 March 2027 is 23 hours long.
  perform pg_temp.owner_does($q$delete from public.app_counts where limit_id = 'company_app_texts'$q$);
  perform pg_temp.must('CN-5 a day that is 23 hours long ends after 23 hours',
    pg_temp.owner_counts(format($q$select count(*) from public.app_count_standing(%L, 'company_app_texts', 'company', '2027-03-14 12:00+00')
      where period_start = '2027-03-14 05:00+00' and period_end = '2027-03-15 04:00+00' and used = 0$q$, v_c1)) = 1);
  -- That day used up, then the workspace moves to Panama, whose day has the same
  -- start and ends an hour later: the same day goes on, and a new one comes after it.
  perform pg_temp.owner_does(format($q$insert into public.app_counts values (%L, 'company_app_texts', 'company', '2027-03-14 05:00+00', '2027-03-15 04:00+00', 500);
    update public.companies set timezone = 'America/Panama' where id = %L$q$, v_c1, v_c1));
  perform pg_temp.must('CN-5 the hour between the two ends of that day belongs to it',
    pg_temp.owner_counts(format($q$select count(*) from public.app_count_standing(%L, 'company_app_texts', 'company', '2027-03-15 04:30+00')
      where period_start = '2027-03-14 05:00+00' and period_end = '2027-03-15 05:00+00' and used = 500$q$, v_c1)) = 1
    and pg_temp.owner_counts(format($q$select count(*) from public.app_count_standing(%L, 'company_app_texts', 'company', '2027-03-15 05:00+00')
      where period_start = '2027-03-15 05:00+00' and used = 0$q$, v_c1)) = 1);
  -- A move east: London's day began before Toronto's ended, so it carries the
  -- count, and the first new count is London's next day.
  perform pg_temp.owner_does(format($q$update public.companies set timezone = 'Europe/London' where id = %L$q$, v_c1));
  perform pg_temp.must('CN-5 a move east gains nothing',
    pg_temp.owner_counts(format($q$select count(*) from public.app_count_standing(%L, 'company_app_texts', 'company', '2027-03-15 04:30+00')
      where period_start = '2027-03-15 00:00+00' and period_end = '2027-03-16 00:00+00' and used = 500$q$, v_c1)) = 1
    and pg_temp.owner_counts(format($q$select count(*) from public.app_count_standing(%L, 'company_app_texts', 'company', '2027-03-16 00:00+00')
      where period_start = '2027-03-16 00:00+00' and used = 0$q$, v_c1)) = 1);
  perform pg_temp.owner_does(format($q$delete from public.app_counts where limit_id = 'company_app_texts';
    update public.companies set timezone = 'America/Toronto' where id = %L$q$, v_c1));

  -- Reading waits for nobody: it takes no lock of its own. Tried on an app
  -- nothing in this transaction has counted for yet.
  v_quiet := pg_temp.bot(v_c1, 'c0ae0000-0000-4000-8000-000000000001', 'Quiet app');
  select count(*) into v_locks from pg_locks where locktype = 'advisory' and pid = pg_backend_pid();
  perform public.app_count_read(v_quiet, array['app_record_changes']);
  perform pg_temp.must('CN-5 a read takes no lock',
    (select count(*) from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()) = v_locks);
  perform public.app_count_take(v_quiet, array['app_record_changes'], 1);
  perform pg_temp.must('CN-5 a take does',
    (select count(*) from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()) = v_locks + 1);

  -- Counts that are over go two days after their end, and no sooner: until then
  -- the last row says where the next day carries on from.
  perform pg_temp.owner_does(format($q$update public.app_counts
       set period_start = clock_timestamp() - interval '2 days 23 hours', period_end = clock_timestamp() - interval '1 day 23 hours'
     where limit_id = 'app_texts' and counted_for = %L and period_end < clock_timestamp()$q$, v_key));
  perform pg_temp.must('CN-5 a day short of two days over is kept', public.app_counts_sweep() = 0);
  perform pg_temp.owner_does(format($q$update public.app_counts
       set period_start = period_start - interval '2 hours', period_end = period_end - interval '2 hours'
     where limit_id = 'app_texts' and counted_for = %L and period_end < clock_timestamp()$q$, v_key));
  perform pg_temp.must('CN-5 the sweep takes the day that ended two days ago, and only that',
    public.app_counts_sweep() = 1
    and pg_temp.owner_counts(format($q$select count(*) from public.app_counts where limit_id = 'app_texts' and counted_for = %L$q$, v_key)) = 1);

  -- A count goes by all four of its names. One that is due takes with it none
  -- that started at the same moment and is not: another workspace's, another
  -- limit's, the whole workspace's.
  perform pg_temp.owner_does(format($q$
    insert into public.app_counts (company_id, limit_id, counted_for, period_start, period_end, used)
    select w.company_id, w.limit_id, w.counted_for, s.at, s.at + w.lasts, 1
      from (select date_trunc('minute', clock_timestamp()) - interval '2 days 30 minutes' as at) s,
           (values (%1$L::uuid, 'app_texts', %3$L, interval '15 minutes'),
                   (%2$L::uuid, 'app_texts', %3$L, interval '1 hour'),
                   (%1$L::uuid, 'app_record_changes', %3$L, interval '1 hour'),
                   (%1$L::uuid, 'app_texts', 'company', interval '1 hour')) w (company_id, limit_id, counted_for, lasts)$q$,
    v_c1, 'c0ae0000-0000-4000-8000-0000000000c2', v_key));
  perform pg_temp.must('CN-5 the sweep takes the one count that is due', public.app_counts_sweep() = 1);
  perform pg_temp.must('CN-5 and none that only started with it', pg_temp.owner_counts(
    $q$select count(*) from public.app_counts where period_end - period_start = interval '1 hour' and used = 1
        and period_start = date_trunc('minute', period_start) and period_start < clock_timestamp() - interval '2 days'$q$) = 3);
  perform pg_temp.owner_does($q$delete from public.app_counts where period_end - period_start = interval '1 hour' and used = 1
        and period_start < clock_timestamp() - interval '2 days'$q$);

  -- A run takes 5,000 and leaves the rest, whichever way the database runs the
  -- choice of rows: once for the statement, or once more for every row it looks at.
  foreach v_way in array array['once', 'for every row'] loop
    perform pg_temp.owner_does(format($q$
      insert into public.app_counts (company_id, limit_id, counted_for, period_start, period_end, used)
      select %L, 'app_texts', %L, date_trunc('hour', clock_timestamp()) - n * interval '1 hour' - interval '3 days',
             date_trunc('hour', clock_timestamp()) - (n - 1) * interval '1 hour' - interval '3 days', 1
        from generate_series(1, 5001) n$q$, v_c1, v_key));
    perform pg_temp.must(format('CN-5 one run takes one bite (chosen %s)', v_way), pg_temp.sweeps('public.app_counts_sweep', v_way) = 5000);
    perform pg_temp.must(format('CN-5 which leaves one for the next (chosen %s)', v_way), pg_temp.sweeps('public.app_counts_sweep', v_way) = 1);
    perform pg_temp.must(format('CN-5 and a run with nothing to do says so (chosen %s)', v_way), pg_temp.sweeps('public.app_counts_sweep', v_way) = 0);
  end loop;
  raise notice 'CN-5 PASSED: a day is the workspace''s own, never cut short and never started early';
end $$;

-- ===========================================================================
-- CN-6. The table holds its own rows to what the function writes, and erasing a
--       workspace takes its counts.
-- ===========================================================================
do $$
declare
  v_c1 constant uuid := 'c0ae0000-0000-4000-8000-0000000000c1';
begin
  perform pg_temp.must('CN-6 a count for a limit not counted here', pg_temp.owner_is_refused(format(
    $q$insert into public.app_counts values (%L, 'connection_requests', 'company', now(), now() + interval '1 hour', 1)$q$, v_c1)));
  perform pg_temp.must('CN-6 a count for somebody the function never writes', pg_temp.owner_is_refused(format(
    $q$insert into public.app_counts values (%L, 'app_texts', 'everyone', now(), now() + interval '1 hour', 1)$q$, v_c1)));
  perform pg_temp.must('CN-6 a count for an app with a name no app has', pg_temp.owner_is_refused(format(
    $q$insert into public.app_counts values (%L, 'app_texts', 'app:Sample Bot', now(), now() + interval '1 hour', 1)$q$, v_c1)));
  perform pg_temp.must('CN-6 a count below nothing', pg_temp.owner_is_refused(format(
    $q$insert into public.app_counts values (%L, 'app_texts', 'company', now(), now() + interval '1 hour', -1)$q$, v_c1)));
  perform pg_temp.must('CN-6 a day longer than a day', pg_temp.owner_is_refused(format(
    $q$insert into public.app_counts values (%L, 'app_texts', 'company', now(), now() + interval '27 hours', 1)$q$, v_c1)));
  perform pg_temp.must('CN-6 a count for a workspace nobody knows', pg_temp.owner_is_refused(
    $q$insert into public.app_counts values ('c0ae0000-0000-4000-8000-0000000000ff', 'app_texts', 'company', now(), now() + interval '1 hour', 1)$q$));
  perform pg_temp.must('CN-6 erasing a workspace names its counts',
    (select pg_get_functiondef(p.oid) like '%''app_counts''%'
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'purge_workspace_step'));
  raise notice 'CN-6 PASSED: the table holds its rows to what the function writes';
end $$;

rollback;
