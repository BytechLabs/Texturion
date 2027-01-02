-- The list of connected apps and the steps that pause one, turn it back on and
-- disconnect it (D275): who is shown which connection, who may change it, what
-- turning back on asks, and that the list and the steps say the same. And the
-- switch that lets crew connect apps of their own (D364): who changes it, what
-- switching on asks, and which apps it holds.
--
-- Run with:
--   docker exec -i supabase_db_Loonext psql -U postgres -d postgres \
--     -v ON_ERROR_STOP=1 -f - < supabase/tests/connected_app_changes.test.sql
\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email) values
  ('c0af0000-0000-4000-8000-000000000001', 'changes-owner@example.com'),
  ('c0af0000-0000-4000-8000-000000000002', 'changes-crew@example.com'),
  ('c0af0000-0000-4000-8000-000000000003', 'changes-gone@example.com'),
  ('c0af0000-0000-4000-8000-000000000004', 'changes-other-owner@example.com'),
  ('c0af0000-0000-4000-8000-000000000005', 'changes-admin@example.com'),
  ('c0af0000-0000-4000-8000-000000000006', 'changes-second-crew@example.com');
insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at) values
  ('c0af0000-0000-4000-8000-0000000000c1', 'Sample Heating',
   'c0af0000-0000-4000-8000-000000000001', 'US', '415', now()),
  ('c0af0000-0000-4000-8000-0000000000c2', 'Sample Plumbing',
   'c0af0000-0000-4000-8000-000000000004', 'US', '415', now());
insert into public.company_members (company_id, user_id, role, deactivated_at) values
  ('c0af0000-0000-4000-8000-0000000000c1', 'c0af0000-0000-4000-8000-000000000001', 'owner', null),
  ('c0af0000-0000-4000-8000-0000000000c1', 'c0af0000-0000-4000-8000-000000000002', 'member', null),
  ('c0af0000-0000-4000-8000-0000000000c1', 'c0af0000-0000-4000-8000-000000000003', 'admin', now()),
  ('c0af0000-0000-4000-8000-0000000000c2', 'c0af0000-0000-4000-8000-000000000004', 'owner', null),
  ('c0af0000-0000-4000-8000-0000000000c1', 'c0af0000-0000-4000-8000-000000000005', 'admin', null),
  ('c0af0000-0000-4000-8000-0000000000c1', 'c0af0000-0000-4000-8000-000000000006', 'member', null);
insert into public.phone_numbers (id, company_id, provisioning_key, country, number_e164, status) values
  ('c0af0000-0000-4000-8000-0000000000b1', 'c0af0000-0000-4000-8000-0000000000c1', 'pk-c0af-1', 'US', '+14155550341', 'active'),
  ('c0af0000-0000-4000-8000-0000000000b2', 'c0af0000-0000-4000-8000-0000000000c1', 'pk-c0af-2', 'US', '+14155550342', 'active');
-- These workspaces let crew connect apps of their own, and hold the highest
-- numbers of how many one person connects, so the tests below can reach them.
update public.companies set crew_apps_enabled = true
 where id in ('c0af0000-0000-4000-8000-0000000000c1', 'c0af0000-0000-4000-8000-0000000000c2');
insert into public.app_limit_rows (limit_id, applies_to, company_id, value, reason)
select l, 'company', w.id, public.app_limit_highest(l), 'sample: a workspace that counts to the highest number'
  from unnest(array['new_connections', 'ai_connections_at_once']) l, public.companies w
 where w.id in ('c0af0000-0000-4000-8000-0000000000c1', 'c0af0000-0000-4000-8000-0000000000c2');

create function pg_temp.must(p_name text, p_holds boolean) returns void
language plpgsql as $$
begin
  if p_holds is not true then
    raise exception '% FAILED', p_name;
  end if;
end $$;

-- One word must be another.
create function pg_temp.says(p_name text, p_said text, p_word text) returns void
language plpgsql as $$
begin
  if p_said is distinct from p_word then
    raise exception '% FAILED: said %, not %', p_name, coalesce(p_said, 'nothing'), p_word;
  end if;
end $$;

-- The server cannot read the history, so the test looks as its owner.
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

-- Does the database refuse this, asked as the owner of the tables?
create function pg_temp.owner_is_refused(p_sql text) returns boolean
language plpgsql security definer as $$
begin
  begin
    execute p_sql;
  exception when check_violation then
    return true;
  end;
  return false;
end $$;

-- What no press could write: a row as it would stand some time later.
create function pg_temp.owner_sets(p_connection uuid, p_set text) returns void
language plpgsql security definer as $$
begin
  execute format($q$alter table public.app_connections disable trigger user;
    update public.app_connections set %s where id = %L;
    alter table public.app_connections enable trigger user$q$, p_set, p_connection);
end $$;

create function pg_temp.lines(p_connection uuid, p_action text) returns bigint
language sql as $$
  select pg_temp.owner_counts(format(
    $q$select count(*) from public.audit_log where target_id = %L and action = %L$q$, p_connection::text, p_action))
$$;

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

-- An app we registered, allowed by a press: for one person, or for the workspace.
create function pg_temp.allowed(p_company uuid, p_person uuid, p_app text, p_for_person boolean) returns uuid
language plpgsql as $$
declare
  v_connection uuid;
  v_request uuid;
begin
  v_request := public.app_allow_open(p_app, 'https://' || p_app || '.example/client.json', 'https://' || p_app || '.example/callback',
    array['contacts:read'], repeat('a', 43), case when p_for_person then 'mcp' else 'public_api' end, 'sample-state',
    p_for_person, p_person, p_company, pg_temp.hash_of('ticket ' || gen_random_uuid()::text), clock_timestamp());
  -- Proof counts once it is newer than the request.
  perform pg_temp.forgets_presses();
  perform pg_temp.proves(p_person);
  select a.connection_id into v_connection from public.app_allow(
    v_request, p_person, p_company, '5e550000-0000-4000-8000-000000000001', true, null,
    pg_temp.hash_of('changes code ' || gen_random_uuid()::text)) a;
  return v_connection;
end $$;

-- The connections these tests change, by a name.
create temporary table sample_connections (name text primary key, id uuid not null) on commit drop;
grant select, insert, update on sample_connections to service_role;

create function pg_temp.the(p_name text) returns uuid
language sql as $$ select id from sample_connections where name = p_name $$;

-- The three changes as the server asks for them, in the first workspace.
create function pg_temp.ends(p_name text, p_person uuid) returns text
language sql as $$
  select public.app_connection_end(pg_temp.the(p_name), p_person, 'c0af0000-0000-4000-8000-0000000000c1')
$$;

create function pg_temp.pauses(p_name text, p_person uuid) returns text
language sql as $$
  select public.app_connection_pause(pg_temp.the(p_name), p_person, 'c0af0000-0000-4000-8000-0000000000c1')
$$;

create function pg_temp.turns_on(p_name text, p_person uuid) returns text
language sql as $$
  select public.app_connection_turn_on(pg_temp.the(p_name), p_person, 'c0af0000-0000-4000-8000-0000000000c1',
    '5e550000-0000-4000-8000-000000000001')
$$;

-- What the list says about one change of one connection, for one person. Nothing when it is not shown.
create function pg_temp.listed(p_name text, p_person uuid, p_what text default 'disconnect') returns text
language sql as $$
  select case p_what when 'pause' then s.pause when 'turn_on' then s.turn_on when 'disconnect' then s.disconnect end
    from public.app_connections_seen('c0af0000-0000-4000-8000-0000000000c1', p_person) s
   where s.id = pg_temp.the(p_name)
$$;

-- One connection's row, read as the server reads it.
create function pg_temp.row_of(p_name text) returns public.app_connections
language sql as $$ select c from public.app_connections c where c.id = pg_temp.the(p_name) $$;

-- The lines of one kind the history holds for one connection, by one person, with what they say.
create function pg_temp.lines_saying(p_connection uuid, p_action text, p_person uuid, p_after text) returns bigint
language sql as $$
  select pg_temp.owner_counts(format(
    $q$select count(*) from public.audit_log where target_id = %L and action = %L and actor_user_id = %L
        and company_id = 'c0af0000-0000-4000-8000-0000000000c1' and target_type = 'app_connection'
        and before = '{}'::jsonb and after = %L::jsonb$q$, p_connection::text, p_action, p_person, p_after))
$$;

-- How many changes that take proof the first workspace has counted this hour.
create function pg_temp.changes_counted() returns bigint
language sql as $$
  select pg_temp.owner_counts($q$select coalesce(sum(used), 0) from public.app_counts
    where company_id = 'c0af0000-0000-4000-8000-0000000000c1' and limit_id = 'proof_changes'$q$)
$$;

-- The first workspace has made as many as it may this hour.
create function pg_temp.fills_changes() returns void
language sql as $$
  select pg_temp.owner_does($q$insert into public.app_counts (company_id, limit_id, counted_for, period_start, period_end, used)
    select 'c0af0000-0000-4000-8000-0000000000c1', 'proof_changes', 'company', s.period_start, s.period_end,
           public.app_limit_in_force('proof_changes', 'c0af0000-0000-4000-8000-0000000000c1', null)
      from public.app_count_standing('c0af0000-0000-4000-8000-0000000000c1', 'proof_changes', 'company', clock_timestamp()) s
    on conflict on constraint app_counts_pkey do update set used = excluded.used$q$)
$$;

-- "This wasn't me" holds in the first workspace, or no longer does.
create function pg_temp.stops_changes(p_stopped boolean) returns void
language sql as $$
  select pg_temp.owner_does(format($q$update public.companies set changes_stopped_until = %s
    where id = 'c0af0000-0000-4000-8000-0000000000c1'$q$,
    case when p_stopped then $q$now() + interval '1 hour'$q$ else 'null' end))
$$;

-- What a press on Allow says, taken back when it is taken.
create function pg_temp.press_says(p_request uuid, p_person uuid) returns text
language plpgsql as $$
begin
  begin
    perform public.app_allow(p_request, p_person, 'c0af0000-0000-4000-8000-0000000000c1',
      '5e550000-0000-4000-8000-000000000001', true, null, pg_temp.hash_of('sample code'));
    raise exception 'taken back' using errcode = 'LXTST';
  exception
    when check_violation then return sqlerrm;
    when sqlstate 'LXTST' then return 'took it';
  end;
end $$;

-- The press on the switch for crew apps, as the server asks for it, in the first workspace.
create function pg_temp.switches(p_on boolean, p_person uuid) returns text
language sql as $$
  select public.app_crew_switch_set('c0af0000-0000-4000-8000-0000000000c1', p_person,
    '5e550000-0000-4000-8000-000000000001', p_on)
$$;

-- The switch as one person is shown it: whether it is on, and what stands in the way of changing it.
create function pg_temp.switch_shown(p_person uuid, p_company uuid default 'c0af0000-0000-4000-8000-0000000000c1')
returns text
language sql as $$
  select string_agg(case when s.is_on then 'on' else 'off' end || ' ' || s.change, ', ')
    from public.app_crew_switch_seen(p_company, p_person) s
