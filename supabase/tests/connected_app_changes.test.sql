-- The list of connected apps and the step that disconnects one (D275): who is
-- shown which connection, who may end it, and that the list and the step say
-- the same.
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

-- The disconnect as the server asks for it, in the first workspace.
create function pg_temp.ends(p_name text, p_person uuid) returns text
language sql as $$
  select public.app_connection_end(pg_temp.the(p_name), p_person, 'c0af0000-0000-4000-8000-0000000000c1')
$$;

-- What the list says about disconnecting one connection, for one person. Nothing when it is not shown.
create function pg_temp.listed(p_name text, p_person uuid) returns text
language sql as $$
  select s.disconnect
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
-- CC-1. The server asks the two steps, and nobody else asks anything.
-- ===========================================================================
do $$
begin
  perform pg_temp.must('CC-1 the server asks for the list and the disconnect',
    has_function_privilege('service_role', 'public.app_connections_seen(uuid, uuid)', 'execute')
    and has_function_privilege('service_role', 'public.app_connection_end(uuid, uuid, uuid)', 'execute'));
  perform pg_temp.must('CC-1 the step underneath is nobody''s to call',
    not has_function_privilege('service_role', 'public.app_connection_stop(public.app_connections, uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.app_connection_stop(public.app_connections, uuid)', 'execute')
    and not has_function_privilege('anon', 'public.app_connection_stop(public.app_connections, uuid)', 'execute'));
  perform pg_temp.must('CC-1 nobody signed in, and nobody at all, asks either step',
    not has_function_privilege('authenticated', 'public.app_connections_seen(uuid, uuid)', 'execute')
    and not has_function_privilege('anon', 'public.app_connections_seen(uuid, uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.app_connection_end(uuid, uuid, uuid)', 'execute')
    and not has_function_privilege('anon', 'public.app_connection_end(uuid, uuid, uuid)', 'execute'));
  perform pg_temp.must('CC-1 all three run as their owner, with a fixed search path',
    (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in ('app_connection_stop', 'app_connections_seen', 'app_connection_end')
        and p.prosecdef and p.proconfig @> array['search_path=""']) = 3);
  raise notice 'CC-1 PASSED: the server asks two steps, and nobody else asks anything';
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
    and v_row.disconnect = 'own_app' and not v_row.paused and not v_row.paused_by_us and not v_row.ran_out);
  select * into v_row from public.app_connections_seen(v_c1, v_crew) s;
  perform pg_temp.must('CC-2 an app for one person is shown with whose it is, and when it runs out',
    v_row.registered_app = 'sample_ai' and v_row.person_id = v_crew and v_row.own_app_name is null
    and v_row.all_numbers and v_row.number_ids = '{}'::uuid[] and v_row.expires_at > now() and not v_row.ran_out
    and v_row.scopes = array['contacts:read'] and v_row.disconnect = 'go' and not v_row.paused and not v_row.paused_by_us);

  -- How a connection stands.
  perform pg_temp.owner_sets(pg_temp.the('the crew''s'), $q$expires_at = clock_timestamp() - interval '1 second'$q$);
  select * into v_row from public.app_connections_seen(v_c1, v_crew) s;
  perform pg_temp.must('CC-2 one that ran out is still shown, says so, and can be disconnected', v_row.ran_out and v_row.disconnect = 'go');
  perform pg_temp.owner_sets(pg_temp.the('the crew''s'), $q$expires_at = granted_at + interval '90 days'$q$);
  perform pg_temp.owner_sets(pg_temp.the('the crew''s'), format('paused_at = now(), paused_by = %L', v_owner));
  select * into v_row from public.app_connections_seen(v_c1, v_crew) s;
  perform pg_temp.must('CC-2 one that somebody paused says so, and can be disconnected',
    v_row.paused and not v_row.paused_by_us and v_row.disconnect = 'go');
  perform pg_temp.owner_sets(pg_temp.the('the crew''s'), 'paused_by = null');
  select * into v_row from public.app_connections_seen(v_c1, v_crew) s;
  perform pg_temp.must('CC-2 one that we paused says so, and can be disconnected',
    v_row.paused and v_row.paused_by_us and v_row.disconnect = 'go');
  perform pg_temp.owner_sets(pg_temp.the('the crew''s'), 'paused_at = null');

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
  perform pg_temp.must('CC-2 the owner still is, and may end it', pg_temp.listed('the crew''s', v_owner) = 'go');
  perform pg_temp.owner_does(format($q$update public.company_members set deactivated_at = null where company_id = %L and user_id = %L$q$, v_c1, v_crew));

  -- Theirs is what works for them, not what they connected: an admin who is crew now, and the bot they connected.
  perform pg_temp.owner_does(format($q$update public.company_members set role = 'member' where company_id = %L and user_id = %L$q$, v_c1, v_admin));
  perform pg_temp.must('CC-2 an admin who is crew now is not shown the bot they connected, or anything else',
    not exists (select 1 from public.app_connections_seen(v_c1, v_admin)));
  perform pg_temp.says('CC-2 nor do they disconnect it', pg_temp.ends('the admin''s bot', v_admin), 'gone');
  perform pg_temp.owner_does(format($q$update public.company_members set role = 'admin' where company_id = %L and user_id = %L$q$, v_c1, v_admin));
  raise notice 'CC-2 PASSED: somebody is shown their own apps, and who runs the workspace every one';
