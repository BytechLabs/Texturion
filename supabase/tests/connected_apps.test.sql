-- What another app may do in a workspace (D275): the rules the database holds
-- whatever the server does.
--
-- Run with:
--   docker exec -i supabase_db_Loonext psql -U postgres -d postgres \
--     -v ON_ERROR_STOP=1 -f - < supabase/tests/connected_apps.test.sql
\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email) values
  ('c0aa0000-0000-4000-8000-000000000001', 'apps-owner@example.com'),
  ('c0aa0000-0000-4000-8000-000000000002', 'apps-crew@example.com'),
  ('c0aa0000-0000-4000-8000-000000000003', 'apps-gone@example.com'),
  ('c0aa0000-0000-4000-8000-000000000004', 'apps-other-owner@example.com');
insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at) values
  ('c0aa0000-0000-4000-8000-0000000000c1', 'Sample Heating',
   'c0aa0000-0000-4000-8000-000000000001', 'US', '415', now()),
  ('c0aa0000-0000-4000-8000-0000000000c2', 'Sample Plumbing',
   'c0aa0000-0000-4000-8000-000000000004', 'US', '415', now());
insert into public.company_members (company_id, user_id, role, deactivated_at) values
  ('c0aa0000-0000-4000-8000-0000000000c1', 'c0aa0000-0000-4000-8000-000000000001', 'owner', null),
  ('c0aa0000-0000-4000-8000-0000000000c1', 'c0aa0000-0000-4000-8000-000000000002', 'member', null),
  ('c0aa0000-0000-4000-8000-0000000000c1', 'c0aa0000-0000-4000-8000-000000000003', 'admin', now()),
  ('c0aa0000-0000-4000-8000-0000000000c2', 'c0aa0000-0000-4000-8000-000000000004', 'owner', null);
insert into public.phone_numbers (id, company_id, provisioning_key, country, number_e164, status) values
  ('c0aa0000-0000-4000-8000-0000000000b1', 'c0aa0000-0000-4000-8000-0000000000c1', 'pk-c0aa-1', 'US', '+14155550311', 'active'),
  ('c0aa0000-0000-4000-8000-0000000000b2', 'c0aa0000-0000-4000-8000-0000000000c1', 'pk-c0aa-2', 'US', '+14155550312', 'active'),
  ('c0aa0000-0000-4000-8000-0000000000b3', 'c0aa0000-0000-4000-8000-0000000000c2', 'pk-c0aa-3', 'US', '+14155550313', 'active');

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

-- This file tries the rules of the first tables as they were written
-- (20261231235700_what_another_app_may_do_is_a_row.sql). The two migrations after
-- it take the server's own writes away and add rules of their own, which are
-- tried in connected_app_grants.test.sql and connected_own_apps.test.sql. So, for
-- this transaction only, the wider grants are given back and the later rule on
-- connections is set aside. Two later rules stay on, since nothing here turns on
-- them: a removal names somebody who runs the workspace, and a name is kept in
-- one spelling.
grant insert, update on table public.app_connections to service_role;
grant insert, update on table public.company_apps to service_role;
grant insert on table public.app_connection_numbers to service_role;
alter table public.app_connections disable trigger app_connections_rules_then_ends;

set local role service_role;

-- ===========================================================================
-- CA-1. A workspace's own app.
-- ===========================================================================
do $$
declare
  v_c1 constant text := 'c0aa0000-0000-4000-8000-0000000000c1';
  v_owner constant text := 'c0aa0000-0000-4000-8000-000000000001';
  v_app uuid;
  v_n int;
begin
  insert into public.company_apps (company_id, name, created_by)
  values (v_c1::uuid, 'Reminders', v_owner::uuid) returning id into v_app;

  perform pg_temp.must_refuse('CA-1 a crew member makes an app', format(
    $q$insert into public.company_apps (company_id, name, created_by) values (%L, 'Dispatch', 'c0aa0000-0000-4000-8000-000000000002')$q$, v_c1));
  perform pg_temp.must_refuse('CA-1 somebody who left makes an app', format(
    $q$insert into public.company_apps (company_id, name, created_by) values (%L, 'Dispatch', 'c0aa0000-0000-4000-8000-000000000003')$q$, v_c1));
  perform pg_temp.must_refuse('CA-1 another workspace''s owner makes an app here', format(
    $q$insert into public.company_apps (company_id, name, created_by) values (%L, 'Dispatch', 'c0aa0000-0000-4000-8000-000000000004')$q$, v_c1));
  perform pg_temp.must_refuse('CA-1 the same name twice', format(
    $q$insert into public.company_apps (company_id, name, created_by) values (%L, 'reminders', %L)$q$, v_c1, v_owner));
  perform pg_temp.must_refuse('CA-1 the same name with spaces around it', format(
    $q$insert into public.company_apps (company_id, name, created_by) values (%L, ' Reminders ', %L)$q$, v_c1, v_owner));
  perform pg_temp.must_refuse('CA-1 a name with a line break', format(
    $q$insert into public.company_apps (company_id, name, created_by) values (%L, E'Dis\npatch', %L)$q$, v_c1, v_owner));
  perform pg_temp.must_refuse('CA-1 an app made already removed', format(
    $q$insert into public.company_apps (company_id, name, created_by, removed_at) values (%L, 'Dispatch', %L, now())$q$, v_c1, v_owner));
  perform pg_temp.must_refuse('CA-1 an app moved to another workspace', format(
    $q$update public.company_apps set company_id = 'c0aa0000-0000-4000-8000-0000000000c2' where id = %L$q$, v_app));
  perform pg_temp.must_refuse('CA-1 an app given another maker', format(
    $q$update public.company_apps set created_by = 'c0aa0000-0000-4000-8000-000000000002' where id = %L$q$, v_app));
  perform pg_temp.must_refuse('CA-1 an app deleted', format(
    $q$delete from public.company_apps where id = %L$q$, v_app));

  update public.company_apps set name = 'Morning reminders' where id = v_app;
  update public.company_apps set removed_at = now(), removed_by = v_owner::uuid where id = v_app;
  perform pg_temp.must_refuse('CA-1 a removed app brought back', format(
    $q$update public.company_apps set removed_at = null, removed_by = null where id = %L$q$, v_app));
  perform pg_temp.must_refuse('CA-1 a removed app renamed', format(
    $q$update public.company_apps set name = 'Loonext' where id = %L$q$, v_app));

  -- Its name is free again once it is removed.
  insert into public.company_apps (company_id, name, created_by) values (v_c1::uuid, 'Morning reminders', v_owner::uuid);

  -- Room for no more than the highest value of the limit, keys counted in.
  for v_n in 1 .. public.app_limit_highest('company_apps') - 1 loop
    insert into public.company_apps (company_id, name, created_by)
    values (v_c1::uuid, 'Sample app ' || v_n, v_owner::uuid);
  end loop;
  perform pg_temp.must_refuse('CA-1 one app too many', format(
    $q$insert into public.company_apps (company_id, name, created_by) values (%L, 'One too many', %L)$q$, v_c1, v_owner));
  perform pg_temp.must_refuse('CA-1 a key in a place no app could take', format(
    $q$insert into public.api_keys (company_id, name, token_prefix, token_hash, scopes, created_by)
       values (%L, 'Sample key', 'lnx_sample0', repeat('a', 64), array['contacts:read'], %L)$q$, v_c1, v_owner));
  -- A key and an app each take one place of the same count.
  update public.company_apps set removed_at = now(), removed_by = v_owner::uuid where name = 'Sample app 49';
  insert into public.api_keys (company_id, name, token_prefix, token_hash, scopes, created_by)
  values (v_c1::uuid, 'Sample key', 'lnx_sample0', repeat('a', 64), array['contacts:read'], v_owner::uuid);
  perform pg_temp.must_refuse('CA-1 an app in the place a key took', format(
    $q$insert into public.company_apps (company_id, name, created_by) values (%L, 'One too many', %L)$q$, v_c1, v_owner));
  perform pg_temp.must_refuse('CA-1 a name longer than a name', format(
    $q$insert into public.company_apps (company_id, name, created_by) values (%L, repeat('a', 121), %L)$q$, v_c1, v_owner));
  raise notice 'CA-1 PASSED: an app is made by somebody who runs the workspace, stays theirs, and is removed for good';