$$;

-- Whether somebody lets an app in, as the Allow page is told it, and as every step underneath asks it.
create function pg_temp.let_in(p_person uuid, p_for_person boolean, p_company uuid default 'c0af0000-0000-4000-8000-0000000000c1')
returns text
language sql as $$
  select string_agg(s.word, ', ')
         || case pg_temp.owner_counts(format('select count(*) where public.app_may_let_in(%L, %L, %L)', p_company, p_person, p_for_person))
              when 1 then ' yes' else ' no' end
    from public.app_let_in_seen(p_company, p_person, p_for_person) s
$$;

-- The first workspace's own row, read as the owner of the tables.
create function pg_temp.workspace() returns public.companies
language sql security definer as $$
  select w from public.companies w where w.id = 'c0af0000-0000-4000-8000-0000000000c1'
$$;

-- The lines the history holds about the switch, by one person or by nobody, with what they say.
create function pg_temp.switch_lines(p_action text, p_person uuid, p_after text) returns bigint
language sql as $$
  select pg_temp.owner_counts(format(
    $q$select count(*) from public.audit_log where action = %L and actor_user_id is not distinct from %L
        and company_id = 'c0af0000-0000-4000-8000-0000000000c1' and target_type = 'company'
        and target_id = 'c0af0000-0000-4000-8000-0000000000c1'
        and before = %L::jsonb and after = %L::jsonb$q$,
    p_action, p_person, case when p_action = 'crew_apps.switched_on' then '{"on":false}' else '{"on":true}' end, p_after))
$$;

-- Whether the list says the switch holds one connection, for one person.
create function pg_temp.held(p_name text, p_person uuid) returns boolean
language sql as $$
  select s.held_by_switch
    from public.app_connections_seen('c0af0000-0000-4000-8000-0000000000c1', p_person) s
   where s.id = pg_temp.the(p_name)
$$;

set local role service_role;

do $$
declare
  v_owner  constant uuid := 'c0af0000-0000-4000-8000-000000000001';
  v_crew   constant uuid := 'c0af0000-0000-4000-8000-000000000002';
  v_other  constant uuid := 'c0af0000-0000-4000-8000-000000000004';
  v_admin  constant uuid := 'c0af0000-0000-4000-8000-000000000005';
  v_second constant uuid := 'c0af0000-0000-4000-8000-000000000006';
  v_c1     constant uuid := 'c0af0000-0000-4000-8000-0000000000c1';
  v_c2     constant uuid := 'c0af0000-0000-4000-8000-0000000000c2';
begin
  insert into sample_connections values
    ('the bot', pg_temp.allowed(v_c1, v_owner, 'sample_bot', false)),
    ('the admin''s bot', pg_temp.allowed(v_c1, v_admin, 'sample_second_bot', false)),
    ('the crew''s', pg_temp.allowed(v_c1, v_crew, 'sample_ai', true)),
    ('the second crew''s', pg_temp.allowed(v_c1, v_second, 'sample_ai', true)),
    ('the owner''s', pg_temp.allowed(v_c1, v_owner, 'sample_ai', true)),
    ('their own app', (select connection_id from public.company_app_create(
      v_c1, v_owner, 'Dispatch', array['contacts:read'], false, array['c0af0000-0000-4000-8000-0000000000b1']::uuid[], null,
      pg_temp.hash_of('changes own app'), 'lnx_app_1_Sample'))),
    ('next door''s', pg_temp.allowed(v_c2, v_other, 'sample_bot', false));
end $$;

-- ===========================================================================
-- CC-1. The server asks the seven steps, and nobody else asks anything.
-- ===========================================================================
do $$
declare
  v_step text;
begin
  foreach v_step in array array[
    'public.app_connections_seen(uuid, uuid)', 'public.app_connection_end(uuid, uuid, uuid)',
    'public.app_connection_pause(uuid, uuid, uuid)', 'public.app_connection_turn_on(uuid, uuid, uuid, uuid)',
    'public.app_crew_switch_seen(uuid, uuid)', 'public.app_crew_switch_set(uuid, uuid, uuid, boolean)',
    'public.app_let_in_seen(uuid, uuid, boolean)']
  loop
    perform pg_temp.must('CC-1 the server asks ' || v_step, has_function_privilege('service_role', v_step, 'execute'));
    perform pg_temp.must('CC-1 nobody signed in, and nobody at all, asks ' || v_step,
      not has_function_privilege('authenticated', v_step, 'execute')
      and not has_function_privilege('anon', v_step, 'execute'));
  end loop;
  foreach v_step in array array[
    'public.app_connection_stop(public.app_connections, uuid, text)', 'public.app_proof_spent_at(uuid)',
    'public.app_connection_hold(public.app_connections)', 'public.app_crew_switch_stop(uuid, uuid)',
    'public.app_let_in_word(uuid, uuid, boolean)', 'public.app_may_let_in(uuid, uuid, boolean)']
  loop
    perform pg_temp.must('CC-1 nobody calls the step underneath, ' || v_step,
      not has_function_privilege('service_role', v_step, 'execute')
      and not has_function_privilege('authenticated', v_step, 'execute')
      and not has_function_privilege('anon', v_step, 'execute'));
  end loop;
  perform pg_temp.must('CC-1 all thirteen run as their owner, with a fixed search path',
    (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname in ('app_connection_stop', 'app_connections_seen', 'app_connection_end',
                          'app_connection_pause', 'app_connection_turn_on', 'app_proof_spent_at',
                          'app_connection_hold', 'app_crew_switch_stop', 'app_crew_switch_seen',
                          'app_crew_switch_set', 'app_let_in_word', 'app_may_let_in', 'app_let_in_seen')
        and p.prosecdef and p.proconfig @> array['search_path=""']) = 13);
  perform pg_temp.must('CC-1 the steps that wait for a lock give up after two seconds',
    (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname in ('app_connection_pause', 'app_connection_turn_on', 'app_crew_switch_set')
        and p.proconfig @> array['lock_timeout=2s']) = 3);
  perform pg_temp.must('CC-1 the step underneath knows its three changes',
    pg_temp.owner_counts(format($q$select count(*) from public.app_connections c, unnest(array['pause', 'turn_on', 'disconnect']) what
      where c.id = %L and public.app_connection_stop(c, 'c0af0000-0000-4000-8000-000000000001', what) in ('go', 'done')$q$,
      pg_temp.the('the bot'))) = 3);
  perform pg_temp.must('CC-1 and refuses any other',
    pg_temp.owner_is_refused(format($q$select public.app_connection_stop(c, 'c0af0000-0000-4000-8000-000000000001', 'resume')
      from public.app_connections c where c.id = %L$q$, pg_temp.the('the bot')))
    and pg_temp.owner_is_refused(format($q$select public.app_connection_stop(c, 'c0af0000-0000-4000-8000-000000000001', null)
      from public.app_connections c where c.id = %L$q$, pg_temp.the('the bot'))));
  perform pg_temp.must('CC-1 when a proof was spent is read and written by the steps alone',
    (select c.relrowsecurity from pg_class c where c.oid = 'public.app_proofs_spent'::regclass)
    and not exists (select 1 from pg_policy p where p.polrelid = 'public.app_proofs_spent'::regclass)
    and not exists (
      select 1 from unnest(array['service_role', 'authenticated', 'anon']) r(role),
                    unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) w(what)
       where has_table_privilege(r.role, 'public.app_proofs_spent', w.what)
          or has_any_column_privilege(r.role, 'public.app_proofs_spent', 'select, insert, update, references')));
  raise notice 'CC-1 PASSED: the server asks seven steps, and nobody else asks anything';
end $$;

-- ===========================================================================
-- CC-2. Who is shown what.
-- ===========================================================================
do $$
declare
  v_owner  constant uuid := 'c0af0000-0000-4000-8000-000000000001';
  v_crew   constant uuid := 'c0af0000-0000-4000-8000-000000000002';
  v_gone   constant uuid := 'c0af0000-0000-4000-8000-000000000003';
  v_other  constant uuid := 'c0af0000-0000-4000-8000-000000000004';
  v_admin  constant uuid := 'c0af0000-0000-4000-8000-000000000005';
  v_second constant uuid := 'c0af0000-0000-4000-8000-000000000006';
  v_c1     constant uuid := 'c0af0000-0000-4000-8000-0000000000c1';
  v_c2     constant uuid := 'c0af0000-0000-4000-8000-0000000000c2';
  v_row record;
