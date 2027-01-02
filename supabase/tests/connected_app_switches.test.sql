-- What we switch off is a row (D275): one app off for every workspace, or
-- everything off. The server presses off; only the table's owner puts it back.
--
-- Run with:
--   docker exec -i supabase_db_Loonext psql -U postgres -d postgres \
--     -v ON_ERROR_STOP=1 -f - < supabase/tests/connected_app_switches.test.sql
\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email) values
  ('c0af0000-0000-4000-8000-000000000001', 'switches-owner@example.com'),
  ('c0af0000-0000-4000-8000-000000000002', 'switches-crew@example.com'),
  ('c0af0000-0000-4000-8000-000000000004', 'switches-other-owner@example.com');
insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at) values
  ('c0af0000-0000-4000-8000-0000000000c1', 'Sample Heating',
   'c0af0000-0000-4000-8000-000000000001', 'US', '415', now()),
  ('c0af0000-0000-4000-8000-0000000000c2', 'Sample Plumbing',
   'c0af0000-0000-4000-8000-000000000004', 'US', '415', now());
insert into public.company_members (company_id, user_id, role) values
  ('c0af0000-0000-4000-8000-0000000000c1', 'c0af0000-0000-4000-8000-000000000001', 'owner'),
  ('c0af0000-0000-4000-8000-0000000000c1', 'c0af0000-0000-4000-8000-000000000002', 'member'),
  ('c0af0000-0000-4000-8000-0000000000c2', 'c0af0000-0000-4000-8000-000000000004', 'owner');

insert into public.phone_numbers (id, company_id, provisioning_key, country, number_e164, status) values
  ('c0af0000-0000-4000-8000-0000000000b1', 'c0af0000-0000-4000-8000-0000000000c1', 'pk-c0af-1', 'US', '+14155550341', 'active');
-- These workspaces let crew connect apps of their own, and hold the highest
-- numbers of how many one person connects, so the tests below can reach them.
update public.companies set crew_apps_enabled = true
 where id in ('c0af0000-0000-4000-8000-0000000000c1', 'c0af0000-0000-4000-8000-0000000000c2');
insert into public.app_limit_rows (limit_id, applies_to, company_id, value, reason)
select l, 'company', w.id, public.app_limit_highest(l), 'sample: a workspace that counts to the highest number'
  from unnest(array['new_connections', 'ai_connections_at_once']) l, public.companies w
 where w.id in ('c0af0000-0000-4000-8000-0000000000c1', 'c0af0000-0000-4000-8000-0000000000c2');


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

-- Is this answered with "switched off for now", and with nothing else?
create function pg_temp.says_off(p_sql text) returns boolean
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when sqlstate 'LXOFF' then
    return true;
  end;
  return false;
end $$;

-- The server holds nothing on the table, so the test looks, and does what is
-- ours to do, as its owner.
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

-- Does the table itself refuse this, with no grant in the way?
create function pg_temp.owner_is_refused(p_sql text) returns boolean
language plpgsql security definer as $$
begin
  begin
    execute p_sql;
  exception
    when check_violation or unique_violation or foreign_key_violation or not_null_violation
      or restrict_violation then
      return true;
  end;
  return false;
end $$;

create function pg_temp.back_on(p_what text, p_app text) returns void
language plpgsql security definer as $$
begin
  if public.app_switch_on(p_what, p_app, 'sample: all clear') is null then
    raise exception 'nothing was off to put back on: % %', p_what, p_app;
  end if;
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

create function pg_temp.verifier_of(p_word text) returns text
language sql as $$ select rpad(p_word, 43, 'x') $$;

create function pg_temp.challenge_of(p_word text) returns text
language sql as $$
  select translate(rtrim(encode(sha256(convert_to(pg_temp.verifier_of(p_word), 'UTF8')), 'base64'), '='), '+/', '-_')
$$;

create function pg_temp.opens(p_app text, p_person uuid, p_word text,
                              p_company uuid default 'c0af0000-0000-4000-8000-0000000000c1') returns uuid
language sql as $$
  select public.app_allow_open(
    p_app, 'https://' || p_app || '.example/client.json', 'https://' || p_app || '.example/callback',
    array['contacts:read'], pg_temp.challenge_of(p_word), 'public_api', 'sample-state', false, p_person,
    p_company, pg_temp.hash_of('ticket ' || gen_random_uuid()::text), clock_timestamp())