end $$;

-- ===========================================================================
-- CA-2. A connection is made by the right person, in their own name.
-- ===========================================================================
do $$
declare
  v_c1 constant text := 'c0aa0000-0000-4000-8000-0000000000c1';
  v_owner constant text := 'c0aa0000-0000-4000-8000-000000000001';
  v_crew constant text := 'c0aa0000-0000-4000-8000-000000000002';
  v_app uuid;
  v_other_app uuid;
  v_row public.app_connections;
begin
  select id into v_app from public.company_apps where name = 'Sample app 1';
  insert into public.company_apps (company_id, name, created_by)
  values ('c0aa0000-0000-4000-8000-0000000000c2', 'Their app', 'c0aa0000-0000-4000-8000-000000000004')
  returning id into v_other_app;

  -- An app for one person, connected by a crew member for themselves. What the
  -- caller says about who allowed it, and when, is not taken.
  insert into public.app_connections
    (company_id, registered_app, person_id, connected_by, scopes, granted_by, granted_at, connected_at, last_used_at)
  values (v_c1::uuid, 'sample_assistant', v_crew::uuid, v_crew::uuid, array['tasks:read', 'drafts:write'],
          v_owner::uuid, now() - interval '1 year', now() - interval '1 year', now())
  returning * into v_row;
  if v_row.granted_by is distinct from v_crew::uuid or v_row.granted_at is distinct from now() or v_row.connected_at is distinct from now()
     or v_row.last_used_at is not null or v_row.all_numbers then
    raise exception 'CA-2 FAILED: a new connection kept what the caller said about itself';
  end if;

  perform pg_temp.must_refuse('CA-2 the same app for the same person twice', format(
    $q$insert into public.app_connections (company_id, registered_app, person_id, connected_by, scopes)
       values (%L, 'sample_assistant', %L, %L, array['tasks:read'])$q$, v_c1, v_crew, v_crew));
  perform pg_temp.must_refuse('CA-2 an app connected in somebody else''s name', format(
    $q$insert into public.app_connections (company_id, registered_app, person_id, connected_by, scopes)
       values (%L, 'sample_assistant', %L, %L, array['tasks:read'])$q$, v_c1, v_crew, v_owner));
  perform pg_temp.must_refuse('CA-2 an app for somebody who left', format(
    $q$insert into public.app_connections (company_id, registered_app, person_id, connected_by, scopes)
       values (%L, 'sample_assistant', 'c0aa0000-0000-4000-8000-000000000003', 'c0aa0000-0000-4000-8000-000000000003', array['tasks:read'])$q$, v_c1));
  perform pg_temp.must_refuse('CA-2 an app for somebody from another workspace', format(
    $q$insert into public.app_connections (company_id, registered_app, person_id, connected_by, scopes)
       values (%L, 'sample_assistant', 'c0aa0000-0000-4000-8000-000000000004', 'c0aa0000-0000-4000-8000-000000000004', array['tasks:read'])$q$, v_c1));
  perform pg_temp.must_refuse('CA-2 a bot connected by a crew member', format(
    $q$insert into public.app_connections (company_id, registered_app, connected_by, scopes)
       values (%L, 'sample_connector', %L, array['contacts:read'])$q$, v_c1, v_crew));
  perform pg_temp.must_refuse('CA-2 no app at all', format(
    $q$insert into public.app_connections (company_id, connected_by, scopes) values (%L, %L, array['contacts:read'])$q$, v_c1, v_owner));
  perform pg_temp.must_refuse('CA-2 two apps at once', format(
    $q$insert into public.app_connections (company_id, registered_app, company_app_id, connected_by, scopes)
       values (%L, 'sample_connector', %L, %L, array['contacts:read'])$q$, v_c1, v_app, v_owner));
  perform pg_temp.must_refuse('CA-2 a workspace''s own app that works for one person', format(
    $q$insert into public.app_connections (company_id, company_app_id, person_id, connected_by, scopes)
       values (%L, %L, %L, %L, array['contacts:read'])$q$, v_c1, v_app, v_owner, v_owner));
  perform pg_temp.must_refuse('CA-2 another workspace''s app', format(
    $q$insert into public.app_connections (company_id, company_app_id, connected_by, scopes)
       values (%L, %L, %L, array['contacts:read'])$q$, v_c1, v_other_app, v_owner));
  perform pg_temp.must_refuse('CA-2 a removed app', format(
    $q$insert into public.app_connections (company_id, company_app_id, connected_by, scopes)
       values (%L, (select id from public.company_apps where removed_at is not null limit 1), %L, array['contacts:read'])$q$, v_c1, v_owner));
  perform pg_temp.must_refuse('CA-2 no permission', format(
    $q$insert into public.app_connections (company_id, registered_app, connected_by, scopes)
       values (%L, 'sample_connector', %L, '{}')$q$, v_c1, v_owner));
  perform pg_temp.must_refuse('CA-2 a permission that is no name', format(
    $q$insert into public.app_connections (company_id, registered_app, connected_by, scopes)
       values (%L, 'sample_connector', %L, array['contacts:read', '*'])$q$, v_c1, v_owner));
  perform pg_temp.must_refuse('CA-2 two permissions in one name', format(
    $q$insert into public.app_connections (company_id, registered_app, connected_by, scopes)
       values (%L, 'sample_connector', %L, array['contacts:read messages:send'])$q$, v_c1, v_owner));
  perform pg_temp.must_refuse('CA-2 a permission that is nothing', format(
    $q$insert into public.app_connections (company_id, registered_app, connected_by, scopes)
       values (%L, 'sample_connector', %L, array['contacts:read', null])$q$, v_c1, v_owner));
  perform pg_temp.must_refuse('CA-2 a list of lists', format(
    $q$insert into public.app_connections (company_id, registered_app, connected_by, scopes)
       values (%L, 'sample_connector', %L, array[array['contacts:read'], array['tasks:read']])$q$, v_c1, v_owner));
  perform pg_temp.must_refuse('CA-2 a permission twice', format(
    $q$insert into public.app_connections (company_id, registered_app, connected_by, scopes)
       values (%L, 'sample_connector', %L, array['contacts:read', 'contacts:read'])$q$, v_c1, v_owner));
  perform pg_temp.must_refuse('CA-2 a list that starts at nothing', format(
    $q$insert into public.app_connections (company_id, registered_app, connected_by, scopes)
       values (%L, 'sample_connector', %L, '[0:0]={contacts:read}')$q$, v_c1, v_owner));
  perform pg_temp.must_refuse('CA-2 a permission with a line break', format(
    $q$insert into public.app_connections (company_id, registered_app, connected_by, scopes)
       values (%L, 'sample_connector', %L, array[E'contacts:read\n'])$q$, v_c1, v_owner));
  perform pg_temp.must_refuse('CA-2 an app that is no id', format(
    $q$insert into public.app_connections (company_id, registered_app, connected_by, scopes)
       values (%L, 'https://sample-connector.com', %L, array['contacts:read'])$q$, v_c1, v_owner));
  perform pg_temp.must_refuse('CA-2 made already paused', format(
    $q$insert into public.app_connections (company_id, registered_app, connected_by, scopes, paused_at)
       values (%L, 'sample_connector', %L, array['contacts:read'], now())$q$, v_c1, v_owner));
  perform pg_temp.must_refuse('CA-2 made already over', format(
    $q$insert into public.app_connections (company_id, registered_app, connected_by, scopes, expires_at)
       values (%L, 'sample_connector', %L, array['contacts:read'], now() - interval '1 day')$q$, v_c1, v_owner));

  -- A workspace's own app has one connection.
  insert into public.app_connections (company_id, company_app_id, connected_by, scopes, turned_on_at, turned_on_by)
  values (v_c1::uuid, v_app, v_owner::uuid, array['contacts:read', 'messages:send'], now(), v_owner::uuid);
  if exists (select 1 from public.app_connections
              where company_app_id = v_app and (turned_on_at is not null or turned_on_by is not null)) then
    raise exception 'CA-2 FAILED: a connection was made as one that had been turned back on';
  end if;
  perform pg_temp.must_refuse('CA-2 a second connection for a workspace''s own app', format(
    $q$insert into public.app_connections (company_id, company_app_id, connected_by, scopes)
       values (%L, %L, %L, array['contacts:read'])$q$, v_c1, v_app, v_owner));

  -- A bot from our list is connected once in a workspace.
  insert into public.app_connections (company_id, registered_app, connected_by, scopes)
  values (v_c1::uuid, 'sample_connector', v_owner::uuid, array['contacts:read']);
  perform pg_temp.must_refuse('CA-2 the same bot twice in a workspace', format(
    $q$insert into public.app_connections (company_id, registered_app, connected_by, scopes)
       values (%L, 'sample_connector', %L, array['tasks:read'])$q$, v_c1, v_owner));
  raise notice 'CA-2 PASSED: a connection is made live, by the right person, for one app of this workspace';