begin
  perform pg_temp.must('CC-2 the owner is shown every connection of the workspace and no other',
    (select array_agg(s.id order by s.id) from public.app_connections_seen(v_c1, v_owner) s)
      = (select array_agg(c.id order by c.id) from sample_connections c where c.name <> 'next door''s'));
  perform pg_temp.must('CC-2 an admin is shown the same',
    (select array_agg(s.id order by s.id) from public.app_connections_seen(v_c1, v_admin) s)
      = (select array_agg(s.id order by s.id) from public.app_connections_seen(v_c1, v_owner) s));
  perform pg_temp.must('CC-2 a crew member is shown the one that works for them',
    (select array_agg(s.id) from public.app_connections_seen(v_c1, v_crew) s) = array[pg_temp.the('the crew''s')]);
  perform pg_temp.must('CC-2 an admin who was taken off the team is shown nothing',
    not exists (select 1 from public.app_connections_seen(v_c1, v_gone)));
  perform pg_temp.must('CC-2 somebody from another workspace is shown nothing',
    not exists (select 1 from public.app_connections_seen(v_c1, v_other)));
  perform pg_temp.must('CC-2 nobody is shown nothing',
    not exists (select 1 from public.app_connections_seen(v_c1, null))
    and not exists (select 1 from public.app_connections_seen(null, v_owner)));
  perform pg_temp.must('CC-2 an owner here is shown nothing of next door',
    not exists (select 1 from public.app_connections_seen(v_c2, v_owner)));

  select * into v_row from public.app_connections_seen(v_c1, v_owner) s where s.id = pg_temp.the('their own app');
  perform pg_temp.must('CC-2 a workspace''s own app is shown with its name, its numbers and that it is not disconnected here',
    v_row.own_app_name = 'Dispatch' and v_row.registered_app is null and v_row.person_id is null
    and not v_row.all_numbers and v_row.number_ids = array['c0af0000-0000-4000-8000-0000000000b1']::uuid[]
    and v_row.disconnect = 'own_app' and not v_row.paused and not v_row.paused_by_us and not v_row.ran_out
    and v_row.pause = 'own_app' and v_row.turn_on = 'own_app' and not v_row.paused_by_person);
  select * into v_row from public.app_connections_seen(v_c1, v_crew) s;
  perform pg_temp.must('CC-2 an app for one person is shown with whose it is, and when it runs out',
    v_row.registered_app = 'sample_ai' and v_row.person_id = v_crew and v_row.own_app_name is null
    and v_row.all_numbers and v_row.number_ids = '{}'::uuid[] and v_row.expires_at > now() and not v_row.ran_out
    and v_row.scopes = array['contacts:read'] and v_row.disconnect = 'go' and not v_row.paused and not v_row.paused_by_us
    and not v_row.paused_by_person and v_row.pause = 'go' and v_row.turn_on = 'done');

  -- How a connection stands.
  perform pg_temp.owner_sets(pg_temp.the('the crew''s'), $q$expires_at = clock_timestamp() - interval '1 second'$q$);
  select * into v_row from public.app_connections_seen(v_c1, v_crew) s;
  perform pg_temp.must('CC-2 one that ran out is still shown, says so, and can be paused or disconnected',
    v_row.ran_out and v_row.disconnect = 'go' and v_row.pause = 'go');
  perform pg_temp.owner_sets(pg_temp.the('the crew''s'), $q$expires_at = granted_at + interval '90 days'$q$);
  perform pg_temp.owner_sets(pg_temp.the('the crew''s'), format('paused_at = now(), paused_by = %L', v_owner));
  select * into v_row from public.app_connections_seen(v_c1, v_crew) s;
  perform pg_temp.must('CC-2 one that who runs the workspace paused says so, and is theirs to turn back on',
    v_row.paused and not v_row.paused_by_us and not v_row.paused_by_person
    and v_row.disconnect = 'go' and v_row.pause = 'done' and v_row.turn_on = 'not_yours');
  perform pg_temp.must('CC-2 which the owner and an admin are told',
    pg_temp.listed('the crew''s', v_owner, 'turn_on') = 'go' and pg_temp.listed('the crew''s', v_admin, 'turn_on') = 'go'
    and pg_temp.listed('the crew''s', v_owner, 'pause') = 'done');
  perform pg_temp.owner_sets(pg_temp.the('the crew''s'), format('paused_by = %L', v_crew));
  select * into v_row from public.app_connections_seen(v_c1, v_crew) s;
  perform pg_temp.must('CC-2 one that its own person paused says so, and is theirs to turn back on',
    v_row.paused and not v_row.paused_by_us and v_row.paused_by_person
    and v_row.disconnect = 'go' and v_row.pause = 'done' and v_row.turn_on = 'go');
  perform pg_temp.must('CC-2 who runs the workspace neither pauses over it nor turns it back on',
    pg_temp.listed('the crew''s', v_owner, 'turn_on') = 'not_yours' and pg_temp.listed('the crew''s', v_owner, 'pause') = 'done'
    and pg_temp.listed('the crew''s', v_admin, 'turn_on') = 'not_yours' and pg_temp.listed('the crew''s', v_admin, 'pause') = 'done');
  perform pg_temp.owner_sets(pg_temp.the('the crew''s'), 'paused_by = null');
  select * into v_row from public.app_connections_seen(v_c1, v_crew) s;
  perform pg_temp.must('CC-2 one that we paused says so, can be disconnected, and is nobody''s here to turn back on',
    v_row.paused and v_row.paused_by_us and not v_row.paused_by_person
    and v_row.disconnect = 'go' and v_row.pause = 'done' and v_row.turn_on = 'ours'
    and pg_temp.listed('the crew''s', v_owner, 'turn_on') = 'ours' and pg_temp.listed('the crew''s', v_owner, 'pause') = 'done');
  perform pg_temp.owner_sets(pg_temp.the('the crew''s'), 'paused_at = null');
  -- A bot has no person, so nobody paused it for themselves.
  perform pg_temp.owner_sets(pg_temp.the('the bot'), format('paused_at = now(), paused_by = %L', v_owner));
  select * into v_row from public.app_connections_seen(v_c1, v_admin) s where s.id = pg_temp.the('the bot');
  perform pg_temp.must('CC-2 a bot the owner paused is an admin''s to turn back on too',
    v_row.paused and not v_row.paused_by_person and v_row.turn_on = 'go' and v_row.pause = 'done');
  perform pg_temp.owner_sets(pg_temp.the('the bot'), 'paused_at = null, paused_by = null');

  -- Newest first.
  perform pg_temp.owner_sets(pg_temp.the('the bot'), $q$connected_at = connected_at - interval '2 days'$q$);
  perform pg_temp.owner_sets(pg_temp.the('the owner''s'), $q$connected_at = connected_at - interval '1 day'$q$);
  perform pg_temp.must('CC-2 the newest connection is shown first and the oldest last',
    (select array_agg(s.id) from public.app_connections_seen(v_c1, v_owner) s
      where s.id in (pg_temp.the('the bot'), pg_temp.the('the owner''s'), pg_temp.the('the crew''s')))
      = array[pg_temp.the('the crew''s'), pg_temp.the('the owner''s'), pg_temp.the('the bot')]);

  -- Somebody taken off the team is shown nothing, and ends nothing, of what worked for them.
  perform pg_temp.owner_does(format($q$update public.company_members set deactivated_at = now() where company_id = %L and user_id = %L$q$, v_c1, v_crew));
  perform pg_temp.must('CC-2 somebody taken off the team is not shown the app that worked for them',
    not exists (select 1 from public.app_connections_seen(v_c1, v_crew)));
  perform pg_temp.says('CC-2 nor do they disconnect it', pg_temp.ends('the crew''s', v_crew), 'gone');
  perform pg_temp.says('CC-2 or pause it', pg_temp.pauses('the crew''s', v_crew), 'gone');
  perform pg_temp.says('CC-2 or turn it back on', pg_temp.turns_on('the crew''s', v_crew), 'gone');
  perform pg_temp.must('CC-2 the owner still is, and may end it', pg_temp.listed('the crew''s', v_owner) = 'go');
  perform pg_temp.owner_does(format($q$update public.company_members set deactivated_at = null where company_id = %L and user_id = %L$q$, v_c1, v_crew));

  -- Theirs is what works for them, not what they connected: an admin who is crew now, and the bot they connected.
  perform pg_temp.owner_does(format($q$update public.company_members set role = 'member' where company_id = %L and user_id = %L$q$, v_c1, v_admin));
  perform pg_temp.must('CC-2 an admin who is crew now is not shown the bot they connected, or anything else',
    not exists (select 1 from public.app_connections_seen(v_c1, v_admin)));
  perform pg_temp.says('CC-2 nor do they disconnect it', pg_temp.ends('the admin''s bot', v_admin), 'gone');
  perform pg_temp.says('CC-2 or pause it', pg_temp.pauses('the admin''s bot', v_admin), 'gone');
  perform pg_temp.says('CC-2 or turn it back on', pg_temp.turns_on('the admin''s bot', v_admin), 'gone');
  perform pg_temp.owner_does(format($q$update public.company_members set role = 'admin' where company_id = %L and user_id = %L$q$, v_c1, v_admin));
  raise notice 'CC-2 PASSED: somebody is shown their own apps, and who runs the workspace every one';
end $$;

-- ===========================================================================
-- CC-3. Pausing.
-- ===========================================================================
do $$
declare
  v_owner  constant uuid := 'c0af0000-0000-4000-8000-000000000001';
  v_crew   constant uuid := 'c0af0000-0000-4000-8000-000000000002';
  v_gone   constant uuid := 'c0af0000-0000-4000-8000-000000000003';
  v_other  constant uuid := 'c0af0000-0000-4000-8000-000000000004';
  v_admin  constant uuid := 'c0af0000-0000-4000-8000-000000000005';
  v_second constant uuid := 'c0af0000-0000-4000-8000-000000000006';
  v_c1     constant uuid := 'c0af0000-0000-4000-8000-0000000000c1';
  v_c2     constant uuid := 'c0af0000-0000-4000-8000-0000000000c2';
  v_row public.app_connections;
  v_at  timestamptz;
