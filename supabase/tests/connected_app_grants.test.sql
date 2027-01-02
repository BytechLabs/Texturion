-- What an app carries (D275): the request behind Allow, the code and the tokens,
-- and the rules the database holds whatever the server does.
--
-- Run with:
--   docker exec -i supabase_db_Loonext psql -U postgres -d postgres \
--     -v ON_ERROR_STOP=1 -f - < supabase/tests/connected_app_grants.test.sql
\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email) values
  ('c0ab0000-0000-4000-8000-000000000001', 'grants-owner@example.com'),
  ('c0ab0000-0000-4000-8000-000000000002', 'grants-crew@example.com'),
  ('c0ab0000-0000-4000-8000-000000000003', 'grants-gone@example.com'),
  ('c0ab0000-0000-4000-8000-000000000004', 'grants-other-owner@example.com');
insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at) values
  ('c0ab0000-0000-4000-8000-0000000000c1', 'Sample Heating',
   'c0ab0000-0000-4000-8000-000000000001', 'US', '415', now()),
  ('c0ab0000-0000-4000-8000-0000000000c2', 'Sample Plumbing',
   'c0ab0000-0000-4000-8000-000000000004', 'US', '415', now());
insert into public.company_members (company_id, user_id, role, deactivated_at) values
  ('c0ab0000-0000-4000-8000-0000000000c1', 'c0ab0000-0000-4000-8000-000000000001', 'owner', null),
  ('c0ab0000-0000-4000-8000-0000000000c1', 'c0ab0000-0000-4000-8000-000000000002', 'member', null),
  ('c0ab0000-0000-4000-8000-0000000000c1', 'c0ab0000-0000-4000-8000-000000000003', 'admin', now()),
  ('c0ab0000-0000-4000-8000-0000000000c2', 'c0ab0000-0000-4000-8000-000000000004', 'owner', null);
insert into public.phone_numbers (id, company_id, provisioning_key, country, number_e164, status) values
  ('c0ab0000-0000-4000-8000-0000000000b1', 'c0ab0000-0000-4000-8000-0000000000c1', 'pk-c0ab-1', 'US', '+14155550321', 'active'),
  ('c0ab0000-0000-4000-8000-0000000000b2', 'c0ab0000-0000-4000-8000-0000000000c1', 'pk-c0ab-2', 'US', '+14155550322', 'active'),
  ('c0ab0000-0000-4000-8000-0000000000b3', 'c0ab0000-0000-4000-8000-0000000000c2', 'pk-c0ab-3', 'US', '+14155550323', 'active');
-- These workspaces let crew connect apps of their own, and hold the highest
-- numbers of how many one person connects, so the tests below can reach them.
update public.companies set crew_apps_enabled = true
 where id in ('c0ab0000-0000-4000-8000-0000000000c1', 'c0ab0000-0000-4000-8000-0000000000c2');
insert into public.app_limit_rows (limit_id, applies_to, company_id, value, reason)
select l, 'company', w.id, public.app_limit_highest(l), 'sample: a workspace that counts to the highest number'
  from unnest(array['new_connections', 'ai_connections_at_once']) l, public.companies w
 where w.id in ('c0ab0000-0000-4000-8000-0000000000c1', 'c0ab0000-0000-4000-8000-0000000000c2');


-- Does the database refuse this statement? It is run as the server runs it.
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

-- The server cannot read or change the two tables, so the test looks and lets
-- time pass as their owner.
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

create function pg_temp.owner_says(p_sql text) returns text
language plpgsql security definer as $$
declare
  v text;
begin
  execute p_sql into v;
  return v;
end $$;

create function pg_temp.owner_counts(p_sql text) returns bigint
language plpgsql security definer as $$
declare
  v bigint;
begin
  execute p_sql into v;
  return v;
end $$;

-- Sample values: what a hash and a PKCE challenge look like, made from a word.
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

create function pg_temp.verifier_of(p_word text) returns text
language sql as $$ select rpad(p_word, 43, 'x') $$;

create function pg_temp.challenge_of(p_word text) returns text
language sql as $$
  select translate(rtrim(encode(sha256(convert_to(pg_temp.verifier_of(p_word), 'UTF8')), 'base64'), '='), '+/', '-_')
$$;

-- A request as the server stores it once it has checked the app.
-- Each from a ticket of its own, made now, in the first workspace unless another is named.
create function pg_temp.opens(p_app text, p_scopes text[], p_for_person boolean, p_person uuid, p_word text,
                              p_company uuid default 'c0ab0000-0000-4000-8000-0000000000c1')
returns uuid
language sql as $$
  select public.app_allow_open(
    p_app, 'https://' || p_app || '.example/client.json', 'https://' || p_app || '.example/callback',
    p_scopes, pg_temp.challenge_of(p_word),
    case when p_for_person then 'mcp' else 'public_api' end, 'sample-state', p_for_person, p_person,
    p_company, pg_temp.hash_of('ticket ' || gen_random_uuid()::text), clock_timestamp())
$$;

-- The same call as text, with some of what it says changed, for the tests that
-- change one thing. Nothing changed stores a request.
create function pg_temp.open_call(p_changed jsonb) returns text
language sql as $$
  select format(
    'select public.app_allow_open(%L, %L, %L, %L::text[], %L, %L, %L, %L::boolean, %L::uuid, %L::uuid, %L, %s)',
    v ->> 'app', v ->> 'client', v ->> 'back', v ->> 'scopes', v ->> 'challenge', v ->> 'audience',
    v ->> 'state', v ->> 'for_person', v ->> 'person', v ->> 'company', v ->> 'ticket', v ->> 'asked_at')
    from (select jsonb_build_object(
            'app', 'sample_ai', 'client', 'https://sample.example/c', 'back', 'https://sample.example/cb',
            'scopes', '{contacts:read}', 'challenge', pg_temp.challenge_of('x'), 'audience', 'mcp',
            'state', 'sample-state', 'for_person', 'true',
            'person', 'c0ab0000-0000-4000-8000-000000000001',
            'company', 'c0ab0000-0000-4000-8000-0000000000c1',
            'ticket', pg_temp.hash_of('ticket ' || gen_random_uuid()::text),
            'asked_at', 'clock_timestamp()') || p_changed as v) one
$$;

-- What the database says when it refuses this, or that it took it.
create function pg_temp.says(p_sql text) returns text
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when check_violation then
    return sqlerrm;
  end;
  return 'took it';
end $$;

-- Allow, then the code for a pair of tokens. Returns the connection.
create function pg_temp.connects(p_app text, p_scopes text[], p_for_person boolean, p_person uuid, p_company uuid, p_word text)
returns uuid
language plpgsql as $$
declare
  v_request uuid := pg_temp.opens(p_app, p_scopes, p_for_person, p_person, p_word, p_company);
  v_connection uuid;
  v_status text;
begin
  select connection_id into v_connection
    from pg_temp.press(v_request, p_person, p_company, true, null, pg_temp.hash_of(p_word || ' code'));
  select status into v_status
    from public.app_code_redeem(
      pg_temp.hash_of(p_word || ' code'), 'https://' || p_app || '.example/client.json',
      'https://' || p_app || '.example/callback', pg_temp.verifier_of(p_word),
      case when p_for_person then 'mcp' else 'public_api' end,
      pg_temp.hash_of(p_word || ' access'), pg_temp.hash_of(p_word || ' refresh'));
  if v_status is distinct from 'issued' then
    raise exception 'connects(%): the code gave %', p_word, v_status;
  end if;
  return v_connection;
end $$;

create function pg_temp.holds(p_word text, p_audience text) returns boolean
language sql as $$
  select exists (select 1 from public.app_token_holder(pg_temp.hash_of(p_word), p_audience))
$$;

set local role service_role;

-- ===========================================================================
-- CG-1. The server holds nothing on the two tables, and nobody else does.
-- ===========================================================================
do $$
declare
  v_table text;
  v_role text;
begin
  foreach v_table in array array['app_allow_requests', 'app_tokens'] loop
    perform pg_temp.must_refuse('CG-1 the server reads ' || v_table, format('select 1 from public.%I limit 1', v_table));
    perform pg_temp.must_refuse('CG-1 the server empties ' || v_table, format('delete from public.%I', v_table));
    foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
      perform pg_temp.must('CG-1 ' || v_role || ' holds nothing on ' || v_table,
        not has_table_privilege(v_role, 'public.' || v_table, 'select, insert, update, delete, truncate'));
      perform pg_temp.must('CG-1 ' || v_role || ' reads no column of ' || v_table,
        not has_any_column_privilege(v_role, 'public.' || v_table, 'select, insert, update'));
    end loop;
  end loop;
  perform pg_temp.must_refuse('CG-1 the server writes a token itself',
    $q$insert into public.app_tokens (connection_id, company_id, kind, audience, token_hash, issued_at, expires_at)
       values (gen_random_uuid(), 'c0ab0000-0000-4000-8000-0000000000c1', 'access', 'mcp', repeat('a', 64), now(), now() + interval '1 hour')$q$);
  perform pg_temp.must('CG-1 nobody signed in as a customer can call these',
    not has_function_privilege('authenticated', 'public.app_allow(uuid, uuid, uuid, uuid, boolean, uuid[], text)', 'execute')
    and not has_function_privilege('anon', 'public.app_token_holder(text, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.app_code_redeem(text, text, text, text, text, text, text)', 'execute')
    and not has_function_privilege('anon', 'public.app_token_refresh(text, text, text, text, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.app_allow_open(text, text, text, text[], text, text, text, boolean, uuid, uuid, text, timestamptz)', 'execute')
    and not has_function_privilege('anon', 'public.app_tokens_sweep()', 'execute'));
  -- A connection: the server takes away and stops, and nothing more.
  perform pg_temp.must_refuse('CG-1 the server writes a connection itself',
    $q$insert into public.app_connections (company_id, registered_app, connected_by, scopes)
       values ('c0ab0000-0000-4000-8000-0000000000c1', 'sample_bot', 'c0ab0000-0000-4000-8000-000000000001', array['contacts:read'])$q$);
  perform pg_temp.must('CG-1 the server cannot write the stamp of a press, or whose a connection is',
    not has_table_privilege('service_role', 'public.app_connections', 'insert')
    and not has_table_privilege('service_role', 'public.app_connections', 'update')
    and not has_table_privilege('service_role', 'public.app_connections', 'delete')
    and not has_column_privilege('service_role', 'public.app_connections', 'granted_at', 'update')
    and not has_column_privilege('service_role', 'public.app_connections', 'granted_by', 'update')
    and not has_column_privilege('service_role', 'public.app_connections', 'company_id', 'update')
    and not has_column_privilege('service_role', 'public.app_connections', 'person_id', 'update')
    and not has_column_privilege('service_role', 'public.app_connections', 'registered_app', 'update')
    and not has_column_privilege('service_role', 'public.app_connections', 'company_app_id', 'update')
    and not has_column_privilege('service_role', 'public.app_connections', 'connected_by', 'update')
    and not has_column_privilege('service_role', 'public.app_connections', 'connected_at', 'update')
    and not has_column_privilege('service_role', 'public.app_connections', 'id', 'update'));
  perform pg_temp.must('CG-1 the server can still take away and stop',
    has_column_privilege('service_role', 'public.app_connections', 'scopes', 'update')
    and has_column_privilege('service_role', 'public.app_connections', 'expires_at', 'update')
    and has_column_privilege('service_role', 'public.app_connections', 'all_numbers', 'update')
    and has_column_privilege('service_role', 'public.app_connections', 'disconnected_at', 'update')
    and has_table_privilege('service_role', 'public.app_connections', 'select'));
  perform pg_temp.must('CG-1 a pause, and when it was lifted, are a step''s to write',
    not has_column_privilege('service_role', 'public.app_connections', 'paused_at', 'update')
    and not has_column_privilege('service_role', 'public.app_connections', 'paused_by', 'update')
    and not has_column_privilege('service_role', 'public.app_connections', 'turned_on_at', 'update')
    and not has_column_privilege('service_role', 'public.app_connections', 'turned_on_by', 'update'));
  raise notice 'CG-1 PASSED: the tables are reached through the functions only';
end $$;

-- ===========================================================================
-- CG-2. A request is stored once, for one person, for ten minutes.
-- ===========================================================================
do $$
declare
  v_owner constant uuid := 'c0ab0000-0000-4000-8000-000000000001';
  v_crew  constant uuid := 'c0ab0000-0000-4000-8000-000000000002';
  v_gone  constant uuid := 'c0ab0000-0000-4000-8000-000000000003';
  v_other constant uuid := 'c0ab0000-0000-4000-8000-000000000004';
  v_c1    constant uuid := 'c0ab0000-0000-4000-8000-0000000000c1';
  v_c2    constant uuid := 'c0ab0000-0000-4000-8000-0000000000c2';
  v_request uuid;
  v_newest uuid;
  v_late text;
  v_ahead text;
  v_ahead_id uuid;
  v_first uuid;
  v_again uuid;
  v_n int;
begin
  v_request := pg_temp.opens('sample_ai', array['contacts:read'], true, v_owner, 'two');
  perform pg_temp.must('CG-2 the person it is for reads it',
    (select count(*) from public.app_allow_read(v_request, v_owner, v_c1)) = 1);
  perform pg_temp.must('CG-2 it lasts ten minutes',
    (select expires_at - clock_timestamp() from public.app_allow_read(v_request, v_owner, v_c1))
      between interval '9 minutes' and interval '10 minutes');
  perform pg_temp.must('CG-2 nobody else reads it',
    (select count(*) from public.app_allow_read(v_request, v_crew, v_c1)) = 0);
  perform pg_temp.must('CG-2 it is read in the workspace it was stored in and in no other',
    (select count(*) from public.app_allow_read(v_request, v_owner, v_c2)) = 0
    and (select count(*) from public.app_allow_read(v_request, v_owner, null)) = 0);
  perform pg_temp.must_refuse('CG-2 somebody else allows it', format(
    $q$select pg_temp.press(%L, %L, %L, true, null, %L)$q$, v_request, v_crew, v_c1, pg_temp.hash_of('two code')));

  -- One thing wrong at a time. The call they change is a good one.
  perform pg_temp.must('CG-2 the call the next tests change stores a request',
    pg_temp.says(pg_temp.open_call('{}')) = 'took it');
  perform pg_temp.must_refuse('CG-2 a return address that is not https',
    pg_temp.open_call('{"back": "http://sample.example/cb"}'));
  perform pg_temp.must_refuse('CG-2 a challenge that is not a SHA-256', pg_temp.open_call('{"challenge": "plain"}'));
  perform pg_temp.must_refuse('CG-2 an app for one person asking for the public API',
    pg_temp.open_call('{"audience": "public_api"}'));
  perform pg_temp.must_refuse('CG-2 a place that does not exist', pg_temp.open_call('{"audience": "everywhere"}'));
  perform pg_temp.must_refuse('CG-2 permissions that are not a list of names',
    pg_temp.open_call('{"scopes": "{everything}"}'));
  perform pg_temp.must_refuse('CG-2 an app whose id is not one', pg_temp.open_call('{"app": "Sample AI"}'));
  perform pg_temp.must('CG-2 a request for nobody, in no workspace, with no value of the app''s, from no ticket or made at no time',
    pg_temp.says(pg_temp.open_call('{"person": null}')) = 'this request is incomplete'
    and pg_temp.says(pg_temp.open_call('{"company": null}')) = 'this request is incomplete'
    and pg_temp.says(pg_temp.open_call('{"state": null}')) = 'this request is incomplete'
    and pg_temp.says(pg_temp.open_call('{"ticket": null}')) = 'this request is incomplete'
    and pg_temp.says(pg_temp.open_call('{"asked_at": "null"}')) = 'this request is incomplete');
  perform pg_temp.must('CG-2 a ticket that is not the hash of one',
    pg_temp.says(pg_temp.open_call('{"ticket": "ticket"}')) = 'this request is incomplete'
    and pg_temp.says(pg_temp.open_call(jsonb_build_object('ticket', upper(pg_temp.hash_of('capitals'))))) = 'this request is incomplete');

  -- Who stores one, and where.
  perform pg_temp.must('CG-2 anybody in the workspace stores one, whatever they may do there',
    pg_temp.says(pg_temp.open_call(jsonb_build_object('person', v_crew))) = 'took it');
  perform pg_temp.must('CG-2 somebody who was taken off the team, or was never on it, stores none',
    pg_temp.says(pg_temp.open_call(jsonb_build_object('person', v_gone))) = 'this person may not allow that here'
    and pg_temp.says(pg_temp.open_call(jsonb_build_object('person', v_other))) = 'this person may not allow that here'
    and pg_temp.says(pg_temp.open_call(jsonb_build_object('company', v_c2))) = 'this person may not allow that here');
  perform pg_temp.owner_does(format('update public.companies set deleted_at = now() where id = %L', v_c1));
  perform pg_temp.must('CG-2 nobody stores one in a workspace that was closed',
    pg_temp.says(pg_temp.open_call('{}')) = 'this person may not allow that here');
  perform pg_temp.owner_does(format('update public.companies set deleted_at = null where id = %L', v_c1));

  -- The ten minutes run from when the link was made, not from when it was stored.
  v_late := pg_temp.hash_of('ticket made nine minutes ago');
  execute pg_temp.open_call(jsonb_build_object(
    'ticket', v_late, 'asked_at', $q$clock_timestamp() - interval '9 minutes'$q$));
  perform pg_temp.must('CG-2 a link made nine minutes ago has one minute left',
    pg_temp.owner_counts(format(
      $q$select count(*) from public.app_allow_requests
          where ticket_hash = %L and expires_at - created_at between interval '59 seconds' and interval '1 minute'$q$, v_late)) = 1);
  perform pg_temp.must('CG-2 a link made ten minutes ago stores nothing',
    pg_temp.says(pg_temp.open_call(jsonb_build_object('asked_at', $q$clock_timestamp() - interval '10 minutes'$q$)))
      = 'this request can no longer be answered');
  -- Two clocks: the server's may be a little ahead of this one, and no more.
  v_ahead := pg_temp.hash_of('ticket from a clock that is ahead');
  execute pg_temp.open_call(jsonb_build_object(
    'ticket', v_ahead, 'asked_at', $q$clock_timestamp() + interval '30 seconds'$q$)) into v_ahead_id;
  perform pg_temp.must('CG-2 a link from a clock a little ahead lasts ten minutes from now and no longer',
    pg_temp.owner_counts(format(
      $q$select count(*) from public.app_allow_requests
          where ticket_hash = %L and expires_at - created_at = interval '10 minutes'$q$, v_ahead)) = 1);
  perform pg_temp.must('CG-2 a link from further ahead than two clocks differ stores nothing',
    pg_temp.says(pg_temp.open_call(jsonb_build_object('asked_at', $q$clock_timestamp() + interval '31 seconds'$q$)))
      = 'this request is incomplete');

  -- A ticket stores one request. Whoever stored it finds it again while it waits.
  v_first := pg_temp.owner_says(format('select id from public.app_allow_requests where ticket_hash = %L', v_late));
  execute pg_temp.open_call(jsonb_build_object('ticket', v_late)) into v_again;
  perform pg_temp.must('CG-2 the same person storing a ticket again gets the request they stored, and no second one',
    v_again = v_first
    and pg_temp.owner_counts(format('select count(*) from public.app_allow_requests where ticket_hash = %L', v_late)) = 1);
  perform pg_temp.must('CG-2 nobody else stores it, and the same person in no other workspace',
    pg_temp.says(pg_temp.open_call(jsonb_build_object('ticket', v_late, 'person', v_crew))) = 'this request can no longer be answered'
    and pg_temp.says(pg_temp.open_call(jsonb_build_object('ticket', v_late, 'person', v_other, 'company', v_c2))) = 'this request can no longer be answered');
  -- In two workspaces at once, so that "the same person" alone is not enough.
  perform pg_temp.owner_does(format(
    $q$insert into public.company_members (company_id, user_id, role) values (%L, %L, 'admin')$q$, v_c2, v_owner));
  perform pg_temp.must('CG-2 the same person in another workspace of theirs does not get it either',
    pg_temp.says(pg_temp.open_call(jsonb_build_object('ticket', v_late, 'company', v_c2))) = 'this request can no longer be answered');
  perform pg_temp.owner_does(format(
    'delete from public.company_members where company_id = %L and user_id = %L', v_c2, v_owner));
  -- Found again only by somebody who is still on the team: that is asked before anything is looked for.
  perform pg_temp.owner_does(format(
    'update public.company_members set deactivated_at = null where company_id = %L and user_id = %L', v_c1, v_gone));
  execute pg_temp.open_call(jsonb_build_object('ticket', pg_temp.hash_of('two-left ticket'), 'person', v_gone)) into v_again;
  perform pg_temp.owner_does(format(
    'update public.company_members set deactivated_at = now() where company_id = %L and user_id = %L', v_c1, v_gone));
  perform pg_temp.must('CG-2 somebody taken off the team does not get the request they stored',
    v_again is not null
    and pg_temp.says(pg_temp.open_call(jsonb_build_object('ticket', pg_temp.hash_of('two-left ticket'), 'person', v_gone)))
      = 'this person may not allow that here');
  -- Found again only while it waits: not once its time is over, and not once it is answered.
  perform pg_temp.owner_does(format(
    $q$update public.app_allow_requests set created_at = created_at - interval '2 minutes', expires_at = expires_at - interval '2 minutes' where ticket_hash = %L$q$, v_late));
  perform pg_temp.must('CG-2 a ticket whose request ran out stores nothing more, for the same person either',
    pg_temp.says(pg_temp.open_call(jsonb_build_object('ticket', v_late))) = 'this request can no longer be answered');
  perform public.app_allow_refuse(v_ahead_id, v_owner, v_c1);
  perform pg_temp.must('CG-2 nor does a ticket whose request was answered',
    pg_temp.says(pg_temp.open_call(jsonb_build_object('ticket', v_ahead))) = 'this request can no longer be answered');
  perform pg_temp.must('CG-2 and the table holds that by itself', pg_temp.owner_is_refused(format(
    $q$insert into public.app_allow_requests
         (registered_app, client_id, redirect_uri, scopes, code_challenge, audience, state, for_person, person_id,
          asked_in, ticket_hash, created_at, expires_at)
       select registered_app, client_id, redirect_uri, scopes, code_challenge, audience, state, for_person, person_id,
              asked_in, ticket_hash, created_at, expires_at
         from public.app_allow_requests where ticket_hash = %L$q$, v_late)));
  perform pg_temp.must('CG-2 a request has a ticket and a workspace, or neither',
    pg_temp.owner_is_refused(format('update public.app_allow_requests set asked_in = null where ticket_hash = %L', v_late))
    and pg_temp.owner_is_refused(format('update public.app_allow_requests set ticket_hash = null where ticket_hash = %L', v_late))
    and pg_temp.owner_is_refused(format($q$update public.app_allow_requests set ticket_hash = 'short' where ticket_hash = %L$q$, v_late)));
  -- A request from before there were tickets has no workspace, and is read in none.
  perform pg_temp.owner_does(format(
    $q$insert into public.app_allow_requests
         (id, registered_app, client_id, redirect_uri, scopes, code_challenge, audience, state, for_person, person_id,
          created_at, expires_at)
       select 'c0ab0000-0000-4000-8000-0000000000e1', registered_app, client_id, redirect_uri, scopes, code_challenge,
              audience, state, for_person, person_id, created_at, expires_at
         from public.app_allow_requests where id = %L$q$, v_request));
  perform pg_temp.must('CG-2 a request stored without a workspace is read in none',
    pg_temp.owner_counts($q$select count(*) from public.app_allow_requests
                             where id = 'c0ab0000-0000-4000-8000-0000000000e1' and asked_in is null
                               and answered_at is null and expires_at > clock_timestamp()$q$) = 1
    and (select count(*) from public.app_allow_read('c0ab0000-0000-4000-8000-0000000000e1', v_owner, null)) = 0
    and (select count(*) from public.app_allow_read('c0ab0000-0000-4000-8000-0000000000e1', v_owner, v_c1)) = 0);
  perform pg_temp.owner_does(format('delete from public.app_allow_requests where id <> %L', v_request));

  -- Ten wait at once for one person. One more takes the place of the oldest, so
  -- the list cannot be filled to keep somebody from connecting.
  for v_n in 2 .. 10 loop
    perform pg_temp.opens('sample_ai', array['contacts:read'], true, v_owner, 'two-' || v_n);
  end loop;
  perform pg_temp.opens('sample_ai', array['contacts:read'], true, v_crew, 'two-crew');
  v_newest := pg_temp.opens('sample_ai', array['contacts:read'], true, v_owner, 'two-11');
  perform pg_temp.must('CG-2 ten wait for one person, however many are opened',
    pg_temp.owner_counts(format(
      'select count(*) from public.app_allow_requests where person_id = %L and answered_at is null', v_owner)) = 10);
  perform pg_temp.must('CG-2 the eleventh took the place of the oldest',
    (select count(*) from public.app_allow_read(v_request, v_owner, v_c1)) = 0
    and (select count(*) from public.app_allow_read(v_newest, v_owner, v_c1)) = 1);
  -- Kept, so that its ticket stays used.
  perform pg_temp.must('CG-2 the one that lost its place is kept as refused, and its ticket stays used',
    pg_temp.owner_counts(format(
      'select count(*) from public.app_allow_requests where id = %L and allowed is false and answered_at is not null', v_request)) = 1
    and pg_temp.says(pg_temp.open_call(jsonb_build_object('ticket', pg_temp.owner_says(format(
          'select ticket_hash from public.app_allow_requests where id = %L', v_request)))))
        = 'this request can no longer be answered');
  perform pg_temp.must('CG-2 and nobody else lost one',
    pg_temp.owner_counts(format(
      'select count(*) from public.app_allow_requests where person_id = %L and answered_at is null', v_crew)) = 1);
  v_request := v_newest;

  -- Ten minutes later.
  perform pg_temp.owner_does(format(
    $q$update public.app_allow_requests set created_at = created_at - interval '11 minutes', expires_at = expires_at - interval '11 minutes' where person_id = %L$q$, v_owner));
  perform pg_temp.must('CG-2 a request that ran out is not shown',
    (select count(*) from public.app_allow_read(v_request, v_owner, v_c1)) = 0);
  perform pg_temp.must_refuse('CG-2 a request that ran out is allowed', format(
    $q$select pg_temp.press(%L, %L, %L, true, null, %L)$q$, v_request, v_owner, v_c1, pg_temp.hash_of('two code')));
  perform pg_temp.must('CG-2 a request that ran out is refused by nobody',
    (select count(*) from public.app_allow_refuse(v_request, v_owner, v_c1)) = 0);
  -- One that ran out holds no place: the next one opened marks it, and the nine
  -- newest that can still be answered are the ones that stay.
  perform pg_temp.opens('sample_ai', array['contacts:read'], true, v_owner, 'two-after');
  perform pg_temp.must('CG-2 those that ran out wait no more once another is opened',
    pg_temp.owner_counts(format(
      'select count(*) from public.app_allow_requests where person_id = %L and answered_at is null', v_owner)) = 1);
  -- An answered request is not shown again.
  v_request := pg_temp.opens('sample_ai', array['contacts:read'], true, v_owner, 'two-12');
  perform public.app_allow_refuse(v_request, v_owner, v_c1);
  perform pg_temp.must('CG-2 an answered request is not shown again',
    (select count(*) from public.app_allow_read(v_request, v_owner, v_c1)) = 0);
  perform pg_temp.owner_does('delete from public.app_allow_requests');
  raise notice 'CG-2 PASSED: a request is stored whole, for one person, for ten minutes';