end $$;

-- The clock of a test stands still, and "in the same step as the press" is told by
-- the clock. So the connections are aged, as the owner of the table, past the rule.
reset role;
alter table public.app_connections disable trigger app_connections_rules;
update public.app_connections set connected_at = now() - interval '1 hour', granted_at = now() - interval '1 hour';
alter table public.app_connections enable trigger app_connections_rules;
set local role service_role;

-- ===========================================================================
-- CA-3. A connection never gets more without a new press on Allow.
-- ===========================================================================
do $$
declare
  v_owner constant text := 'c0aa0000-0000-4000-8000-000000000001';
  v_crew constant text := 'c0aa0000-0000-4000-8000-000000000002';
  v_person uuid;
  v_bot uuid;
  v_row public.app_connections;
  v_before timestamptz;
begin
  select id into v_person from public.app_connections where registered_app = 'sample_assistant';
  select id into v_bot from public.app_connections where company_app_id is not null;

  perform pg_temp.must_refuse('CA-3 one more permission', format(
    $q$update public.app_connections set scopes = scopes || 'contacts:read'::text where id = %L$q$, v_person));
  perform pg_temp.must_refuse('CA-3 a permission swapped for another', format(
    $q$update public.app_connections set scopes = array['tasks:read', 'messages:send'] where id = %L$q$, v_person));
  perform pg_temp.must_refuse('CA-3 every number', format(
    $q$update public.app_connections set all_numbers = true where id = %L$q$, v_person));
  perform pg_temp.must_refuse('CA-3 one more number', format(
    $q$insert into public.app_connection_numbers (connection_id, company_id, phone_number_id)
       values (%L, 'c0aa0000-0000-4000-8000-0000000000c1', 'c0aa0000-0000-4000-8000-0000000000b1')$q$, v_bot));
  perform pg_temp.must_refuse('CA-3 more allowed by somebody else, for a person''s app', format(
    $q$update public.app_connections set scopes = scopes || 'contacts:read'::text, granted_by = %L, granted_at = now()
        where id = %L$q$, v_owner, v_person));
  perform pg_temp.must_refuse('CA-3 more allowed for a bot by a crew member', format(
    $q$update public.app_connections set scopes = scopes || 'tasks:read'::text, granted_by = %L, granted_at = now()
        where id = %L$q$, v_crew, v_bot));
  perform pg_temp.must_refuse('CA-3 more allowed for a bot by somebody who left', format(
    $q$update public.app_connections set scopes = scopes || 'tasks:read'::text,
              granted_by = 'c0aa0000-0000-4000-8000-000000000003', granted_at = now() where id = %L$q$, v_bot));
  perform pg_temp.must_refuse('CA-3 a connection moved to another workspace', format(
    $q$update public.app_connections set company_id = 'c0aa0000-0000-4000-8000-0000000000c2' where id = %L$q$, v_person));
  perform pg_temp.must_refuse('CA-3 a connection handed to another person', format(
    $q$update public.app_connections set person_id = %L, connected_by = %L where id = %L$q$, v_owner, v_owner, v_person));
  perform pg_temp.must_refuse('CA-3 a connection turned into another app', format(
    $q$update public.app_connections set registered_app = 'sample_connector' where id = %L$q$, v_person));
  perform pg_temp.must_refuse('CA-3 a connection deleted', format(
    $q$delete from public.app_connections where id = %L$q$, v_person));

  -- Less needs no press.
  update public.app_connections set scopes = array['tasks:read'], expires_at = now() + interval '30 days'
   where id = v_person returning * into v_row;
  if v_row.scopes is distinct from array['tasks:read'] then
    raise exception 'CA-3 FAILED: a permission could not be taken away';
  end if;
  update public.app_connections set expires_at = now() + interval '7 days' where id = v_person;
  perform pg_temp.must_refuse('CA-3 a later end', format(
    $q$update public.app_connections set expires_at = now() + interval '8 days' where id = %L$q$, v_person));
  perform pg_temp.must_refuse('CA-3 no end at all', format(
    $q$update public.app_connections set expires_at = null where id = %L$q$, v_person));

  -- With a press by the person it works for, it gets more, and the stamp is ours.
  update public.app_connections
     set scopes = array['tasks:read', 'contacts:read'], expires_at = null, all_numbers = true,
         granted_by = v_crew::uuid, granted_at = now() - interval '3 days'
   where id = v_person returning * into v_row;
  if v_row.granted_at is distinct from now() or not v_row.all_numbers or v_row.expires_at is not null then
    raise exception 'CA-3 FAILED: a press on Allow did not give more, or kept the caller''s time';
  end if;

  -- For a bot the press is by somebody who runs the workspace, and numbers come with it.
  update public.app_connections set scopes = scopes || 'tasks:read'::text, granted_by = v_owner::uuid, granted_at = now()
   where id = v_bot;
  insert into public.app_connection_numbers (connection_id, company_id, phone_number_id)
  values (v_bot, 'c0aa0000-0000-4000-8000-0000000000c1', 'c0aa0000-0000-4000-8000-0000000000b1');
  perform pg_temp.must_refuse('CA-3 another workspace''s number', format(
    $q$insert into public.app_connection_numbers (connection_id, company_id, phone_number_id)
       values (%L, 'c0aa0000-0000-4000-8000-0000000000c1', 'c0aa0000-0000-4000-8000-0000000000b3')$q$, v_bot));
  perform pg_temp.must_refuse('CA-3 a number filed under another workspace', format(
    $q$insert into public.app_connection_numbers (connection_id, company_id, phone_number_id)
       values (%L, 'c0aa0000-0000-4000-8000-0000000000c2', 'c0aa0000-0000-4000-8000-0000000000b3')$q$, v_bot));
  perform pg_temp.must_refuse('CA-3 a number changed for another', format(
    $q$update public.app_connection_numbers set phone_number_id = 'c0aa0000-0000-4000-8000-0000000000b2'
        where connection_id = %L$q$, v_bot));
  delete from public.app_connection_numbers where connection_id = v_bot;

  -- Touching it, and pausing it, are not more.
  update public.app_connections set last_used_at = now() - interval '1 hour' where id = v_bot returning * into v_row;
  if v_row.last_used_at is distinct from now() then
    raise exception 'CA-3 FAILED: the time of use was the caller''s';
  end if;
  update public.app_connections set paused_at = now() - interval '1 hour', paused_by = v_owner::uuid
   where id = v_bot returning * into v_row;
  if v_row.paused_at is null or v_row.paused_at < now() then
    raise exception 'CA-3 FAILED: the time of the pause was the caller''s';
  end if;
  -- A pause that changes hands starts again, and one that stays is left alone.
  v_before := v_row.paused_at;
  update public.app_connections set last_used_at = now() where id = v_bot returning * into v_row;
  if v_row.paused_at is distinct from v_before then
    raise exception 'CA-3 FAILED: a pause that nobody touched moved';
  end if;
  update public.app_connections set paused_by = null where id = v_bot returning * into v_row;
  if v_row.paused_at <= v_before then
    raise exception 'CA-3 FAILED: a pause that changed hands kept its time';
  end if;
  v_before := v_row.paused_at;
  update public.app_connections set paused_at = now() - interval '1 hour' where id = v_bot returning * into v_row;
  if v_row.paused_at <= v_before then
    raise exception 'CA-3 FAILED: the time of a pause was moved back';
  end if;

  -- When an app was turned back on is written as its pause is lifted, and only then.
  perform pg_temp.must_refuse('CA-3 a time of turning back on, with no pause lifted', format(
    $q$update public.app_connections set turned_on_at = now() where id = %L$q$, v_bot));
  perform pg_temp.must_refuse('CA-3 a person who turned it back on, with no pause lifted', format(
    $q$update public.app_connections set turned_on_at = now(), turned_on_by = %L where id = %L$q$, v_owner, v_bot));
  -- A pause of ours is lifted by nobody here, whoever is named.
  update public.app_connections set paused_at = null, turned_on_by = v_owner::uuid, turned_on_at = now() - interval '1 hour'
   where id = v_bot returning * into v_row;
  if v_row.turned_on_by is not null or v_row.turned_on_at is null or v_row.turned_on_at < now() then
    raise exception 'CA-3 FAILED: a pause of ours lifted named somebody, or kept the caller''s time';
  end if;
  -- Somebody's pause is lifted by somebody at work here.
  update public.app_connections set paused_at = now(), paused_by = v_owner::uuid where id = v_bot;
  perform pg_temp.must_refuse('CA-3 a pause lifted by nobody', format(
    $q$update public.app_connections set paused_at = null, paused_by = null where id = %L$q$, v_bot));
  perform pg_temp.must_refuse('CA-3 a pause lifted by somebody who left', format(
    $q$update public.app_connections set paused_at = null, paused_by = null,
              turned_on_by = 'c0aa0000-0000-4000-8000-000000000003' where id = %L$q$, v_bot));
  perform pg_temp.must_refuse('CA-3 a pause lifted by somebody from another workspace', format(
    $q$update public.app_connections set paused_at = null, paused_by = null,
              turned_on_by = 'c0aa0000-0000-4000-8000-000000000004' where id = %L$q$, v_bot));
  v_before := v_row.turned_on_at;
  update public.app_connections set paused_at = null, paused_by = null, turned_on_by = v_crew::uuid,
         turned_on_at = now() - interval '1 hour'
   where id = v_bot returning * into v_row;
  if v_row.turned_on_by is distinct from v_crew::uuid or v_row.turned_on_at <= v_before then
    raise exception 'CA-3 FAILED: a pause lifted did not say who and when';
  end if;
  perform pg_temp.must_refuse('CA-3 who turned it back on, changed afterwards', format(
    $q$update public.app_connections set turned_on_by = %L where id = %L$q$, v_owner, v_bot));
  perform pg_temp.must_refuse('CA-3 when it was turned back on, taken away afterwards', format(
    $q$update public.app_connections set turned_on_at = null, turned_on_by = null where id = %L$q$, v_bot));
  raise notice 'CA-3 PASSED: more comes only with a press on Allow by the right person, less at any time';