begin
  perform pg_temp.says('CC-3 another crew member pauses it', pg_temp.pauses('the crew''s', v_second), 'gone');
  perform pg_temp.says('CC-3 somebody from another workspace pauses it', pg_temp.pauses('the crew''s', v_other), 'gone');
  perform pg_temp.says('CC-3 an admin who was taken off the team pauses the bot', pg_temp.pauses('the bot', v_gone), 'gone');
  perform pg_temp.says('CC-3 a crew member pauses the workspace''s bot', pg_temp.pauses('the bot', v_crew), 'gone');
  perform pg_temp.says('CC-3 nobody pauses it', pg_temp.pauses('the crew''s', null), 'gone');
  perform pg_temp.says('CC-3 the owner pauses it as if it were next door''s',
    public.app_connection_pause(pg_temp.the('the crew''s'), v_owner, v_c2), 'gone');
  perform pg_temp.says('CC-3 next door''s owner pauses it as if it were theirs',
    public.app_connection_pause(pg_temp.the('the crew''s'), v_other, v_c2), 'gone');
  perform pg_temp.says('CC-3 the owner pauses next door''s as if it were here',
    public.app_connection_pause(pg_temp.the('next door''s'), v_owner, v_c1), 'gone');
  perform pg_temp.says('CC-3 a connection nobody has',
    public.app_connection_pause('c0af0000-0000-4000-8000-0000000000ff', v_owner, v_c1), 'gone');
  perform pg_temp.says('CC-3 no connection at all', public.app_connection_pause(null, v_owner, v_c1), 'gone');
  perform pg_temp.says('CC-3 a workspace''s own app is not paused here', pg_temp.pauses('their own app', v_owner), 'own_app');
  perform pg_temp.must('CC-3 none of that paused anything or wrote a line',
    not exists (select 1 from public.app_connections c where c.paused_at is not null)
    and pg_temp.owner_counts($q$select count(*) from public.audit_log where action = 'app_connection.paused'$q$) = 0);

  -- Taking away is never stopped.
  perform pg_temp.stops_changes(true);
  perform pg_temp.says('CC-3 somebody pauses their own app while changes are stopped', pg_temp.pauses('the second crew''s', v_second), 'done');
  perform pg_temp.stops_changes(false);
  v_row := pg_temp.row_of('the second crew''s');
  v_at := v_row.paused_at;
  perform pg_temp.must('CC-3 it says who paused it and when',
    v_row.paused_by = v_second and v_row.paused_at between now() and clock_timestamp());
  perform pg_temp.must('CC-3 the history has one line, by them, that says it was their own',
    pg_temp.lines(pg_temp.the('the second crew''s'), 'app_connection.paused') = 1
    and pg_temp.lines_saying(pg_temp.the('the second crew''s'), 'app_connection.paused', v_second,
      '{"app":"sample_ai","for_person":true,"their_own":true}') = 1);
  perform pg_temp.says('CC-3 paused twice', pg_temp.pauses('the second crew''s', v_second), 'done');
  perform pg_temp.says('CC-3 paused by another crew member', pg_temp.pauses('the second crew''s', v_crew), 'gone');
  -- A pause stays whose it is: nobody pauses over somebody else's.
  perform pg_temp.says('CC-3 an admin pauses what its person paused', pg_temp.pauses('the second crew''s', v_admin), 'done');
  perform pg_temp.says('CC-3 the owner does', pg_temp.pauses('the second crew''s', v_owner), 'done');
  v_row := pg_temp.row_of('the second crew''s');
  perform pg_temp.must('CC-3 none of which writes anything more, and the pause stays theirs, since when it was',
    pg_temp.lines(pg_temp.the('the second crew''s'), 'app_connection.paused') = 1
    and v_row.paused_by = v_second and v_row.paused_at = v_at);
  perform pg_temp.must('CC-3 the list offers whoever runs the workspace no pause and no turning on for it',
    pg_temp.listed('the second crew''s', v_admin, 'pause') = 'done'
    and pg_temp.listed('the second crew''s', v_admin, 'turn_on') = 'not_yours');
  perform pg_temp.owner_sets(pg_temp.the('the second crew''s'), 'paused_at = null, paused_by = null');

  -- Who runs the workspace pauses somebody else's app.
  perform pg_temp.says('CC-3 an admin pauses a crew member''s app', pg_temp.pauses('the crew''s', v_admin), 'done');
  v_row := pg_temp.row_of('the crew''s');
  v_at := v_row.paused_at;
  perform pg_temp.must('CC-3 the pause is the admin''s, and the history says it was somebody else''s app',
    v_row.paused_by = v_admin and v_row.paused_at between now() and clock_timestamp()
    and pg_temp.lines(pg_temp.the('the crew''s'), 'app_connection.paused') = 1
    and pg_temp.lines_saying(pg_temp.the('the crew''s'), 'app_connection.paused', v_admin,
      '{"app":"sample_ai","for_person":true,"their_own":false}') = 1);
  perform pg_temp.says('CC-3 the owner pauses what an admin paused', pg_temp.pauses('the crew''s', v_owner), 'done');
  perform pg_temp.says('CC-3 the crew member pauses under it', pg_temp.pauses('the crew''s', v_crew), 'done');
  v_row := pg_temp.row_of('the crew''s');
  perform pg_temp.must('CC-3 neither wrote anything',
    pg_temp.lines(pg_temp.the('the crew''s'), 'app_connection.paused') = 1
    and v_row.paused_by = v_admin and v_row.paused_at = v_at);

  -- The owner's own app is theirs like anybody's.
  perform pg_temp.says('CC-3 the owner pauses their own app', pg_temp.pauses('the owner''s', v_owner), 'done');
  perform pg_temp.says('CC-3 and again', pg_temp.pauses('the owner''s', v_owner), 'done');
  perform pg_temp.says('CC-3 an admin pauses what the owner paused', pg_temp.pauses('the owner''s', v_admin), 'done');
  perform pg_temp.must('CC-3 which is one pause, the owner''s',
    pg_temp.lines(pg_temp.the('the owner''s'), 'app_connection.paused') = 1
    and (pg_temp.row_of('the owner''s')).paused_by = v_owner);

  -- A bot, by an admin who did not connect it.
  perform pg_temp.says('CC-3 an admin pauses a bot', pg_temp.pauses('the bot', v_admin), 'done');
  perform pg_temp.says('CC-3 the owner pauses it too', pg_temp.pauses('the bot', v_owner), 'done');
  perform pg_temp.must('CC-3 the bot is paused once, by the admin, and the history says it was the workspace''s',
    (pg_temp.row_of('the bot')).paused_by = v_admin
    and pg_temp.lines(pg_temp.the('the bot'), 'app_connection.paused') = 1
    and pg_temp.lines_saying(pg_temp.the('the bot'), 'app_connection.paused', v_admin,
      '{"app":"sample_bot","for_person":false,"their_own":false}') = 1);

  -- What we paused stays ours.
  perform pg_temp.owner_sets(pg_temp.the('the admin''s bot'), 'paused_at = now(), paused_by = null');
  perform pg_temp.says('CC-3 the owner pauses one that we paused', pg_temp.pauses('the admin''s bot', v_owner), 'done');
  v_row := pg_temp.row_of('the admin''s bot');
  perform pg_temp.must('CC-3 which stays ours, with no line',
    v_row.paused_at = now() and v_row.paused_by is null
    and pg_temp.lines(pg_temp.the('the admin''s bot'), 'app_connection.paused') = 0);

  -- One that ran out is paused all the same.
  perform pg_temp.owner_sets(pg_temp.the('the second crew''s'), $q$expires_at = clock_timestamp() - interval '1 second'$q$);
  perform pg_temp.says('CC-3 somebody pauses their own app that ran out', pg_temp.pauses('the second crew''s', v_second), 'done');
  perform pg_temp.must('CC-3 which is paused', (pg_temp.row_of('the second crew''s')).paused_by = v_second);
  perform pg_temp.owner_sets(pg_temp.the('the second crew''s'),
    $q$expires_at = granted_at + interval '90 days', paused_at = null, paused_by = null$q$);

  perform pg_temp.must('CC-3 nothing was turned back on, and nothing counted as a change that takes proof',
    not exists (select 1 from public.app_connections c where c.turned_on_at is not null or c.turned_on_by is not null)
    and pg_temp.owner_counts($q$select count(*) from public.audit_log where action = 'app_connection.turned_on'$q$) = 0);
  raise notice 'CC-3 PASSED: an app is paused by whose it is or by who runs the workspace, and a pause stays whose it is';
end $$;

-- ===========================================================================
-- CC-4. Turning back on.
--
--       From CC-3: the crew member's app is paused by the admin, the owner's
--       by the owner, the bot by the admin, the admin's bot by us.
-- ===========================================================================
do $$
declare
  v_owner  constant uuid := 'c0af0000-0000-4000-8000-000000000001';
  v_crew   constant uuid := 'c0af0000-0000-4000-8000-000000000002';
  v_gone   constant uuid := 'c0af0000-0000-4000-8000-000000000003';
  v_other  constant uuid := 'c0af0000-0000-4000-8000-000000000004';
  v_admin  constant uuid := 'c0af0000-0000-4000-8000-000000000005';
  v_second constant uuid := 'c0af0000-0000-4000-8000-000000000006';
  v_c1     constant uuid := 'c0af0000-0000-4000-8000-0000000000c1';
  v_c2     constant uuid := 'c0af0000-0000-4000-8000-0000000000c2';
  v_row public.app_connections;
  v_at  timestamptz;