end $$;

-- ===========================================================================
-- CG-3. Allow: who may press it, what it makes, and that it takes the stored
--       request and nothing else.
-- ===========================================================================
do $$
declare
  v_owner constant uuid := 'c0ab0000-0000-4000-8000-000000000001';
  v_crew  constant uuid := 'c0ab0000-0000-4000-8000-000000000002';
  v_gone  constant uuid := 'c0ab0000-0000-4000-8000-000000000003';
  v_other constant uuid := 'c0ab0000-0000-4000-8000-000000000004';
  v_c1    constant uuid := 'c0ab0000-0000-4000-8000-0000000000c1';
  v_c2    constant uuid := 'c0ab0000-0000-4000-8000-0000000000c2';
  v_request uuid;
  v_connection uuid;
  v_again uuid;
  v_back record;
  v_row public.app_connections;
  v_n int;
begin
  -- A bot for the workspace is let in by somebody who runs it: a crew member
  -- stores no request for one, and presses none that they stored as an admin.
  perform pg_temp.must('CG-3 a crew member stores no request for a bot',
    pg_temp.says(pg_temp.open_call(jsonb_build_object(
      'app', 'sample_bot', 'for_person', 'false', 'audience', 'public_api', 'person', v_crew)))
      = 'this person may not allow that here');
  perform pg_temp.owner_does(format(
    $q$update public.company_members set role = 'admin' where company_id = %L and user_id = %L$q$, v_c1, v_crew));
  v_request := pg_temp.opens('sample_bot', array['messages:send', 'contacts:read'], false, v_crew, 'three-crew');
  perform pg_temp.owner_does(format(
    $q$update public.company_members set role = 'member' where company_id = %L and user_id = %L$q$, v_c1, v_crew));
  perform pg_temp.must('CG-3 a crew member allows a bot',
    pg_temp.says(format($q$select pg_temp.press(%L, %L, %L, true, null, %L)$q$,
      v_request, v_crew, v_c1, pg_temp.hash_of('three-crew code'))) = 'this person may not allow that here');
  -- Taken off the team between opening the page and pressing.
  perform pg_temp.owner_does(format(
    'update public.company_members set deactivated_at = null where company_id = %L and user_id = %L', v_c1, v_gone));
  v_request := pg_temp.opens('sample_bot', array['messages:send'], false, v_gone, 'three-gone');
  perform pg_temp.owner_does(format(
    'update public.company_members set deactivated_at = now() where company_id = %L and user_id = %L', v_c1, v_gone));
  perform pg_temp.must_refuse('CG-3 somebody who left allows a bot', format(
    $q$select pg_temp.press(%L, %L, %L, true, null, %L)$q$, v_request, v_gone, v_c1, pg_temp.hash_of('three-gone code')));
  v_request := pg_temp.opens('sample_bot', array['messages:send'], false, v_other, 'three-other', v_c2);
  perform pg_temp.must_refuse('CG-3 another workspace''s owner allows a bot here', format(
    $q$select pg_temp.press(%L, %L, %L, true, null, %L)$q$, v_request, v_other, v_c1, pg_temp.hash_of('three-other code')));

  v_request := pg_temp.opens('sample_bot', array['messages:send', 'contacts:read'], false, v_owner, 'three');
  perform pg_temp.must_refuse('CG-3 a code hash that is not one', format(
    $q$select pg_temp.press(%L, %L, %L, true, null, 'abc')$q$, v_request, v_owner, v_c1));
  perform pg_temp.must_refuse('CG-3 every number and a list of some', format(
    $q$select pg_temp.press(%L, %L, %L, true, array['c0ab0000-0000-4000-8000-0000000000b1']::uuid[], %L)$q$,
    v_request, v_owner, v_c1, pg_temp.hash_of('three code')));
  perform pg_temp.must_refuse('CG-3 another workspace''s number', format(
    $q$select pg_temp.press(%L, %L, %L, false, array['c0ab0000-0000-4000-8000-0000000000b3']::uuid[], %L)$q$,
    v_request, v_owner, v_c1, pg_temp.hash_of('three code')));
  perform pg_temp.must_refuse('CG-3 a workspace the person is not in', format(
    $q$select pg_temp.press(%L, %L, %L, true, null, %L)$q$, v_request, v_owner, v_c2, pg_temp.hash_of('three code')));
  -- 201 times a number that is the workspace's own, so only the length is wrong.
  perform pg_temp.must_refuse('CG-3 a longer list of numbers than is taken', format(
    $q$select pg_temp.press(%L, %L, %L, false,
         (select array_agg('c0ab0000-0000-4000-8000-0000000000b1'::uuid) from generate_series(1, 201)), %L)$q$,
    v_request, v_owner, v_c1, pg_temp.hash_of('three code')));
  perform pg_temp.must_refuse('CG-3 a number that is nothing', format(
    $q$select pg_temp.press(%L, %L, %L, false, array[null]::uuid[], %L)$q$, v_request, v_owner, v_c1, pg_temp.hash_of('three code')));
  -- A closed workspace allows nothing.
  perform pg_temp.owner_does(format('update public.companies set deleted_at = now() where id = %L', v_c1));
  perform pg_temp.must_refuse('CG-3 Allow in a closed workspace', format(
    $q$select pg_temp.press(%L, %L, %L, true, null, %L)$q$, v_request, v_owner, v_c1, pg_temp.hash_of('three code')));
  perform pg_temp.owner_does(format('update public.companies set deleted_at = null where id = %L', v_c1));
  perform pg_temp.must('CG-3 a refused try leaves the request to be answered',
    (select count(*) from public.app_allow_read(v_request, v_owner, v_c1)) = 1);

  select * into v_back from pg_temp.press(
    v_request, v_owner, v_c1, false,
    array['c0ab0000-0000-4000-8000-0000000000b1', 'c0ab0000-0000-4000-8000-0000000000b1']::uuid[],
    pg_temp.hash_of('three code'));
  v_connection := v_back.connection_id;
  select * into v_row from public.app_connections where id = v_connection;
  perform pg_temp.must('CG-3 Allow hands back the stored return address and the app''s own value',
    v_back.redirect_uri = 'https://sample_bot.example/callback' and v_back.state = 'sample-state');
  perform pg_temp.must('CG-3 the connection is the stored request''s',
    v_row.company_id = v_c1 and v_row.registered_app = 'sample_bot' and v_row.person_id is null
    and v_row.connected_by = v_owner and v_row.granted_by = v_owner
    and v_row.scopes = array['messages:send', 'contacts:read'] and not v_row.all_numbers
    and v_row.expires_at is null);
  perform pg_temp.must('CG-3 it has the one number picked, once',
    (select count(*) from public.app_connection_numbers where connection_id = v_connection) = 1);
  perform pg_temp.must('CG-3 the workspace''s history says who allowed what',
    (select count(*) from public.audit_log
      where company_id = v_c1 and action = 'app_connection.allowed' and actor_user_id = v_owner
        and target_id = v_connection::text and (before ->> 'first_time')::boolean
        and after ->> 'app' = 'sample_bot') = 1);
  perform pg_temp.must_refuse('CG-3 a request allowed twice', format(
    $q$select pg_temp.press(%L, %L, %L, true, null, %L)$q$, v_request, v_owner, v_c1, pg_temp.hash_of('three more')));
  perform pg_temp.must('CG-3 a request allowed is not refused after',
    (select count(*) from public.app_allow_refuse(v_request, v_owner, v_c1)) = 0);

  -- The other button.
  v_request := pg_temp.opens('sample_bot', array['messages:send'], false, v_owner, 'three-no');
  perform pg_temp.must('CG-3 only its person refuses a request',
    (select count(*) from public.app_allow_refuse(v_request, v_crew, v_c1)) = 0);
  perform pg_temp.must('CG-3 No hands back the return address',
    (select redirect_uri from public.app_allow_refuse(v_request, v_owner, v_c1)) = 'https://sample_bot.example/callback');
  perform pg_temp.must_refuse('CG-3 a request refused, then allowed', format(
    $q$select pg_temp.press(%L, %L, %L, true, null, %L)$q$, v_request, v_owner, v_c1, pg_temp.hash_of('three-no code')));

  -- Allowed again: the same connection, holding what the new page showed, and
  -- nothing it carried before.
  perform public.app_code_redeem(
    pg_temp.hash_of('three code'), 'https://sample_bot.example/client.json', 'https://sample_bot.example/callback',
    pg_temp.verifier_of('three'), 'public_api', pg_temp.hash_of('three access'), pg_temp.hash_of('three refresh'));
  perform pg_temp.must('CG-3 the first tokens work', pg_temp.holds('three access', 'public_api'));
  v_request := pg_temp.opens('sample_bot', array['contacts:read'], false, v_owner, 'three-again');
  select connection_id into v_again from pg_temp.press(v_request, v_owner, v_c1, true, null, pg_temp.hash_of('three-again code'));
  select * into v_row from public.app_connections where id = v_connection;
  perform pg_temp.must('CG-3 allowed again is the same connection', v_again = v_connection);
  perform pg_temp.must('CG-3 it holds what the new page showed',
    v_row.scopes = array['contacts:read'] and v_row.all_numbers
    and (select count(*) from public.app_connection_numbers where connection_id = v_connection) = 0);
  perform pg_temp.must('CG-3 what it carried before has stopped', not pg_temp.holds('three access', 'public_api'));
  perform pg_temp.must('CG-3 the old refresh token gets nothing',
    (select status from public.app_token_refresh(pg_temp.hash_of('three refresh'), 'sample_bot', 'public_api',
       pg_temp.hash_of('three a2'), pg_temp.hash_of('three r2'))) = 'refused');

  -- An app for one person: for that person, to look and draft, for 90 days.
  v_request := pg_temp.opens('sample_ai', array['contacts:read', 'messages:send'], true, v_crew, 'three-send');
  perform pg_temp.must_refuse('CG-3 an app for one person that sends', format(
    $q$select pg_temp.press(%L, %L, %L, true, null, %L)$q$, v_request, v_crew, v_c1, pg_temp.hash_of('three-send code')));
  perform pg_temp.must('CG-3 a person''s connection written with a permission to change', pg_temp.owner_is_refused(format(
    $q$insert into public.app_connections (company_id, registered_app, person_id, connected_by, scopes)
       values (%L, 'sample_ai', %L, %L, array['contacts:write'])$q$, v_c1, v_crew, v_crew)));
  v_request := pg_temp.opens('sample_ai', array['contacts:read', 'drafts:write'], true, v_crew, 'three-ai');
  select connection_id into v_again from pg_temp.press(v_request, v_crew, v_c1, true, null, pg_temp.hash_of('three-ai code'));
  select * into v_row from public.app_connections where id = v_again;
  perform pg_temp.must('CG-3 a crew member connects an app for themselves',
    v_row.person_id = v_crew and v_row.connected_by = v_crew and v_row.scopes = array['contacts:read', 'drafts:write']);
  perform pg_temp.must('CG-3 a person''s app ends 90 days after the press',
    v_row.expires_at = v_row.granted_at + interval '90 days');
  perform pg_temp.must('CG-3 a person''s app given a permission to send later, even with a stamp', pg_temp.owner_is_refused(format(
    $q$update public.app_connections set scopes = array['messages:send'], granted_by = %L, granted_at = clock_timestamp() where id = %L$q$,
    v_crew, v_again)));
  perform pg_temp.must_refuse('CG-3 the server gives a connection more with a stamp of its own', format(
    $q$update public.app_connections set scopes = scopes || array['calls:read'], granted_at = clock_timestamp() where id = %L$q$, v_again));
  perform pg_temp.must_refuse('CG-3 the server gives a connection more with no stamp', format(
    $q$update public.app_connections set scopes = scopes || array['calls:read'] where id = %L$q$, v_again));
  perform pg_temp.must_refuse('CG-3 the server gives a connection more time', format(
    $q$update public.app_connections set expires_at = expires_at + interval '1 day' where id = %L$q$, v_again));
  -- Taking away is the server's to do.
  update public.app_connections set scopes = array['contacts:read'], expires_at = expires_at - interval '1 day' where id = v_again;
  perform pg_temp.owner_does(format(
    $q$update public.app_connections set expires_at = null, granted_by = %L, granted_at = clock_timestamp() where id = %L$q$, v_crew, v_again));
  perform pg_temp.must('CG-3 a person''s app is never without an end',
    (select expires_at = granted_at + interval '90 days' from public.app_connections where id = v_again));
  perform pg_temp.owner_does(format(
    $q$update public.app_connections set expires_at = now() + interval '200 days', granted_by = %L, granted_at = clock_timestamp() where id = %L$q$, v_crew, v_again));
  perform pg_temp.must('CG-3 nor with an end further off than 90 days',
    (select expires_at = granted_at + interval '90 days' from public.app_connections where id = v_again));

  -- Allowed again when it has a day left: 90 new days, by the press.
  reset role;
  alter table public.app_connections disable trigger app_connections_rules;
  alter table public.app_connections disable trigger app_connections_rules_then_ends;
  update public.app_connections set expires_at = clock_timestamp() + interval '1 day' where id = v_again;
  alter table public.app_connections enable trigger app_connections_rules;
  alter table public.app_connections enable trigger app_connections_rules_then_ends;
  set local role service_role;
  v_request := pg_temp.opens('sample_ai', array['contacts:read'], true, v_crew, 'three-ai-again');
  perform pg_temp.press(v_request, v_crew, v_c1, true, null, pg_temp.hash_of('three-ai-again code'));
  perform pg_temp.must('CG-3 allowed again, a person''s app has 90 new days',
    (select expires_at = granted_at + interval '90 days' from public.app_connections where id = v_again));

  -- What holds if the server's own, lower numbers do not: ten at once for one person.
  for v_n in 2 .. public.app_limit_highest('ai_connections_at_once') loop
    perform pg_temp.connects('sample_ai_' || v_n, array['contacts:read'], true, v_crew, v_c1, 'three-many-' || v_n);
  end loop;
  v_request := pg_temp.opens('sample_ai_11', array['contacts:read'], true, v_crew, 'three-many-11');
  perform pg_temp.must_refuse('CG-3 one app too many for one person', format(
    $q$select pg_temp.press(%L, %L, %L, true, null, %L)$q$, v_request, v_crew, v_c1, pg_temp.hash_of('three-many-11 code')));
  -- Allowing one of them again is not one more.
  v_request := pg_temp.opens('sample_ai_2', array['contacts:read'], true, v_crew, 'three-many-2b');
  perform pg_temp.press(v_request, v_crew, v_c1, true, null, pg_temp.hash_of('three-many-2b code'));
  -- One that ran out holds no place.
  reset role;
  alter table public.app_connections disable trigger app_connections_rules;
  alter table public.app_connections disable trigger app_connections_rules_then_ends;
  update public.app_connections set expires_at = clock_timestamp() - interval '1 second'
   where person_id = v_crew and registered_app = 'sample_ai_3';
  alter table public.app_connections enable trigger app_connections_rules;
  alter table public.app_connections enable trigger app_connections_rules_then_ends;
  set local role service_role;
  v_request := pg_temp.opens('sample_ai_11', array['contacts:read'], true, v_crew, 'three-many-11b');
  perform pg_temp.press(v_request, v_crew, v_c1, true, null, pg_temp.hash_of('three-many-11b code'));
  -- And it does not come back as one more than the ceiling.
  v_request := pg_temp.opens('sample_ai_3', array['contacts:read'], true, v_crew, 'three-many-3b');
  perform pg_temp.must_refuse('CG-3 an app that ran out, allowed again into a full list', format(
    $q$select pg_temp.press(%L, %L, %L, true, null, %L)$q$, v_request, v_crew, v_c1, pg_temp.hash_of('three-many-3b code')));
  -- Nor does a disconnect taken back: one is disconnected, the one that ran out
  -- takes its place with the same request, and the list is full again.
  update public.app_connections set disconnected_at = now(), disconnected_by = v_crew
   where person_id = v_crew and registered_app = 'sample_ai_2' and disconnected_at is null returning id into v_again;
  perform pg_temp.press(v_request, v_crew, v_c1, true, null, pg_temp.hash_of('three-many-3b code'));
  perform pg_temp.must_refuse('CG-3 a disconnect taken back into a full list', format(
    $q$update public.app_connections set disconnected_at = null where id = %L$q$, v_again));
  -- With room, it is taken back as before.
  update public.app_connections set disconnected_at = now(), disconnected_by = v_crew
   where person_id = v_crew and registered_app = 'sample_ai_4' and disconnected_at is null;
  update public.app_connections set disconnected_at = null where id = v_again;
  -- And twenty new ones in a day, whatever became of them.
  reset role;
  alter table public.app_connections disable trigger app_connections_rules;
  update public.app_connections set disconnected_at = now() - interval '1 hour' where person_id = v_crew;
  alter table public.app_connections enable trigger app_connections_rules;
  set local role service_role;
  for v_n in 12 .. public.app_limit_highest('new_connections') loop
    v_request := pg_temp.opens('sample_ai_' || v_n, array['contacts:read'], true, v_crew, 'three-day-' || v_n);
    select connection_id into v_again from pg_temp.press(v_request, v_crew, v_c1, true, null, pg_temp.hash_of('three-day-' || v_n || ' code'));
    update public.app_connections set disconnected_at = now(), disconnected_by = v_crew where id = v_again;
  end loop;
  v_request := pg_temp.opens('sample_ai_21', array['contacts:read'], true, v_crew, 'three-day-21');
  perform pg_temp.must_refuse('CG-3 one new connection too many in a day', format(
    $q$select pg_temp.press(%L, %L, %L, true, null, %L)$q$, v_request, v_crew, v_c1, pg_temp.hash_of('three-day-21 code')));
  raise notice 'CG-3 PASSED: Allow is pressed by the right person, makes what the stored request says, and ends what came before';