$$;

create function pg_temp.redeems(p_app text, p_word text) returns text
language sql as $$
  select status from public.app_code_redeem(
    pg_temp.hash_of(p_word || ' code'), 'https://' || p_app || '.example/client.json',
    'https://' || p_app || '.example/callback', pg_temp.verifier_of(p_word), 'public_api',
    pg_temp.hash_of(p_word || ' access'), pg_temp.hash_of(p_word || ' refresh'))
$$;

-- Allow, then the code for a pair of tokens. Returns the connection.
create function pg_temp.connects(p_app text, p_person uuid, p_company uuid, p_word text) returns uuid
language plpgsql as $$
declare
  v_connection uuid;
begin
  select connection_id into v_connection
    from pg_temp.press(pg_temp.opens(p_app, p_person, p_word, p_company), p_person, p_company, true, null,
                          pg_temp.hash_of(p_word || ' code'));
  if pg_temp.redeems(p_app, p_word) is distinct from 'issued' then
    raise exception 'connects(%): the code gave nothing', p_word;
  end if;
  return v_connection;
end $$;

-- What a token answers with: 'none' for no token, or how many permissions it
-- holds and on how many numbers, with 'off' before it when its app is switched off.
create function pg_temp.answers(p_word text) returns text
language sql as $$
  select coalesce(
    (select case when h.switched_off then 'off ' else '' end || cardinality(h.scopes)::text
            || case when h.all_numbers is not distinct from (h.number_ids is not null) then ' BROKEN'
                    when h.all_numbers then ' all numbers'
                    when cardinality(h.number_ids) > 0 then ' on ' || cardinality(h.number_ids)::text
                    else '' end
       from public.app_token_holder(pg_temp.hash_of(p_word), 'public_api') h),
    'none')
$$;

-- A workspace's own app for these tests. The step that makes one is run by the press
-- `company_app_make` (20270102193000) and no longer by the server, so it is run here as its owner.
create function pg_temp.own_app(p_company uuid, p_person uuid, p_name text, p_all_numbers boolean,
                                p_number_ids uuid[], p_token_hash text)
returns uuid language sql security definer as $$
  select connection_id from public.company_app_create(p_company, p_person, p_name, array['contacts:read'],
    p_all_numbers, p_number_ids, null, p_token_hash, 'lnx_app_1_Sample')
$$;

set local role service_role;

-- ===========================================================================
-- SW-1. The server presses off and reads what is off. It holds nothing on the
--       table and does not put a switch back on.
-- ===========================================================================
do $$
declare
  v_role text;
begin
  perform pg_temp.must_refuse('SW-1 the server reads the switches', 'select 1 from public.app_switches limit 1');
  perform pg_temp.must_refuse('SW-1 the server writes a switch itself',
    $q$insert into public.app_switches (what, off_reason) values ('everything', 'sample reason')$q$);
  perform pg_temp.must_refuse('SW-1 the server empties the switches', 'delete from public.app_switches');
  foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
    perform pg_temp.must('SW-1 ' || v_role || ' holds nothing on the table',
      not has_table_privilege(v_role, 'public.app_switches', 'select, insert, update, delete, truncate')
      and not has_any_column_privilege(v_role, 'public.app_switches', 'select, insert, update'));
    perform pg_temp.must('SW-1 ' || v_role || ' does not put a switch back on',
      not has_function_privilege(v_role, 'public.app_switch_on(text, text, text)', 'execute')
      and not has_function_privilege(v_role, 'public.app_is_off(text)', 'execute'));
  end loop;
  perform pg_temp.must('SW-1 the server presses off, reads what is off and asks whose a token is',
    has_function_privilege('service_role', 'public.app_switch_off(text, text, text)', 'execute')
    and has_function_privilege('service_role', 'public.app_switches_now()', 'execute')
    and has_function_privilege('service_role', 'public.app_token_holder(text, text)', 'execute'));
  perform pg_temp.must('SW-1 nobody signed in as a person presses, reads or asks',
    not has_function_privilege('anon', 'public.app_switch_off(text, text, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.app_switch_off(text, text, text)', 'execute')
    and not has_function_privilege('anon', 'public.app_switches_now()', 'execute')
    and not has_function_privilege('authenticated', 'public.app_switches_now()', 'execute')
    and not has_function_privilege('anon', 'public.app_token_holder(text, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.app_token_holder(text, text)', 'execute'));
  perform pg_temp.must('SW-1 back on runs as whoever calls it, so a grant alone would not make it the server''s',
    (select not p.prosecdef from pg_proc p where p.oid = 'public.app_switch_on(text, text, text)'::regprocedure));
  perform pg_temp.must('SW-1 a press waits two seconds for another and no longer',
    (select p.proconfig @> array['lock_timeout=2s'] from pg_proc p
      where p.oid = 'public.app_switch_off(text, text, text)'::regprocedure));
  perform pg_temp.must_refuse('SW-1 the server puts a switch back on',
    $q$select public.app_switch_on('everything', null, 'sample: all clear')$q$);
  raise notice 'SW-1 PASSED: the server presses off, and nothing more';