end $$;

-- ===========================================================================
-- CA-4. A connection that ended stays ended.
-- ===========================================================================
do $$
declare
  v_owner constant text := 'c0aa0000-0000-4000-8000-000000000001';
  v_bot uuid;
  v_person uuid;
  v_row public.app_connections;
begin
  select id into v_bot from public.app_connections where company_app_id is not null;
  select id into v_person from public.app_connections where registered_app = 'sample_assistant';

  perform pg_temp.must_refuse('CA-4 more as it ends', format(
    $q$update public.app_connections set disconnected_at = now(), scopes = scopes || 'planner:read'::text,
              granted_by = %L, granted_at = now() where id = %L$q$, v_owner, v_bot));

  update public.app_connections set disconnected_at = now() - interval '1 day', disconnected_by = v_owner::uuid
   where id = v_bot returning * into v_row;
  if v_row.disconnected_at is null or v_row.disconnected_at < now() then
    raise exception 'CA-4 FAILED: the time it ended was the caller''s';
  end if;
  perform pg_temp.must_refuse('CA-4 taken back with something else changed', format(
    $q$update public.app_connections set disconnected_at = null, disconnected_by = null, all_numbers = true where id = %L$q$, v_bot));
  perform pg_temp.must_refuse('CA-4 changed after it ended', format(
    $q$update public.app_connections set scopes = array['contacts:read'] where id = %L$q$, v_bot));
  perform pg_temp.must_refuse('CA-4 a number for one that ended', format(
    $q$insert into public.app_connection_numbers (connection_id, company_id, phone_number_id)
       values (%L, 'c0aa0000-0000-4000-8000-0000000000c1', 'c0aa0000-0000-4000-8000-0000000000b1')$q$, v_bot));

  -- Within the few seconds, the press is taken back and the connection is as it was.
  update public.app_connections set disconnected_at = null, disconnected_by = null where id = v_bot
  returning * into v_row;
  if v_row.disconnected_at is not null or v_row.disconnected_by is not null then
    raise exception 'CA-4 FAILED: the press could not be taken back';
  end if;

  -- After them it cannot, however long ago this transaction began: the window is
  -- told by the clock on the wall. The row is aged as the owner of the table.
  update public.app_connections set disconnected_at = now() where id = v_person;
  reset role;
  alter table public.app_connections disable trigger app_connections_rules;
  update public.app_connections set disconnected_at = now() - interval '16 seconds' where id = v_person;
  alter table public.app_connections enable trigger app_connections_rules;
  set local role service_role;
  perform pg_temp.must_refuse('CA-4 taken back too late', format(
    $q$update public.app_connections set disconnected_at = null, disconnected_by = null where id = %L$q$, v_person));

  -- Its place is free: the same person connects the same app again.
  insert into public.app_connections (company_id, registered_app, person_id, connected_by, scopes)
  values ('c0aa0000-0000-4000-8000-0000000000c1', 'sample_assistant',
          'c0aa0000-0000-4000-8000-000000000002', 'c0aa0000-0000-4000-8000-000000000002', array['tasks:read']);

  -- Removing a workspace's own app ends its connection in the same step, for good.
  update public.company_apps set removed_at = now(), removed_by = v_owner::uuid
   where id = (select company_app_id from public.app_connections where id = v_bot);
  select * into v_row from public.app_connections where id = v_bot;
  if v_row.disconnected_at is null or v_row.disconnected_by is distinct from v_owner::uuid then
    raise exception 'CA-4 FAILED: a removed app kept its connection';
  end if;
  perform pg_temp.must_refuse('CA-4 the connection of a removed app taken back', format(
    $q$update public.app_connections set disconnected_at = null, disconnected_by = null where id = %L$q$, v_bot));
  perform pg_temp.must_refuse('CA-4 the connection of a removed app allowed more', format(
    $q$update public.app_connections set scopes = scopes || 'planner:read'::text, granted_by = %L, granted_at = now()
        where id = %L$q$, v_owner, v_bot));
  raise notice 'CA-4 PASSED: an ended connection is taken back within seconds or never';