begin
  perform pg_temp.forgets_presses();
  perform pg_temp.proves(v_second);
  perform pg_temp.proves(v_other);
  perform pg_temp.proves(v_gone);
  perform pg_temp.proves(v_crew);
  perform pg_temp.says('CC-4 another crew member turns it on', pg_temp.turns_on('the crew''s', v_second), 'gone');
  perform pg_temp.says('CC-4 somebody from another workspace turns it on', pg_temp.turns_on('the crew''s', v_other), 'gone');
  perform pg_temp.says('CC-4 an admin who was taken off the team turns the bot on', pg_temp.turns_on('the bot', v_gone), 'gone');
  perform pg_temp.says('CC-4 a crew member turns the workspace''s bot on', pg_temp.turns_on('the bot', v_crew), 'gone');
  perform pg_temp.says('CC-4 nobody turns it on', pg_temp.turns_on('the crew''s', null), 'gone');
  perform pg_temp.says('CC-4 the owner turns it on as if it were next door''s',
    public.app_connection_turn_on(pg_temp.the('the crew''s'), v_owner, v_c2, '5e550000-0000-4000-8000-000000000001'), 'gone');
  perform pg_temp.says('CC-4 next door''s owner turns it on as if it were theirs',
    public.app_connection_turn_on(pg_temp.the('the crew''s'), v_other, v_c2, '5e550000-0000-4000-8000-000000000001'), 'gone');
  perform pg_temp.says('CC-4 a connection nobody has',
    public.app_connection_turn_on('c0af0000-0000-4000-8000-0000000000ff', v_owner, v_c1, '5e550000-0000-4000-8000-000000000001'), 'gone');
  perform pg_temp.says('CC-4 no connection at all',
    public.app_connection_turn_on(null, v_owner, v_c1, '5e550000-0000-4000-8000-000000000001'), 'gone');
  perform pg_temp.says('CC-4 a workspace''s own app is not turned on here', pg_temp.turns_on('their own app', v_owner), 'own_app');
  perform pg_temp.says('CC-4 one that is not paused', pg_temp.turns_on('the second crew''s', v_second), 'done');
  perform pg_temp.says('CC-4 the owner turns on one that we paused', pg_temp.turns_on('the admin''s bot', v_owner), 'ours');
  perform pg_temp.says('CC-4 the admin who connected it turns on one that we paused', pg_temp.turns_on('the admin''s bot', v_admin), 'ours');
  perform pg_temp.says('CC-4 a crew member turns on their app that an admin paused', pg_temp.turns_on('the crew''s', v_crew), 'not_yours');

  -- What it asks, in its order: a workspace that takes changes, room in the count, proof.
  perform pg_temp.must('CC-4 the list says it is the owner''s to turn on, whatever else is asked',
    pg_temp.listed('the crew''s', v_owner, 'turn_on') = 'go');
  perform pg_temp.says('CC-4 the owner, whose proof is older than the pause', pg_temp.turns_on('the crew''s', v_owner), 'email');
  perform pg_temp.proves(v_owner);
  perform pg_temp.says('CC-4 the owner, with proof from another sign-in',
    public.app_connection_turn_on(pg_temp.the('the crew''s'), v_owner, v_c1, '5e550000-0000-4000-8000-000000000002'), 'email');
  perform pg_temp.says('CC-4 the owner, with no sign-in',
    public.app_connection_turn_on(pg_temp.the('the crew''s'), v_owner, v_c1, null), 'email');
  perform pg_temp.fills_changes();
  perform pg_temp.says('CC-4 in a workspace that has made its changes for this hour', pg_temp.turns_on('the crew''s', v_owner), 'too_many_changes');
  perform pg_temp.stops_changes(true);
  perform pg_temp.says('CC-4 and while changes are stopped as well', pg_temp.turns_on('the crew''s', v_owner), 'changes_stopped');
  perform pg_temp.forgets_presses();
  perform pg_temp.says('CC-4 while changes are stopped', pg_temp.turns_on('the crew''s', v_owner), 'changes_stopped');
  perform pg_temp.stops_changes(false);
  perform pg_temp.owner_does(format($q$alter table public.companies disable trigger user;
    update public.companies set deleted_at = now() where id = %L;
    alter table public.companies enable trigger user$q$, v_c1));
  perform pg_temp.says('CC-4 in a workspace that was closed', pg_temp.turns_on('the crew''s', v_owner), 'gone');
  perform pg_temp.says('CC-4 where nothing is paused either', pg_temp.pauses('the second crew''s', v_second), 'gone');
  perform pg_temp.owner_does(format($q$alter table public.companies disable trigger user;
    update public.companies set deleted_at = null where id = %L;
    alter table public.companies enable trigger user$q$, v_c1));
  perform pg_temp.owner_does(format($q$update public.companies set changes_stopped_until = clock_timestamp() - interval '1 second' where id = %L$q$, v_c1));
  perform pg_temp.must('CC-4 none of that turned anything on, counted or wrote a line',
    (select count(*) from public.app_connections c where c.paused_at is not null) = 4
    and not exists (select 1 from public.app_connections c where c.turned_on_at is not null or c.turned_on_by is not null)
    and pg_temp.owner_counts($q$select count(*) from public.audit_log where action = 'app_connection.turned_on'$q$) = 0
    and pg_temp.changes_counted() = 0);

  -- Who runs the workspace turns on what an admin paused, once the stop is over.
  perform pg_temp.says('CC-4 the owner turns on a crew member''s app that an admin paused', pg_temp.turns_on('the crew''s', v_owner), 'done');
  perform pg_temp.owner_does(format($q$update public.companies set changes_stopped_until = null where id = %L$q$, v_c1));
  v_row := pg_temp.row_of('the crew''s');
  v_at := v_row.turned_on_at;
  perform pg_temp.must('CC-4 it is at work, and says who turned it on and when',
    v_row.paused_at is null and v_row.paused_by is null and v_row.turned_on_by = v_owner
    and v_row.turned_on_at between now() and clock_timestamp());
  perform pg_temp.must('CC-4 the history has one line, by the owner, that says it was somebody else''s',
    pg_temp.lines(pg_temp.the('the crew''s'), 'app_connection.turned_on') = 1
    and pg_temp.lines_saying(pg_temp.the('the crew''s'), 'app_connection.turned_on', v_owner,
      '{"app":"sample_ai","for_person":true,"their_own":false}') = 1);
  perform pg_temp.must('CC-4 and it is one change that took proof', pg_temp.changes_counted() = 1);
  perform pg_temp.says('CC-4 turned on twice', pg_temp.turns_on('the crew''s', v_owner), 'done');
  perform pg_temp.must('CC-4 which writes and counts nothing more',
    pg_temp.lines(pg_temp.the('the crew''s'), 'app_connection.turned_on') = 1 and pg_temp.changes_counted() = 1
    and (pg_temp.row_of('the crew''s')).turned_on_at = v_at);

  -- One proof gives back one thing.
  perform pg_temp.says('CC-4 the same proof for the bot', pg_temp.turns_on('the bot', v_owner), 'email');
  perform pg_temp.must('CC-4 which leaves the bot paused', (pg_temp.row_of('the bot')).paused_by = v_admin);
  perform pg_temp.proves(v_owner);
  perform pg_temp.says('CC-4 the owner turns on a bot an admin paused, with a new proof', pg_temp.turns_on('the bot', v_owner), 'done');
  perform pg_temp.must('CC-4 the history says it was the workspace''s',
    pg_temp.lines_saying(pg_temp.the('the bot'), 'app_connection.turned_on', v_owner,
      '{"app":"sample_bot","for_person":false,"their_own":false}') = 1
    and pg_temp.changes_counted() = 2);
  -- A proof from before the pause is none, also when nothing used it.
  perform pg_temp.proves(v_admin);
  perform pg_temp.says('CC-4 an admin pauses the bot again', pg_temp.pauses('the bot', v_admin), 'done');
  perform pg_temp.says('CC-4 and turns it on with a proof from before that pause', pg_temp.turns_on('the bot', v_admin), 'email');
  perform pg_temp.proves(v_admin);
  perform pg_temp.says('CC-4 and with one from after it', pg_temp.turns_on('the bot', v_admin), 'done');
  perform pg_temp.must('CC-4 the bot says the admin turned it on', (pg_temp.row_of('the bot')).turned_on_by = v_admin);
  -- The bot's row no longer says the owner turned it on. Their proof is used all the same.
  perform pg_temp.says('CC-4 the owner''s proof that turned the bot on, for their own app', pg_temp.turns_on('the owner''s', v_owner), 'email');
  perform pg_temp.must('CC-4 since each of them has a moment of their own, which is the clock''s',
    pg_temp.owner_counts(format($q$select count(*) from public.app_proofs_spent
      where person_id in (%L, %L) and spent_at between now() and clock_timestamp()$q$, v_owner, v_admin)) = 2
    and pg_temp.owner_counts($q$select count(*) from public.app_proofs_spent$q$) = 2);

  -- What somebody paused for their own app, only they turn back on.
  perform pg_temp.proves(v_owner);
  perform pg_temp.says('CC-4 the owner turns on their own app that they paused', pg_temp.turns_on('the owner''s', v_owner), 'done');
  perform pg_temp.must('CC-4 the history says it was their own',
    pg_temp.lines_saying(pg_temp.the('the owner''s'), 'app_connection.turned_on', v_owner,
      '{"app":"sample_ai","for_person":true,"their_own":true}') = 1);
  perform pg_temp.says('CC-4 the owner pauses their own app', pg_temp.pauses('the owner''s', v_owner), 'done');
  perform pg_temp.proves(v_admin);
  perform pg_temp.says('CC-4 an admin turns on the owner''s own pause', pg_temp.turns_on('the owner''s', v_admin), 'not_yours');
  perform pg_temp.says('CC-4 a crew member pauses their own app', pg_temp.pauses('the second crew''s', v_second), 'done');
  perform pg_temp.proves(v_owner);
  perform pg_temp.says('CC-4 the owner turns on a crew member''s own pause', pg_temp.turns_on('the second crew''s', v_owner), 'not_yours');
  perform pg_temp.says('CC-4 the owner turns on their own', pg_temp.turns_on('the owner''s', v_owner), 'done');
  -- And only while they could still let an app in for themselves.
  perform pg_temp.proves(v_second);
  perform pg_temp.owner_does(format($q$update public.companies set crew_apps_enabled = false where id = %L$q$, v_c1));
  perform pg_temp.says('CC-4 a crew member turns on their own, where crew connect no apps any more',
    pg_temp.turns_on('the second crew''s', v_second), 'not_yours');
  perform pg_temp.must('CC-4 which the list says too', pg_temp.listed('the second crew''s', v_second, 'turn_on') = 'not_yours');
  perform pg_temp.must('CC-4 the owner still turns their own on there', pg_temp.listed('the owner''s', v_owner, 'turn_on') = 'done');
  perform pg_temp.owner_does(format($q$update public.companies set crew_apps_enabled = true where id = %L$q$, v_c1));
  perform pg_temp.says('CC-4 a crew member turns on their own', pg_temp.turns_on('the second crew''s', v_second), 'done');
  perform pg_temp.must('CC-4 which says so',
    (pg_temp.row_of('the second crew''s')).turned_on_by = v_second
    and pg_temp.lines_saying(pg_temp.the('the second crew''s'), 'app_connection.turned_on', v_second,
      '{"app":"sample_ai","for_person":true,"their_own":true}') = 1);

  -- One that ran out is turned on and is still run out.
  perform pg_temp.says('CC-4 a crew member pauses their own app again', pg_temp.pauses('the second crew''s', v_second), 'done');
  perform pg_temp.owner_sets(pg_temp.the('the second crew''s'), $q$expires_at = clock_timestamp() - interval '1 second'$q$);
  perform pg_temp.proves(v_second);
  perform pg_temp.says('CC-4 and turns it on once it ran out', pg_temp.turns_on('the second crew''s', v_second), 'done');
  perform pg_temp.must('CC-4 which the list shows as run out, and not paused',
    (select s.ran_out and not s.paused from public.app_connections_seen(v_c1, v_second) s));
  perform pg_temp.owner_sets(pg_temp.the('the second crew''s'), $q$expires_at = granted_at + interval '90 days'$q$);

  perform pg_temp.must('CC-4 every one of those that went was counted once', pg_temp.changes_counted() = 7);
  perform pg_temp.owner_sets(pg_temp.the('the admin''s bot'), 'paused_at = null');
  perform pg_temp.must('CC-4 nothing is left paused', not exists (select 1 from public.app_connections c where c.paused_at is not null));
  raise notice 'CC-4 PASSED: an app is turned back on by who may lift that pause, with a proof nothing else used';
end $$;

-- ===========================================================================
-- CC-5. Disconnecting.
-- ===========================================================================
do $$
declare
  v_owner  constant uuid := 'c0af0000-0000-4000-8000-000000000001';
  v_crew   constant uuid := 'c0af0000-0000-4000-8000-000000000002';
  v_gone   constant uuid := 'c0af0000-0000-4000-8000-000000000003';
  v_other  constant uuid := 'c0af0000-0000-4000-8000-000000000004';
  v_admin  constant uuid := 'c0af0000-0000-4000-8000-000000000005';
  v_second constant uuid := 'c0af0000-0000-4000-8000-000000000006';
  v_c1     constant uuid := 'c0af0000-0000-4000-8000-0000000000c1';
  v_c2     constant uuid := 'c0af0000-0000-4000-8000-0000000000c2';