end $$;

-- ===========================================================================
-- SW-2. A press is a row that stays: off once, back on once, never rewritten.
-- ===========================================================================
do $$
declare
  v_first uuid;
  v_again uuid;
  v_n int;
begin
  perform pg_temp.must('SW-2 nothing is off to begin with', (select count(*) from public.app_switches_now()) = 0);
  perform pg_temp.must_refuse('SW-2 off with no reason', $q$select public.app_switch_off('app', 'sample_ai', null)$q$);
  perform pg_temp.must_refuse('SW-2 off with a reason of two letters', $q$select public.app_switch_off('app', 'sample_ai', 'no')$q$);
  perform pg_temp.must_refuse('SW-2 off with a reason of two lines', $q$select public.app_switch_off('app', 'sample_ai', E'sample\nreason')$q$);
  perform pg_temp.must_refuse('SW-2 a kind of switch nobody knows', $q$select public.app_switch_off('workspace', 'sample_ai', 'sample reason')$q$);
  perform pg_temp.must_refuse('SW-2 no kind of switch', $q$select public.app_switch_off(null, null, 'sample reason')$q$);
  perform pg_temp.must_refuse('SW-2 one app, and no app named', $q$select public.app_switch_off('app', null, 'sample reason')$q$);
  perform pg_temp.must_refuse('SW-2 everything, and an app named', $q$select public.app_switch_off('everything', 'sample_ai', 'sample reason')$q$);
  perform pg_temp.must_refuse('SW-2 an app''s name that is no id', $q$select public.app_switch_off('app', 'Sample AI', 'sample reason')$q$);

  v_first := public.app_switch_off('app', 'sample_ai', 'sample: its maker asked');
  v_again := public.app_switch_off('app', 'sample_ai', 'sample: pressed again');
  perform pg_temp.must('SW-2 pressed twice, it is off once', v_first = v_again
    and pg_temp.owner_counts($q$select count(*) from public.app_switches where registered_app = 'sample_ai'$q$) = 1);
  perform pg_temp.must('SW-2 the row says when, who and why',
    pg_temp.owner_counts($q$select count(*) from public.app_switches
      where registered_app = 'sample_ai' and off_at <= clock_timestamp() and off_at > clock_timestamp() - interval '1 minute'
        and off_by = session_user and off_reason = 'sample: its maker asked' and on_at is null$q$) = 1);
  perform pg_temp.must('SW-2 the server is told what is off and which sign-in pressed it, and not why',
    (select count(*) from public.app_switches_now() n
      where n.what = 'app' and n.registered_app = 'sample_ai' and n.off_by = session_user) = 1
    and (select count(*) from public.app_switches_now()) = 1);

  -- The table's own rules hold for its owner too.
  perform pg_temp.must('SW-2 a row written as already back on', pg_temp.owner_is_refused(
    $q$insert into public.app_switches (what, off_reason, on_at, on_by, on_reason)
       values ('everything', 'sample reason', now(), 'somebody', 'sample reason')$q$));
  perform pg_temp.owner_does($q$insert into public.app_switches (what, registered_app, off_at, off_by, off_reason)
    values ('app', 'sample_dated', now() - interval '1 year', 'somebody', 'sample reason')$q$);
  perform pg_temp.must('SW-2 a row says the time and the sign-in it was written at, whatever it was given',
    pg_temp.owner_counts($q$select count(*) from public.app_switches where registered_app = 'sample_dated'
      and off_by = session_user and off_at > clock_timestamp() - interval '1 minute'$q$) = 1);
  perform pg_temp.must('SW-2 the same thing off a second time', pg_temp.owner_is_refused(
    $q$insert into public.app_switches (what, registered_app, off_reason) values ('app', 'sample_ai', 'sample reason')$q$));
  perform pg_temp.must('SW-2 a row deleted', pg_temp.owner_is_refused(
    $q$delete from public.app_switches where registered_app = 'sample_ai'$q$));
  perform pg_temp.must('SW-2 a row made to name another app', pg_temp.owner_is_refused(
    $q$update public.app_switches set registered_app = 'sample_other', on_reason = 'sample reason' where registered_app = 'sample_ai'$q$));
  perform pg_temp.must('SW-2 a row given another reason', pg_temp.owner_is_refused(
    $q$update public.app_switches set off_reason = 'another reason' where registered_app = 'sample_ai'$q$));
  perform pg_temp.must('SW-2 a row given another time', pg_temp.owner_is_refused(
    $q$update public.app_switches set off_at = off_at - interval '1 hour', on_reason = 'sample reason' where registered_app = 'sample_ai'$q$));
  perform pg_temp.must('SW-2 back on with no reason', pg_temp.owner_is_refused(
    $q$update public.app_switches set on_at = now(), on_by = 'somebody' where registered_app = 'sample_ai'$q$));

  perform pg_temp.back_on('app', 'sample_ai');
  perform pg_temp.owner_does($q$update public.app_switches
    set on_at = now() + interval '1 year', on_by = 'somebody', on_reason = 'sample: all clear'
    where registered_app = 'sample_dated'$q$);
  perform pg_temp.must('SW-2 back on says the time and the sign-in it was written at, whatever it was given',
    pg_temp.owner_counts($q$select count(*) from public.app_switches where registered_app = 'sample_dated'
      and on_by = session_user and on_at <= clock_timestamp()$q$) = 1);
  perform pg_temp.must('SW-2 back on says when, who and why, and nothing is off',
    (select count(*) from public.app_switches_now()) = 0
    and pg_temp.owner_counts($q$select count(*) from public.app_switches where registered_app = 'sample_ai'
      and on_at >= off_at and on_by = session_user and on_reason = 'sample: all clear'$q$) = 1);
  perform pg_temp.must('SW-2 a row that is back on, switched again', pg_temp.owner_is_refused(
    $q$update public.app_switches set on_reason = 'another reason' where registered_app = 'sample_ai'$q$));
  perform pg_temp.must('SW-2 a row that is back on, made off again', pg_temp.owner_is_refused(
    $q$update public.app_switches set on_at = null, on_by = null, on_reason = null where registered_app = 'sample_ai'$q$));
  v_again := public.app_switch_off('app', 'sample_ai', 'sample: off a second time');
  perform pg_temp.must('SW-2 off again is a new row, and the old one stays',
    v_again is distinct from v_first
    and pg_temp.owner_counts($q$select count(*) from public.app_switches where registered_app = 'sample_ai'$q$) = 2);
  perform pg_temp.back_on('app', 'sample_ai');

  -- At most 50 apps off at a time, and everything off is not one of the 50.
  perform public.app_switch_off('everything', null, 'sample reason');
  for v_n in 1..50 loop
    perform public.app_switch_off('app', 'sample_n' || v_n, 'sample reason');
  end loop;
  perform pg_temp.must_refuse('SW-2 a fifty-first app off', $q$select public.app_switch_off('app', 'sample_n51', 'sample reason')$q$);
  perform pg_temp.back_on('everything', null);
  perform public.app_switch_off('everything', null, 'sample reason');
  perform pg_temp.must('SW-2 fifty names do not stand in the way of everything off',
    (select count(*) from public.app_switches_now()) = 51);
  perform pg_temp.back_on('everything', null);
  perform pg_temp.must('SW-2 and one of the fifty pressed again is still itself',
    public.app_switch_off('app', 'sample_n7', 'sample reason') is not null);
  for v_n in 1..50 loop
    perform pg_temp.back_on('app', 'sample_n' || v_n);
  end loop;
  raise notice 'SW-2 PASSED: a press is a row that stays, off once and back on once';