end $$;

-- ===========================================================================
-- CA-5. A limit row never goes above the highest value, and is never rewritten.
-- ===========================================================================
do $$
declare
  v_c1 constant text := 'c0aa0000-0000-4000-8000-0000000000c1';
  v_owner constant text := 'c0aa0000-0000-4000-8000-000000000001';
  v_bot uuid;
  v_first uuid;
  v_second uuid;
  v_row public.app_limit_rows;
  v_audit int;
  v_entry public.audit_log;
begin
  -- A connection that stands: a limit row is not written for one that has ended.
  select id into strict v_bot from public.app_connections
   where company_id = v_c1::uuid and registered_app = 'sample_assistant' and disconnected_at is null;

  -- A row of ours is set by the owner of the table, never by the server.
  perform pg_temp.must_refuse('CA-5 ours for everyone, by the server',
    $q$insert into public.app_limit_rows (limit_id, applies_to, value, reason) values ('company_app_texts', 'everyone', 2000, 'sample')$q$);
  perform pg_temp.must_refuse('CA-5 ours for a plan, by the server',
    $q$insert into public.app_limit_rows (limit_id, applies_to, plan, value, reason) values ('company_app_texts', 'plan', 'pro', 2000, 'sample')$q$);
  perform pg_temp.must_refuse('CA-5 ours for a workspace, by the server', format(
    $q$insert into public.app_limit_rows (limit_id, applies_to, company_id, value, reason) values ('company_app_texts', 'company', %L, 2000, 'sample')$q$, v_c1));
  perform pg_temp.must_refuse('CA-5 ours for a connection, by the server', format(
    $q$insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, reason)
       values ('app_texts', 'connection', %L, %L, 1000, 'sample')$q$, v_c1, v_bot));

  -- So the rules for what a row may say are tried as that owner.
  reset role;
  perform pg_temp.must_refuse('CA-5 above the highest value',
    $q$insert into public.app_limit_rows (limit_id, applies_to, value, reason) values ('app_texts', 'everyone', 1001, 'sample')$q$);
  perform pg_temp.must_refuse('CA-5 below nothing',
    $q$insert into public.app_limit_rows (limit_id, applies_to, value, reason) values ('app_texts', 'everyone', -1, 'sample')$q$);
  perform pg_temp.must_refuse('CA-5 a limit that is fixed',
    $q$insert into public.app_limit_rows (limit_id, applies_to, value, reason) values ('allow_page_opens', 'everyone', 5, 'sample')$q$);
  perform pg_temp.must_refuse('CA-5 a limit nobody defined',
    $q$insert into public.app_limit_rows (limit_id, applies_to, value, reason) values ('everything', 'everyone', 5, 'sample')$q$);
  perform pg_temp.must_refuse('CA-5 a request limit between two steps',
    $q$insert into public.app_limit_rows (limit_id, applies_to, value, reason) values ('connection_requests', 'everyone', 120, 'sample')$q$);
  perform pg_temp.must_refuse('CA-5 a request limit switched off by a row',
    $q$insert into public.app_limit_rows (limit_id, applies_to, value, reason) values ('connection_requests', 'everyone', 0, 'sample')$q$);
  perform pg_temp.must_refuse('CA-5 a request limit above its highest step',
    $q$insert into public.app_limit_rows (limit_id, applies_to, value, reason) values ('connection_requests', 'everyone', 600, 'sample')$q$);
  perform pg_temp.must_refuse('CA-5 ours without a reason',
    $q$insert into public.app_limit_rows (limit_id, applies_to, value) values ('app_texts', 'everyone', 100)$q$);
  perform pg_temp.must_refuse('CA-5 for everyone and one workspace at once', format(
    $q$insert into public.app_limit_rows (limit_id, applies_to, company_id, value, reason) values ('app_texts', 'everyone', %L, 100, 'sample')$q$, v_c1));
  perform pg_temp.must_refuse('CA-5 for a plan with no plan',
    $q$insert into public.app_limit_rows (limit_id, applies_to, value, reason) values ('app_texts', 'plan', 100, 'sample')$q$);
  perform pg_temp.must_refuse('CA-5 for a workspace with no workspace',
    $q$insert into public.app_limit_rows (limit_id, applies_to, value, reason) values ('app_texts', 'company', 100, 'sample')$q$);
  perform pg_temp.must_refuse('CA-5 for a connection of another workspace', format(
    $q$insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, reason)
       values ('app_texts', 'connection', 'c0aa0000-0000-4000-8000-0000000000c2', %L, 100, 'sample')$q$, v_bot));
  perform pg_temp.must_refuse('CA-5 an owner''s row for everyone', format(
    $q$insert into public.app_limit_rows (limit_id, applies_to, value, set_by_owner, set_by) values ('app_texts', 'everyone', 100, true, %L)$q$, v_owner));
  set local role service_role;
  perform pg_temp.must_refuse('CA-5 an owner''s row by a crew member', format(
    $q$insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, set_by_owner, set_by)
       values ('app_texts', 'connection', %L, %L, 100, true, 'c0aa0000-0000-4000-8000-000000000002')$q$, v_c1, v_bot));
  perform pg_temp.must_refuse('CA-5 an owner''s row by another workspace''s owner', format(
    $q$insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, set_by_owner, set_by)
       values ('app_texts', 'connection', %L, %L, 100, true, 'c0aa0000-0000-4000-8000-000000000004')$q$, v_c1, v_bot));
  perform pg_temp.must_refuse('CA-5 a row made already ended', format(
    $q$insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, set_by_owner, set_by, ended_at)
       values ('app_texts', 'connection', %L, %L, 100, true, %L, now())$q$, v_c1, v_bot, v_owner));

  -- The highest value itself, zero, a step, and one for each place are taken.
  reset role;
  insert into public.app_limit_rows (limit_id, applies_to, value, reason) values ('app_texts', 'everyone', 1000, 'sample');
  insert into public.app_limit_rows (limit_id, applies_to, plan, value, reason) values ('app_texts', 'plan', 'pro', 0, 'sample');
  insert into public.app_limit_rows (limit_id, applies_to, value, reason) values ('connection_requests', 'everyone', 300, 'sample');

  select count(*) into v_audit from public.audit_log where company_id = v_c1::uuid and action = 'app_limit.changed';
  if v_audit is distinct from 0 then
    raise exception 'CA-5 FAILED: a row for everyone went into one workspace''s audit log';
  end if;

  set local role service_role;
  perform pg_temp.must_refuse('CA-5 ours ended by the server',
    $q$update public.app_limit_rows set ended_at = now() where limit_id = 'app_texts' and applies_to = 'everyone'$q$);
  perform pg_temp.must_refuse('CA-5 ours ended by the server in an owner''s name', format(
    $q$update public.app_limit_rows set ended_at = now(), ended_by = %L where limit_id = 'app_texts' and applies_to = 'everyone'$q$, v_owner));

  -- A workspace's row, then another in its place: the first ends, the second is in force.
  insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, set_by_owner, set_by, set_at)
  values ('app_texts', 'connection', v_c1::uuid, v_bot, 100, true, v_owner::uuid, now() - interval '1 year')
  returning * into v_row;
  v_first := v_row.id;
  if v_row.set_at is distinct from now() then
    raise exception 'CA-5 FAILED: the time a row was set was the caller''s';
  end if;
  insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, set_by_owner, set_by)
  values ('app_texts', 'connection', v_c1::uuid, v_bot, 50, true, v_owner::uuid)
  returning id into v_second;
  select * into v_row from public.app_limit_rows where id = v_first;
  if v_row.ended_at is null or v_row.ended_by is distinct from v_owner::uuid or v_row.value is distinct from 100 then
    raise exception 'CA-5 FAILED: the row that was replaced did not end as it was';
  end if;
  -- Ours for the same connection stands beside the owner's.
  reset role;
  insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, reason)
  values ('app_texts', 'connection', v_c1::uuid, v_bot, 400, 'sample');
  set local role service_role;
  if (select count(*) from public.app_limit_rows
       where connection_id = v_bot and limit_id = 'app_texts' and ended_at is null) is distinct from 2 then
    raise exception 'CA-5 FAILED: ours and the owner''s row are not both in force';
  end if;

  perform pg_temp.must_refuse('CA-5 a row rewritten', format(
    $q$update public.app_limit_rows set value = 1000 where id = %L$q$, v_second));
  perform pg_temp.must_refuse('CA-5 a row ended and rewritten at once', format(
    $q$update public.app_limit_rows set value = 1000, ended_at = now() where id = %L$q$, v_second));
  perform pg_temp.must_refuse('CA-5 a row moved to another limit', format(
    $q$update public.app_limit_rows set limit_id = 'company_app_texts' where id = %L$q$, v_second));
  perform pg_temp.must_refuse('CA-5 an ended row brought back', format(
    $q$update public.app_limit_rows set ended_at = null, ended_by = null where id = %L$q$, v_first));
  perform pg_temp.must_refuse('CA-5 an ended row ended again', format(
    $q$update public.app_limit_rows set ended_at = now() where id = %L$q$, v_first));
  perform pg_temp.must_refuse('CA-5 a row deleted', format(
    $q$delete from public.app_limit_rows where id = %L$q$, v_first));

  perform pg_temp.must_refuse('CA-5 a workspace''s row ended by nobody', format(
    $q$update public.app_limit_rows set ended_at = now() where id = %L$q$, v_second));
  perform pg_temp.must_refuse('CA-5 a workspace''s row ended by a crew member', format(
    $q$update public.app_limit_rows set ended_at = now(), ended_by = 'c0aa0000-0000-4000-8000-000000000002' where id = %L$q$, v_second));
  perform pg_temp.must_refuse('CA-5 a workspace''s row ended by another workspace''s owner', format(
    $q$update public.app_limit_rows set ended_at = now(), ended_by = 'c0aa0000-0000-4000-8000-000000000004' where id = %L$q$, v_second));
  update public.app_limit_rows set ended_at = now() - interval '1 year', ended_by = v_owner::uuid where id = v_second
  returning * into v_row;
  if v_row.ended_at is distinct from now() then
    raise exception 'CA-5 FAILED: the time a row ended was the caller''s';
  end if;

  -- The workspace's audit log has each change once, written by the database:
  -- set at 100, replaced by 50, ours at 400, and the 50 ended. The line for an
  -- ending is written when the change is whole, which here is asked for by name.
  set constraints public.app_limit_rows_ended immediate;
  set constraints public.app_limit_rows_ended deferred;
  select count(*) into v_audit from public.audit_log where company_id = v_c1::uuid and action = 'app_limit.changed';
  if v_audit is distinct from 4 then
    raise exception 'CA-5 FAILED: % audit entries for four changes', v_audit;
  end if;
  select * into v_entry from public.audit_log
   where company_id = v_c1::uuid and action = 'app_limit.changed'
     and before ->> 'value' = '100' and after ->> 'value' = '50';
  if v_entry.id is null or v_entry.actor_user_id is distinct from v_owner::uuid or v_entry.target_id is distinct from 'app_texts'
     or v_entry.after ->> 'by_owner' is distinct from 'true' then
    raise exception 'CA-5 FAILED: the entry for the replaced row does not say who, which limit, from what and to what';
  end if;
  if not exists (select 1 from public.audit_log
                  where company_id = v_c1::uuid and action = 'app_limit.changed'
                    and before ->> 'value' = '50' and after ->> 'value' is null) then
    raise exception 'CA-5 FAILED: the ended row has no entry';
  end if;

  -- However an ending arrives, it leaves its line: here from inside a rule of
  -- the server's own making on some other table.
  -- Which row a row took the place of is the table's to say, never the caller's.
  if (select replaces from public.app_limit_rows where id = v_second) is distinct from v_first then
    raise exception 'CA-5 FAILED: the row that replaced another does not name it';
  end if;
  insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, set_by_owner, set_by, replaces)
  values ('app_record_changes', 'connection', v_c1::uuid, v_bot, 40, true, v_owner::uuid, v_second)
  returning * into v_row;
  if v_row.replaces is not null then
    raise exception 'CA-5 FAILED: a row named a row it did not take the place of';
  end if;
  perform pg_temp.must_refuse('CA-5 a row made to name another afterwards', format(
    $q$update public.app_limit_rows set replaces = %L where id = %L$q$, v_second, v_row.id));
  v_first := v_row.id;
  create temp table ca_lever (row_id uuid, who uuid);
  create function pg_temp.ca_lever_pulls() returns trigger language plpgsql as $f$
  begin
    update public.app_limit_rows set ended_at = now(), ended_by = new.who where id = new.row_id;
    return new;
  end $f$;
  create trigger ca_lever before insert on ca_lever for each row execute function pg_temp.ca_lever_pulls();
  insert into ca_lever values (v_first, v_owner::uuid);
  set constraints public.app_limit_rows_ended immediate;
  set constraints public.app_limit_rows_ended deferred;
  if (select count(*) from public.audit_log
       where company_id = v_c1::uuid and action = 'app_limit.changed' and target_id = 'app_record_changes'
         and before ->> 'value' = '40' and after ->> 'value' is null) is distinct from 1 then
    raise exception 'CA-5 FAILED: a row ended from inside another rule left no line';
  end if;

  -- Ended by hand and set again in one change: one line, saying from what to what.
  insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, set_by_owner, set_by)
  values ('app_spam_refusals', 'connection', v_c1::uuid, v_bot, 3, true, v_owner::uuid)
  returning id into v_first;
  update public.app_limit_rows set ended_at = now(), ended_by = v_owner::uuid where id = v_first;
  insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, set_by_owner, set_by)
  values ('app_spam_refusals', 'connection', v_c1::uuid, v_bot, 2, true, v_owner::uuid);
  set constraints public.app_limit_rows_ended immediate;
  set constraints public.app_limit_rows_ended deferred;
  if (select count(*) from public.audit_log
       where company_id = v_c1::uuid and action = 'app_limit.changed' and target_id = 'app_spam_refusals') is distinct from 2
     or (select count(*) from public.audit_log
          where company_id = v_c1::uuid and action = 'app_limit.changed' and target_id = 'app_spam_refusals'
            and before ->> 'value' = '3' and after ->> 'value' = '2') is distinct from 1 then
    raise exception 'CA-5 FAILED: a row ended and set again in one change is not once in the history, from 3 to 2';
  end if;
  perform pg_temp.must_refuse('CA-5 a row made to name another in the update that ends it', format(
    $q$update public.app_limit_rows set ended_at = now(), ended_by = %L, replaces = %L
        where limit_id = 'app_spam_refusals' and ended_at is null$q$, v_owner, v_second));

  -- A row takes the place of a row of its own workspace only: another
  -- workspace's row that ended in the same change still leaves its own line.
  reset role;
  insert into public.app_limit_rows (limit_id, applies_to, company_id, value, reason)
  values ('company_app_texts', 'company', 'c0aa0000-0000-4000-8000-0000000000c2', 500, 'sample')
  returning id into v_first;
  update public.app_limit_rows set ended_at = now() where id = v_first;
  insert into public.app_limit_rows (limit_id, applies_to, company_id, value, reason)
  values ('company_app_texts', 'company', v_c1::uuid, 600, 'sample')
  returning * into v_row;
  set constraints public.app_limit_rows_ended immediate;
  set constraints public.app_limit_rows_ended deferred;
  if v_row.replaces is not null
     or (select count(*) from public.audit_log
          where company_id = 'c0aa0000-0000-4000-8000-0000000000c2' and action = 'app_limit.changed'
            and target_id = 'company_app_texts' and before ->> 'value' = '500' and after ->> 'value' is null) is distinct from 1
     or (select count(*) from public.audit_log
          where company_id = v_c1::uuid and action = 'app_limit.changed'
            and target_id = 'company_app_texts' and before ->> 'value' is null and after ->> 'value' = '600') is distinct from 1 then
    raise exception 'CA-5 FAILED: a row took the place of another workspace''s row, or that row''s ending left no line';
  end if;
  set local role service_role;
  drop table ca_lever;
  drop function pg_temp.ca_lever_pulls();
  raise notice 'CA-5 PASSED: a limit row stays under its highest value, ends and is never rewritten, and is in the audit log';