begin
  perform pg_temp.says('CC-5 another crew member disconnects it', pg_temp.ends('the crew''s', v_second), 'gone');
  perform pg_temp.says('CC-5 somebody from another workspace disconnects it', pg_temp.ends('the crew''s', v_other), 'gone');
  perform pg_temp.says('CC-5 an admin who was taken off the team disconnects the bot', pg_temp.ends('the bot', v_gone), 'gone');
  perform pg_temp.says('CC-5 a crew member disconnects the workspace''s bot', pg_temp.ends('the bot', v_crew), 'gone');
  perform pg_temp.says('CC-5 nobody disconnects it', pg_temp.ends('the crew''s', null), 'gone');
  perform pg_temp.says('CC-5 the owner disconnects it as if it were next door''s',
    public.app_connection_end(pg_temp.the('the crew''s'), v_owner, v_c2), 'gone');
  perform pg_temp.says('CC-5 next door''s owner disconnects it as if it were theirs',
    public.app_connection_end(pg_temp.the('the crew''s'), v_other, v_c2), 'gone');
  perform pg_temp.says('CC-5 the owner disconnects next door''s as if it were here',
    public.app_connection_end(pg_temp.the('next door''s'), v_owner, v_c1), 'gone');
  perform pg_temp.says('CC-5 a connection nobody has',
    public.app_connection_end('c0af0000-0000-4000-8000-0000000000ff', v_owner, v_c1), 'gone');
  perform pg_temp.says('CC-5 no connection at all', public.app_connection_end(null, v_owner, v_c1), 'gone');
  perform pg_temp.says('CC-5 a workspace''s own app is not disconnected here', pg_temp.ends('their own app', v_owner), 'own_app');
  perform pg_temp.must('CC-5 none of that ended anything or wrote a line',
    not exists (select 1 from public.app_connections c where c.disconnected_at is not null)
    and pg_temp.owner_counts($q$select count(*) from public.audit_log where action = 'app_connection.disconnected'$q$) = 0);

  -- Taking away is never stopped.
  perform pg_temp.owner_does(format($q$update public.companies set changes_stopped_until = now() + interval '1 hour' where id = %L$q$, v_c1));
  perform pg_temp.says('CC-5 somebody disconnects their own app while changes are stopped', pg_temp.ends('the crew''s', v_crew), 'done');
  perform pg_temp.owner_does(format($q$update public.companies set changes_stopped_until = null where id = %L$q$, v_c1));
  perform pg_temp.must('CC-5 it says who ended it and when',
    (select c.disconnected_by = v_crew and c.disconnected_at between now() and clock_timestamp()
       from public.app_connections c where c.id = pg_temp.the('the crew''s')));
  perform pg_temp.must('CC-5 the history has one line, by them, that says it was their own',
    pg_temp.lines(pg_temp.the('the crew''s'), 'app_connection.disconnected') = 1
    and pg_temp.owner_counts(format($q$select count(*) from public.audit_log where target_id = %L
      and action = 'app_connection.disconnected' and actor_user_id = %L and company_id = %L and target_type = 'app_connection'
      and after = '{"app":"sample_ai","for_person":true,"their_own":true}'::jsonb$q$,
      pg_temp.the('the crew''s')::text, v_crew, v_c1)) = 1);
  perform pg_temp.must('CC-5 and it is shown to nobody',
    not exists (select 1 from public.app_connections_seen(v_c1, v_crew))
    and not exists (select 1 from public.app_connections_seen(v_c1, v_owner) s where s.id = pg_temp.the('the crew''s')));
  perform pg_temp.says('CC-5 disconnected twice', pg_temp.ends('the crew''s', v_crew), 'gone');
  perform pg_temp.says('CC-5 and by the owner', pg_temp.ends('the crew''s', v_owner), 'gone');
  perform pg_temp.must('CC-5 which writes nothing more and leaves who ended it',
    pg_temp.lines(pg_temp.the('the crew''s'), 'app_connection.disconnected') = 1
    and (select c.disconnected_by = v_crew from public.app_connections c where c.id = pg_temp.the('the crew''s')));

  -- Who runs the workspace ends a crew member's app, and the line names who pressed.
  perform pg_temp.says('CC-5 an admin disconnects a crew member''s app', pg_temp.ends('the second crew''s', v_admin), 'done');
  perform pg_temp.must('CC-5 the row and the history name the admin, not the person the app worked for',
    (select c.disconnected_by = v_admin from public.app_connections c where c.id = pg_temp.the('the second crew''s'))
    and pg_temp.owner_counts(format($q$select count(*) from public.audit_log where target_id = %L
      and action = 'app_connection.disconnected' and actor_user_id = %L
      and after = '{"app":"sample_ai","for_person":true,"their_own":false}'::jsonb$q$,
      pg_temp.the('the second crew''s')::text, v_admin)) = 1
    and pg_temp.lines(pg_temp.the('the second crew''s'), 'app_connection.disconnected') = 1);

  -- A bot, by an admin who did not connect it. Paused or run out, it is ended all the same.
  perform pg_temp.owner_sets(pg_temp.the('the bot'), 'paused_at = now(), paused_by = null');
  perform pg_temp.says('CC-5 an admin disconnects a bot that we paused', pg_temp.ends('the bot', v_admin), 'done');
  perform pg_temp.must('CC-5 the history says it was the workspace''s',
    pg_temp.owner_counts(format($q$select count(*) from public.audit_log where target_id = %L
      and action = 'app_connection.disconnected' and actor_user_id = %L
      and after = '{"app":"sample_bot","for_person":false,"their_own":false}'::jsonb$q$,
      pg_temp.the('the bot')::text, v_admin)) = 1);
  perform pg_temp.owner_sets(pg_temp.the('the owner''s'), $q$expires_at = clock_timestamp() - interval '1 second'$q$);
  perform pg_temp.says('CC-5 the owner disconnects their own app that ran out', pg_temp.ends('the owner''s', v_owner), 'done');

  perform pg_temp.must('CC-5 the ones nobody ended are still connected',
    (select count(*) from public.app_connections c where c.company_id in (v_c1, v_c2) and c.disconnected_at is null) = 3);
  raise notice 'CC-5 PASSED: an app is disconnected by whose it is or by who runs the workspace, once';
end $$;

-- ===========================================================================
-- CC-6. The list and the steps say the same, for everybody and every change.
-- ===========================================================================
do $$
declare
  v_c1 constant uuid := 'c0af0000-0000-4000-8000-0000000000c1';
  v_owner constant uuid := 'c0af0000-0000-4000-8000-000000000001';
  v_crew  constant uuid := 'c0af0000-0000-4000-8000-000000000002';
  v_person uuid;
  v_row record;
  v_what text;
  v_listed text;
  v_said text;
  v_asked integer := 0;
  v_went integer := 0;
  v_words text[] := '{}';
begin
  -- Some to ask about again, paused in every way.
  insert into sample_connections values
    ('a new bot', pg_temp.allowed(v_c1, v_owner, 'sample_third_bot', false)),
    ('the crew''s new one', pg_temp.allowed(v_c1, v_crew, 'sample_ai', true)),
    ('the owner''s new one', pg_temp.allowed(v_c1, v_owner, 'sample_ai', true));
  perform pg_temp.owner_sets(pg_temp.the('a new bot'), format('paused_at = now(), paused_by = %L', v_owner));
  perform pg_temp.owner_sets(pg_temp.the('the crew''s new one'), format('paused_at = now(), paused_by = %L', v_crew));
  perform pg_temp.owner_sets(pg_temp.the('the admin''s bot'), 'paused_at = now(), paused_by = null');
  perform pg_temp.forgets_presses();
  foreach v_person in array array[
    'c0af0000-0000-4000-8000-000000000001', 'c0af0000-0000-4000-8000-000000000002',
    'c0af0000-0000-4000-8000-000000000005', 'c0af0000-0000-4000-8000-000000000006']::uuid[]
  loop
    for v_row in select * from public.app_connections_seen(v_c1, v_person) loop
      foreach v_what in array array['pause', 'turn_on', 'disconnect'] loop
        v_listed := case v_what when 'pause' then v_row.pause when 'turn_on' then v_row.turn_on else v_row.disconnect end;
        -- Asked and taken back, so the next question finds the row as the list saw it.
        begin
          -- With a proof, so that turning on says who may and nothing about what else it asks.
          perform pg_temp.proves(v_person);
          v_said := case v_what
            when 'pause' then public.app_connection_pause(v_row.id, v_person, v_c1)
            when 'turn_on' then public.app_connection_turn_on(v_row.id, v_person, v_c1, '5e550000-0000-4000-8000-000000000001')
            else public.app_connection_end(v_row.id, v_person, v_c1) end;
          raise exception 'taken back' using errcode = 'LXTST';
        exception when sqlstate 'LXTST' then
          null;
        end;
        if v_said is distinct from (case when v_listed = 'go' then 'done' else v_listed end) then
          raise exception 'CC-6 FAILED: for % the list said % and the step said % (%)', v_what, v_listed, v_said, v_row.id;
        end if;
        v_asked := v_asked + 1;
        v_went := v_went + (v_listed = 'go')::integer;
        v_words := v_words || (v_what || ' ' || v_listed);
      end loop;
    end loop;
  end loop;
  perform pg_temp.must('CC-6 that asked about many rows, some that go and some that do not',
    v_asked >= 33 and v_went >= 14 and v_went < v_asked);
  perform pg_temp.must('CC-6 and met every word the list has',
    v_words @> array['pause go', 'pause done', 'pause own_app', 'turn_on go', 'turn_on done', 'turn_on ours',
                     'turn_on not_yours', 'turn_on own_app', 'disconnect go', 'disconnect own_app']);
  raise notice 'CC-6 PASSED: the list and the steps say the same (% asked, % would go)', v_asked, v_went;
end $$;

-- ===========================================================================
-- CC-7. "This wasn't me" (D331) also ends what was turned back on since.
--
--       From CC-6: a new bot is paused by the owner, the crew member's new app
--       by themselves, the admin's bot by us, and the owner's new app is at work.
-- ===========================================================================
do $$
declare
  v_c1 constant uuid := 'c0af0000-0000-4000-8000-0000000000c1';
  v_owner constant uuid := 'c0af0000-0000-4000-8000-000000000001';
  v_crew  constant uuid := 'c0af0000-0000-4000-8000-000000000002';
  v_id uuid;
  v_after timestamptz;
begin
  -- Every app here was let in a month ago, so none is new.
  foreach v_id in array (select array_agg(c.id) from public.app_connections c
                          where c.company_id = v_c1 and c.disconnected_at is null)
  loop
    perform pg_temp.owner_sets(v_id, $q$connected_at = now() - interval '30 days', granted_at = now() - interval '30 days'$q$);
  end loop;
  perform pg_temp.owner_does(format($q$alter table public.company_apps disable trigger user;
    update public.company_apps set created_at = now() - interval '30 days' where company_id = %L;
    alter table public.company_apps enable trigger user;
    alter table public.app_tokens disable trigger user;
    update public.app_tokens set issued_at = now() - interval '30 days' where company_id = %L;
    alter table public.app_tokens enable trigger user;
    alter table public.companies disable trigger companies_crew_switch_rules;
    update public.companies set crew_apps_changed_at = now() - interval '30 days' where id = %L;
    alter table public.companies enable trigger companies_crew_switch_rules$q$, v_c1, v_c1, v_c1));
  perform pg_temp.forgets_presses();
  perform pg_temp.proves(v_owner);
  perform pg_temp.says('CC-7 the owner turns the bot back on', pg_temp.turns_on('a new bot', v_owner), 'done');
  v_after := clock_timestamp();

  perform pg_temp.must('CC-7 what was turned back on before the time it asks about stays',
    pg_temp.owner_counts(format($q$select (public.end_ways_in_since(%L, %L) ->> 'apps')::bigint$q$, v_c1, v_after)) = 0
    and (pg_temp.row_of('a new bot')).disconnected_at is null);
  perform pg_temp.must('CC-7 what was turned back on since is ended, and that is the one app it ends',
    pg_temp.owner_counts(format($q$select (public.end_ways_in_since(%L, now() - interval '1 hour') ->> 'apps')::bigint$q$, v_c1)) = 1
    and (pg_temp.row_of('a new bot')).disconnected_at is not null);
  perform pg_temp.must('CC-7 the ones that stayed paused, or were never paused, are still connected',
    (pg_temp.row_of('the crew''s new one')).disconnected_at is null
    and (pg_temp.row_of('the owner''s new one')).disconnected_at is null
    and (pg_temp.row_of('the admin''s bot')).disconnected_at is null
    and (pg_temp.row_of('their own app')).disconnected_at is null);
  perform pg_temp.must('CC-7 and crew apps that were switched on a month ago stay on',
    (pg_temp.workspace()).crew_apps_enabled);
  raise notice 'CC-7 PASSED: "This wasn''t me" ends what was turned back on since';
end $$;

-- ===========================================================================
-- CC-8. A proof is used once, by a press on Allow or by turning an app back on.
-- ===========================================================================
do $$
declare
  v_c1 constant uuid := 'c0af0000-0000-4000-8000-0000000000c1';
  v_owner constant uuid := 'c0af0000-0000-4000-8000-000000000001';
  v_crew  constant uuid := 'c0af0000-0000-4000-8000-000000000002';
  v_request uuid;