end $$;

-- ===========================================================================
-- SW-3. An app that is off answers with nothing, and says it is off. Other
--       apps go on.
-- ===========================================================================
do $$
declare
  v_c1    constant uuid := 'c0af0000-0000-4000-8000-0000000000c1';
  v_c2    constant uuid := 'c0af0000-0000-4000-8000-0000000000c2';
  v_owner constant uuid := 'c0af0000-0000-4000-8000-000000000001';
  v_other constant uuid := 'c0af0000-0000-4000-8000-000000000004';
begin
  perform pg_temp.connects('sample_zap', v_owner, v_c1, 'three-zap');
  perform pg_temp.connects('sample_zap', v_other, v_c2, 'three-zap-two');
  perform pg_temp.connects('sample_crm', v_owner, v_c1, 'three-crm');
  perform pg_temp.own_app(v_c1, v_owner, 'Dispatch', true, null, pg_temp.hash_of('three-bot'));
  perform pg_temp.must('SW-3 all four answer to begin with',
    pg_temp.answers('three-zap access') = '1 all numbers' and pg_temp.answers('three-zap-two access') = '1 all numbers'
    and pg_temp.answers('three-crm access') = '1 all numbers' and pg_temp.answers('three-bot') = '1 all numbers');

  perform public.app_switch_off('app', 'sample_zap', 'sample: its maker asked');
  perform pg_temp.must('SW-3 the app is off in every workspace, with no permission and no number',
    pg_temp.answers('three-zap access') = 'off 0' and pg_temp.answers('three-zap-two access') = 'off 0');
  perform pg_temp.must('SW-3 another app and a workspace''s own app go on',
    pg_temp.answers('three-crm access') = '1 all numbers' and pg_temp.answers('three-bot') = '1 all numbers');
  perform pg_temp.must('SW-3 what is no token is still no token', pg_temp.answers('three-nothing') = 'none');

  perform public.app_switch_off('everything', null, 'sample: looking into something');
  perform pg_temp.must('SW-3 with everything off, every app is',
    pg_temp.answers('three-zap access') = 'off 0' and pg_temp.answers('three-crm access') = 'off 0'
    and pg_temp.answers('three-bot') = 'off 0');

  perform pg_temp.back_on('everything', null);
  perform pg_temp.must('SW-3 everything back on leaves the one app off',
    pg_temp.answers('three-zap access') = 'off 0' and pg_temp.answers('three-crm access') = '1 all numbers'
    and pg_temp.answers('three-bot') = '1 all numbers');
  perform pg_temp.back_on('app', 'sample_zap');
  perform pg_temp.must('SW-3 back on, the same tokens answer as before',
    pg_temp.answers('three-zap access') = '1 all numbers' and pg_temp.answers('three-zap-two access') = '1 all numbers');
  raise notice 'SW-3 PASSED: an app that is off answers with nothing and says so';