end $$;

-- ===========================================================================
-- CA-6. Nobody but the server reaches these tables.
-- ===========================================================================
reset role;
do $$
declare
  v_table text;
  v_role text;
  v_priv text;
begin
  foreach v_table in array array['company_apps', 'app_connections', 'app_connection_numbers', 'app_limit_rows'] loop
    if not (select relrowsecurity from pg_class where oid = ('public.' || v_table)::regclass) then
      raise exception 'CA-6 FAILED: % has no row security', v_table;
    end if;
    foreach v_role in array array['anon', 'authenticated'] loop
      foreach v_priv in array array['select', 'insert', 'update', 'delete', 'truncate'] loop
        if has_table_privilege(v_role, 'public.' || v_table, v_priv) then
          raise exception 'CA-6 FAILED: % may % %', v_role, v_priv, v_table;
        end if;
      end loop;
    end loop;
    if has_table_privilege('service_role', 'public.' || v_table, 'truncate') then
      raise exception 'CA-6 FAILED: the server may empty %', v_table;
    end if;
  end loop;
  foreach v_table in array array['company_apps', 'app_connections', 'app_limit_rows'] loop
    if has_table_privilege('service_role', 'public.' || v_table, 'delete') then
      raise exception 'CA-6 FAILED: the server may delete from %', v_table;
    end if;
  end loop;
  foreach v_role in array array['anon', 'authenticated'] loop
    if has_function_privilege(v_role, 'public.app_limit_highest(text)', 'execute')
       or has_function_privilege(v_role, 'public.app_rules_member(uuid, uuid, boolean)', 'execute') then
      raise exception 'CA-6 FAILED: % may run a function of these tables', v_role;
    end if;
  end loop;
  -- "Only we set a row of ours" holds while the server is not the owner of the table
  -- and cannot become it.
  for v_role in
    select r.rolname from pg_roles r
     where r.rolname in ('service_role', 'api_server', 'auth_server', 'authenticator', 'anon', 'authenticated', 'lou_reader')
  loop
    if pg_has_role(v_role, (select tableowner from pg_tables
                             where schemaname = 'public' and tablename = 'app_limit_rows'), 'member') then
      raise exception 'CA-6 FAILED: % owns the limit rows, or can become their owner', v_role;
    end if;
  end loop;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    raise exception 'CA-6 FAILED: the role the server works as is not there to be checked';
  end if;
  raise notice 'CA-6 PASSED: only the server reaches these tables, and it cannot delete what must stay';