end $$;

-- ===========================================================================
-- CG-4. A code works once, for sixty seconds, for the app that was given it.
-- ===========================================================================
do $$
declare
  v_owner constant uuid := 'c0ab0000-0000-4000-8000-000000000001';
  v_c1    constant uuid := 'c0ab0000-0000-4000-8000-0000000000c1';
  v_client constant text := 'https://sample_four.example/client.json';
  v_back   constant text := 'https://sample_four.example/callback';
  v_request uuid;
  v_connection uuid;
  v_got record;
  v_try text[];
  v_odd text;
begin
  -- Each wrong try is refused, and the code is spent by it.
  foreach v_try slice 1 in array array[
    ['another app',            'https://other.example/client.json', v_back, pg_temp.verifier_of('four'), 'public_api'],
    ['another return address', v_client, 'https://sample_four.example/callback2', pg_temp.verifier_of('four'), 'public_api'],
    ['the wrong secret',       v_client, v_back, pg_temp.verifier_of('guess'), 'public_api'],
    ['a secret too short',     v_client, v_back, 'four', 'public_api'],
    ['the challenge itself as the secret', v_client, v_back, pg_temp.challenge_of('four'), 'public_api'],
    ['another place',          v_client, v_back, pg_temp.verifier_of('four'), 'mcp']
  ] loop
    perform pg_temp.owner_does('delete from public.app_allow_requests');
    v_request := pg_temp.opens('sample_four', array['contacts:read'], false, v_owner, 'four');
    select connection_id into v_connection from pg_temp.press(v_request, v_owner, v_c1, true, null, pg_temp.hash_of('four code'));
    perform pg_temp.must('CG-4 a code with ' || v_try[1],
      (select status from public.app_code_redeem(pg_temp.hash_of('four code'), v_try[2], v_try[3], v_try[4], v_try[5],
         pg_temp.hash_of('four access'), pg_temp.hash_of('four refresh'))) = 'refused');
    perform pg_temp.must('CG-4 the code is spent by a try with ' || v_try[1],
      (select status from public.app_code_redeem(pg_temp.hash_of('four code'), v_client, v_back, pg_temp.verifier_of('four'), 'public_api',
         pg_temp.hash_of('four access'), pg_temp.hash_of('four refresh'))) = 'refused');
    perform pg_temp.must('CG-4 nothing was given out for ' || v_try[1],
      pg_temp.owner_counts(format('select count(*) from public.app_tokens where connection_id = %L', v_connection)) = 0);
  end loop;

  -- A secret of the wrong shape is refused even when it is the one the challenge
  -- was made from.
  foreach v_odd in array array[rpad('four', 42, 'x'), rpad('four', 129, 'x'), rpad('four+', 43, 'x'), rpad('four ', 43, 'x')] loop
    perform pg_temp.owner_does('delete from public.app_allow_requests');
    v_request := public.app_allow_open('sample_four', v_client, v_back, array['contacts:read'],
      translate(rtrim(encode(sha256(convert_to(v_odd, 'UTF8')), 'base64'), '='), '+/', '-_'),
      'public_api', 'sample-state', false, v_owner, v_c1,
      pg_temp.hash_of('ticket ' || gen_random_uuid()::text), clock_timestamp());
    perform pg_temp.press(v_request, v_owner, v_c1, true, null, pg_temp.hash_of('four code'));
    perform pg_temp.must('CG-4 a secret of ' || length(v_odd) || ' characters, or outside the alphabet',
      (select status from public.app_code_redeem(pg_temp.hash_of('four code'), v_client, v_back, v_odd, 'public_api',
         pg_temp.hash_of('four access'), pg_temp.hash_of('four refresh'))) = 'refused');
  end loop;
  -- The longest and the shortest that are taken.
  foreach v_odd in array array[rpad('four', 43, 'x'), rpad('four-._~', 128, 'x')] loop
    perform pg_temp.owner_does('delete from public.app_allow_requests');
    v_request := public.app_allow_open('sample_four', v_client, v_back, array['contacts:read'],
      translate(rtrim(encode(sha256(convert_to(v_odd, 'UTF8')), 'base64'), '='), '+/', '-_'),
      'public_api', 'sample-state', false, v_owner, v_c1,
      pg_temp.hash_of('ticket ' || gen_random_uuid()::text), clock_timestamp());
    perform pg_temp.press(v_request, v_owner, v_c1, true, null, pg_temp.hash_of('four code'));
    perform pg_temp.must('CG-4 a secret of ' || length(v_odd) || ' characters is taken',
      (select status from public.app_code_redeem(pg_temp.hash_of('four code'), v_client, v_back, v_odd, 'public_api',
         pg_temp.hash_of('four shape ' || length(v_odd)), pg_temp.hash_of('four shape r ' || length(v_odd)))) = 'issued');
  end loop;

  -- Sixty seconds.
  perform pg_temp.owner_does('delete from public.app_allow_requests');
  v_request := pg_temp.opens('sample_four', array['contacts:read'], false, v_owner, 'four');
  perform pg_temp.press(v_request, v_owner, v_c1, true, null, pg_temp.hash_of('four code'));
  perform pg_temp.must('CG-4 a code lasts sixty seconds',
    pg_temp.owner_counts($q$select count(*) from public.app_allow_requests
      where code_expires_at - answered_at = interval '60 seconds'$q$) = 1);
  perform pg_temp.owner_does($q$update public.app_allow_requests set code_expires_at = clock_timestamp() - interval '1 second'$q$);
  perform pg_temp.must('CG-4 a code a minute old',
    (select status from public.app_code_redeem(pg_temp.hash_of('four code'), v_client, v_back, pg_temp.verifier_of('four'), 'public_api',
       pg_temp.hash_of('four access'), pg_temp.hash_of('four refresh'))) = 'refused');

  -- A connection that no longer stands gives nothing for its code.
  perform pg_temp.owner_does('delete from public.app_allow_requests');
  v_request := pg_temp.opens('sample_four', array['contacts:read'], false, v_owner, 'four');
  select connection_id into v_connection from pg_temp.press(v_request, v_owner, v_c1, true, null, pg_temp.hash_of('four code'));
  update public.app_connections set disconnected_at = now(), disconnected_by = v_owner where id = v_connection;
  perform pg_temp.must('CG-4 a code for a connection that was disconnected meanwhile',
    (select status from public.app_code_redeem(pg_temp.hash_of('four code'), v_client, v_back, pg_temp.verifier_of('four'), 'public_api',
       pg_temp.hash_of('four access'), pg_temp.hash_of('four refresh'))) = 'refused');
  update public.app_connections set disconnected_at = null where id = v_connection;

  -- A hash that is already kept is not taken, and the try stays spent.
  perform pg_temp.owner_does('delete from public.app_allow_requests');
  v_request := pg_temp.opens('sample_four', array['contacts:read'], false, v_owner, 'four');
  perform pg_temp.press(v_request, v_owner, v_c1, true, null, pg_temp.hash_of('four code'));
  perform pg_temp.must('CG-4 a token hash that is already kept',
    (select status from public.app_code_redeem(pg_temp.hash_of('four code'), v_client, v_back, pg_temp.verifier_of('four'), 'public_api',
       pg_temp.hash_of('three access'), pg_temp.hash_of('four refresh'))) = 'refused'
    and pg_temp.owner_counts(format('select count(*) from public.app_tokens where token_hash = %L', pg_temp.hash_of('three access'))) = 1);
  perform pg_temp.must('CG-4 and the code is spent by it',
    (select status from public.app_code_redeem(pg_temp.hash_of('four code'), v_client, v_back, pg_temp.verifier_of('four'), 'public_api',
       pg_temp.hash_of('four access'), pg_temp.hash_of('four refresh'))) = 'refused');

  -- The same hash for both tokens, or something that is not a hash.
  perform pg_temp.owner_does('delete from public.app_allow_requests');
  v_request := pg_temp.opens('sample_four', array['contacts:read'], false, v_owner, 'four');
  perform pg_temp.press(v_request, v_owner, v_c1, true, null, pg_temp.hash_of('four code'));
  perform pg_temp.must('CG-4 one hash for both tokens',
    (select status from public.app_code_redeem(pg_temp.hash_of('four code'), v_client, v_back, pg_temp.verifier_of('four'), 'public_api',
       pg_temp.hash_of('four access'), pg_temp.hash_of('four access'))) = 'refused');
  perform pg_temp.must('CG-4 a token that is not hashed',
    (select status from public.app_code_redeem(pg_temp.hash_of('four code'), v_client, v_back, pg_temp.verifier_of('four'), 'public_api',
       'lnx_app_sample', pg_temp.hash_of('four refresh'))) = 'refused');

  -- The right try.
  select * into v_got from public.app_code_redeem(pg_temp.hash_of('four code'), v_client, v_back, pg_temp.verifier_of('four'), 'public_api',
    pg_temp.hash_of('four access'), pg_temp.hash_of('four refresh'));
  perform pg_temp.must('CG-4 the right app with the right secret gets its tokens',
    v_got.status = 'issued' and v_got.scopes = array['contacts:read']
    and v_got.access_expires_at - clock_timestamp() between interval '59 minutes' and interval '1 hour');
  perform pg_temp.must('CG-4 the access token works where it was issued for',
    pg_temp.holds('four access', 'public_api') and not pg_temp.holds('four access', 'mcp'));
  perform pg_temp.must('CG-4 a refresh token and a code open no door',
    not pg_temp.holds('four refresh', 'public_api') and not pg_temp.holds('four code', 'public_api'));
  perform pg_temp.must('CG-4 the access token is kept with an hour to live',
    pg_temp.owner_counts(format(
      $q$select count(*) from public.app_tokens where token_hash = %L and kind = 'access' and expires_at - issued_at = interval '1 hour'$q$,
      pg_temp.hash_of('four access'))) = 1);
  perform pg_temp.must('CG-4 the refresh token lasts thirty days unused',
    pg_temp.owner_counts(format(
      $q$select count(*) from public.app_tokens where token_hash = %L and kind = 'refresh' and expires_at - issued_at = interval '30 days'$q$,
      pg_temp.hash_of('four refresh'))) = 1);

  -- A second try with the same code ends what the first one got.
  perform pg_temp.must('CG-4 a code used twice',
    (select status from public.app_code_redeem(pg_temp.hash_of('four code'), v_client, v_back, pg_temp.verifier_of('four'), 'public_api',
       pg_temp.hash_of('four a2'), pg_temp.hash_of('four r2'))) = 'refused');
  perform pg_temp.must('CG-4 what the first try got has stopped',
    not pg_temp.holds('four access', 'public_api')
    and (select status from public.app_token_refresh(pg_temp.hash_of('four refresh'), 'sample_four', 'public_api',
           pg_temp.hash_of('four a3'), pg_temp.hash_of('four r3'))) = 'refused');

  -- Once the code would have run out anyway, a second try is only refused: what
  -- was seen in an address bar does not stop the app later.
  v_request := pg_temp.opens('sample_four', array['contacts:read'], false, v_owner, 'four-late');
  perform pg_temp.press(v_request, v_owner, v_c1, true, null, pg_temp.hash_of('four-late code'));
  perform public.app_code_redeem(pg_temp.hash_of('four-late code'), v_client, v_back, pg_temp.verifier_of('four-late'), 'public_api',
    pg_temp.hash_of('four-late access'), pg_temp.hash_of('four-late refresh'));
  perform pg_temp.owner_does(format(
    $q$update public.app_allow_requests set code_expires_at = clock_timestamp() - interval '1 second' where id = %L$q$, v_request));
  perform pg_temp.must('CG-4 a spent code tried again after its minute',
    (select status from public.app_code_redeem(pg_temp.hash_of('four-late code'), v_client, v_back, pg_temp.verifier_of('four-late'), 'public_api',
       pg_temp.hash_of('four a5'), pg_temp.hash_of('four r5'))) = 'refused');
  perform pg_temp.must('CG-4 and it ended nothing', pg_temp.holds('four-late access', 'public_api'));

  -- An older code tried again takes nothing from a newer press on Allow.
  v_request := pg_temp.opens('sample_four', array['contacts:read'], false, v_owner, 'four-b');
  perform pg_temp.press(v_request, v_owner, v_c1, true, null, pg_temp.hash_of('four-b code'));
  perform public.app_code_redeem(pg_temp.hash_of('four-b code'), v_client, v_back, pg_temp.verifier_of('four-b'), 'public_api',
    pg_temp.hash_of('four-b access'), pg_temp.hash_of('four-b refresh'));
  perform public.app_code_redeem(pg_temp.hash_of('four code'), v_client, v_back, pg_temp.verifier_of('four'), 'public_api',
    pg_temp.hash_of('four a4'), pg_temp.hash_of('four r4'));
  perform pg_temp.must('CG-4 an old code tried again ends nothing newer', pg_temp.holds('four-b access', 'public_api'));

  -- A code from an earlier press stops at the next press.
  v_request := pg_temp.opens('sample_four', array['contacts:read'], false, v_owner, 'four-c');
  perform pg_temp.press(v_request, v_owner, v_c1, true, null, pg_temp.hash_of('four-c code'));
  v_request := pg_temp.opens('sample_four', array['contacts:read'], false, v_owner, 'four-d');
  perform pg_temp.press(v_request, v_owner, v_c1, true, null, pg_temp.hash_of('four-d code'));
  perform pg_temp.must('CG-4 the code of an earlier press',
    (select status from public.app_code_redeem(pg_temp.hash_of('four-c code'), v_client, v_back, pg_temp.verifier_of('four-c'), 'public_api',
       pg_temp.hash_of('four-c access'), pg_temp.hash_of('four-c refresh'))) = 'refused');
  raise notice 'CG-4 PASSED: a code works once, for a minute, for the app, address and secret it was made for';
end $$;

-- ===========================================================================
-- CG-5. A refresh token works once. A second use ends the connection.
-- ===========================================================================
do $$
declare
  v_owner constant uuid := 'c0ab0000-0000-4000-8000-000000000001';
  v_c1    constant uuid := 'c0ab0000-0000-4000-8000-0000000000c1';
  v_connection uuid;
  v_old uuid;
  v_got record;