end $$;

-- ===========================================================================
-- SW-4. While an app is off nobody connects it, and its code and its refresh
--       token are kept for when it is back on.
-- ===========================================================================
do $$
declare
  v_c1    constant uuid := 'c0af0000-0000-4000-8000-0000000000c1';
  v_owner constant uuid := 'c0af0000-0000-4000-8000-000000000001';
  v_open  uuid;
  v_wait  uuid;
begin
  -- One request is waiting for its press, and one is allowed with its code not yet exchanged.
  v_open := pg_temp.opens('sample_four', v_owner, 'four-waiting');
  v_wait := pg_temp.opens('sample_late', v_owner, 'four-late');
  perform pg_temp.press(v_wait, v_owner, v_c1, true, null, pg_temp.hash_of('four-late code'));
  perform pg_temp.connects('sample_live', v_owner, v_c1, 'four-live');
  perform pg_temp.press(pg_temp.opens('sample_wrong', v_owner, 'four-wrong'), v_owner, v_c1, true, null,
                           pg_temp.hash_of('four-wrong code'));

  perform public.app_switch_off('app', 'sample_four', 'sample reason');
  perform public.app_switch_off('app', 'sample_late', 'sample reason');
  perform public.app_switch_off('app', 'sample_live', 'sample reason');
  perform public.app_switch_off('app', 'sample_wrong', 'sample reason');

  perform pg_temp.must('SW-4 nobody starts connecting an app that is off', pg_temp.says_off(format(
    $q$select pg_temp.opens('sample_four', %L, 'four-new')$q$, v_owner)));
  perform pg_temp.must('SW-4 a press on Allow for it is not taken', pg_temp.says_off(format(
    $q$select pg_temp.press(%L, %L, %L, true, null, %L)$q$, v_open, v_owner, v_c1, pg_temp.hash_of('four-waiting code'))));
  perform pg_temp.must('SW-4 and it made no connection',
    (select count(*) from public.app_connections where registered_app = 'sample_four') = 0);
  perform pg_temp.must('SW-4 No is still an answer',
    (select redirect_uri from public.app_allow_refuse(v_open, v_owner, v_c1)) = 'https://sample_four.example/callback');

  perform pg_temp.must('SW-4 a wrong try of its code is still a try, refused as ever',
    (select status from public.app_code_redeem(
       pg_temp.hash_of('four-wrong code'), 'https://sample_wrong.example/client.json',
       'https://sample_wrong.example/callback', pg_temp.verifier_of('four-other'), 'public_api',
       pg_temp.hash_of('four-wrong access'), pg_temp.hash_of('four-wrong refresh'))) = 'refused'
    and pg_temp.redeems('sample_wrong', 'four-wrong') = 'refused');
  perform pg_temp.must('SW-4 its code is not exchanged', pg_temp.says_off(
    $q$select pg_temp.redeems('sample_late', 'four-late')$q$));
  perform pg_temp.must('SW-4 its refresh token is not exchanged', pg_temp.says_off(
    $q$select status from public.app_token_refresh(pg_temp.hash_of('four-live refresh'), 'sample_live', 'public_api',
         pg_temp.hash_of('four-live a2'), pg_temp.hash_of('four-live r2'))$q$));
  perform pg_temp.must('SW-4 another app connects meanwhile',
    pg_temp.connects('sample_free', v_owner, v_c1, 'four-free') is not null);

  perform pg_temp.back_on('app', 'sample_late');
  perform pg_temp.back_on('app', 'sample_live');
  perform pg_temp.must('SW-4 back on, the same code works: its one try was not spent',
    pg_temp.redeems('sample_late', 'four-late') = 'issued');
  perform pg_temp.must('SW-4 and the same refresh token works: its one use was not spent',
    (select status from public.app_token_refresh(pg_temp.hash_of('four-live refresh'), 'sample_live', 'public_api',
       pg_temp.hash_of('four-live a2'), pg_temp.hash_of('four-live r2'))) = 'issued');
  perform pg_temp.must('SW-4 what it got answers', pg_temp.answers('four-live a2') = '1 all numbers');

  -- With everything off it is the same for every app.
  perform public.app_switch_off('everything', null, 'sample reason');
  perform pg_temp.must('SW-4 with everything off, nobody starts connecting anything', pg_temp.says_off(format(
    $q$select pg_temp.opens('sample_free', %L, 'four-everything')$q$, v_owner)));
  perform pg_temp.must('SW-4 and no refresh token is exchanged', pg_temp.says_off(
    $q$select status from public.app_token_refresh(pg_temp.hash_of('four-live r2'), 'sample_live', 'public_api',
         pg_temp.hash_of('four-live a3'), pg_temp.hash_of('four-live r3'))$q$));
  -- People go on working: a workspace still makes an app of its own, and it
  -- answers once everything is back on.
  perform pg_temp.own_app(v_c1, v_owner, 'Night dispatch', false,
    array['c0af0000-0000-4000-8000-0000000000b1']::uuid[], pg_temp.hash_of('four-bot'));
  perform pg_temp.must('SW-4 a workspace''s own app made meanwhile is off too', pg_temp.answers('four-bot') = 'off 0');
  perform pg_temp.back_on('everything', null);
  perform pg_temp.must('SW-4 and answers when everything is back on', pg_temp.answers('four-bot') = '1 on 1');
  raise notice 'SW-4 PASSED: nothing is connected or exchanged while off, and nothing is spent';
end $$;

-- Which sign-in pressed a switch, and that one sign-in's fifty do not stand in
-- the way of another's press, cannot be tried here: this file runs under one
-- sign-in and may not take another.

rollback;