end $$;

-- ===========================================================================
-- CA-7. Erasing a workspace takes its apps, connections and limit rows, and
--       leaves what belongs to everyone.
-- ===========================================================================
do $$
declare
  v_c2 constant uuid := 'c0aa0000-0000-4000-8000-0000000000c2';
  v_owner2 constant uuid := 'c0aa0000-0000-4000-8000-000000000004';
  v_app uuid;
  v_connection uuid;
  v jsonb;
  v_steps int := 0;
  v_table text;
  v_left int;
begin
  select id into v_app from public.company_apps where company_id = v_c2;
  insert into public.app_connections (company_id, company_app_id, connected_by, scopes)
  values (v_c2, v_app, v_owner2, array['contacts:read']) returning id into v_connection;
  insert into public.app_connection_numbers (connection_id, company_id, phone_number_id)
  values (v_connection, v_c2, 'c0aa0000-0000-4000-8000-0000000000b3');
  insert into public.app_limit_rows (limit_id, applies_to, company_id, value, reason)
  values ('company_app_texts', 'company', v_c2, 100, 'sample');
  insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, set_by_owner, set_by)
  values ('app_texts', 'connection', v_c2, v_connection, 20, true, v_owner2);
  insert into public.app_limit_rows (limit_id, applies_to, company_id, connection_id, value, set_by_owner, set_by)
  values ('app_texts', 'connection', v_c2, v_connection, 10, true, v_owner2);
  update public.app_connections set disconnected_at = now(), disconnected_by = v_owner2 where id = v_connection;
  update public.company_apps set removed_at = now(), removed_by = v_owner2 where id = v_app;

  perform public.close_workspace(v_c2);
  update public.companies set purge_after = now() - interval '1 minute' where id = v_c2;
  loop
    v := public.purge_workspace_step(v_c2, 500);
    v_steps := v_steps + 1;
    exit when (v ->> 'done')::boolean;
    if v_steps > 400 then
      raise exception 'CA-7 FAILED: the erasure did not finish: %', v;
    end if;
  end loop;

  foreach v_table in array array['company_apps', 'app_connections', 'app_connection_numbers', 'app_limit_rows'] loop
    execute format('select count(*) from public.%I where company_id = $1', v_table) into v_left using v_c2;
    if v_left is distinct from 0 then
      raise exception 'CA-7 FAILED: % row(s) of the erased workspace left in %', v_left, v_table;
    end if;
  end loop;
  if (select count(*) from public.app_limit_rows where company_id is null) is distinct from 3 then
    raise exception 'CA-7 FAILED: the erasure took rows that belong to everyone';
  end if;
  if not exists (select 1 from public.app_connections where company_id = 'c0aa0000-0000-4000-8000-0000000000c1') then
    raise exception 'CA-7 FAILED: the erasure took another workspace''s connections';
  end if;
  raise notice 'CA-7 PASSED: an erased workspace leaves no app, connection or limit row, and nobody else loses one';
end $$;

rollback;