begin
  v_connection := pg_temp.connects('sample_five', array['contacts:read'], false, v_owner, v_c1, 'five');
  perform pg_temp.must('CG-5 another app presents it',
    (select status from public.app_token_refresh(pg_temp.hash_of('five refresh'), 'sample_four', 'public_api',
       pg_temp.hash_of('five a2'), pg_temp.hash_of('five r2'))) = 'refused');
  perform pg_temp.must('CG-5 no app named',
    (select status from public.app_token_refresh(pg_temp.hash_of('five refresh'), null, 'public_api',
       pg_temp.hash_of('five a2'), pg_temp.hash_of('five r2'))) = 'refused');
  perform pg_temp.must('CG-5 presented for another place',
    (select status from public.app_token_refresh(pg_temp.hash_of('five refresh'), 'sample_five', 'mcp',
       pg_temp.hash_of('five a2'), pg_temp.hash_of('five r2'))) = 'refused');
  perform pg_temp.must('CG-5 an access token presented as a refresh token',
    (select status from public.app_token_refresh(pg_temp.hash_of('five access'), 'sample_five', 'public_api',
       pg_temp.hash_of('five a2'), pg_temp.hash_of('five r2'))) = 'refused');
  perform pg_temp.must('CG-5 a token hash that is already kept',
    (select status from public.app_token_refresh(pg_temp.hash_of('five refresh'), 'sample_five', 'public_api',
       pg_temp.hash_of('five access'), pg_temp.hash_of('five r2'))) = 'refused');
  perform pg_temp.must('CG-5 a refused try spends nothing', pg_temp.holds('five access', 'public_api'));

  select * into v_got from public.app_token_refresh(pg_temp.hash_of('five refresh'), 'sample_five', 'public_api',
    pg_temp.hash_of('five a2'), pg_temp.hash_of('five r2'));
  perform pg_temp.must('CG-5 the right app gets the next pair',
    v_got.status = 'issued' and v_got.connection_id = v_connection and v_got.scopes = array['contacts:read']);
  perform pg_temp.must('CG-5 the earlier access token stops and the new one works',
    not pg_temp.holds('five access', 'public_api') and pg_temp.holds('five a2', 'public_api'));
  perform pg_temp.must('CG-5 the new pair is kept with an hour and thirty days to live',
    pg_temp.owner_counts(format(
      $q$select count(*) from public.app_tokens
          where (token_hash = %L and kind = 'access' and expires_at - issued_at = interval '1 hour')
             or (token_hash = %L and kind = 'refresh' and expires_at - issued_at = interval '30 days')$q$,
      pg_temp.hash_of('five a2'), pg_temp.hash_of('five r2'))) = 2);

  -- The same request sent again within seconds: refused, and nothing ends.
  perform pg_temp.must('CG-5 a refresh sent twice in a row',
    (select status from public.app_token_refresh(pg_temp.hash_of('five refresh'), 'sample_five', 'public_api',
       pg_temp.hash_of('five a2b'), pg_temp.hash_of('five r2b'))) = 'refused');
  perform pg_temp.must('CG-5 and the connection stands', pg_temp.holds('five a2', 'public_api'));
  perform pg_temp.must('CG-5 the workspace''s history says a request came twice',
    (select count(*) from public.audit_log
      where company_id = v_c1 and action = 'app_connection.refresh_sent_twice'
        and target_id = v_connection::text and actor_user_id is null) = 1);
  perform pg_temp.must('CG-5 that window is three seconds', public.app_lifetime('refresh_sent_twice') = interval '3 seconds');
  -- Again, and again with the wrong app named: still refused, and the history
  -- gets one line an hour for one connection, however often it happens.
  perform public.app_token_refresh(pg_temp.hash_of('five refresh'), 'sample_five', 'public_api',
    pg_temp.hash_of('five a2c'), pg_temp.hash_of('five r2c'));
  perform public.app_token_refresh(pg_temp.hash_of('five refresh'), 'sample_four', 'mcp',
    pg_temp.hash_of('five a2d'), pg_temp.hash_of('five r2d'));
  perform pg_temp.must('CG-5 a request sent many times fills no history',
    (select count(*) from public.audit_log
      where company_id = v_c1 and action = 'app_connection.refresh_sent_twice' and target_id = v_connection::text) = 1
    and pg_temp.holds('five a2', 'public_api'));
  perform pg_temp.owner_does(format(
    $q$update public.app_tokens set used_at = used_at - interval '4 seconds' where token_hash = %L$q$, pg_temp.hash_of('five refresh')));

  -- Thirty days unused.
  perform pg_temp.owner_does(format(
    $q$update public.app_tokens set expires_at = clock_timestamp() - interval '1 second' where token_hash = %L$q$, pg_temp.hash_of('five r2')));
  perform pg_temp.must('CG-5 a refresh token past its end',
    (select status from public.app_token_refresh(pg_temp.hash_of('five r2'), 'sample_five', 'public_api',
       pg_temp.hash_of('five a3'), pg_temp.hash_of('five r3'))) = 'refused');
  perform pg_temp.must('CG-5 and the connection still stands', pg_temp.holds('five a2', 'public_api'));

  -- A used token from before the last press on Allow, or past its own end, is
  -- from another time: refused, and nothing ends.
  v_old := pg_temp.connects('sample_five_old', array['contacts:read'], false, v_owner, v_c1, 'five-old');
  perform public.app_token_refresh(pg_temp.hash_of('five-old refresh'), 'sample_five_old', 'public_api',
    pg_temp.hash_of('five-old a2'), pg_temp.hash_of('five-old r2'));
  perform pg_temp.owner_does(format(
    $q$update public.app_tokens set used_at = used_at - interval '1 hour' where token_hash = %L$q$, pg_temp.hash_of('five-old refresh')));
  perform pg_temp.connects('sample_five_old', array['contacts:read'], false, v_owner, v_c1, 'five-new');
  perform pg_temp.must('CG-5 a used token from before the last press on Allow',
    (select status from public.app_token_refresh(pg_temp.hash_of('five-old refresh'), 'sample_five_old', 'public_api',
       pg_temp.hash_of('five-old a3'), pg_temp.hash_of('five-old r3'))) = 'refused');
  perform pg_temp.must('CG-5 it ended nothing of the new press',
    pg_temp.holds('five-new access', 'public_api')
    and (select disconnected_at is null from public.app_connections where id = v_old));
  perform public.app_token_refresh(pg_temp.hash_of('five-new refresh'), 'sample_five_old', 'public_api',
    pg_temp.hash_of('five-new a2'), pg_temp.hash_of('five-new r2'));
  perform pg_temp.owner_does(format(
    $q$update public.app_tokens set used_at = used_at - interval '40 days', expires_at = clock_timestamp() - interval '1 day' where token_hash = %L$q$,
    pg_temp.hash_of('five-new refresh')));
  perform pg_temp.must('CG-5 a used token past its own end',
    (select status from public.app_token_refresh(pg_temp.hash_of('five-new refresh'), 'sample_five_old', 'public_api',
       pg_temp.hash_of('five-new a3'), pg_temp.hash_of('five-new r3'))) = 'refused');
  perform pg_temp.must('CG-5 it ended nothing either',
    pg_temp.holds('five-new a2', 'public_api')
    and (select disconnected_at is null from public.app_connections where id = v_old));

  -- The first one again, later: a copy exists.
  perform pg_temp.must('CG-5 a refresh token used twice',
    (select status from public.app_token_refresh(pg_temp.hash_of('five refresh'), 'sample_five', 'public_api',
       pg_temp.hash_of('five a4'), pg_temp.hash_of('five r4'))) = 'refused');
  perform pg_temp.must('CG-5 the connection ended, by nobody''s press',
    (select disconnected_at is not null and disconnected_by is null from public.app_connections where id = v_connection));
  perform pg_temp.must('CG-5 everything it carried has stopped', not pg_temp.holds('five a2', 'public_api'));
  perform pg_temp.must('CG-5 the workspace''s history says why',
    (select count(*) from public.audit_log
      where company_id = v_c1 and action = 'app_connection.ended' and target_id = v_connection::text
        and actor_user_id is null and after ->> 'because' = 'token_used_twice') = 1);
  -- Taking the ending back does not bring the tokens back.
  update public.app_connections set disconnected_at = null where id = v_connection;
  perform pg_temp.must('CG-5 a connection brought back carries nothing', not pg_temp.holds('five a2', 'public_api'));
  raise notice 'CG-5 PASSED: a refresh token works once, and a second use ends the connection';
end $$;

-- ===========================================================================
-- CG-6. A token is good only while everything behind it is.
-- ===========================================================================
do $$
declare
  v_owner constant uuid := 'c0ab0000-0000-4000-8000-000000000001';
  v_crew  constant uuid := 'c0ab0000-0000-4000-8000-000000000002';
  v_other constant uuid := 'c0ab0000-0000-4000-8000-000000000004';
  v_c1    constant uuid := 'c0ab0000-0000-4000-8000-0000000000c1';
  v_c2    constant uuid := 'c0ab0000-0000-4000-8000-0000000000c2';
  v_bot uuid;
  v_ai uuid;
  v_far uuid;
  v_app uuid;
  v_own uuid;
  v_mine uuid;
  v_holder record;
begin
  -- The day's count of new connections is not what this part is about.
  reset role;
  alter table public.app_connections disable trigger app_connections_rules;
  update public.app_connections set connected_at = connected_at - interval '2 days' where connected_by = v_crew;
  alter table public.app_connections enable trigger app_connections_rules;
  set local role service_role;

  v_bot := pg_temp.connects('sample_six', array['contacts:read', 'messages:send'], false, v_owner, v_c1, 'six-bot');
  v_ai  := pg_temp.connects('sample_six_ai', array['contacts:read'], true, v_crew, v_c1, 'six-ai');
  v_far := pg_temp.connects('sample_six', array['contacts:read'], false, v_other, v_c2, 'six-far');

  select * into v_holder from public.app_token_holder(pg_temp.hash_of('six-bot access'), 'public_api');
  perform pg_temp.must('CG-6 a token answers with its own connection and workspace',
    v_holder.connection_id = v_bot and v_holder.company_id = v_c1 and v_holder.registered_app = 'sample_six'
    and v_holder.person_id is null and v_holder.scopes = array['contacts:read', 'messages:send']
    and v_holder.all_numbers and not v_holder.paused and v_holder.kind = 'access' and v_holder.number_ids is null);
  select * into v_holder from public.app_token_holder(pg_temp.hash_of('six-far access'), 'public_api');
  perform pg_temp.must('CG-6 the same app in another workspace answers with that workspace',
    v_holder.connection_id = v_far and v_holder.company_id = v_c2);
  select * into v_holder from public.app_token_holder(pg_temp.hash_of('six-ai access'), 'mcp');
  perform pg_temp.must('CG-6 a person''s app answers with its person', v_holder.person_id = v_crew);
  perform pg_temp.must('CG-6 something that is not a hash finds nobody',
    not exists (select 1 from public.app_token_holder('%', 'public_api'))
    and not exists (select 1 from public.app_token_holder(null, 'public_api'))
    and not exists (select 1 from public.app_token_holder(pg_temp.hash_of('six-bot access'), null)));

  -- Paused: the token still answers, with nothing it may do.
  perform pg_temp.owner_does(format(
    $q$update public.app_connections set paused_at = now(), paused_by = %L where id = %L$q$, v_owner, v_bot));
  select * into v_holder from public.app_token_holder(pg_temp.hash_of('six-bot access'), 'public_api');
  perform pg_temp.must('CG-6 a paused connection may do nothing',
    v_holder.paused and v_holder.scopes = '{}'::text[] and not v_holder.all_numbers
    and v_holder.number_ids = '{}'::uuid[]);
  perform pg_temp.owner_does(format(
    $q$update public.app_connections set paused_at = null, paused_by = null, turned_on_by = %L where id = %L$q$,
    v_owner, v_bot));

  -- Disconnected: off at the press, back on when the press is taken back.
  update public.app_connections set disconnected_at = now(), disconnected_by = v_owner where id = v_bot;
  perform pg_temp.must('CG-6 a disconnected app''s token', not pg_temp.holds('six-bot access', 'public_api'));
  perform pg_temp.must('CG-6 a disconnected app refreshes nothing',
    (select status from public.app_token_refresh(pg_temp.hash_of('six-bot refresh'), 'sample_six', 'public_api',
       pg_temp.hash_of('six a2'), pg_temp.hash_of('six r2'))) = 'refused');
  perform pg_temp.must('CG-6 a refused refresh was not a use', pg_temp.owner_counts(format(
    $q$select count(*) from public.app_tokens where token_hash = %L and used_at is null and ended_at is null$q$,
    pg_temp.hash_of('six-bot refresh'))) = 1);
  update public.app_connections set disconnected_at = null where id = v_bot;
  perform pg_temp.must('CG-6 the press taken back', pg_temp.holds('six-bot access', 'public_api'));

  -- The token's own end, and the connection's.
  perform pg_temp.owner_does(format(
    $q$update public.app_tokens set expires_at = clock_timestamp() - interval '1 second' where token_hash = %L$q$, pg_temp.hash_of('six-bot access')));
  perform pg_temp.must('CG-6 an access token an hour old', not pg_temp.holds('six-bot access', 'public_api'));
  perform pg_temp.owner_does(format(
    $q$update public.app_tokens set expires_at = clock_timestamp() + interval '1 hour' where token_hash = %L$q$, pg_temp.hash_of('six-bot access')));
  reset role;
  alter table public.app_connections disable trigger app_connections_rules;
  alter table public.app_connections disable trigger app_connections_rules_then_ends;
  update public.app_connections set expires_at = clock_timestamp() - interval '1 second' where id = v_ai;
  alter table public.app_connections enable trigger app_connections_rules;
  alter table public.app_connections enable trigger app_connections_rules_then_ends;
  set local role service_role;
  perform pg_temp.must('CG-6 a person''s app 90 days after the press', not pg_temp.holds('six-ai access', 'mcp'));
  perform pg_temp.must('CG-6 and it refreshes nothing',
    (select status from public.app_token_refresh(pg_temp.hash_of('six-ai refresh'), 'sample_six_ai', 'mcp',
       pg_temp.hash_of('six a3'), pg_temp.hash_of('six r3'))) = 'refused');
  reset role;
  alter table public.app_connections disable trigger app_connections_rules;
  alter table public.app_connections disable trigger app_connections_rules_then_ends;
  update public.app_connections set expires_at = clock_timestamp() + interval '1 day' where id = v_ai;
  alter table public.app_connections enable trigger app_connections_rules;
  alter table public.app_connections enable trigger app_connections_rules_then_ends;
  perform pg_temp.must('CG-6 with time left it works', pg_temp.holds('six-ai access', 'mcp'));

  -- The person leaves the team.
  update public.company_members set deactivated_at = now() where company_id = v_c1 and user_id = v_crew;
  perform pg_temp.must('CG-6 the app of somebody who left', not pg_temp.holds('six-ai access', 'mcp'));
  update public.company_members set deactivated_at = null where company_id = v_c1 and user_id = v_crew;
  perform pg_temp.must('CG-6 back on the team', pg_temp.holds('six-ai access', 'mcp'));

  -- Crew apps switched off: a crew member's app is held the way a paused one
  -- is. Its token still answers, with nothing it may do.
  set local role service_role;
  v_mine := pg_temp.connects('sample_six_ai', array['contacts:read'], true, v_owner, v_c1, 'six-owner-ai');
  perform pg_temp.owner_does(format('update public.companies set crew_apps_enabled = false where id = %L', v_c1));
  select * into v_holder from public.app_token_holder(pg_temp.hash_of('six-ai access'), 'mcp');
  perform pg_temp.must('CG-6 a crew member''s app may do nothing with crew apps off',
    v_holder.connection_id = v_ai and v_holder.paused and v_holder.scopes = '{}'::text[]
    and not v_holder.all_numbers and v_holder.number_ids = '{}'::uuid[]);
  select * into v_holder from public.app_token_holder(pg_temp.hash_of('six-owner-ai access'), 'mcp');
  perform pg_temp.must('CG-6 the owner''s own app works on: the switch is for crew',
    v_holder.connection_id = v_mine and not v_holder.paused and v_holder.scopes = array['contacts:read']);
  select * into v_holder from public.app_token_holder(pg_temp.hash_of('six-bot access'), 'public_api');
  perform pg_temp.must('CG-6 and so does a bot, which is nobody''s',
    not v_holder.paused and v_holder.scopes = array['contacts:read', 'messages:send']);
  -- It keeps what it was given: a refresh is taken, so switching on gives it back.
  perform pg_temp.must('CG-6 a held app still refreshes',
    (select status from public.app_token_refresh(pg_temp.hash_of('six-ai refresh'), 'sample_six_ai', 'mcp',
       pg_temp.hash_of('six-ai held access'), pg_temp.hash_of('six-ai held refresh'))) = 'issued');
  select * into v_holder from public.app_token_holder(pg_temp.hash_of('six-ai held access'), 'mcp');
  perform pg_temp.must('CG-6 and its new token may do nothing either', v_holder.paused and v_holder.scopes = '{}'::text[]);
  perform pg_temp.owner_does(format('update public.companies set crew_apps_enabled = true where id = %L', v_c1));
  select * into v_holder from public.app_token_holder(pg_temp.hash_of('six-ai held access'), 'mcp');
  perform pg_temp.must('CG-6 switched on again, it is back as it was',
    v_holder.connection_id = v_ai and not v_holder.paused and v_holder.scopes = array['contacts:read'] and v_holder.all_numbers);
  -- The switch is for crew. Somebody who was made a bookkeeper lets no app in, so theirs is held.
  perform pg_temp.owner_does(format(
    $q$update public.company_members set role = 'bookkeeper' where company_id = %L and user_id = %L$q$, v_c1, v_crew));
  select * into v_holder from public.app_token_holder(pg_temp.hash_of('six-ai held access'), 'mcp');
  perform pg_temp.must('CG-6 the app of somebody who could not let it in now may do nothing',
    v_holder.paused and v_holder.scopes = '{}'::text[]);
  perform pg_temp.owner_does(format(
    $q$update public.company_members set role = 'member' where company_id = %L and user_id = %L$q$, v_c1, v_crew));
  perform pg_temp.must('CG-6 crew again', pg_temp.holds('six-ai held access', 'mcp')
    and not (select h.paused from public.app_token_holder(pg_temp.hash_of('six-ai held access'), 'mcp') h));
  -- A pause and the switch together: lifting one leaves the other.
  perform pg_temp.owner_does(format(
    $q$update public.app_connections set paused_at = now(), paused_by = %L where id = %L$q$, v_crew, v_ai));
  perform pg_temp.owner_does(format('update public.companies set crew_apps_enabled = false where id = %L', v_c1));
  perform pg_temp.owner_does(format(
    $q$update public.app_connections set paused_at = null, paused_by = null, turned_on_by = %L where id = %L$q$, v_owner, v_ai));
  perform pg_temp.must('CG-6 a pause lifted with crew apps off leaves it held',
    (select h.paused and h.scopes = '{}'::text[] from public.app_token_holder(pg_temp.hash_of('six-ai held access'), 'mcp') h));
  perform pg_temp.owner_does(format('update public.companies set crew_apps_enabled = true where id = %L', v_c1));
  reset role;

  -- A workspace's own app that was removed. No function gives such an app its
  -- token yet, so the rows are written here as the tables' owner.
  reset role;
  insert into public.company_apps (company_id, name, created_by) values (v_c1, 'Sample dispatch', v_owner) returning id into v_app;
  insert into public.app_connections (company_id, company_app_id, connected_by, scopes)
  values (v_c1, v_app, v_owner, array['contacts:read']) returning id into v_own;
  insert into public.app_tokens (connection_id, company_id, kind, audience, token_hash, shown, issued_at)
  values (v_own, v_c1, 'app', 'public_api', pg_temp.hash_of('six-own'), 'lnx_app_1_Sample', clock_timestamp());
  perform pg_temp.must('CG-6 a workspace''s own app answers', pg_temp.holds('six-own', 'public_api'));
  update public.company_apps set removed_at = now(), removed_by = v_owner where id = v_app;
  perform pg_temp.must('CG-6 a removed app''s token', not pg_temp.holds('six-own', 'public_api'));
  -- Removing it ended its connection. Were that undone by hand, the token would still not answer.
  alter table public.app_connections disable trigger app_connections_rules;
  update public.app_connections set disconnected_at = null, disconnected_by = null where id = v_own;
  alter table public.app_connections enable trigger app_connections_rules;
  perform pg_temp.must('CG-6 a removed app''s token, whatever its connection says', not pg_temp.holds('six-own', 'public_api'));

  -- The workspace closes.
  update public.companies set deleted_at = now() where id = v_c2;
  perform pg_temp.must('CG-6 a closed workspace''s bot', not pg_temp.holds('six-far access', 'public_api'));
  update public.companies set deleted_at = null where id = v_c2;
  perform pg_temp.must('CG-6 one workspace closing leaves the other', pg_temp.holds('six-bot access', 'public_api'));
  set local role service_role;
  raise notice 'CG-6 PASSED: a token answers only while the token, the connection, the person and the workspace all stand';
end $$;

-- ===========================================================================
-- CG-7. Sweeping erases what is over and keeps what is still needed.
-- ===========================================================================
do $$
declare
  v_owner constant uuid := 'c0ab0000-0000-4000-8000-000000000001';
  v_c1    constant uuid := 'c0ab0000-0000-4000-8000-0000000000c1';
  v_live uuid;
  v_ended uuid;
  v_way text;
  v_kind text;