end $$;

-- ===========================================================================
-- CC-3. Disconnecting.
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
  perform pg_temp.says('CC-3 another crew member disconnects it', pg_temp.ends('the crew''s', v_second), 'gone');
  perform pg_temp.says('CC-3 somebody from another workspace disconnects it', pg_temp.ends('the crew''s', v_other), 'gone');
  perform pg_temp.says('CC-3 an admin who was taken off the team disconnects the bot', pg_temp.ends('the bot', v_gone), 'gone');
  perform pg_temp.says('CC-3 a crew member disconnects the workspace''s bot', pg_temp.ends('the bot', v_crew), 'gone');
  perform pg_temp.says('CC-3 nobody disconnects it', pg_temp.ends('the crew''s', null), 'gone');
  perform pg_temp.says('CC-3 the owner disconnects it as if it were next door''s',
    public.app_connection_end(pg_temp.the('the crew''s'), v_owner, v_c2), 'gone');
  perform pg_temp.says('CC-3 next door''s owner disconnects it as if it were theirs',
    public.app_connection_end(pg_temp.the('the crew''s'), v_other, v_c2), 'gone');
  perform pg_temp.says('CC-3 the owner disconnects next door''s as if it were here',
    public.app_connection_end(pg_temp.the('next door''s'), v_owner, v_c1), 'gone');
  perform pg_temp.says('CC-3 a connection nobody has',
    public.app_connection_end('c0af0000-0000-4000-8000-0000000000ff', v_owner, v_c1), 'gone');
  perform pg_temp.says('CC-3 no connection at all', public.app_connection_end(null, v_owner, v_c1), 'gone');
  perform pg_temp.says('CC-3 a workspace''s own app is not disconnected here', pg_temp.ends('their own app', v_owner), 'own_app');
  perform pg_temp.must('CC-3 none of that ended anything or wrote a line',
    not exists (select 1 from public.app_connections c where c.disconnected_at is not null)
    and pg_temp.owner_counts($q$select count(*) from public.audit_log where action = 'app_connection.disconnected'$q$) = 0);

  -- Taking away is never stopped.
  perform pg_temp.owner_does(format($q$update public.companies set changes_stopped_until = now() + interval '1 hour' where id = %L$q$, v_c1));
  perform pg_temp.says('CC-3 somebody disconnects their own app while changes are stopped', pg_temp.ends('the crew''s', v_crew), 'done');
  perform pg_temp.owner_does(format($q$update public.companies set changes_stopped_until = null where id = %L$q$, v_c1));
  perform pg_temp.must('CC-3 it says who ended it and when',
    (select c.disconnected_by = v_crew and c.disconnected_at between now() and clock_timestamp()
       from public.app_connections c where c.id = pg_temp.the('the crew''s')));
  perform pg_temp.must('CC-3 the history has one line, by them, that says it was their own',
    pg_temp.lines(pg_temp.the('the crew''s'), 'app_connection.disconnected') = 1
    and pg_temp.owner_counts(format($q$select count(*) from public.audit_log where target_id = %L
      and action = 'app_connection.disconnected' and actor_user_id = %L and company_id = %L and target_type = 'app_connection'
      and after = '{"app":"sample_ai","for_person":true,"their_own":true}'::jsonb$q$,
      pg_temp.the('the crew''s')::text, v_crew, v_c1)) = 1);
  perform pg_temp.must('CC-3 and it is shown to nobody',
    not exists (select 1 from public.app_connections_seen(v_c1, v_crew))
    and not exists (select 1 from public.app_connections_seen(v_c1, v_owner) s where s.id = pg_temp.the('the crew''s')));
  perform pg_temp.says('CC-3 disconnected twice', pg_temp.ends('the crew''s', v_crew), 'gone');
  perform pg_temp.says('CC-3 and by the owner', pg_temp.ends('the crew''s', v_owner), 'gone');
  perform pg_temp.must('CC-3 which writes nothing more and leaves who ended it',
    pg_temp.lines(pg_temp.the('the crew''s'), 'app_connection.disconnected') = 1
    and (select c.disconnected_by = v_crew from public.app_connections c where c.id = pg_temp.the('the crew''s')));

  -- Who runs the workspace ends a crew member's app, and the line names who pressed.
  perform pg_temp.says('CC-3 an admin disconnects a crew member''s app', pg_temp.ends('the second crew''s', v_admin), 'done');
  perform pg_temp.must('CC-3 the row and the history name the admin, not the person the app worked for',
    (select c.disconnected_by = v_admin from public.app_connections c where c.id = pg_temp.the('the second crew''s'))
    and pg_temp.owner_counts(format($q$select count(*) from public.audit_log where target_id = %L
      and action = 'app_connection.disconnected' and actor_user_id = %L
      and after = '{"app":"sample_ai","for_person":true,"their_own":false}'::jsonb$q$,
      pg_temp.the('the second crew''s')::text, v_admin)) = 1
    and pg_temp.lines(pg_temp.the('the second crew''s'), 'app_connection.disconnected') = 1);

  -- A bot, by an admin who did not connect it. Paused or run out, it is ended all the same.
  perform pg_temp.owner_sets(pg_temp.the('the bot'), 'paused_at = now(), paused_by = null');
  perform pg_temp.says('CC-3 an admin disconnects a bot that we paused', pg_temp.ends('the bot', v_admin), 'done');
  perform pg_temp.must('CC-3 the history says it was the workspace''s',
    pg_temp.owner_counts(format($q$select count(*) from public.audit_log where target_id = %L
      and action = 'app_connection.disconnected' and actor_user_id = %L
      and after = '{"app":"sample_bot","for_person":false,"their_own":false}'::jsonb$q$,
      pg_temp.the('the bot')::text, v_admin)) = 1);
  perform pg_temp.owner_sets(pg_temp.the('the owner''s'), $q$expires_at = clock_timestamp() - interval '1 second'$q$);
  perform pg_temp.says('CC-3 the owner disconnects their own app that ran out', pg_temp.ends('the owner''s', v_owner), 'done');

  perform pg_temp.must('CC-3 the ones nobody ended are still connected',
    (select count(*) from public.app_connections c where c.company_id in (v_c1, v_c2) and c.disconnected_at is null) = 3);
  raise notice 'CC-3 PASSED: an app is disconnected by whose it is or by who runs the workspace, once';