begin
  v_request := public.app_allow_open('sample_fourth_bot', 'https://sample_fourth_bot.example/client.json',
    'https://sample_fourth_bot.example/callback', array['contacts:read'], repeat('a', 43), 'public_api', 'sample-state',
    false, v_owner, v_c1, pg_temp.hash_of('ticket ' || gen_random_uuid()::text), clock_timestamp());
  perform pg_temp.forgets_presses();
  perform pg_temp.says('CC-8 the owner pauses their own app', pg_temp.pauses('the owner''s new one', v_owner), 'done');
  perform pg_temp.proves(v_owner);
  perform pg_temp.says('CC-8 a press would be taken with this proof', pg_temp.press_says(v_request, v_owner), 'took it');
  perform pg_temp.says('CC-8 the owner turns it back on', pg_temp.turns_on('the owner''s new one', v_owner), 'done');
  perform pg_temp.says('CC-8 the proof that turned an app back on allows none',
    pg_temp.press_says(v_request, v_owner), 'this press takes proof by emailed code');

  perform pg_temp.says('CC-8 the owner pauses it again', pg_temp.pauses('the owner''s new one', v_owner), 'done');
  perform pg_temp.proves(v_owner);
  perform public.app_allow(v_request, v_owner, v_c1, '5e550000-0000-4000-8000-000000000001', true, null,
    pg_temp.hash_of('changes code ' || gen_random_uuid()::text));
  perform pg_temp.says('CC-8 the proof that allowed an app turns none back on', pg_temp.turns_on('the owner''s new one', v_owner), 'email');
  perform pg_temp.proves(v_owner);
  perform pg_temp.says('CC-8 a new one does', pg_temp.turns_on('the owner''s new one', v_owner), 'done');

  -- Somebody else's turn takes nothing from this person's proof.
  perform pg_temp.says('CC-8 the crew member''s app is theirs to turn on', pg_temp.listed('the crew''s new one', v_crew, 'turn_on'), 'go');
  perform pg_temp.proves(v_crew);
  perform pg_temp.says('CC-8 the owner pauses their own once more', pg_temp.pauses('the owner''s new one', v_owner), 'done');
  perform pg_temp.proves(v_owner);
  perform pg_temp.says('CC-8 the crew member turns theirs on', pg_temp.turns_on('the crew''s new one', v_crew), 'done');
  perform pg_temp.says('CC-8 and the owner theirs, with a proof from before that', pg_temp.turns_on('the owner''s new one', v_owner), 'done');
  raise notice 'CC-8 PASSED: a proof is used once, by a press or by turning an app back on';
end $$;

-- ===========================================================================
-- CC-9. The switch for crew apps (D364): whoever runs the workspace changes
--       it, switching on asks what a press on Allow asks, switching off asks
--       nothing, and the list says which apps it holds.
--
--       From CC-8: the switch is on, the crew member's new app and the owner's
--       new app are at work.
-- ===========================================================================
do $$
declare
  v_c1     constant uuid := 'c0af0000-0000-4000-8000-0000000000c1';
  v_c2     constant uuid := 'c0af0000-0000-4000-8000-0000000000c2';
  v_owner  constant uuid := 'c0af0000-0000-4000-8000-000000000001';
  v_crew   constant uuid := 'c0af0000-0000-4000-8000-000000000002';
  v_left   constant uuid := 'c0af0000-0000-4000-8000-000000000003';
  v_other  constant uuid := 'c0af0000-0000-4000-8000-000000000004';
  v_admin  constant uuid := 'c0af0000-0000-4000-8000-000000000005';
  v_before timestamptz;
  v_off    timestamptz;
begin
  -- Who is shown what.
  perform pg_temp.says('CC-9 the owner is shown the switch and may change it', pg_temp.switch_shown(v_owner), 'on go');
  perform pg_temp.says('CC-9 so is an admin', pg_temp.switch_shown(v_admin), 'on go');
  perform pg_temp.says('CC-9 a crew member is shown it and may not', pg_temp.switch_shown(v_crew), 'on not_yours');
  perform pg_temp.says('CC-9 somebody who left is shown nothing', pg_temp.switch_shown(v_left), 'off gone');
  perform pg_temp.says('CC-9 and neither is the owner next door', pg_temp.switch_shown(v_other), 'off gone');
  perform pg_temp.says('CC-9 who is shown their own workspace''s', pg_temp.switch_shown(v_other, v_c2), 'on go');
  perform pg_temp.says('CC-9 nobody is shown a workspace nobody made',
    pg_temp.switch_shown(v_owner, 'c0af0000-0000-4000-8000-0000000000ee'), 'off gone');

  -- A closed workspace has no switch for anybody.
  perform pg_temp.owner_does(format($q$update public.companies set deleted_at = now() where id = %L$q$, v_c1));
  perform pg_temp.says('CC-9 a closed workspace shows its owner nothing', pg_temp.switch_shown(v_owner), 'off gone');
  perform pg_temp.says('CC-9 and its owner switches nothing there', pg_temp.switches(false, v_owner), 'gone');
  perform pg_temp.owner_does(format($q$update public.companies set deleted_at = null where id = %L$q$, v_c1));
  perform pg_temp.must('CC-9 which left it as it was', (pg_temp.workspace()).crew_apps_enabled);

  -- Who changes it.
  perform pg_temp.forgets_presses();
  v_before := (pg_temp.workspace()).crew_apps_changed_at;
  perform pg_temp.says('CC-9 a crew member switches it off', pg_temp.switches(false, v_crew), 'not_yours');
  perform pg_temp.says('CC-9 somebody who left does', pg_temp.switches(false, v_left), 'gone');
  perform pg_temp.says('CC-9 the owner next door does', pg_temp.switches(false, v_other), 'gone');
  perform pg_temp.must('CC-9 a press that says neither on nor off is refused',
    pg_temp.owner_is_refused(format(
      $q$select public.app_crew_switch_set(%L, %L, '5e550000-0000-4000-8000-000000000001', null)$q$, v_c1, v_owner)));
  perform pg_temp.says('CC-9 the owner switches on what is on', pg_temp.switches(true, v_owner), 'done');
  perform pg_temp.must('CC-9 none of these changed or wrote anything',
    (pg_temp.workspace()).crew_apps_enabled
    and (pg_temp.workspace()).crew_apps_changed_at = v_before
    and pg_temp.changes_counted() = 0
    and pg_temp.owner_counts($q$select count(*) from public.audit_log where action like 'crew_apps.%'$q$) = 0);

  -- The server itself does not write the switch, and nobody writes when it changed.
  perform pg_temp.must('CC-9 the server writes the switch by its step alone',
    pg_temp.owner_counts(format($q$select count(*) from public.companies where id = %L and crew_apps_enabled$q$, v_c1)) = 1);
  begin
    update public.companies set crew_apps_enabled = false where id = v_c1;
    raise exception 'CC-9 the server wrote the switch itself FAILED';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.owner_does(format(
    $q$update public.companies set crew_apps_changed_at = now() - interval '1 year' where id = %L$q$, v_c1));
  perform pg_temp.must('CC-9 when it changed is the table''s to say', (pg_temp.workspace()).crew_apps_changed_at = v_before);

  -- Switching off takes away: no proof, and taken while changes are stopped.
  perform pg_temp.stops_changes(true);
  perform pg_temp.owner_does(format($q$delete from public.sign_in_proofs where user_id = %L$q$, v_admin));
  perform pg_temp.says('CC-9 an admin switches it off, with no proof and while changes are stopped',
    pg_temp.switches(false, v_admin), 'done');
  v_off := (pg_temp.workspace()).crew_apps_changed_at;
  perform pg_temp.must('CC-9 it is off, from this moment, and the history says who',
    not (pg_temp.workspace()).crew_apps_enabled
    and v_off > v_before and v_off > now()
    and pg_temp.switch_lines('crew_apps.switched_off', v_admin, '{"on":false}') = 1
    and pg_temp.changes_counted() = 0);
  perform pg_temp.says('CC-9 off twice is off', pg_temp.switches(false, v_owner), 'done');
  perform pg_temp.must('CC-9 and writes nothing more',
    (pg_temp.workspace()).crew_apps_changed_at = v_off
    and pg_temp.owner_counts($q$select count(*) from public.audit_log where action like 'crew_apps.%'$q$) = 1);
  perform pg_temp.says('CC-9 everybody is shown it is off', pg_temp.switch_shown(v_crew), 'off not_yours');

  -- What it holds: a crew member's app, and nothing else.
  perform pg_temp.must('CC-9 the list says the crew member''s app is held, to them and to the owner',
    pg_temp.held('the crew''s new one', v_crew) and pg_temp.held('the crew''s new one', v_owner));
  perform pg_temp.must('CC-9 and not the owner''s own, a bot, or the workspace''s own app',
    not pg_temp.held('the owner''s new one', v_owner)
    and not pg_temp.held('the admin''s bot', v_owner)
    and not pg_temp.held('their own app', v_owner));
  perform pg_temp.says('CC-9 a held app is still the crew member''s to pause', pg_temp.listed('the crew''s new one', v_crew, 'pause'), 'go');
  perform pg_temp.says('CC-9 and to disconnect', pg_temp.listed('the crew''s new one', v_crew, 'disconnect'), 'go');
  -- Somebody who left is not held by the switch: their app does not stand at all.
  perform pg_temp.owner_does(format($q$update public.company_members set deactivated_at = now() where company_id = %L and user_id = %L$q$, v_c1, v_crew));
  perform pg_temp.must('CC-9 the app of somebody who left is not said to be held by the switch',
    not pg_temp.held('the crew''s new one', v_owner));
  perform pg_temp.owner_does(format($q$update public.company_members set deactivated_at = null where company_id = %L and user_id = %L$q$, v_c1, v_crew));

  -- Switching on gives back: not while changes are stopped, not past the count, and with proof.
  perform pg_temp.proves(v_owner);
  perform pg_temp.says('CC-9 nobody switches on while changes are stopped', pg_temp.switches(true, v_owner), 'changes_stopped');
  perform pg_temp.stops_changes(false);
  perform pg_temp.fills_changes();
  perform pg_temp.says('CC-9 nor with no room in the count', pg_temp.switches(true, v_owner), 'too_many_changes');
  perform pg_temp.forgets_presses();
  perform pg_temp.says('CC-9 an admin with no proof is asked for it', pg_temp.switches(true, v_admin), 'email');
  -- Nothing of the owner's own stands in the way here: no press of theirs, and no proof they spent.
  perform pg_temp.owner_does(format($q$delete from public.app_proofs_spent where person_id = %L;
    delete from public.app_allow_requests where person_id = %L$q$, v_owner, v_owner));
  perform pg_temp.must('CC-9 the owner has spent no proof that is remembered',
    pg_temp.owner_counts(format($q$select count(*) from (select public.app_proof_spent_at(%L) as spent) x where x.spent is null$q$, v_owner)) = 1);
  perform pg_temp.owner_does(format(
    $q$update public.sign_in_proofs set proved_at = %L::timestamptz - interval '1 second' where user_id = %L$q$, v_off, v_owner));
  perform pg_temp.says('CC-9 proof from before it was switched off is not proof', pg_temp.switches(true, v_owner), 'email');
  perform pg_temp.must('CC-9 and none of these switched it on or wrote anything',
    not (pg_temp.workspace()).crew_apps_enabled
    and (pg_temp.workspace()).crew_apps_changed_at = v_off
    and pg_temp.changes_counted() = 0
    and pg_temp.switch_lines('crew_apps.switched_on', v_owner, '{"on":true}') = 0);
  -- Paused before the proof, so that afterwards only a spent proof stands between it and being turned on.
  perform pg_temp.says('CC-9 the owner pauses their own app', pg_temp.pauses('the owner''s new one', v_owner), 'done');
  perform pg_temp.proves(v_owner);
  perform pg_temp.says('CC-9 the owner switches it on with proof', pg_temp.switches(true, v_owner), 'done');
  perform pg_temp.must('CC-9 and that proof is written down as spent, after it was given',
    pg_temp.owner_counts(format($q$select count(*) from public.app_proofs_spent s
      join public.sign_in_proofs p on p.user_id = s.person_id
     where s.person_id = %L and s.spent_at > p.proved_at$q$, v_owner)) = 1);
  perform pg_temp.must('CC-9 it is on, counted once, and the history says who',
    (pg_temp.workspace()).crew_apps_enabled
    and (pg_temp.workspace()).crew_apps_changed_at > v_off
    and pg_temp.changes_counted() = 1
    and pg_temp.switch_lines('crew_apps.switched_on', v_owner, '{"on":true}') = 1);
  perform pg_temp.must('CC-9 the crew member''s app is held no more', not pg_temp.held('the crew''s new one', v_crew));

  -- The proof is spent: it turns nothing else on, and does not switch on again.
  perform pg_temp.says('CC-9 the proof that switched crew apps on turns no app back on',
    pg_temp.turns_on('the owner''s new one', v_owner), 'email');
  perform pg_temp.says('CC-9 the owner switches off', pg_temp.switches(false, v_owner), 'done');
  perform pg_temp.says('CC-9 and not on again with the proof from before', pg_temp.switches(true, v_owner), 'email');
  perform pg_temp.proves(v_owner);
  perform pg_temp.says('CC-9 a proof that turned an app back on', pg_temp.turns_on('the owner''s new one', v_owner), 'done');
  perform pg_temp.says('CC-9 switches nothing on', pg_temp.switches(true, v_owner), 'email');
  perform pg_temp.proves(v_owner);
  perform pg_temp.says('CC-9 a new one does', pg_temp.switches(true, v_owner), 'done');

  -- A switch that never changed asks for proof all the same.
  perform pg_temp.owner_does(format($q$alter table public.companies disable trigger companies_crew_switch_rules;
    update public.companies set crew_apps_enabled = false, crew_apps_changed_at = null where id = %L;
    alter table public.companies enable trigger companies_crew_switch_rules;
    delete from public.app_proofs_spent where person_id = %L;
    delete from public.app_allow_requests where person_id = %L;
    delete from public.sign_in_proofs where user_id = %L$q$, v_c1, v_owner, v_owner, v_owner));
  perform pg_temp.says('CC-9 a switch that never changed, with no proof', pg_temp.switches(true, v_owner), 'email');
  perform pg_temp.proves(v_owner);
  perform pg_temp.says('CC-9 and with proof', pg_temp.switches(true, v_owner), 'done');

  -- "This wasn't me" (D331) switches off what was switched on since.
  perform pg_temp.must('CC-9 a switch switched on before the time it asks about stays on',
    pg_temp.owner_counts(format($q$select (public.end_ways_in_since(%L, clock_timestamp()) ->> 'apps')::bigint$q$, v_c1)) = 0
    and (pg_temp.workspace()).crew_apps_enabled
    and pg_temp.switch_lines('crew_apps.switched_off', null, '{"on":false,"changes_stopped":true}') = 0);
  perform pg_temp.owner_does(format($q$select public.end_ways_in_since(%L, now() - interval '1 hour')$q$, v_c1));
  perform pg_temp.must('CC-9 one switched on since goes off again, and the history says so with nobody''s name',
    not (pg_temp.workspace()).crew_apps_enabled
    and pg_temp.switch_lines('crew_apps.switched_off', null, '{"on":false,"changes_stopped":true}') = 1);
  perform pg_temp.owner_does(format($q$select public.end_ways_in_since(%L, now() - interval '1 hour')$q$, v_c1));
  perform pg_temp.must('CC-9 and a switch that is off writes no second line',
    pg_temp.switch_lines('crew_apps.switched_off', null, '{"on":false,"changes_stopped":true}') = 1);

  -- The step that ends them is run by the steps that call it, never by the server itself.
  perform pg_temp.must('CC-9 the server does not run the ending step itself',
    not has_function_privilege('service_role', 'public.end_ways_in_since(uuid, timestamptz)', 'execute')
    and has_function_privilege('service_role', 'public.api_end_new_ways_in(uuid)', 'execute'));

  -- One order for the two steps that change the switch: the workspace's row, then the count. Two sessions
  -- would show it, and these suites have one, so the text of the steps is read.
  perform pg_temp.must('CC-9 the switch''s step and the ending step take the workspace''s row before the count',
    pg_temp.owner_counts($q$
      select count(*) from (select pg_get_functiondef(p.oid) as text from pg_proc p
                             where p.oid in ('public.end_ways_in_since(uuid, timestamptz)'::regprocedure,
                                             'public.app_crew_switch_set(uuid, uuid, uuid, boolean)'::regprocedure)) f
       where position('where w.id = p_company_id for no key update;' in f.text) > 0
         and position('where w.id = p_company_id for no key update;' in f.text)
             < position($w$':proof_changes:company', 0));$w$ in f.text)$q$) = 2);

  -- A restore of one company leaves the switch as it is here.
  perform pg_temp.must('CC-9 a restore leaves the switch and its moment as they are here',
    pg_temp.owner_counts($q$select count(*) from restore.columns r where r.table_name = 'companies'
      and r.name in ('crew_apps_enabled', 'crew_apps_changed_at') and r.rule = 'here'$q$) = 2);
  raise notice 'CC-9 PASSED: the switch for crew apps is changed by who runs the workspace, asks for proof to go on, and holds the crew''s apps';