begin
  perform pg_temp.owner_does('delete from public.app_tokens');
  perform pg_temp.owner_does('delete from public.app_allow_requests');
  v_live  := pg_temp.connects('sample_seven', array['contacts:read'], false, v_owner, v_c1, 'seven');
  v_ended := pg_temp.connects('sample_seven_b', array['contacts:read'], false, v_owner, v_c1, 'seven-b');
  perform public.app_token_refresh(pg_temp.hash_of('seven refresh'), 'sample_seven', 'public_api',
    pg_temp.hash_of('seven a2'), pg_temp.hash_of('seven r2'));

  -- Just disconnected: the press can still be taken back, so its tokens stay.
  update public.app_connections set disconnected_at = now(), disconnected_by = v_owner where id = v_ended;
  perform public.app_tokens_sweep();
  perform pg_temp.must('CG-7 a connection just ended keeps its tokens for the undo', pg_temp.owner_counts(format(
    'select count(*) from public.app_tokens where connection_id = %L', v_ended)) = 2);
  reset role;
  alter table public.app_connections disable trigger app_connections_rules;
  update public.app_connections set disconnected_at = clock_timestamp() - interval '16 seconds' where id = v_ended;
  alter table public.app_connections enable trigger app_connections_rules;
  set local role service_role;
  perform public.app_tokens_sweep();
  perform pg_temp.must('CG-7 after the undo has passed its hashes are erased', pg_temp.owner_counts(format(
    'select count(*) from public.app_tokens where connection_id = %L', v_ended)) = 0);

  -- Nothing recent goes: the live pair, the replaced access token, the used refresh token.
  perform pg_temp.must('CG-7 a sweep leaves what is recent', pg_temp.owner_counts(format(
    'select count(*) from public.app_tokens where connection_id = %L', v_live)) = 4);

  -- Two days on: the replaced access token goes; the used refresh token stays
  -- until it would have expired, so a second use is still seen.
  perform pg_temp.owner_does(format(
    $q$update public.app_tokens set ended_at = ended_at - interval '2 days' where connection_id = %L and ended_at is not null$q$, v_live));
  perform pg_temp.owner_does($q$update public.app_allow_requests set created_at = created_at - interval '2 days'$q$);
  perform public.app_tokens_sweep();
  perform pg_temp.must('CG-7 two days on, the used refresh token is still known', pg_temp.owner_counts(format(
    $q$select count(*) from public.app_tokens where connection_id = %L and used_at is not null$q$, v_live)) = 1);
  perform pg_temp.must('CG-7 two days on, the replaced access token is gone', pg_temp.owner_counts(format(
    'select count(*) from public.app_tokens where connection_id = %L', v_live)) = 3);
  perform pg_temp.must('CG-7 two days on, the requests are gone',
    pg_temp.owner_counts('select count(*) from public.app_allow_requests') = 0);
  perform pg_temp.must('CG-7 the live pair still works', pg_temp.holds('seven a2', 'public_api'));

  perform pg_temp.owner_does(format(
    $q$update public.app_tokens set expires_at = clock_timestamp() - interval '2 days' where connection_id = %L$q$, v_live));
  perform public.app_tokens_sweep();
  perform pg_temp.must('CG-7 tokens long past their end are erased', pg_temp.owner_counts(format(
    'select count(*) from public.app_tokens where connection_id = %L', v_live)) = 0);

  -- More than one run can take: a run takes 5,000 of each kind and leaves the
  -- rest, so that no run is ever too long to finish. Each kind is tried both
  -- ways the database may run a choice of rows: once for the statement, and once
  -- more for every row it looks at, where a choice made inside the delete takes
  -- the next 5,000 on every go and so takes everything.
  foreach v_way in array array['once', 'for every row'] loop
    foreach v_kind in array array['long past its end', 'ended and never used', 'of a connection that ended', 'a request nobody answered'] loop
      perform pg_temp.owner_does(case v_kind
        when 'a request nobody answered' then format($q$
          insert into public.app_allow_requests (registered_app, client_id, redirect_uri, scopes, code_challenge,
                 audience, for_person, person_id, created_at, expires_at)
          select 'sample_seven', 'sample_seven', 'https://sample-seven.com/back', array['contacts:read'], repeat('a', 43),
                 'public_api', false, %L, clock_timestamp() - interval '3 days', clock_timestamp() - interval '3 days' + interval '10 minutes'
            from generate_series(1, 5001) n$q$, v_owner)
        else format($q$
          insert into public.app_tokens (connection_id, company_id, kind, audience, token_hash, issued_at, expires_at, ended_at, ended_because)
          select %L, %L, 'access', 'public_api', encode(sha256((%L || n)::bytea), 'hex'), clock_timestamp() - interval '3 days',
                 clock_timestamp() + %L::interval, %s
            from generate_series(1, 5001) n$q$,
          case v_kind when 'of a connection that ended' then v_ended else v_live end, v_c1, v_way || v_kind,
          case v_kind when 'long past its end' then '-2 days' else '1 hour' end,
          case v_kind when 'ended and never used' then $q$clock_timestamp() - interval '2 days', 'replaced'$q$ else 'null, null' end)
        end);
      perform pg_temp.must(format('CG-7 one run takes one bite (%s, chosen %s)', v_kind, v_way), pg_temp.sweeps('public.app_tokens_sweep', v_way) = 5000);
      perform pg_temp.must(format('CG-7 and leaves the rest (%s, chosen %s)', v_kind, v_way), pg_temp.owner_counts(
        'select (select count(*) from public.app_tokens) + (select count(*) from public.app_allow_requests)') = 1);
      perform pg_temp.must(format('CG-7 which the next run takes (%s, chosen %s)', v_kind, v_way), pg_temp.sweeps('public.app_tokens_sweep', v_way) = 1);
      perform pg_temp.must(format('CG-7 and a run with nothing to do says so (%s, chosen %s)', v_kind, v_way), pg_temp.sweeps('public.app_tokens_sweep', v_way) = 0);
    end loop;
  end loop;

  -- Made again, it is still the server's to call and nobody else's.
  perform pg_temp.must('CG-7 the sweep is still the server''s to call and nobody else''s',
    has_function_privilege('service_role', 'public.app_tokens_sweep()', 'execute')
    and not has_function_privilege('authenticated', 'public.app_tokens_sweep()', 'execute')
    and not has_function_privilege('anon', 'public.app_tokens_sweep()', 'execute'));
  raise notice 'CG-7 PASSED: the sweep erases what is over and keeps what a second use would be told by';
end $$;

-- ===========================================================================
-- CG-8. How long things last is decided in one place, and a thing it does not
--       name lasts no time.
-- ===========================================================================
do $$
begin
  perform pg_temp.must('CG-8 the lifetimes',
    public.app_lifetime('allow_request') = interval '10 minutes'
    and public.app_lifetime('code') = interval '60 seconds'
    and public.app_lifetime('access_token') = interval '1 hour'
    and public.app_lifetime('refresh_token_unused') = interval '30 days'
    and public.app_lifetime('person_connection') = interval '90 days');
  perform pg_temp.must('CG-8 a thing with no name lasts no time',
    public.app_lifetime('forever') = interval '0' and public.app_lifetime(null) = interval '0');
  raise notice 'CG-8 PASSED: one place says how long each thing lasts';
end $$;

-- ===========================================================================
-- CG-9. Erasing a workspace takes its requests and tokens.
-- ===========================================================================
reset role;
do $$
declare
  v_c2 constant uuid := 'c0ab0000-0000-4000-8000-0000000000c2';
  v_other constant uuid := 'c0ab0000-0000-4000-8000-000000000004';
  v jsonb;
  v_steps int := 0;
  v_table text;
  v_left int;
begin
  perform pg_temp.connects('sample_nine', array['contacts:read'], false, v_other, v_c2, 'nine');
  perform pg_temp.connects('sample_nine', array['contacts:read'], false,
    'c0ab0000-0000-4000-8000-000000000001', 'c0ab0000-0000-4000-8000-0000000000c1', 'nine-stays');
  perform public.close_workspace(v_c2);
  update public.companies set purge_after = now() - interval '1 minute' where id = v_c2;
  loop
    v := public.purge_workspace_step(v_c2, 500);
    v_steps := v_steps + 1;
    exit when (v ->> 'done')::boolean;
    if v_steps > 400 then
      raise exception 'CG-9 FAILED: the erasure did not finish: %', v;
    end if;
  end loop;
  foreach v_table in array array['app_tokens', 'app_allow_requests', 'app_connections'] loop
    execute format('select count(*) from public.%I where company_id = $1', v_table) into v_left using v_c2;
    if v_left is distinct from 0 then
      raise exception 'CG-9 FAILED: % row(s) of the erased workspace left in %', v_left, v_table;
    end if;
  end loop;
  if not pg_temp.holds('nine-stays access', 'public_api') then
    raise exception 'CG-9 FAILED: the erasure took another workspace''s tokens';
  end if;
  raise notice 'CG-9 PASSED: an erased workspace leaves no request and no token, and nobody else loses one';
end $$;

-- ===========================================================================
-- CG-10. Which connection a refresh token is for: asked before it is used, so
--        the server can count for the connection first.
-- ===========================================================================

-- What the function says about a hash, as whoever asks: the connection, or
-- 'none'. Anything but one row that agrees with itself is neither.
create function pg_temp.names(p_hash text) returns text
language sql as $$
  select case
           when count(*) <> 1 then 'not one row'
           when bool_and(said.known) and min(said.connection_id::text) is not null then min(said.connection_id::text)
           when not bool_or(said.known) and min(said.connection_id::text) is null then 'none'
           else 'a row that contradicts itself'
         end
    from public.app_refresh_connection(p_hash) said
$$;

do $$
declare
  v_owner constant uuid := 'c0ab0000-0000-4000-8000-000000000001';
  v_c1    constant uuid := 'c0ab0000-0000-4000-8000-0000000000c1';
  v_connection uuid;
  v_other uuid;
  v_again uuid;
begin
  -- Asked as the server asks it, so that it must work with the server's rights.
  set local role service_role;
  v_connection := pg_temp.connects('sample_ten', array['contacts:read'], false, v_owner, v_c1, 'ten');
  v_other := pg_temp.connects('sample_ten_b', array['contacts:read'], false, v_owner, v_c1, 'ten-b');
  perform pg_temp.must('CG-10 a refresh token names its own connection',
    pg_temp.names(pg_temp.hash_of('ten refresh')) = v_connection::text
    and pg_temp.names(pg_temp.hash_of('ten-b refresh')) = v_other::text
    and v_connection <> v_other);
  perform pg_temp.must('CG-10 asking spends nothing',
    pg_temp.holds('ten access', 'public_api')
    and (select status from public.app_token_refresh(pg_temp.hash_of('ten refresh'), 'sample_ten', 'public_api',
           pg_temp.hash_of('ten a2'), pg_temp.hash_of('ten r2'))) = 'issued');
  -- A used one is still looked at by the next step, which ends the connection
  -- for it, so it still names the connection it is counted for.
  perform pg_temp.must('CG-10 a used one still names its connection, and so does the next',
    pg_temp.names(pg_temp.hash_of('ten refresh')) = v_connection::text
    and pg_temp.names(pg_temp.hash_of('ten r2')) = v_connection::text);
  perform pg_temp.must('CG-10 an access token, a code, an unknown hash and no hash name none, each in a row that says so',
    pg_temp.names(pg_temp.hash_of('ten a2')) = 'none'
    and pg_temp.names(pg_temp.hash_of('ten code')) = 'none'
    and pg_temp.names(pg_temp.hash_of('nobody')) = 'none'
    and pg_temp.names('not a hash') = 'none'
    and pg_temp.names(upper(pg_temp.hash_of('ten r2'))) = 'none'
    and pg_temp.names(null) = 'none');

  -- From another time: refused by the next step with nothing ended, so counted
  -- for nobody here.
  perform pg_temp.owner_does(format(
    $q$update public.app_tokens set expires_at = clock_timestamp() - interval '1 second' where token_hash = %L$q$,
    pg_temp.hash_of('ten r2')));
  perform pg_temp.must('CG-10 a refresh token past its end names none',
    pg_temp.names(pg_temp.hash_of('ten r2')) = 'none'
    and (select status from public.app_token_refresh(pg_temp.hash_of('ten r2'), 'sample_ten', 'public_api',
           pg_temp.hash_of('ten a3'), pg_temp.hash_of('ten r3'))) = 'refused');
  v_again := pg_temp.connects('sample_ten_b', array['contacts:read'], false, v_owner, v_c1, 'ten-c');
  perform pg_temp.must('CG-10 a refresh token from before the last press on Allow names none, and the new one does',
    v_again = v_other
    and pg_temp.names(pg_temp.hash_of('ten-b refresh')) = 'none'
    and pg_temp.names(pg_temp.hash_of('ten-c refresh')) = v_other::text
    and (select status from public.app_token_refresh(pg_temp.hash_of('ten-b refresh'), 'sample_ten_b', 'public_api',
           pg_temp.hash_of('ten-b a2'), pg_temp.hash_of('ten-b r2'))) = 'refused'
    and pg_temp.holds('ten-c access', 'public_api'));

  perform pg_temp.must('CG-10 only the server may ask',
    has_function_privilege('service_role', 'public.app_refresh_connection(text)', 'execute')
    and not has_function_privilege('authenticated', 'public.app_refresh_connection(text)', 'execute')
    and not has_function_privilege('anon', 'public.app_refresh_connection(text)', 'execute')
    and not has_function_privilege('public', 'public.app_refresh_connection(text)', 'execute'));
  raise notice 'CG-10 PASSED: a refresh token names its connection while the next step would look at it, and nothing else does';
end $$;

-- ===========================================================================
-- CG-11. What would stop a press on Allow: the page's question before the
--        press and the press itself say the same, and the database holds all
--        of it whatever the server says.
-- ===========================================================================

-- What the page's question answers: the word, 'nothing', or that it answered wrongly.
create function pg_temp.stops(p_request uuid, p_person uuid, p_company uuid,
                              p_session uuid default '5e550000-0000-4000-8000-000000000001') returns text
language sql as $$
  select case when count(*) <> 1 then 'not one row'
              when bool_and(said.stopped is not distinct from (said.stopped_by is not null)) is not true then 'two answers'
              else coalesce(min(said.stopped_by), 'nothing')
         end
    from public.app_allow_standing(p_request, p_person, p_company, p_session) said
$$;

-- What the press itself says to the same, with nothing of it kept.
create function pg_temp.press_says(p_request uuid, p_person uuid, p_company uuid, p_session uuid) returns text
language plpgsql as $$
begin
  begin
    perform public.app_allow(p_request, p_person, p_company, p_session, true, null, pg_temp.hash_of('sample code'));
    raise exception 'taken back' using errcode = 'LXTST';
  exception
    when check_violation then return sqlerrm;
    when sqlstate 'LXTST' then return 'took it';
  end;
end $$;

-- Both asked, one after the other. The word, once the press has said the same in its own sentence.
create function pg_temp.stopped_by(p_request uuid, p_person uuid, p_company uuid,
                                   p_session uuid default '5e550000-0000-4000-8000-000000000001') returns text
language plpgsql as $$
declare
  v_word text := pg_temp.stops(p_request, p_person, p_company, p_session);
  v_says text := pg_temp.press_says(p_request, p_person, p_company, p_session);
begin
  if v_says is distinct from (case v_word
       when 'nothing'          then 'took it'
       when 'ran_out'          then 'this request can no longer be answered'
       when 'ask_an_admin'     then 'this person may not allow that here'
       when 'changes_stopped'  then 'this workspace takes no such change for now'
       when 'too_many_today'   then 'this person has connected too many apps today'
       when 'too_many_at_once' then 'this person has too many apps connected'
       when 'too_many_changes' then 'this workspace has made too many changes that take proof this hour'
       when 'authenticator'    then 'this press takes proof by authenticator'
       when 'email'            then 'this press takes proof by emailed code'
     end) then
    raise exception 'the page''s question said "%" and the press said "%"', v_word, v_says;
  end if;
  return v_word;
end $$;

-- Our number for one limit in one workspace. A row is never rewritten: the one in force ends.
create function pg_temp.sets_limit(p_company uuid, p_limit text, p_value integer) returns void
language plpgsql as $$
begin
  perform pg_temp.owner_does(format(
    $q$update public.app_limit_rows set ended_at = clock_timestamp()
        where limit_id = %L and applies_to = 'company' and company_id = %L and not set_by_owner and ended_at is null$q$,
    p_limit, p_company));
  perform pg_temp.owner_does(format(
    $q$insert into public.app_limit_rows (limit_id, applies_to, company_id, value, reason)
       values (%L, 'company', %L, %s, 'sample: a number for one test')$q$, p_limit, p_company, p_value));
end $$;

-- Moves a request to a microsecond past the half of a second (or as far before
-- a whole second as the test says), and says when that is. Sign-in writes a
-- proof's moment as the nearest whole second, so a proof from the microsecond
-- before such a request is written as the second after it.
create function pg_temp.stored_late_in_a_second(p_request uuid, p_before interval default '0.499999 second')
returns timestamptz
language plpgsql as $$
begin
  perform pg_temp.owner_does(format(
    $q$update public.app_allow_requests
          set created_at = date_trunc('second', created_at) - %L::interval where id = %L$q$, p_before, p_request));
  return pg_temp.owner_says(format('select created_at from public.app_allow_requests where id = %L', p_request))::timestamptz;
end $$;

-- An emailed code typed at a moment the test names.
create function pg_temp.proved_at(p_person uuid, p_at timestamptz,
                                  p_session uuid default '5e550000-0000-4000-8000-000000000001') returns void
language sql as $$
  insert into public.sign_in_proofs as p (user_id, session_id, code_hash, expires_at, proved_at)
  values (p_person, p_session, 'sample', now() + interval '10 minutes', p_at)
  on conflict (user_id, session_id) do update set proved_at = excluded.proved_at
$$;

do $$
declare
  v_owner constant uuid := 'c0ab0000-0000-4000-8000-000000000001';
  v_crew  constant uuid := 'c0ab0000-0000-4000-8000-000000000002';
  v_gone  constant uuid := 'c0ab0000-0000-4000-8000-000000000003';
  v_other constant uuid := 'c0ab0000-0000-4000-8000-000000000004';
  v_c1    constant uuid := 'c0ab0000-0000-4000-8000-0000000000c1';
  v_c2    constant uuid := 'c0ab0000-0000-4000-8000-0000000000c2';
  v_request uuid;
  v_theirs  uuid;
  v_bot     uuid;
  v_again   uuid;
  v_connection uuid;
  v_today   integer;
  v_work    integer;