end $$;

-- ===========================================================================
-- CC-4. The list and the step say the same, for everybody.
-- ===========================================================================
do $$
declare
  v_c1 constant uuid := 'c0af0000-0000-4000-8000-0000000000c1';
  v_owner constant uuid := 'c0af0000-0000-4000-8000-000000000001';
  v_crew  constant uuid := 'c0af0000-0000-4000-8000-000000000002';
  v_person uuid;
  v_row record;
  v_said text;
  v_asked integer := 0;
  v_went integer := 0;
begin
  -- Some to ask about again.
  insert into sample_connections values
    ('a new bot', pg_temp.allowed(v_c1, v_owner, 'sample_third_bot', false)),
    ('the crew''s new one', pg_temp.allowed(v_c1, v_crew, 'sample_ai', true)),
    ('the owner''s new one', pg_temp.allowed(v_c1, v_owner, 'sample_ai', true));
  foreach v_person in array array[
    'c0af0000-0000-4000-8000-000000000001', 'c0af0000-0000-4000-8000-000000000002',
    'c0af0000-0000-4000-8000-000000000005', 'c0af0000-0000-4000-8000-000000000006']::uuid[]
  loop
    for v_row in select * from public.app_connections_seen(v_c1, v_person) loop
      -- Asked and taken back, so the next question finds the row as the list saw it.
      begin
        v_said := public.app_connection_end(v_row.id, v_person, v_c1);
        raise exception 'taken back' using errcode = 'LXTST';
      exception when sqlstate 'LXTST' then
        null;
      end;
      if v_said is distinct from (case when v_row.disconnect = 'go' then 'done' else v_row.disconnect end) then
        raise exception 'CC-4 FAILED: the list said % and the step said % (%)', v_row.disconnect, v_said, v_row.id;
      end if;
      v_asked := v_asked + 1;
      v_went := v_went + (v_said = 'done')::integer;
    end loop;
  end loop;
  perform pg_temp.must('CC-4 that asked about many rows, some that go and some that do not', v_asked >= 11 and v_went >= 9 and v_went < v_asked);
  raise notice 'CC-4 PASSED: the list and the step say the same (% asked, % would go)', v_asked, v_went;
end $$;

rollback;