end $$;

-- ===========================================================================
-- CC-10. Who lets an app in, as one word (D364). The Allow page is told the
--        word, and every step underneath asks the same rule: yes is `go`.
--
--        From CC-9: the switch is off.
-- ===========================================================================
do $$
declare
  v_c1     constant uuid := 'c0af0000-0000-4000-8000-0000000000c1';
  v_owner  constant uuid := 'c0af0000-0000-4000-8000-000000000001';
  v_crew   constant uuid := 'c0af0000-0000-4000-8000-000000000002';
  v_left   constant uuid := 'c0af0000-0000-4000-8000-000000000003';
  v_other  constant uuid := 'c0af0000-0000-4000-8000-000000000004';
  v_admin  constant uuid := 'c0af0000-0000-4000-8000-000000000005';
  v_role   text;
begin
  perform pg_temp.must('CC-10 the switch is off', not (pg_temp.workspace()).crew_apps_enabled);
  perform pg_temp.says('CC-10 the owner lets a person''s app in', pg_temp.let_in(v_owner, true), 'go yes');
  perform pg_temp.says('CC-10 and a bot', pg_temp.let_in(v_owner, false), 'go yes');
  perform pg_temp.says('CC-10 so does an admin', pg_temp.let_in(v_admin, true) || ', ' || pg_temp.let_in(v_admin, false), 'go yes, go yes');
  perform pg_temp.says('CC-10 a crew member is told that it is the switch', pg_temp.let_in(v_crew, true), 'crew_apps_off no');
  perform pg_temp.says('CC-10 and never lets a bot in', pg_temp.let_in(v_crew, false), 'ask_an_admin no');
  perform pg_temp.says('CC-10 a question that says neither kind is answered no', pg_temp.let_in(v_crew, null), 'ask_an_admin no');
  perform pg_temp.says('CC-10 somebody who left lets nothing in', pg_temp.let_in(v_left, true), 'ask_an_admin no');
  perform pg_temp.says('CC-10 nor does the owner next door', pg_temp.let_in(v_other, true), 'ask_an_admin no');
  perform pg_temp.says('CC-10 nor anybody in a workspace nobody made',
    pg_temp.let_in(v_owner, true, 'c0af0000-0000-4000-8000-0000000000ee'), 'ask_an_admin no');

  -- The switch changes the word for a crew member's own app, and for nothing else.
  perform pg_temp.owner_does(format($q$update public.companies set crew_apps_enabled = true where id = %L$q$, v_c1));
  perform pg_temp.says('CC-10 with the switch on a crew member lets their own app in', pg_temp.let_in(v_crew, true), 'go yes');
  perform pg_temp.says('CC-10 and still no bot', pg_temp.let_in(v_crew, false), 'ask_an_admin no');
  perform pg_temp.says('CC-10 somebody who left still lets nothing in', pg_temp.let_in(v_left, true), 'ask_an_admin no');

  -- The switch is for crew: no other role is told that it stands in the way.
  foreach v_role in array array['read_only', 'bookkeeper'] loop
    perform pg_temp.owner_does(format(
      $q$update public.company_members set role = %L where company_id = %L and user_id = %L$q$, v_role, v_c1, v_crew));
    perform pg_temp.says('CC-10 with it on, a ' || v_role || ' lets no app in', pg_temp.let_in(v_crew, true), 'ask_an_admin no');
    perform pg_temp.owner_does(format($q$update public.companies set crew_apps_enabled = false where id = %L$q$, v_c1));
    perform pg_temp.says('CC-10 and with it off is not told of a switch', pg_temp.let_in(v_crew, true), 'ask_an_admin no');
    perform pg_temp.owner_does(format($q$update public.companies set crew_apps_enabled = true where id = %L$q$, v_c1));
  end loop;
  perform pg_temp.owner_does(format(
    $q$update public.company_members set role = 'member' where company_id = %L and user_id = %L$q$, v_c1, v_crew));

  -- Somebody set aside, and a workspace that is closed.
  perform pg_temp.owner_does(format($q$update public.company_members set deactivated_at = now() where company_id = %L and user_id = %L$q$, v_c1, v_crew));
  perform pg_temp.says('CC-10 a crew member who was set aside lets nothing in', pg_temp.let_in(v_crew, true), 'ask_an_admin no');
  perform pg_temp.owner_does(format($q$update public.company_members set deactivated_at = null where company_id = %L and user_id = %L$q$, v_c1, v_crew));
  perform pg_temp.owner_does(format($q$update public.companies set deleted_at = now() where id = %L$q$, v_c1));
  perform pg_temp.says('CC-10 in a closed workspace not even the owner does', pg_temp.let_in(v_owner, true), 'ask_an_admin no');
  perform pg_temp.says('CC-10 and a crew member is not told of a switch', pg_temp.let_in(v_crew, true), 'ask_an_admin no');
  perform pg_temp.owner_does(format($q$update public.companies set deleted_at = null where id = %L$q$, v_c1));
  perform pg_temp.says('CC-10 opened again, they do', pg_temp.let_in(v_crew, true), 'go yes');
  raise notice 'CC-10 PASSED: who lets an app in is one rule, said as one word';
end $$;

rollback;