begin
  set local role service_role;
  perform pg_temp.forgets_presses();
  -- The tests above closed the second workspace and took its people out.
  perform pg_temp.owner_does(format('update public.companies set deleted_at = null, purge_after = null where id = %L', v_c2));
  perform pg_temp.owner_does(format(
    $q$insert into public.company_members (company_id, user_id, role) values (%L, %L, 'owner')
       on conflict (company_id, user_id) do update set deactivated_at = null$q$, v_c2, v_other));

  -- The request itself.
  v_request := pg_temp.opens('sample_eleven', array['contacts:read'], true, v_owner, 'eleven');
  perform pg_temp.proves(v_owner);
  perform pg_temp.must('CG-11 nothing stops a request of one''s own, in its workspace, after proof',
    pg_temp.stopped_by(v_request, v_owner, v_c1) = 'nothing');
  perform pg_temp.must('CG-11 no such request, none named and nobody named',
    pg_temp.stopped_by(gen_random_uuid(), v_owner, v_c1) = 'ran_out'
    and pg_temp.stops(null, v_owner, v_c1) = 'ran_out'
    and pg_temp.stops(v_request, null, v_c1) = 'ran_out'
    and pg_temp.stops(v_request, v_owner, null) = 'ran_out');
  perform pg_temp.proves(v_other);
  perform pg_temp.must('CG-11 a request is for the person it was stored for',
    pg_temp.stopped_by(v_request, v_other, v_c1) = 'ran_out'
    and pg_temp.stopped_by(v_request, v_other, v_c2) = 'ran_out');
  -- In two workspaces at once, and an admin in both.
  perform pg_temp.owner_does(format(
    $q$insert into public.company_members (company_id, user_id, role) values (%L, %L, 'admin')$q$, v_c2, v_owner));
  perform pg_temp.must('CG-11 and for the workspace it was stored in, also for somebody who runs both',
    pg_temp.stopped_by(v_request, v_owner, v_c2) = 'ran_out');
  perform pg_temp.owner_does(format(
    'delete from public.company_members where company_id = %L and user_id = %L', v_c2, v_owner));
  -- One from before a request named its workspace.
  perform pg_temp.owner_does(format(
    'update public.app_allow_requests set asked_in = null, ticket_hash = null where id = %L', v_request));
  perform pg_temp.must('CG-11 a request that names no workspace is pressed in none, named or not',
    pg_temp.stopped_by(v_request, v_owner, v_c1) = 'ran_out'
    and pg_temp.stops(v_request, v_owner, null) = 'ran_out');
  perform pg_temp.owner_does(format(
    'update public.app_allow_requests set asked_in = %L, ticket_hash = %L where id = %L',
    v_c1, pg_temp.hash_of('eleven ticket'), v_request));
  perform pg_temp.owner_does(format(
    $q$update public.app_allow_requests set expires_at = clock_timestamp() - interval '1 second' where id = %L$q$, v_request));
  perform pg_temp.must('CG-11 a request past its ten minutes',
    pg_temp.stopped_by(v_request, v_owner, v_c1) = 'ran_out');
  perform pg_temp.owner_does(format(
    $q$update public.app_allow_requests set expires_at = clock_timestamp() + interval '5 minutes' where id = %L$q$, v_request));
  perform pg_temp.must('CG-11 asking keeps nothing: the press still works',
    pg_temp.stopped_by(v_request, v_owner, v_c1) = 'nothing'
    and (select connection_id from public.app_allow(v_request, v_owner, v_c1, '5e550000-0000-4000-8000-000000000001',
           true, null, pg_temp.hash_of('eleven code'))) is not null);
  perform pg_temp.must('CG-11 an answered request',
    pg_temp.stopped_by(v_request, v_owner, v_c1) = 'ran_out');

  -- Who lets an app in. A crew member their own, while the owner's switch is on.
  v_theirs := pg_temp.opens('sample_eleven', array['contacts:read'], true, v_crew, 'eleven-crew');
  perform pg_temp.proves(v_crew);
  perform pg_temp.must('CG-11 a crew member lets their own app in where the owner switched that on',
    pg_temp.stopped_by(v_theirs, v_crew, v_c1) = 'nothing');
  perform pg_temp.owner_does(format('update public.companies set crew_apps_enabled = false where id = %L', v_c1));
  perform pg_temp.must('CG-11 and not where it is off: neither the press nor a new request',
    pg_temp.stopped_by(v_theirs, v_crew, v_c1) = 'ask_an_admin'
    and pg_temp.says(pg_temp.open_call(jsonb_build_object('person', v_crew))) = 'this person may not allow that here');
  perform pg_temp.owner_does(format('update public.companies set crew_apps_enabled = true where id = %L', v_c1));
  perform pg_temp.owner_does(format(
    $q$update public.company_members set role = 'bookkeeper' where company_id = %L and user_id = %L$q$, v_c1, v_crew));
  perform pg_temp.must('CG-11 the switch is for crew: a bookkeeper lets no app in with it on',
    pg_temp.stopped_by(v_theirs, v_crew, v_c1) = 'ask_an_admin'
    and pg_temp.says(pg_temp.open_call(jsonb_build_object('person', v_crew))) = 'this person may not allow that here');
  perform pg_temp.owner_does(format(
    $q$update public.company_members set role = 'read_only' where company_id = %L and user_id = %L$q$, v_c1, v_crew));
  perform pg_temp.must('CG-11 and neither does somebody who only reads',
    pg_temp.stopped_by(v_theirs, v_crew, v_c1) = 'ask_an_admin'
    and pg_temp.says(pg_temp.open_call(jsonb_build_object('person', v_crew))) = 'this person may not allow that here');
  perform pg_temp.owner_does(format(
    $q$update public.company_members set role = 'member' where company_id = %L and user_id = %L$q$, v_c1, v_crew));
  perform pg_temp.owner_does(format('update public.companies set crew_apps_enabled = false where id = %L', v_c1));
  perform pg_temp.must('CG-11 a new workspace has it off',
    (select column_default = 'false' and is_nullable = 'NO' from information_schema.columns
      where table_schema = 'public' and table_name = 'companies' and column_name = 'crew_apps_enabled'));
  perform pg_temp.must('CG-11 whoever runs the workspace needs no switch',
    pg_temp.says(pg_temp.open_call('{}')) = 'took it');
  perform pg_temp.owner_does(format('update public.companies set crew_apps_enabled = true where id = %L', v_c1));
  -- The switch is for a person's own app. A bot stored by an admin who is one no more.
  perform pg_temp.owner_does(format(
    $q$update public.company_members set role = 'admin' where company_id = %L and user_id = %L$q$, v_c1, v_crew));
  v_bot := pg_temp.opens('sample_eleven_bot', array['contacts:read'], false, v_crew, 'eleven-bot');
  perform pg_temp.proves(v_crew);
  perform pg_temp.must('CG-11 an admin lets a bot in',
    pg_temp.stopped_by(v_bot, v_crew, v_c1) = 'nothing');
  perform pg_temp.owner_does(format(
    $q$update public.company_members set role = 'member' where company_id = %L and user_id = %L$q$, v_c1, v_crew));
  perform pg_temp.must('CG-11 a crew member lets no bot in, switch or no switch',
    pg_temp.stopped_by(v_bot, v_crew, v_c1) = 'ask_an_admin');
  -- Off the team, and a closed workspace.
  perform pg_temp.owner_does(format(
    'update public.company_members set deactivated_at = now() where company_id = %L and user_id = %L', v_c1, v_crew));
  perform pg_temp.must('CG-11 somebody taken off the team lets nothing in',
    pg_temp.stopped_by(v_theirs, v_crew, v_c1) = 'ask_an_admin');
  perform pg_temp.owner_does(format(
    'update public.company_members set deactivated_at = null where company_id = %L and user_id = %L', v_c1, v_crew));
  v_request := pg_temp.opens('sample_eleven_b', array['contacts:read'], true, v_owner, 'eleven-b');
  perform pg_temp.proves(v_owner);
  perform pg_temp.owner_does(format('update public.companies set deleted_at = now() where id = %L', v_c1));
  perform pg_temp.must('CG-11 nobody lets an app into a closed workspace',
    pg_temp.stopped_by(v_request, v_owner, v_c1) = 'ask_an_admin');
  perform pg_temp.owner_does(format('update public.companies set deleted_at = null where id = %L', v_c1));
  -- While somebody's "This wasn't me" holds (D331), and not a moment longer.
  perform pg_temp.owner_does(format(
    $q$update public.companies set changes_stopped_until = clock_timestamp() + interval '1 hour' where id = %L$q$, v_c1));
  perform pg_temp.must('CG-11 nobody lets an app in while changes are stopped, and another workspace is not held by it',
    pg_temp.stopped_by(v_request, v_owner, v_c1) = 'changes_stopped'
    and pg_temp.stopped_by(v_theirs, v_crew, v_c1) = 'changes_stopped');
  perform pg_temp.owner_does(format(
    $q$update public.companies set changes_stopped_until = clock_timestamp() + interval '1 hour' where id = %L$q$, v_c2));
  perform pg_temp.owner_does(format(
    $q$update public.companies set changes_stopped_until = clock_timestamp() - interval '1 second' where id = %L$q$, v_c1));
  perform pg_temp.must('CG-11 once that is over, they do again',
    pg_temp.stopped_by(v_request, v_owner, v_c1) = 'nothing');
  perform pg_temp.owner_does(format('update public.companies set changes_stopped_until = null where id = %L', v_c2));

  -- The numbers in force, which are the workspace's own and not the highest.
  v_today := pg_temp.owner_counts(format(
    $q$select count(*) from public.app_connections where connected_by = %L and connected_at > clock_timestamp() - interval '1 day'$q$, v_owner));
  perform pg_temp.sets_limit(v_c1, 'new_connections', v_today);
  perform pg_temp.must('CG-11 as many new apps in a day as the number in force, and a press for one more',
    pg_temp.stopped_by(v_request, v_owner, v_c1) = 'too_many_today');
  v_again := pg_temp.opens('sample_eleven', array['contacts:read'], true, v_owner, 'eleven-again');
  perform pg_temp.proves(v_owner);
  perform pg_temp.must('CG-11 a press for an app that is connected here already is not one more',
    pg_temp.stopped_by(v_again, v_owner, v_c1) = 'nothing');
  -- "Here already" is this workspace, this person, and a connection that stands.
  perform pg_temp.sets_limit(v_c1, 'new_connections', public.app_limit_highest('new_connections'));
  perform pg_temp.owner_does(format(
    $q$insert into public.company_members (company_id, user_id, role) values (%L, %L, 'admin')$q$, v_c2, v_owner));
  perform pg_temp.sets_limit(v_c2, 'new_connections', public.app_limit_highest('new_connections'));
  perform pg_temp.connects('sample_eleven_b', array['contacts:read'], true, v_owner, v_c2, 'eleven-elsewhere');
  perform pg_temp.connects('sample_eleven_b', array['contacts:read'], true, v_crew, v_c1, 'eleven-theirs');
  perform pg_temp.connects('sample_eleven_gone', array['contacts:read'], true, v_owner, v_c1, 'eleven-gone');
  perform pg_temp.owner_does(format(
    $q$update public.app_connections set disconnected_at = clock_timestamp(), disconnected_by = %L
        where company_id = %L and registered_app = 'sample_eleven_gone' and person_id = %L$q$, v_owner, v_c1, v_owner));
  v_bot := pg_temp.opens('sample_eleven_gone', array['contacts:read'], true, v_owner, 'eleven-gone-again');
  perform pg_temp.proves(v_owner);
  perform pg_temp.sets_limit(v_c1, 'new_connections', v_today + 2);
  perform pg_temp.must('CG-11 the same app in another workspace, or somebody else''s here, or one disconnected, is not here already',
    pg_temp.stopped_by(v_request, v_owner, v_c1) = 'too_many_today'
    and pg_temp.stopped_by(v_bot, v_owner, v_c1) = 'too_many_today');
  perform pg_temp.owner_does(format(
    'delete from public.company_members where company_id = %L and user_id = %L', v_c2, v_owner));
  v_work := pg_temp.owner_counts(format(
    $q$select count(*) from public.app_connections where person_id = %L and disconnected_at is null
         and (expires_at is null or expires_at > clock_timestamp())$q$, v_owner));
  perform pg_temp.sets_limit(v_c1, 'new_connections', v_today + 3);
  perform pg_temp.must('CG-11 with room for one, nothing stops it',
    pg_temp.stopped_by(v_request, v_owner, v_c1) = 'nothing');
  insert into public.app_limit_rows (limit_id, applies_to, company_id, value, set_by_owner, set_by)
  values ('new_connections', 'company', v_c1, v_today + 2, true, v_owner);
  perform pg_temp.must('CG-11 the workspace''s own, lower number holds as well',
    pg_temp.stopped_by(v_request, v_owner, v_c1) = 'too_many_today');
  perform pg_temp.owner_does(format(
    $q$update public.app_limit_rows set ended_at = clock_timestamp() where company_id = %L and set_by_owner$q$, v_c1));

  -- A day is a day, and a connection is counted for whoever made it.
  v_today := pg_temp.owner_counts(format(
    $q$select count(*) from public.app_connections where connected_by = %L and connected_at > clock_timestamp() - interval '1 day'$q$, v_owner));
  perform pg_temp.sets_limit(v_c1, 'new_connections', v_today);
  select id into v_connection from public.app_connections
   where company_id = v_c1 and registered_app = 'sample_eleven' and person_id = v_owner and disconnected_at is null;
  perform pg_temp.owner_does(format(
    $q$alter table public.app_connections disable trigger user;
       update public.app_connections set connected_at = clock_timestamp() - interval '2 hours' where id = %L;
       alter table public.app_connections enable trigger user$q$, v_connection));
  perform pg_temp.must('CG-11 an app connected two hours ago is one of today''s',
    pg_temp.stopped_by(v_request, v_owner, v_c1) = 'too_many_today');
  perform pg_temp.owner_does(format(
    $q$alter table public.app_connections disable trigger user;
       update public.app_connections set connected_at = clock_timestamp() - interval '25 hours' where id = %L;
       alter table public.app_connections enable trigger user$q$, v_connection));
  perform pg_temp.must('CG-11 and one connected yesterday is not',
    pg_temp.stopped_by(v_request, v_owner, v_c1) = 'nothing');
  perform pg_temp.owner_does(format(
    $q$update public.company_members set role = 'admin' where company_id = %L and user_id = %L$q$, v_c1, v_crew));
  perform pg_temp.connects('sample_eleven_bot_c', array['contacts:read'], false, v_crew, v_c1, 'eleven-bot-c');
  perform pg_temp.owner_does(format(
    $q$update public.company_members set role = 'member' where company_id = %L and user_id = %L$q$, v_c1, v_crew));
  perform pg_temp.connects('sample_eleven_bot_c', array['contacts:read'], false, v_owner, v_c1, 'eleven-bot-c-again');
  perform pg_temp.proves(v_owner);
  perform pg_temp.must('CG-11 allowing again what somebody else connected is none of one''s own today',
    pg_temp.owner_counts(format(
      $q$select count(*) from public.app_connections where registered_app = 'sample_eleven_bot_c'
            and connected_by = %L and granted_by = %L$q$, v_crew, v_owner)) = 1
    and pg_temp.stopped_by(v_request, v_owner, v_c1) = 'nothing');

  perform pg_temp.sets_limit(v_c1, 'ai_connections_at_once', v_work);
  perform pg_temp.must('CG-11 as many of their own at work as the number in force, and a press for one more',
    pg_temp.stopped_by(v_request, v_owner, v_c1) = 'too_many_at_once');
  perform pg_temp.must('CG-11 one that is at work already takes no new place',
    pg_temp.stopped_by(v_again, v_owner, v_c1) = 'nothing');
  v_bot := pg_temp.opens('sample_eleven_bot', array['contacts:read'], false, v_owner, 'eleven-bot-b');
  perform pg_temp.proves(v_owner);
  perform pg_temp.must('CG-11 a bot is the workspace''s and takes nobody''s place',
    pg_temp.stopped_by(v_bot, v_owner, v_c1) = 'nothing');
  select id into v_connection from public.app_connections
   where company_id = v_c1 and registered_app = 'sample_eleven' and person_id = v_owner and disconnected_at is null;
  perform pg_temp.owner_does(format(
    $q$update public.app_connections set expires_at = clock_timestamp() - interval '1 second' where id = %L$q$, v_connection));
  perform pg_temp.sets_limit(v_c1, 'ai_connections_at_once', v_work - 1);
  perform pg_temp.must('CG-11 one that ran out holds no place, and the press that brings it back takes one',
    pg_temp.stopped_by(v_again, v_owner, v_c1) = 'too_many_at_once');
  perform pg_temp.sets_limit(v_c1, 'ai_connections_at_once', v_work);
  perform pg_temp.must('CG-11 which it gets where there is room',
    pg_temp.stopped_by(v_again, v_owner, v_c1) = 'nothing');
  perform pg_temp.sets_limit(v_c1, 'ai_connections_at_once', public.app_limit_highest('ai_connections_at_once'));
  perform pg_temp.sets_limit(v_c1, 'new_connections', public.app_limit_highest('new_connections'));

  -- A workspace's presses by the hour. Each one that makes or changes a connection is counted.
  perform pg_temp.sets_limit(v_c1, 'proof_changes', 2);
  perform pg_temp.forgets_presses();
  perform pg_temp.proves(v_owner);
  perform public.app_allow(v_request, v_owner, v_c1, '5e550000-0000-4000-8000-000000000001', true, null, pg_temp.hash_of('eleven-b code'));
  perform pg_temp.must('CG-11 a press is one of the workspace''s changes of this hour',
    pg_temp.owner_counts(format(
      $q$select used from public.app_counts where company_id = %L and limit_id = 'proof_changes' and counted_for = 'company'
           and period_start = date_trunc('hour', clock_timestamp(), 'UTC') and period_end = period_start + interval '1 hour'$q$, v_c1)) = 1);
  perform pg_temp.proves(v_owner);
  perform public.app_allow(v_again, v_owner, v_c1, '5e550000-0000-4000-8000-000000000001', true, null, pg_temp.hash_of('eleven-again code'));
  perform pg_temp.must('CG-11 and so is one that allows an app again',
    pg_temp.owner_counts(format(
      $q$select used from public.app_counts where company_id = %L and limit_id = 'proof_changes'$q$, v_c1)) = 2
    and pg_temp.owner_counts($q$select count(*) from public.app_counts where limit_id = 'proof_changes'$q$) = 1);
  perform pg_temp.must('CG-11 as many as the number in force, and the next press is stopped',
    pg_temp.stopped_by(v_bot, v_owner, v_c1) = 'too_many_changes');
  perform pg_temp.must('CG-11 a press that was stopped is not counted',
    pg_temp.owner_counts(format(
      $q$select used from public.app_counts where company_id = %L and limit_id = 'proof_changes'$q$, v_c1)) = 2);
  v_request := pg_temp.opens('sample_eleven', array['contacts:read'], true, v_other, 'eleven-other', v_c2);
  perform pg_temp.proves(v_other);
  perform pg_temp.must('CG-11 another workspace has its own count',
    pg_temp.stopped_by(v_request, v_other, v_c2) = 'nothing');
  perform pg_temp.must('CG-11 Cancel is no change: it works, and is not counted',
    (select redirect_uri from public.app_allow_refuse(v_theirs, v_crew, v_c1)) = 'https://sample_eleven.example/callback'
    and pg_temp.owner_counts(format(
      $q$select used from public.app_counts where company_id = %L and limit_id = 'proof_changes'$q$, v_c1)) = 2);
  perform pg_temp.owner_does(
    $q$update public.app_counts set period_start = period_start - interval '1 hour', period_end = period_end - interval '1 hour'
        where limit_id = 'proof_changes'$q$);
  perform pg_temp.proves(v_owner);
  perform pg_temp.must('CG-11 the next hour starts from none',
    pg_temp.stopped_by(v_bot, v_owner, v_c1) = 'nothing');

  -- The order: what a person can do least about comes first, and the proof last.
  perform pg_temp.sets_limit(v_c1, 'proof_changes', 0);
  perform pg_temp.sets_limit(v_c1, 'ai_connections_at_once', 0);
  perform pg_temp.sets_limit(v_c1, 'new_connections', 0);
  perform pg_temp.owner_does(format('update public.companies set crew_apps_enabled = false where id = %L', v_c1));
  perform pg_temp.owner_does(format(
    $q$update public.company_members set role = 'admin' where company_id = %L and user_id = %L$q$, v_c1, v_crew));
  v_theirs := pg_temp.opens('sample_eleven_c', array['contacts:read'], true, v_crew, 'eleven-c');
  perform pg_temp.owner_does(format(
    $q$update public.company_members set role = 'member' where company_id = %L and user_id = %L$q$, v_c1, v_crew));
  perform pg_temp.must('CG-11 first whether it is theirs to answer',
    pg_temp.stopped_by(v_theirs, v_owner, v_c1) = 'ran_out');
  perform pg_temp.owner_does(format(
    $q$update public.companies set changes_stopped_until = clock_timestamp() + interval '1 hour' where id = %L$q$, v_c1));
  perform pg_temp.must('CG-11 then whether they let apps in here',
    pg_temp.stopped_by(v_theirs, v_crew, v_c1) = 'ask_an_admin');
  perform pg_temp.owner_does(format('update public.companies set crew_apps_enabled = true where id = %L', v_c1));
  perform pg_temp.must('CG-11 then whether the workspace takes changes at all',
    pg_temp.stopped_by(v_theirs, v_crew, v_c1) = 'changes_stopped');
  perform pg_temp.owner_does(format('update public.companies set changes_stopped_until = null where id = %L', v_c1));
  perform pg_temp.must('CG-11 then the day''s number',
    pg_temp.stopped_by(v_theirs, v_crew, v_c1) = 'too_many_today');
  perform pg_temp.sets_limit(v_c1, 'new_connections', public.app_limit_highest('new_connections'));
  perform pg_temp.must('CG-11 then how many are at work',
    pg_temp.stopped_by(v_theirs, v_crew, v_c1) = 'too_many_at_once');
  perform pg_temp.sets_limit(v_c1, 'ai_connections_at_once', public.app_limit_highest('ai_connections_at_once'));
  perform pg_temp.must('CG-11 then the workspace''s hour',
    pg_temp.stopped_by(v_theirs, v_crew, v_c1) = 'too_many_changes');
  perform pg_temp.owner_does(format(
    $q$update public.app_limit_rows set ended_at = clock_timestamp()
        where company_id = %L and limit_id = 'proof_changes' and ended_at is null$q$, v_c1));
  perform pg_temp.must('CG-11 and the proof last, so nobody proves anything for a press that cannot be made',
    pg_temp.stopped_by(v_theirs, v_crew, v_c1) = 'email');
  perform pg_temp.must('CG-11 with no row of ours a workspace makes twenty such changes an hour',
    public.app_limit_in_force('proof_changes', v_c1, null) = 20);

  raise notice 'CG-11 PASSED: one step says what stops a press, and the press asks it too';
end $$;

-- ===========================================================================
-- CG-12. Proof is for one press: it counts when it was given after the request
--        was stored, and it is the kind this sign-in owes.
-- ===========================================================================
do $$
declare
  v_c1     constant uuid := 'c0ab0000-0000-4000-8000-0000000000c1';
  v_c2     constant uuid := 'c0ab0000-0000-4000-8000-0000000000c2';
  v_plain  uuid;
  v_keyed  uuid;
  v_new    uuid;
  s_plain  uuid;
  s_other  uuid;
  s_code   uuid;
  s_theirs uuid;
  s_keyed  uuid;
  s_new    uuid;
  v_factor uuid := gen_random_uuid();
  v_added  uuid := gen_random_uuid();
  v_request uuid;
  v_second  uuid;
  v_there   uuid;
  v_stored  timestamptz;
begin
  -- Three people who run the workspace: one with no authenticator, one who had
  -- one before this sign-in and used it, one who added theirs during it.
  reset role;
  v_plain := sign_in.add_person('grants-plain@sign-in.test', '{}', true, false);
  v_keyed := sign_in.add_person('grants-keyed@sign-in.test', '{}', true, false);
  v_new   := sign_in.add_person('grants-new@sign-in.test', '{}', true, false);
  insert into public.company_members (company_id, user_id, role)
  values (v_c1, v_plain, 'admin'), (v_c1, v_keyed, 'admin'), (v_c1, v_new, 'admin');
  s_plain := (sign_in.open_session(v_plain, 'password', '', '') ->> 'session_id')::uuid;
  s_other := (sign_in.open_session(v_plain, 'password', '', '') ->> 'session_id')::uuid;
  insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at, secret)
  values (v_factor, v_keyed, 'totp', 'verified', now() - interval '30 days', now(), 'x');
  insert into public.second_factor_notices (factor_id, seen_at) values (v_factor, now() - interval '30 days');
  s_keyed := (sign_in.open_session(v_keyed, 'password', '', '') ->> 'session_id')::uuid;
  update auth.sessions set aal = 'aal2', factor_id = v_factor where id = s_keyed;
  s_new := (sign_in.open_session(v_new, 'password', '', '') ->> 'session_id')::uuid;
  insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at, secret)
  values (v_added, v_new, 'totp', 'verified', now(), now(), 'x');
  update auth.sessions set aal = 'aal2', factor_id = v_added where id = s_new;
  set local role service_role;
  perform pg_temp.forgets_presses();
  perform pg_temp.must('CG-12 the three are the three kinds',
    public.second_factor_timing(v_plain, s_plain) = 'none'
    and public.second_factor_timing(v_keyed, s_keyed) = 'before'
    and public.second_factor_timing(v_new, s_new) = 'during');

  -- No authenticator: an emailed code, typed after the request was stored.
  perform pg_temp.proved_at(v_plain, clock_timestamp(), s_plain);
  v_request := pg_temp.opens('sample_twelve', array['contacts:read'], true, v_plain, 'twelve');
  v_stored := pg_temp.stored_late_in_a_second(v_request);
  perform pg_temp.proved_at(v_plain, v_stored - interval '1 second', s_plain);
  perform pg_temp.must('CG-12 a code typed before the request was stored is proof for every other action and not for this press',
    public.api_missing_proof(v_plain, s_plain) is null
    and pg_temp.stopped_by(v_request, v_plain, v_c1, s_plain) = 'email');
  perform pg_temp.proved_at(v_plain, v_stored, s_plain);
  perform pg_temp.must('CG-12 nor one typed at the moment it was stored',
    pg_temp.stopped_by(v_request, v_plain, v_c1, s_plain) = 'email');
  perform pg_temp.proved_at(v_plain, v_stored + interval '1 microsecond', s_plain);
  perform pg_temp.must('CG-12 one typed after it is',
    pg_temp.stopped_by(v_request, v_plain, v_c1, s_plain) = 'nothing');
  perform pg_temp.must('CG-12 it is the proof of one sign-in: not of another of theirs, of none, or of somebody else',
    pg_temp.stopped_by(v_request, v_plain, v_c1, s_other) = 'email'
    and pg_temp.stopped_by(v_request, v_plain, v_c1, null) = 'email'
    and pg_temp.stopped_by(v_request, v_plain, v_c1, gen_random_uuid()) = 'email'
    and pg_temp.stopped_by(v_request, v_plain, v_c1, s_keyed) = 'email');
  perform pg_temp.proved_at(v_plain, v_stored - interval '11 minutes', s_plain);
  -- Signed in by emailed code: that is the proof, when it came after the request.
  -- (This test is one transaction, so it says itself when that was.)
  reset role;
  s_code := (sign_in.open_session(v_plain, 'otp', '', '') ->> 'session_id')::uuid;
  update sign_in.sessions set proofs = proofs || jsonb_build_object('otp', extract(epoch from v_stored + interval '1 second')::bigint)
   where session_id = s_code;
  set local role service_role;
  perform pg_temp.must('CG-12 signing in by emailed code after the request was stored is proof for it',
    pg_temp.stopped_by(v_request, v_plain, v_c1, s_code) = 'nothing');
  reset role;
  update sign_in.sessions set proofs = proofs || jsonb_build_object('otp', extract(epoch from v_stored - interval '1 microsecond')::bigint)
   where session_id = s_code;
  set local role service_role;
  perform pg_temp.proved_at(v_plain, v_stored + interval '1 second', s_plain);
  perform pg_temp.must('CG-12 and not when it came a moment before, which sign-in writes as the second after, whatever they typed in another sign-in since',
    public.api_missing_proof(v_plain, s_code) is null
    and pg_temp.stopped_by(v_request, v_plain, v_c1, s_code) = 'email');
  -- Somebody else's sign-in by emailed code, named by this person.
  reset role;
  s_theirs := (sign_in.open_session(v_keyed, 'otp', '', '') ->> 'session_id')::uuid;
  update sign_in.sessions set proofs = proofs || jsonb_build_object('otp', extract(epoch from v_stored + interval '1 second')::bigint)
   where session_id = s_theirs;
  set local role service_role;
  perform pg_temp.proved_at(v_plain, v_stored - interval '1 second', s_theirs);
  perform pg_temp.must('CG-12 a sign-in by emailed code is proof for whoever signed in, and for nobody who names it',
    public.api_missing_proof(v_plain, s_theirs) is null
    and pg_temp.stopped_by(v_request, v_plain, v_c1, s_theirs) = 'email');

  -- An authenticator from before this sign-in: its code again, after the request.
  v_request := pg_temp.opens('sample_twelve', array['contacts:read'], true, v_keyed, 'twelve-keyed');
  v_stored := pg_temp.stored_late_in_a_second(v_request);
  reset role;
  update sign_in.sessions set proofs = proofs || jsonb_build_object('totp', extract(epoch from v_stored - interval '1 microsecond')::bigint)
   where session_id = s_keyed;
  set local role service_role;
  perform pg_temp.must('CG-12 an authenticator''s code from a moment before the request, written as the second after, is proof for every other action and not for this press',
    public.api_missing_proof(v_keyed, s_keyed) is null
    and pg_temp.stopped_by(v_request, v_keyed, v_c1, s_keyed) = 'authenticator');
  perform pg_temp.proved_at(v_keyed, clock_timestamp(), s_keyed);
  perform pg_temp.must('CG-12 an emailed code does not stand in for the authenticator',
    pg_temp.stopped_by(v_request, v_keyed, v_c1, s_keyed) = 'authenticator');
  reset role;
  update sign_in.sessions set proofs = proofs || jsonb_build_object('totp', extract(epoch from v_stored + interval '1 second')::bigint)
   where session_id = s_keyed;
  set local role service_role;
  perform pg_temp.must('CG-12 its code from a second after the request is',
    pg_temp.stopped_by(v_request, v_keyed, v_c1, s_keyed) = 'nothing');
  reset role;
  update sign_in.sessions set proofs = (proofs - 'totp') || jsonb_build_object('mfa/webauthn', extract(epoch from v_stored + interval '1 second')::bigint)
   where session_id = s_keyed;
  set local role service_role;
  perform pg_temp.must('CG-12 and so is a passkey''s',
    pg_temp.stopped_by(v_request, v_keyed, v_c1, s_keyed) = 'nothing');
  -- No later than it has to be: a request stored on the second, and a code half a second after it.
  v_stored := pg_temp.stored_late_in_a_second(v_request, interval '1 second');
  reset role;
  update sign_in.sessions set proofs = (proofs - 'mfa/webauthn') || jsonb_build_object('totp', extract(epoch from v_stored + interval '0.5 second')::bigint)
   where session_id = s_keyed;
  set local role service_role;
  perform pg_temp.must('CG-12 a code from half a second after the request, written as the second after, is proof too',
    pg_temp.stopped_by(v_request, v_keyed, v_c1, s_keyed) = 'nothing');

  -- An authenticator added during this sign-in says nothing about who began it:
  -- the emailed code is what counts, and it too comes after the request.
  v_request := pg_temp.opens('sample_twelve', array['contacts:read'], true, v_new, 'twelve-new');
  v_stored := pg_temp.stored_late_in_a_second(v_request);
  reset role;
  update sign_in.sessions set proofs = proofs || jsonb_build_object('totp', extract(epoch from v_stored + interval '1 second')::bigint)
   where session_id = s_new;
  set local role service_role;
  perform pg_temp.must('CG-12 the new authenticator''s code alone, however late, leaves the email owed',
    pg_temp.stopped_by(v_request, v_new, v_c1, s_new) = 'email');
  perform pg_temp.proved_at(v_new, v_stored - interval '1 second', s_new);
  reset role;
  update sign_in.sessions set proofs = proofs || jsonb_build_object('otp', extract(epoch from v_stored + interval '1 second')::bigint)
   where session_id = s_new;
  set local role service_role;
  perform pg_temp.must('CG-12 with an emailed code from before the request too, and a sign-in by one after it, it is still owed',
    public.api_missing_proof(v_new, s_new) is null
    and pg_temp.stopped_by(v_request, v_new, v_c1, s_new) = 'email');
  perform pg_temp.proved_at(v_new, v_stored + interval '1 second', s_new);
  perform pg_temp.must('CG-12 with one from after it, nothing is',
    pg_temp.stopped_by(v_request, v_new, v_c1, s_new) = 'nothing');
  reset role;
  update sign_in.sessions set proofs = proofs || jsonb_build_object('totp', extract(epoch from now())::bigint - 660)
   where session_id = s_new;
  set local role service_role;
  perform pg_temp.must('CG-12 what every proved action lacks comes first',
    pg_temp.stopped_by(v_request, v_new, v_c1, s_new) = 'authenticator');

  -- One proof, one press. Three requests wait, in two workspaces, and one code is typed after all three.
  reset role;
  insert into public.company_members (company_id, user_id, role) values (v_c2, v_plain, 'admin');
  set local role service_role;
  v_request := pg_temp.opens('sample_twelve_b', array['contacts:read'], true, v_plain, 'twelve-b');
  v_second  := pg_temp.opens('sample_twelve_c', array['contacts:read'], true, v_plain, 'twelve-c');
  v_there   := pg_temp.opens('sample_twelve_d', array['contacts:read'], true, v_plain, 'twelve-d', v_c2);
  perform pg_temp.proved_at(v_plain, clock_timestamp(), s_plain);
  perform pg_temp.must('CG-12 a code typed after several requests were stored is proof for any one of them',
    pg_temp.stopped_by(v_request, v_plain, v_c1, s_plain) = 'nothing'
    and pg_temp.stopped_by(v_second, v_plain, v_c1, s_plain) = 'nothing'
    and pg_temp.stopped_by(v_there, v_plain, v_c2, s_plain) = 'nothing');
  perform pg_temp.must('CG-12 Cancel uses up no proof',
    (select count(*) from public.app_allow_refuse(v_second, v_plain, v_c1)) = 1
    and pg_temp.stopped_by(v_request, v_plain, v_c1, s_plain) = 'nothing');
  perform pg_temp.forgets_presses();
  perform public.app_allow(v_there, v_plain, v_c2, s_plain, true, null, pg_temp.hash_of('twelve-d code'));
  perform pg_temp.must('CG-12 and once it let one app in, in whichever workspace, it is used: the next press owes a new one',
    public.api_missing_proof(v_plain, s_plain) is null
    and pg_temp.stopped_by(v_request, v_plain, v_c1, s_plain) = 'email');
  v_second := pg_temp.opens('sample_twelve_e', array['contacts:read'], true, v_plain, 'twelve-e');
  perform pg_temp.proved_at(v_plain, clock_timestamp(), s_plain);
  perform pg_temp.must('CG-12 which lets the next one in',
    pg_temp.stopped_by(v_request, v_plain, v_c1, s_plain) = 'nothing'
    and pg_temp.stopped_by(v_second, v_plain, v_c1, s_plain) = 'nothing');
  perform pg_temp.forgets_presses();
  perform public.app_allow(v_request, v_plain, v_c1, s_plain, true, null, pg_temp.hash_of('twelve-b code'));
  perform pg_temp.must('CG-12 and is used in its turn: it is the last press that counts',
    pg_temp.stopped_by(v_second, v_plain, v_c1, s_plain) = 'email');

  raise notice 'CG-12 PASSED: proof counts for a press when it was given after the request was stored';
end $$;

-- ===========================================================================
-- CG-13. Cancel is pressed by the same person in the same workspace, and the
--        steps behind the press are the database's own.
-- ===========================================================================
do $$
declare
  v_owner constant uuid := 'c0ab0000-0000-4000-8000-000000000001';
  v_crew  constant uuid := 'c0ab0000-0000-4000-8000-000000000002';
  v_other constant uuid := 'c0ab0000-0000-4000-8000-000000000004';
  v_c1    constant uuid := 'c0ab0000-0000-4000-8000-0000000000c1';
  v_c2    constant uuid := 'c0ab0000-0000-4000-8000-0000000000c2';
  v_request uuid;
  v_step  text;
begin
  v_request := pg_temp.opens('sample_thirteen', array['contacts:read'], true, v_crew, 'thirteen');
  perform pg_temp.owner_does(format(
    $q$insert into public.company_members (company_id, user_id, role) values (%L, %L, 'admin')$q$, v_c2, v_crew));
  perform pg_temp.must('CG-13 nobody else cancels it, and its own person in no other workspace',
    (select count(*) from public.app_allow_refuse(v_request, v_owner, v_c1)) = 0
    and (select count(*) from public.app_allow_refuse(v_request, v_other, v_c2)) = 0
    and (select count(*) from public.app_allow_refuse(v_request, v_crew, v_c2)) = 0
    and (select count(*) from public.app_allow_refuse(v_request, v_crew, null)) = 0);
  perform pg_temp.owner_does(format(
    'delete from public.company_members where company_id = %L and user_id = %L', v_c2, v_crew));
  perform pg_temp.owner_does(format('update public.companies set crew_apps_enabled = false where id = %L', v_c1));
  perform pg_temp.must('CG-13 nor somebody who lets no app in here',
    (select count(*) from public.app_allow_refuse(v_request, v_crew, v_c1)) = 0
    and pg_temp.owner_counts(format('select count(*) from public.app_allow_requests where id = %L and answered_at is null', v_request)) = 1);
  perform pg_temp.owner_does(format('update public.companies set crew_apps_enabled = true where id = %L', v_c1));
  perform pg_temp.must('CG-13 its own person does, where they stored it',
    (select redirect_uri || ' ' || state from public.app_allow_refuse(v_request, v_crew, v_c1))
      = 'https://sample_thirteen.example/callback sample-state'
    and pg_temp.owner_counts(format('select count(*) from public.app_allow_requests where id = %L and allowed = false', v_request)) = 1);

  foreach v_step in array array[
    'public.app_allow(uuid, uuid, uuid, uuid, boolean, uuid[], text)',
    'public.app_allow_refuse(uuid, uuid, uuid)',
    'public.app_allow_standing(uuid, uuid, uuid, uuid)'
  ] loop
    perform pg_temp.must('CG-13 only the server asks ' || v_step,
      has_function_privilege('service_role', v_step, 'execute')
      and not has_function_privilege('authenticated', v_step, 'execute')
      and not has_function_privilege('anon', v_step, 'execute')
      and not has_function_privilege('public', v_step, 'execute'));
  end loop;
  foreach v_step in array array[
    'public.app_allow_stop(uuid, uuid, uuid, uuid)',
    'public.app_allow_missing_proof(uuid, uuid, timestamptz)',
    'public.app_may_let_in(uuid, uuid, boolean)'
  ] loop
    perform pg_temp.must('CG-13 nobody asks ' || v_step || ' from outside',
      not has_function_privilege('service_role', v_step, 'execute')
      and not has_function_privilege('authenticated', v_step, 'execute')
      and not has_function_privilege('anon', v_step, 'execute')
      and not has_function_privilege('public', v_step, 'execute'));
  end loop;
  perform pg_temp.must('CG-13 each looks nowhere but where it says, as its owner',
    (select count(*) = 6 and bool_and(p.prosecdef and 'search_path=""' = any (p.proconfig))
       from pg_proc p
      where p.pronamespace = 'public'::regnamespace
        and p.proname in ('app_allow', 'app_allow_refuse', 'app_allow_standing', 'app_allow_stop',
                          'app_allow_missing_proof', 'app_may_let_in')));
  perform pg_temp.must('CG-13 the press waits two seconds for its turn and no longer',
    (select 'lock_timeout=2s' = any (p.proconfig) from pg_proc p
      where p.oid = 'public.app_allow(uuid, uuid, uuid, uuid, boolean, uuid[], text)'::regprocedure));
  perform pg_temp.must('CG-13 the old steps are gone',
    to_regprocedure('public.app_allow(uuid, uuid, uuid, boolean, uuid[], text)') is null
    and to_regprocedure('public.app_allow_refuse(uuid, uuid)') is null
    and to_regprocedure('public.app_allow_standing(uuid, uuid, uuid)') is null);
  raise notice 'CG-13 PASSED: Cancel is one person''s in one workspace, and only the three steps are the server''s to ask';
end $$;

-- ===========================================================================
-- CG-14. Who is told about a press is written by the press, and a task sends
--        what is written until it has gone.
-- ===========================================================================

-- What is written down for one connection, as "address pressed" in the order of the addresses.
create function pg_temp.told(p_connection uuid) returns text
language sql as $$
  select pg_temp.owner_says(format(
    $q$select coalesce(string_agg(n.email || ' ' || n.pressed, ', ' order by lower(n.email)), 'nobody')
         from public.app_connection_notices n where n.connection_id = %L$q$, p_connection))
$$;

do $$
declare
  v_owner constant uuid := 'c0ab0000-0000-4000-8000-000000000001';
  v_crew  constant uuid := 'c0ab0000-0000-4000-8000-000000000002';
  v_other constant uuid := 'c0ab0000-0000-4000-8000-000000000004';
  v_c1    constant uuid := 'c0ab0000-0000-4000-8000-0000000000c1';
  v_admin uuid := gen_random_uuid();
  v_late  uuid := gen_random_uuid();
  v_off   uuid := gen_random_uuid();
  v_books uuid := gen_random_uuid();
  v_theirs  uuid;
  v_bot     uuid;
  v_lates   uuid;
  v_request uuid;
  v_rows    integer;
  v_ids     uuid[];
begin
  -- Somebody else has run the first workspace from the start.
  reset role;
  update auth.users set email_confirmed_at = now() where id in (v_owner, v_crew, v_other);
  insert into auth.users (id, email, email_confirmed_at) values
    (v_admin, 'grants-admin@example.com', now()), (v_late, 'grants-late@example.com', now()),
    (v_off, 'grants-off@example.com', now()), (v_books, 'grants-books@example.com', now());
  -- Whoever the blocks above let run it is taken off, so that who is told is who is named here.
  update public.company_members set deactivated_at = now()
   where company_id = v_c1 and role = 'admin' and deactivated_at is null;
  insert into public.company_members (company_id, user_id, role) values (v_c1, v_admin, 'admin');
  update public.companies set created_at = now() - interval '30 days' where id = v_c1;
  update public.workspace_leaders set since = now() - interval '29 days' where company_id = v_c1 and user_id in (v_owner, v_admin);
  insert into public.profiles (user_id, locale) values (v_admin, 'fr-CA')
  on conflict (user_id) do update set locale = excluded.locale;
  -- Somebody without a profile is written to all the same.
  delete from public.profiles where user_id = v_owner;
  delete from public.app_connection_notices;
  set local role service_role;
  perform pg_temp.forgets_presses();
  perform pg_temp.sets_limit(v_c1, 'new_connections', public.app_limit_highest('new_connections'));

  -- A crew member's own app.
  v_theirs := pg_temp.connects('sample_fourteen', array['contacts:read'], true, v_crew, v_c1, 'fourteen');
  perform pg_temp.must('CG-14 the person who pressed is told, and whoever runs the workspace',
    pg_temp.told(v_theirs) = 'grants-admin@example.com false, grants-crew@example.com true, grants-owner@example.com false');
  perform pg_temp.must('CG-14 each row is this workspace''s, this connection''s, and says who pressed',
    pg_temp.owner_counts(format(
      $q$select count(*) from public.app_connection_notices n
          where n.connection_id = %L and n.company_id = %L and n.pressed_by = %L and n.tries = 0
            and (n.user_id = %L) = n.pressed$q$, v_theirs, v_c1, v_crew, v_crew)) = 3);

  -- Somebody who is several of these is told once, as the person who pressed.
  v_bot := pg_temp.connects('sample_fourteen_bot', array['contacts:read'], false, v_owner, v_c1, 'fourteen-bot');
  perform pg_temp.must('CG-14 an owner who pressed is told once, as the person who pressed',
    pg_temp.told(v_bot) = 'grants-admin@example.com false, grants-owner@example.com true');
  -- Who runs it now is told, since today or not. Who no longer does, or never did, is not.
  perform pg_temp.owner_does(format(
    $q$insert into public.company_members (company_id, user_id, role, deactivated_at)
       values (%1$L, %2$L, 'admin', null), (%1$L, %3$L, 'admin', now()), (%1$L, %4$L, 'bookkeeper', null)$q$,
    v_c1, v_late, v_off, v_books));
  perform pg_temp.must('CG-14 somebody who runs it only since today is told too, and nobody who does not run it',
    pg_temp.told(pg_temp.connects('sample_fourteen_k', array['contacts:read'], true, v_crew, v_c1, 'fourteen-k'))
      = 'grants-admin@example.com false, grants-crew@example.com true, grants-late@example.com false, grants-owner@example.com false');
  v_lates := pg_temp.connects('sample_fourteen_b', array['contacts:read'], true, v_late, v_c1, 'fourteen-late');
  perform pg_temp.must('CG-14 and is told of their own press as the person who pressed',
    pg_temp.told(v_lates) = 'grants-admin@example.com false, grants-late@example.com true, grants-owner@example.com false');

  -- An address that changed this week: everybody is told at the one they have and at the one from before.
  perform pg_temp.owner_does(format(
    $q$insert into public.former_sign_in_emails (user_id, email, replaced_at)
       values (%1$L, 'grants-owner-old@example.com', now() - interval '9 days'),
              (%1$L, 'grants-owner-before@example.com', now() - interval '3 days'),
              (%1$L, 'grants-owner-between@example.com', now() - interval '1 hour'),
              (%2$L, 'grants-admin-before@example.com', now() - interval '8 days'),
              (%3$L, 'Grants-Crew-Before@Example.com', now() - interval '5 days'),
              (%3$L, 'grants-crew-between@example.com', now() - interval '1 hour'),
              (%4$L, 'grants-late-before@example.com', now() - interval '8 days')$q$, v_owner, v_admin, v_crew, v_late));
  perform pg_temp.must('CG-14 somebody whose address changed this week is told at both, the old one as it was written',
    pg_temp.told(pg_temp.connects('sample_fourteen_c', array['contacts:read'], true, v_crew, v_c1, 'fourteen-c'))
      = 'grants-admin@example.com false, Grants-Crew-Before@Example.com true, grants-crew@example.com true, '
        || 'grants-late@example.com false, grants-owner-before@example.com false, grants-owner@example.com false');
  perform pg_temp.must('CG-14 an owner who pressed is told at both as the person who pressed',
    pg_temp.told(pg_temp.connects('sample_fourteen_d', array['contacts:read'], true, v_owner, v_c1, 'fourteen-d'))
      = 'grants-admin@example.com false, grants-late@example.com false, grants-owner-before@example.com true, '
        || 'grants-owner@example.com true');
  perform pg_temp.must('CG-14 an address given up more than a week ago is told nothing',
    pg_temp.told(pg_temp.connects('sample_fourteen_f', array['contacts:read'], true, v_late, v_c1, 'fourteen-f'))
      = 'grants-admin@example.com false, grants-late@example.com true, grants-owner-before@example.com false, '
        || 'grants-owner@example.com false');
  perform pg_temp.owner_does(format(
    'delete from public.former_sign_in_emails where user_id in (%L, %L, %L, %L)', v_owner, v_admin, v_crew, v_late));

  -- Somebody who stopped running it today and did not a week ago is told no more.
  perform pg_temp.owner_does(format(
    'update public.company_members set deactivated_at = now() where company_id = %L and user_id = %L', v_c1, v_late));

  -- An address is one address: however it is written, and whoever had it before.
  perform pg_temp.owner_does(format(
    $q$insert into public.former_sign_in_emails (user_id, email) values (%L, 'Grants-Admin@Example.com')$q$, v_crew));
  perform pg_temp.must('CG-14 an address is told once, as the person who pressed when it was theirs',
    pg_temp.owner_says(format(
      $q$select string_agg(lower(n.email) || ' ' || n.pressed, ', ' order by lower(n.email))
           from public.app_connection_notices n where n.connection_id = %L$q$,
      pg_temp.connects('sample_fourteen_h', array['contacts:read'], true, v_crew, v_c1, 'fourteen-h')))
      = 'grants-admin@example.com true, grants-crew@example.com true, grants-owner@example.com false');
  perform pg_temp.owner_does(format('delete from public.former_sign_in_emails where user_id = %L', v_crew));

  -- Whoever ran it a week ago is told, also when they no longer do.
  perform pg_temp.owner_does(format(
    'update public.company_members set deactivated_at = now() where company_id = %L and user_id = %L', v_c1, v_admin));
  perform pg_temp.must('CG-14 somebody who ran it a week ago and was taken off today is told',
    pg_temp.told(pg_temp.connects('sample_fourteen_j', array['contacts:read'], true, v_crew, v_c1, 'fourteen-j'))
      = 'grants-admin@example.com false, grants-crew@example.com true, grants-owner@example.com false');
  perform pg_temp.owner_does(format(
    'update public.company_members set deactivated_at = null where company_id = %L and user_id = %L', v_c1, v_admin));

  -- The owner is told whether or not they ran the workspace a week ago.
  perform pg_temp.owner_does(format(
    'update public.workspace_leaders set since = now() where company_id = %L and user_id = %L', v_c1, v_owner));
  perform pg_temp.must('CG-14 an owner who is the owner only since today is told',
    pg_temp.told(pg_temp.connects('sample_fourteen_m', array['contacts:read'], false, v_admin, v_c1, 'fourteen-m'))
      = 'grants-admin@example.com true, grants-owner@example.com false');
  perform pg_temp.owner_does(format(
    $q$update public.workspace_leaders set since = now() - interval '29 days' where company_id = %L and user_id = %L$q$, v_c1, v_owner));

  -- Every press, and only a press that was made.
  v_rows := pg_temp.owner_counts('select count(*) from public.app_connection_notices');
  v_request := pg_temp.opens('sample_fourteen', array['contacts:read'], true, v_crew, 'fourteen-again');
  perform pg_temp.owner_does(format('update public.companies set crew_apps_enabled = false where id = %L', v_c1));
  perform pg_temp.proves(v_crew);
  perform pg_temp.must('CG-14 a press that was stopped tells nobody',
    pg_temp.stopped_by(v_request, v_crew, v_c1) = 'ask_an_admin'
    and pg_temp.owner_counts('select count(*) from public.app_connection_notices') = v_rows);
  perform pg_temp.owner_does(format('update public.companies set crew_apps_enabled = true where id = %L', v_c1));
  perform pg_temp.press(v_request, v_crew, v_c1, true, null, pg_temp.hash_of('fourteen-again code'));
  perform pg_temp.must('CG-14 allowing an app again tells everybody again',
    pg_temp.told(v_theirs) = 'grants-admin@example.com false, grants-admin@example.com false, grants-crew@example.com true, '
      || 'grants-crew@example.com true, grants-owner@example.com false, grants-owner@example.com false');
  perform pg_temp.must('CG-14 Cancel tells nobody',
    (select count(*) from public.app_allow_refuse(
       pg_temp.opens('sample_fourteen', array['contacts:read'], true, v_crew, 'fourteen-no'), v_crew, v_c1)) = 1
    and pg_temp.owner_counts('select count(*) from public.app_connection_notices') = v_rows + 3);

  -- The server that answered the press takes what nobody tried yet for that connection.
  perform pg_temp.must('CG-14 what a press wrote waits two minutes for the task, so the server that answered goes first',
    pg_temp.owner_counts(
      $q$select count(*) from public.app_connection_notices
          where next_try_at > now() + interval '1 minute' and next_try_at <= now() + interval '2 minutes'$q$)
      = pg_temp.owner_counts('select count(*) from public.app_connection_notices')
    and (select count(*) from public.app_notices_claim(50)) = 0);
  perform pg_temp.must('CG-14 the server takes the emails of one connection, each with what it says',
    (select string_agg(concat_ws(' ', c.email, c.locale, c.workspace, c.registered_app, c.for_person, c.pressed, c.member), ', ' order by c.email)
       from public.app_notices_claim(50, v_bot) c)
      = 'grants-admin@example.com fr-CA Sample Heating sample_fourteen_bot f f grants-owner@example.com, '
        || 'grants-owner@example.com Sample Heating sample_fourteen_bot f t grants-owner@example.com');
  perform pg_temp.must('CG-14 and not a second time, nor another connection''s',
    (select count(*) from public.app_notices_claim(50, v_bot)) = 0
    and pg_temp.owner_counts(format(
      'select count(*) from public.app_connection_notices where tries > 0 and connection_id <> %L', v_bot)) = 0);
  perform pg_temp.must('CG-14 what was taken waits ten minutes for its next try',
    pg_temp.owner_counts(format(
      $q$select count(*) from public.app_connection_notices
          where connection_id = %L and tries = 1
            and next_try_at > now() + interval '9 minutes' and next_try_at <= now() + interval '10 minutes'$q$, v_bot)) = 2);

  -- These went. What nobody took cannot be said to have gone.
  select array_agg(id) into v_ids from (
    select pg_temp.owner_says(format('select id from public.app_connection_notices where connection_id = %L and email like %L', v_bot, 'grants-owner%'))::uuid as id
    union all
    select pg_temp.owner_says(format('select id from public.app_connection_notices where connection_id = %L and email like %L limit 1', v_theirs, 'grants-owner%'))::uuid) ids;
  perform pg_temp.must('CG-14 an email that went is taken off, and one that nobody took stays',
    public.app_notices_told(v_ids) = 1
    and pg_temp.told(v_bot) = 'grants-admin@example.com false'
    and public.app_notices_told(v_ids) = 0
    and public.app_notices_told(null) = 0
    and public.app_notices_told('{}') = 0);

  -- The task takes what is due, oldest first, a batch at a time.
  perform pg_temp.owner_does(format(
    $q$update public.app_connection_notices set next_try_at = now() where connection_id = %L$q$, v_bot));
  perform pg_temp.owner_does(format(
    $q$update public.app_connection_notices set next_try_at = now() + interval '1 second'
        where connection_id = %L and email like 'grants-owner%%'$q$, v_theirs));
  perform pg_temp.owner_does(format(
    $q$update public.app_connection_notices set next_try_at = now() - interval '1 hour'
        where id = (select id from public.app_connection_notices where connection_id = %L and email like 'grants-crew%%' limit 1)$q$, v_theirs));
  perform pg_temp.must('CG-14 the task takes what is due, the longest waiting first',
    (select string_agg(c.email, ', ') from public.app_notices_claim(1) c) = 'grants-crew@example.com');
  perform pg_temp.must('CG-14 and the rest in its next batch, but nothing before its time: a second try waits twenty minutes',
    (select string_agg(c.email, ', ' order by c.email) from public.app_notices_claim(50) c) = 'grants-admin@example.com'
    and pg_temp.owner_counts(format(
      $q$select count(*) from public.app_connection_notices
          where connection_id = %L and tries = 2
            and next_try_at > now() + interval '19 minutes' and next_try_at <= now() + interval '20 minutes'$q$, v_bot)) = 1);
  perform pg_temp.owner_does(format(
    $q$update public.app_connection_notices set tries = 9, next_try_at = now() where connection_id = %L$q$, v_bot));
  perform pg_temp.must('CG-14 no try waits longer than four hours',
    (select count(*) from public.app_notices_claim(50)) = 1
    and pg_temp.owner_counts(format(
      $q$select count(*) from public.app_connection_notices
          where connection_id = %L and tries = 10 and next_try_at > now() + interval '3 hours 59 minutes'
            and next_try_at <= now() + interval '4 hours'$q$, v_bot)) = 1);
  perform pg_temp.must_refuse('CG-14 a batch of none', 'select * from public.app_notices_claim(0)');
  perform pg_temp.must_refuse('CG-14 a batch of more than 200', 'select * from public.app_notices_claim(201)');
  perform pg_temp.must_refuse('CG-14 a batch of no size', 'select * from public.app_notices_claim(null)');

  -- After three days it is old news.
  v_rows := pg_temp.owner_counts('select count(*) from public.app_connection_notices');
  perform pg_temp.owner_does(format(
    $q$update public.app_connection_notices set created_at = now() - interval '3 days 1 minute' where connection_id = %L$q$, v_bot));
  perform pg_temp.owner_does(format(
    $q$update public.app_connection_notices set created_at = now() - interval '2 days 23 hours' where connection_id = %L$q$, v_theirs));
  perform pg_temp.must('CG-14 asking for emails gives none up',
    (select count(*) from public.app_notices_claim(1, gen_random_uuid())) = 0
    and pg_temp.owner_counts('select count(*) from public.app_connection_notices') = v_rows);
  perform pg_temp.must('CG-14 an email that could not be sent for three days is given up and counted, and one a little younger is not',
    public.app_notices_give_up() = 1
    and pg_temp.owner_counts('select count(*) from public.app_connection_notices') = v_rows - 1
    and pg_temp.told(v_bot) = 'nobody'
    and public.app_notices_give_up() = 0);

  -- A press that cannot write down who is told lets nothing in.
  perform pg_temp.owner_does($q$
    create function pg_temp.writes_nothing() returns trigger language plpgsql as
      $f$ begin raise exception 'sample: nothing can be written down'; end $f$;
    create trigger sample_writes_nothing before insert on public.app_connection_notices
      for each row execute function pg_temp.writes_nothing()$q$);
  v_request := pg_temp.opens('sample_fourteen_l', array['contacts:read'], true, v_owner, 'fourteen-l');
  begin
    perform pg_temp.press(v_request, v_owner, v_c1, true, null, pg_temp.hash_of('fourteen-l code'));
    raise exception 'CG-14 a press that cannot write down who is told FAILED: it went through';
  exception when others then
    if sqlerrm not like 'sample: nothing can be written down' then raise; end if;
  end;
  perform pg_temp.must('CG-14 and it made no connection',
    pg_temp.owner_counts($q$select count(*) from public.app_connections where registered_app = 'sample_fourteen_l'$q$) = 0);
  perform pg_temp.owner_does('drop trigger sample_writes_nothing on public.app_connection_notices');

  -- An account that is deleted takes its address away from here too.
  perform pg_temp.owner_does(format(
    $q$update auth.users set email = 'deleted-' || id || '@account.invalid' where id = %L$q$, v_late));
  perform pg_temp.must('CG-14 what was still to be sent to somebody whose account is deleted is not sent, and the rest is',
    pg_temp.told(v_lates) = 'grants-admin@example.com false, grants-owner@example.com false'
    and pg_temp.owner_counts(format('select count(*) from public.app_connection_notices where user_id = %L', v_late)) = 0
    and pg_temp.owner_counts(format('select count(*) from public.app_connection_notices where pressed_by = %L', v_late)) = 5);
  perform pg_temp.must('CG-14 and the others are not told the name of an account that is gone',
    (select count(*) = 2 and count(c.member) = 0 and bool_and(c.for_person) from public.app_notices_claim(50, v_lates) c));
  perform pg_temp.owner_does(format($q$update auth.users set email = 'grants-admin-new@example.com' where id = %L$q$, v_admin));
  perform pg_temp.must('CG-14 an address that only changed keeps what was written to the one before',
    pg_temp.owner_counts(format('select count(*) from public.app_connection_notices where user_id = %L', v_admin)) > 0);
  perform pg_temp.owner_does(format(
    $q$update auth.users set email = 'gone-' || id || '@account.invalid' where id in (%L, %L)$q$, v_admin, v_owner));
  perform pg_temp.must('CG-14 an address that is none is not written down, whoever it is',
    pg_temp.told(pg_temp.connects('sample_fourteen_e', array['contacts:read'], true, v_crew, v_c1, 'fourteen-e'))
      = 'grants-crew@example.com true');
  perform pg_temp.owner_does(format($q$update auth.users set email = null where id = %L$q$, v_crew));
  perform pg_temp.must('CG-14 nor is no address, and somebody without one loses what was written',
    pg_temp.owner_counts(format('select count(*) from public.app_connection_notices where user_id = %L', v_crew)) = 0
    and pg_temp.told(pg_temp.connects('sample_fourteen_g', array['contacts:read'], true, v_crew, v_c1, 'fourteen-g')) = 'nobody');
  perform pg_temp.owner_does(format($q$update auth.users set email = '' where id = %L$q$, v_crew));
  perform pg_temp.must('CG-14 nor is an empty one',
    pg_temp.told(pg_temp.connects('sample_fourteen_i', array['contacts:read'], true, v_crew, v_c1, 'fourteen-i')) = 'nobody');
  begin
    perform pg_temp.owner_does(format(
      $q$insert into public.app_connection_notices (company_id, connection_id, user_id, email, pressed, pressed_by)
         values (%L, %L, %L, '', true, %L)$q$, v_c1, v_theirs, v_crew, v_crew));
    raise exception 'CG-14 a row with an empty address FAILED: it was written';
  exception when check_violation then null;
  end;

  -- What is given up goes a bite at a time, and no number of tries breaks the wait.
  perform pg_temp.owner_does('delete from public.app_connection_notices');
  perform pg_temp.owner_does(format(
    $q$insert into public.app_connection_notices (company_id, connection_id, user_id, email, pressed, pressed_by, created_at)
       select %L, %L, %L, 'grants-old-' || n || '@example.com', false, %L, now() - interval '4 days'
         from generate_series(1, 501) n$q$, v_c1, v_theirs, v_other, v_other));
  perform pg_temp.must('CG-14 five hundred old ones go in one run',
    public.app_notices_give_up() = 500
    and pg_temp.owner_counts('select count(*) from public.app_connection_notices') = 1);
  perform pg_temp.owner_does(
    $q$update public.app_connection_notices set created_at = now(), tries = 2000000000, next_try_at = now()$q$);
  perform pg_temp.must('CG-14 a great many tries later the wait is still four hours',
    (select count(*) from public.app_notices_claim(50)) = 1
    and pg_temp.owner_counts(
      $q$select count(*) from public.app_connection_notices
          where tries = 2000000001 and next_try_at > now() + interval '3 hours 59 minutes'
            and next_try_at <= now() + interval '4 hours'$q$) = 1);

  -- "This wasn't me" waits for a press that is being made, under the key a press is counted by.
  perform pg_temp.must('CG-14 ending what was let in waits for a press in flight before it looks',
    pg_temp.owner_counts($q$
      select count(*) from (select pg_get_functiondef('public.end_ways_in_since(uuid, timestamptz)'::regprocedure) as text) f
       where position($w$  perform pg_advisory_xact_lock(hashtextextended(
    'app_counts:' || p_company_id::text || ':proof_changes:company', 0));
  update public.app_connections a set disconnected_at = now()$w$ in f.text) > 0$q$) = 1);

  raise notice 'CG-14 PASSED: the press writes down who is told, and a task sends it until it has gone';
end $$;

-- What the table and its steps are open to.
reset role;
do $$
declare
  v_step text;
begin
  perform pg_temp.must('CG-14 the rows are for the steps alone to read or write',
    (select relrowsecurity from pg_class where oid = 'public.app_connection_notices'::regclass)
    and not exists (
      select 1 from information_schema.role_table_grants g
       where g.table_schema = 'public' and g.table_name = 'app_connection_notices'
         and g.grantee in ('service_role', 'authenticated', 'anon', 'PUBLIC')));
  foreach v_step in array array[
    'public.app_notices_claim(integer, uuid)',
    'public.app_notices_told(uuid[])',
    'public.app_notices_give_up()'
  ] loop
    perform pg_temp.must('CG-14 only the server asks ' || v_step,
      has_function_privilege('service_role', v_step, 'execute')
      and not has_function_privilege('authenticated', v_step, 'execute')
      and not has_function_privilege('anon', v_step, 'execute')
      and not has_function_privilege('public', v_step, 'execute'));
  end loop;
  foreach v_step in array array[
    'public.app_tell_of_press(uuid, uuid, uuid)',
    'public.forget_app_notices_of()'
  ] loop
    perform pg_temp.must('CG-14 nobody asks from outside ' || v_step,
      not has_function_privilege('service_role', v_step, 'execute')
      and not has_function_privilege('authenticated', v_step, 'execute')
      and not has_function_privilege('anon', v_step, 'execute')
      and not has_function_privilege('public', v_step, 'execute'));
  end loop;
  perform pg_temp.must('CG-14 each looks nowhere but where it says, as its owner',
    (select count(*) = 5 and bool_and(p.prosecdef and coalesce('search_path=""' = any (p.proconfig), false))
       from pg_proc p
      where p.pronamespace = 'public'::regnamespace
        and p.proname in ('app_notices_claim', 'app_notices_told', 'app_notices_give_up', 'app_tell_of_press',
                          'forget_app_notices_of')));
  perform pg_temp.must('CG-14 a row goes with its workspace, its connection and either of its people',
    (select count(*) = 4 and bool_and(k.confdeltype = 'c')
       from pg_constraint k
      where k.conrelid = 'public.app_connection_notices'::regclass and k.contype = 'f'));
  perform pg_temp.must('CG-14 a row stays in its workspace, and a restore leaves these alone',
    exists (select 1 from pg_trigger t
             where t.tgrelid = 'public.app_connection_notices'::regclass and t.tgname = 'company_never_changes')
    and (select how = 'stays' from restore.tables where name = 'app_connection_notices'));
  raise notice 'CG-14 PASSED: what is written down is for the steps alone';
end $$;

rollback;
