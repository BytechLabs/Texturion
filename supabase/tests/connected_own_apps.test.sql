-- A workspace's own app (D275): made, changed and given a new token by one step
-- each, and by nothing else.
--
-- Run with:
--   docker exec -i supabase_db_Loonext psql -U postgres -d postgres \
--     -v ON_ERROR_STOP=1 -f - < supabase/tests/connected_own_apps.test.sql
\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email) values
  ('c0ac0000-0000-4000-8000-000000000001', 'own-owner@example.com'),
  ('c0ac0000-0000-4000-8000-000000000002', 'own-crew@example.com'),
  ('c0ac0000-0000-4000-8000-000000000003', 'own-gone@example.com'),
  ('c0ac0000-0000-4000-8000-000000000004', 'own-other-owner@example.com'),
  ('c0ac0000-0000-4000-8000-000000000005', 'own-admin@example.com');
insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at) values
  ('c0ac0000-0000-4000-8000-0000000000c1', 'Sample Heating',
   'c0ac0000-0000-4000-8000-000000000001', 'US', '415', now()),
  ('c0ac0000-0000-4000-8000-0000000000c2', 'Sample Plumbing',
   'c0ac0000-0000-4000-8000-000000000004', 'US', '415', now());
insert into public.company_members (company_id, user_id, role, deactivated_at) values
  ('c0ac0000-0000-4000-8000-0000000000c1', 'c0ac0000-0000-4000-8000-000000000001', 'owner', null),
  ('c0ac0000-0000-4000-8000-0000000000c1', 'c0ac0000-0000-4000-8000-000000000002', 'member', null),
  ('c0ac0000-0000-4000-8000-0000000000c1', 'c0ac0000-0000-4000-8000-000000000003', 'admin', now()),
  ('c0ac0000-0000-4000-8000-0000000000c2', 'c0ac0000-0000-4000-8000-000000000004', 'owner', null),
  ('c0ac0000-0000-4000-8000-0000000000c1', 'c0ac0000-0000-4000-8000-000000000005', 'admin', null);
insert into public.phone_numbers (id, company_id, provisioning_key, country, number_e164, status) values
  ('c0ac0000-0000-4000-8000-0000000000b1', 'c0ac0000-0000-4000-8000-0000000000c1', 'pk-c0ac-1', 'US', '+14155550331', 'active'),
  ('c0ac0000-0000-4000-8000-0000000000b2', 'c0ac0000-0000-4000-8000-0000000000c1', 'pk-c0ac-2', 'US', '+14155550332', 'active'),
  ('c0ac0000-0000-4000-8000-0000000000b3', 'c0ac0000-0000-4000-8000-0000000000c2', 'pk-c0ac-3', 'US', '+14155550333', 'active');
-- These workspaces let crew connect apps of their own, and hold the highest
-- numbers of how many one person connects, so the tests below can reach them.
update public.companies set crew_apps_enabled = true
 where id in ('c0ac0000-0000-4000-8000-0000000000c1', 'c0ac0000-0000-4000-8000-0000000000c2');
insert into public.app_limit_rows (limit_id, applies_to, company_id, value, reason)
select l, 'company', w.id, public.app_limit_highest(l), 'sample: a workspace that counts to the highest number'
  from unnest(array['new_connections', 'ai_connections_at_once']) l, public.companies w
 where w.id in ('c0ac0000-0000-4000-8000-0000000000c1', 'c0ac0000-0000-4000-8000-0000000000c2');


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

-- The server cannot read the tokens, so the test looks as their owner.
create function pg_temp.owner_counts(p_sql text) returns bigint
language plpgsql security definer as $$
declare
  v bigint;
begin
  execute p_sql into v;
  return v;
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

create function pg_temp.owner_does(p_sql text) returns void
language plpgsql security definer as $$
begin
  execute p_sql;
end $$;

-- A sample hash, made from a word.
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

create function pg_temp.holds(p_word text) returns boolean
language sql as $$
  select exists (select 1 from public.app_token_holder(pg_temp.hash_of(p_word), 'public_api'))
$$;

-- The steps that make an app, give it more, replace its token and rename it are run by the
-- presses of 20270102193000 and no longer by the server. This suite tries those four steps
-- themselves, so for this transaction only the server is given them back. That the server does
-- not hold them, and what the presses ask, is tried in connected_app_changes (CC-11).
grant execute on function
  public.company_app_create(uuid, uuid, text, text[], boolean, uuid[], timestamptz, text, text),
  public.company_app_change(uuid, uuid, uuid, text[], boolean, uuid[], timestamptz),
  public.company_app_token_replace(uuid, uuid, uuid, text, text),
  public.company_app_rename(uuid, uuid, uuid, text)
  to service_role;

set local role service_role;

-- ===========================================================================
-- CO-1. The server writes no app itself. It removes one.
-- ===========================================================================
do $$
declare
  v_function text;
begin
  perform pg_temp.must_refuse('CO-1 the server writes an app itself',
    $q$insert into public.company_apps (company_id, name, created_by)
       values ('c0ac0000-0000-4000-8000-0000000000c1', 'Dispatch', 'c0ac0000-0000-4000-8000-000000000001')$q$);
  perform pg_temp.must('CO-1 the server holds only a removal',
    not has_table_privilege('service_role', 'public.company_apps', 'insert')
    and not has_table_privilege('service_role', 'public.company_apps', 'update')
    and not has_table_privilege('service_role', 'public.company_apps', 'delete')
    and not has_column_privilege('service_role', 'public.company_apps', 'company_id', 'update')
    and not has_column_privilege('service_role', 'public.company_apps', 'created_by', 'update')
    and not has_column_privilege('service_role', 'public.company_apps', 'created_at', 'update')
    and not has_column_privilege('service_role', 'public.company_apps', 'id', 'update')
    and not has_column_privilege('service_role', 'public.company_apps', 'name', 'update')
    and has_column_privilege('service_role', 'public.company_apps', 'removed_at', 'update')
    and has_column_privilege('service_role', 'public.company_apps', 'removed_by', 'update')
    and has_table_privilege('service_role', 'public.company_apps', 'select'));
  perform pg_temp.must('CO-1 the server takes a number away from a connection, and adds none',
    not has_table_privilege('service_role', 'public.app_connection_numbers', 'insert')
    and not has_table_privilege('service_role', 'public.app_connection_numbers', 'update')
    and has_table_privilege('service_role', 'public.app_connection_numbers', 'delete'));
  foreach v_function in array array[
    'public.company_app_create(uuid, uuid, text, text[], boolean, uuid[], timestamptz, text, text)',
    'public.company_app_change(uuid, uuid, uuid, text[], boolean, uuid[], timestamptz)',
    'public.company_app_token_replace(uuid, uuid, uuid, text, text)',
    'public.company_app_rename(uuid, uuid, uuid, text)'
  ] loop
    perform pg_temp.must('CO-1 nobody signed in as a customer can call ' || v_function,
      not has_function_privilege('authenticated', v_function, 'execute')
      and not has_function_privilege('anon', v_function, 'execute')
      and has_function_privilege('service_role', v_function, 'execute'));
  end loop;
  raise notice 'CO-1 PASSED: an app is made by the one step, and the server only removes';
end $$;

-- ===========================================================================
-- CO-2. Create makes the app, its connection and its token together.
-- ===========================================================================
do $$
declare
  v_owner constant uuid := 'c0ac0000-0000-4000-8000-000000000001';
  v_c1    constant uuid := 'c0ac0000-0000-4000-8000-0000000000c1';
  v_c2    constant uuid := 'c0ac0000-0000-4000-8000-0000000000c2';
  v_made record;
  v_row public.app_connections;
  v_holder record;
  v_try text[];
  v_name text;
begin
  -- Who may press Create.
  foreach v_try slice 1 in array array[
    ['a crew member',                  'c0ac0000-0000-4000-8000-000000000002'],
    ['somebody who left',              'c0ac0000-0000-4000-8000-000000000003'],
    ['another workspace''s owner',     'c0ac0000-0000-4000-8000-000000000004']
  ] loop
    perform pg_temp.must_refuse('CO-2 ' || v_try[1] || ' makes an app', format(
      $q$select public.company_app_create(%L, %L, 'Dispatch', array['contacts:read'], true, null, null, %L, 'lnx_app_1_Sample')$q$,
      v_c1, v_try[2], pg_temp.hash_of('two')));
  end loop;
  -- What a press must hold.
  perform pg_temp.must_refuse('CO-2 an app with nothing it may do', format(
    $q$select public.company_app_create(%L, %L, 'Dispatch', '{}'::text[], true, null, null, %L, 'lnx_app_1_Sample')$q$,
    v_c1, v_owner, pg_temp.hash_of('two')));
  perform pg_temp.must_refuse('CO-2 an app that manages webhooks', format(
    $q$select public.company_app_create(%L, %L, 'Dispatch', array['contacts:read', 'webhooks:manage'], true, null, null, %L, 'lnx_app_1_Sample')$q$,
    v_c1, v_owner, pg_temp.hash_of('two')));
  perform pg_temp.must_refuse('CO-2 an app that writes drafts for a person to confirm', format(
    $q$select public.company_app_create(%L, %L, 'Dispatch', array['contacts:read', 'drafts:write'], true, null, null, %L, 'lnx_app_1_Sample')$q$,
    v_c1, v_owner, pg_temp.hash_of('two')));
  -- 201 times a number that is the workspace's own, so only the length is wrong.
  perform pg_temp.must_refuse('CO-2 a longer list of numbers than is taken', format(
    $q$select public.company_app_create(%L, %L, 'Dispatch', array['contacts:read'], false,
         (select array_agg('c0ac0000-0000-4000-8000-0000000000b1'::uuid) from generate_series(1, 201)), null, %L, 'lnx_app_1_Sample')$q$,
    v_c1, v_owner, pg_temp.hash_of('two')));
  -- A name holds nothing that only hides: a zero-width space, a direction
  -- override, a soft hyphen, a byte order mark, a braille blank, a tag, a filler,
  -- a character with no meaning or a private one; a joiner or non-joiner beside
  -- letters that are not written with one, at an end or twice; a picture mark on
  -- a letter, twice, or on a digit with no keycap; an accent with no letter, or
  -- a pile of them.
  foreach v_name in array array[
    E'Dis\u200Bpatch', E'\u202EDispatch', E'Dis\u00ADpatch', E'Dispatch\uFEFF', E'Dis\u2800patch',
    E'Dispatch\U000E0061', E'Dispatch\U000E0100', E'Dis\u3164patch', E'Dis\uFFFCpatch', E'Dis\u070Fpatch',
    E'Dis\uE000patch', E'Dis\uFDD0patch', E'Dis\uFE01patch',
    E'Dis\u200Dpatch', E'Dis\u200Cpatch', E'\u0414\u0438\u200C\u0441\u043F', E'\u00E9\u200D\u00E9',
    E'\u0915\u200D', E'\u200C\u0645', E'\u0915\u200D\u200D\u0937', E'\u0645\u200C\u200C\u0645',
    E'\U0001F468\u200Dx', E'\U0001F468\u200D\uFE0F',
    E'Dispatch\uFE0F', E'\u00E9\uFE0F', E'\u2764\uFE0F\uFE0F', E'1\uFE0F Dispatch', E'a\uFE0F\u20E3',
    E'\u0301Dispatch', E'Dispatch\u0301\u0302\u0303\u0304\u0306\u0307'] loop
    perform pg_temp.must_refuse('CO-2 a name with something in it that cannot be seen', format(
      $q$select public.company_app_create(%L, %L, %L, array['contacts:read'], true, null, null, %L, 'lnx_app_1_Sample')$q$,
      v_c1, v_owner, v_name, pg_temp.hash_of('two')));
  end loop;
  perform pg_temp.must_refuse('CO-2 a token that is not hashed', format(
    $q$select public.company_app_create(%L, %L, 'Dispatch', array['contacts:read'], true, null, null, 'lnx_app_sample', 'lnx_app_1_Sample')$q$,
    v_c1, v_owner));
  perform pg_temp.must_refuse('CO-2 a token with nothing to tell it by', format(
    $q$select public.company_app_create(%L, %L, 'Dispatch', array['contacts:read'], true, null, null, %L, null)$q$,
    v_c1, v_owner, pg_temp.hash_of('two')));
  perform pg_temp.must_refuse('CO-2 a token shown as something else', format(
    $q$select public.company_app_create(%L, %L, 'Dispatch', array['contacts:read'], true, null, null, %L, 'loonext_at_1_Sample')$q$,
    v_c1, v_owner, pg_temp.hash_of('two')));
  perform pg_temp.must_refuse('CO-2 another workspace''s number', format(
    $q$select public.company_app_create(%L, %L, 'Dispatch', array['contacts:read'], false, array['c0ac0000-0000-4000-8000-0000000000b3']::uuid[], null, %L, 'lnx_app_1_Sample')$q$,
    v_c1, v_owner, pg_temp.hash_of('two')));
  perform pg_temp.must_refuse('CO-2 every number and a list of some', format(
    $q$select public.company_app_create(%L, %L, 'Dispatch', array['contacts:read'], true, array['c0ac0000-0000-4000-8000-0000000000b1']::uuid[], null, %L, 'lnx_app_1_Sample')$q$,
    v_c1, v_owner, pg_temp.hash_of('two')));
  perform pg_temp.must_refuse('CO-2 neither every number nor a list', format(
    $q$select public.company_app_create(%L, %L, 'Dispatch', array['contacts:read'], null, null, null, %L, 'lnx_app_1_Sample')$q$,
    v_c1, v_owner, pg_temp.hash_of('two')));
  perform pg_temp.must_refuse('CO-2 an end that has passed', format(
    $q$select public.company_app_create(%L, %L, 'Dispatch', array['contacts:read'], true, null, now() - interval '1 minute', %L, 'lnx_app_1_Sample')$q$,
    v_c1, v_owner, pg_temp.hash_of('two')));
  perform pg_temp.must_refuse('CO-2 a name with a line break', format(
    $q$select public.company_app_create(%L, %L, E'Dis\npatch', array['contacts:read'], true, null, null, %L, 'lnx_app_1_Sample')$q$,
    v_c1, v_owner, pg_temp.hash_of('two')));
  perform pg_temp.owner_does(format('update public.companies set deleted_at = now() where id = %L', v_c1));
  perform pg_temp.must_refuse('CO-2 an app for a closed workspace', format(
    $q$select public.company_app_create(%L, %L, 'Dispatch', array['contacts:read'], true, null, null, %L, 'lnx_app_1_Sample')$q$,
    v_c1, v_owner, pg_temp.hash_of('two')));
  perform pg_temp.owner_does(format('update public.companies set deleted_at = null where id = %L', v_c1));
  perform pg_temp.must('CO-2 a refused press leaves nothing behind',
    (select count(*) from public.company_apps where company_id = v_c1) = 0
    and (select count(*) from public.app_connections where company_id = v_c1) = 0
    and pg_temp.owner_counts('select count(*) from public.app_tokens') = 0);

  -- Typed with a wide space before it and a no-break space after: kept without.
  select * into v_made from public.company_app_create(
    v_c1, v_owner, E'\u3000Dispatch\u00A0', array['contacts:read', 'messages:send'], false,
    array['c0ac0000-0000-4000-8000-0000000000b1', 'c0ac0000-0000-4000-8000-0000000000b1']::uuid[],
    null, pg_temp.hash_of('two'), 'lnx_app_1_Sample');
  select * into v_row from public.app_connections where id = v_made.connection_id;
  perform pg_temp.must('CO-2 the app, its connection and its number are there together',
    (select name = 'Dispatch' and created_by = v_owner and removed_at is null
       from public.company_apps where id = v_made.company_app_id)
    and v_row.company_id = v_c1 and v_row.company_app_id = v_made.company_app_id and v_row.person_id is null
    and v_row.registered_app is null and v_row.connected_by = v_owner and v_row.granted_by = v_owner
    and v_row.scopes = array['contacts:read', 'messages:send'] and not v_row.all_numbers and v_row.expires_at is null
    and (select count(*) from public.app_connection_numbers where connection_id = v_row.id) = 1);
  select * into v_holder from public.app_token_holder(pg_temp.hash_of('two'), 'public_api');
  perform pg_temp.must('CO-2 its token answers with the app and its workspace',
    v_holder.connection_id = v_row.id and v_holder.company_id = v_c1 and v_holder.company_app_id = v_made.company_app_id
    and v_holder.person_id is null and v_holder.scopes = array['contacts:read', 'messages:send']);
  perform pg_temp.must('CO-2 and in the same answer with its kind and the one number it is held to',
    v_holder.kind = 'app' and not v_holder.all_numbers
    and v_holder.number_ids = (select array_agg(phone_number_id) from public.app_connection_numbers
                                where connection_id = v_row.id)
    and cardinality(v_holder.number_ids) = 1);
  perform pg_temp.must('CO-2 its token opens no other door',
    not exists (select 1 from public.app_token_holder(pg_temp.hash_of('two'), 'mcp')));
  perform pg_temp.must('CO-2 the token is kept as a bot''s own, with no end of its own',
    pg_temp.owner_counts(format(
      $q$select count(*) from public.app_tokens where token_hash = %L and kind = 'app' and audience = 'public_api'
           and shown = 'lnx_app_1_Sample' and expires_at is null and ended_at is null$q$, pg_temp.hash_of('two'))) = 1);
  perform pg_temp.must('CO-2 the workspace''s history says who made which app',
    (select count(*) from public.audit_log
      where company_id = v_c1 and action = 'company_app.created' and actor_user_id = v_owner
        and target_id = v_made.company_app_id::text and after ->> 'name' = 'Dispatch') = 1);

  perform pg_temp.must_refuse('CO-2 a second app with the same name', format(
    $q$select public.company_app_create(%L, %L, 'dispatch', array['contacts:read'], true, null, null, %L, 'lnx_app_1_Sample')$q$,
    v_c1, v_owner, pg_temp.hash_of('two-b')));
  -- A name that looks the same is the same name: another kind of space, spaces
  -- around it, capitals, a wide or bold letter, a ligature for two letters.
  foreach v_name in array array[E'Dispatch\u00A0', E'\u3000dispatch', '  DISPATCH  ', E'\u202FDispatch\u2009', E'\tDispatch',
                                E'\uFF24ispatch', E'\U0001D403ispatch'] loop
    perform pg_temp.must_refuse('CO-2 the same name in another spelling', format(
      $q$select public.company_app_create(%L, %L, %L, array['contacts:read'], true, null, null, %L, 'lnx_app_1_Sample')$q$,
      v_c1, v_owner, v_name, pg_temp.hash_of('two-b')));
  end loop;
  perform pg_temp.must_refuse('CO-2 a second app with the same token', format(
    $q$select public.company_app_create(%L, %L, 'Reminders', array['contacts:read'], true, null, null, %L, 'lnx_app_1_Sample')$q$,
    v_c1, v_owner, pg_temp.hash_of('two')));
  perform pg_temp.must_refuse('CO-2 the same token for an app in another workspace', format(
    $q$select public.company_app_create(%L, 'c0ac0000-0000-4000-8000-000000000004', 'Reminders', array['contacts:read'], true, null, null, %L, 'lnx_app_1_Sample')$q$,
    v_c2, pg_temp.hash_of('two')));
  -- One token at work for one app, held by the table too.
  perform pg_temp.must('CO-2 a second token at work for one app is refused by the table', pg_temp.owner_is_refused(format(
    $q$insert into public.app_tokens (connection_id, company_id, kind, audience, token_hash, shown, issued_at)
       values (%L, %L, 'app', 'public_api', %L, 'lnx_app_1_Sample', clock_timestamp())$q$,
    v_made.connection_id, v_c1, pg_temp.hash_of('two-second'))));

  -- Its connection ends when the app is removed, and in no other way.
  perform pg_temp.must_refuse('CO-2 the server disconnects an own app''s connection by itself', format(
    $q$update public.app_connections set disconnected_at = now(), disconnected_by = %L where id = %L$q$, v_owner, v_made.connection_id));
  perform pg_temp.must('CO-2 nor does anything else outside a removal', pg_temp.owner_is_refused(format(
    $q$update public.app_connections set disconnected_at = now() where id = %L$q$, v_made.connection_id)));
  -- Nor from inside a rule of the server's own making on some other table.
  perform pg_temp.must_refuse('CO-2 the server disconnects it from a trigger of its own', format(
    $q$create temp table co_lever (connection uuid);
       create function pg_temp.co_lever_pulls() returns trigger language plpgsql as $f$
       begin
         update public.app_connections set disconnected_at = now(), disconnected_by = %L where id = new.connection;
         return new;
       end $f$;
       create trigger co_lever before insert on co_lever for each row execute function pg_temp.co_lever_pulls();
       insert into co_lever values (%L)$q$, v_owner, v_made.connection_id));
  -- It can still be paused, by a step of the database.
  perform pg_temp.owner_does(format(
    $q$update public.app_connections set paused_at = now(), paused_by = %L where id = %L$q$, v_owner, v_made.connection_id));
  perform pg_temp.owner_does(format(
    $q$update public.app_connections set paused_at = null, paused_by = null, turned_on_by = %L where id = %L$q$,
    v_owner, v_made.connection_id));

  -- A bot we register may manage webhooks: the rule is for a workspace's own app only.
  perform pg_temp.press(
    public.app_allow_open('sample_bot', 'https://sample-bot.example/client.json', 'https://sample-bot.example/callback',
      array['contacts:read', 'webhooks:manage'], repeat('a', 43), 'public_api', 'sample-state', false, v_owner, v_c1,
      pg_temp.hash_of('ticket ' || gen_random_uuid()::text), clock_timestamp()),
    v_owner, v_c1, true, null, pg_temp.hash_of('two bot code'));
  raise notice 'CO-2 PASSED: Create makes an app, its connection and its token together, or nothing';
end $$;

-- ===========================================================================
-- CO-3. More comes only through the change step, by somebody who runs the
--       workspace.
-- ===========================================================================
do $$
declare
  v_owner constant uuid := 'c0ac0000-0000-4000-8000-000000000001';
  v_crew  constant uuid := 'c0ac0000-0000-4000-8000-000000000002';
  v_other constant uuid := 'c0ac0000-0000-4000-8000-000000000004';
  v_c1    constant uuid := 'c0ac0000-0000-4000-8000-0000000000c1';
  v_c2    constant uuid := 'c0ac0000-0000-4000-8000-0000000000c2';
  v_app uuid;
  v_connection uuid;
  v_far record;
  v_row public.app_connections;
  v_admin constant uuid := 'c0ac0000-0000-4000-8000-000000000005';
begin
  select a.id, c.id into v_app, v_connection
    from public.company_apps a join public.app_connections c on c.company_app_id = a.id
   where a.company_id = v_c1 and a.name = 'Dispatch';
  select * into v_far from public.company_app_create(
    v_c2, v_other, 'Dispatch', array['contacts:read'], true, null, null, pg_temp.hash_of('three-far'), 'lnx_app_1_Sample');

  perform pg_temp.must_refuse('CO-3 the server gives it a permission itself', format(
    $q$update public.app_connections set scopes = scopes || array['tasks:write'] where id = %L$q$, v_connection));
  perform pg_temp.must_refuse('CO-3 the server gives it every number itself', format(
    $q$update public.app_connections set all_numbers = true where id = %L$q$, v_connection));
  perform pg_temp.must_refuse('CO-3 the server gives it a number itself', format(
    $q$insert into public.app_connection_numbers (connection_id, company_id, phone_number_id)
       values (%L, %L, 'c0ac0000-0000-4000-8000-0000000000b2')$q$, v_connection, v_c1));
  perform pg_temp.must_refuse('CO-3 a crew member changes it', format(
    $q$select public.company_app_change(%L, %L, %L, array['contacts:read', 'tasks:write'], true, null, null)$q$, v_c1, v_app, v_crew));
  perform pg_temp.must_refuse('CO-3 another workspace''s owner changes it', format(
    $q$select public.company_app_change(%L, %L, %L, array['contacts:read', 'tasks:write'], true, null, null)$q$, v_c1, v_app, v_other));
  perform pg_temp.must_refuse('CO-3 another workspace''s owner changes it as their own', format(
    $q$select public.company_app_change(%L, %L, %L, array['contacts:read', 'tasks:write'], true, null, null)$q$, v_c2, v_app, v_other));
  perform pg_temp.must_refuse('CO-3 it is given drafts to write', format(
    $q$select public.company_app_change(%L, %L, %L, array['contacts:read', 'drafts:write'], true, null, null)$q$, v_c1, v_app, v_owner));
  perform pg_temp.owner_does(format('update public.companies set deleted_at = now() where id = %L', v_c1));
  perform pg_temp.must_refuse('CO-3 it is changed in a closed workspace', format(
    $q$select public.company_app_change(%L, %L, %L, array['contacts:read', 'tasks:write'], true, null, null)$q$, v_c1, v_app, v_owner));
  perform pg_temp.must_refuse('CO-3 it is given a token in a closed workspace', format(
    $q$select public.company_app_token_replace(%L, %L, %L, %L, 'lnx_app_1_Sample')$q$, v_c1, v_app, v_owner, pg_temp.hash_of('three-closed')));
  perform pg_temp.must_refuse('CO-3 it is renamed in a closed workspace', format(
    $q$select public.company_app_rename(%L, %L, %L, 'Morning dispatch')$q$, v_c1, v_app, v_owner));
  perform pg_temp.owner_does(format('update public.companies set deleted_at = null where id = %L', v_c1));
  perform pg_temp.must_refuse('CO-3 it is given webhooks to manage', format(
    $q$select public.company_app_change(%L, %L, %L, array['contacts:read', 'webhooks:manage'], true, null, null)$q$, v_c1, v_app, v_owner));
  perform pg_temp.must_refuse('CO-3 it is given another workspace''s number', format(
    $q$select public.company_app_change(%L, %L, %L, array['contacts:read'], false, array['c0ac0000-0000-4000-8000-0000000000b3']::uuid[], null)$q$,
    v_c1, v_app, v_owner));
  perform pg_temp.must_refuse('CO-3 it is given an end that has passed', format(
    $q$select public.company_app_change(%L, %L, %L, array['contacts:read'], true, null, now() - interval '1 minute')$q$, v_c1, v_app, v_owner));
  perform pg_temp.must('CO-3 a refused change leaves it as it was',
    (select scopes = array['contacts:read', 'messages:send'] and not all_numbers from public.app_connections where id = v_connection)
    and (select count(*) from public.app_connection_numbers where connection_id = v_connection) = 1);

  -- By another person who runs the workspace than the one who made it.
  perform public.company_app_change(v_c1, v_app, v_admin, array['contacts:read', 'tasks:write'], false,
    array['c0ac0000-0000-4000-8000-0000000000b1', 'c0ac0000-0000-4000-8000-0000000000b2']::uuid[], now() + interval '30 days');
  select * into v_row from public.app_connections where id = v_connection;
  perform pg_temp.must('CO-3 the change is the whole list from now on, stamped with who made it',
    v_row.scopes = array['contacts:read', 'tasks:write'] and not v_row.all_numbers
    and v_row.expires_at = now() + interval '30 days' and v_row.granted_by = v_admin and v_row.connected_by = v_owner
    and (select count(*) from public.app_connection_numbers where connection_id = v_connection) = 2);
  perform public.company_app_change(v_c1, v_app, v_admin, array['contacts:read', 'tasks:write'], true, null, now() + interval '30 days');
  perform pg_temp.must('CO-3 every number is given the same way, and the list goes',
    (select all_numbers from public.app_connections where id = v_connection)
    and (select count(*) from public.app_connection_numbers where connection_id = v_connection) = 0);
  perform pg_temp.must('CO-3 its token goes on, with what it may do now',
    (select scopes from public.app_token_holder(pg_temp.hash_of('two'), 'public_api')) = array['contacts:read', 'tasks:write']);
  perform pg_temp.must('CO-3 and with every number it answers no list',
    (select all_numbers and number_ids is null from public.app_token_holder(pg_temp.hash_of('two'), 'public_api')));
  perform pg_temp.must('CO-3 the workspace''s history has what it could do before and after',
    (select count(*) from public.audit_log
      where company_id = v_c1 and action = 'company_app.changed' and actor_user_id = v_admin and target_id = v_app::text
        and before -> 'scopes' = '["contacts:read", "messages:send"]'::jsonb
        and after -> 'scopes' = '["contacts:read", "tasks:write"]'::jsonb and after ->> 'name' = 'Dispatch') = 1);
  perform pg_temp.must('CO-3 the other workspace''s app is as it was',
    (select scopes = array['contacts:read'] and all_numbers from public.app_connections where id = v_far.connection_id));
  -- Less is still the server's to do.
  update public.app_connections set scopes = array['contacts:read'] where id = v_connection;
  raise notice 'CO-3 PASSED: a workspace''s own app gets more only through the change step';
end $$;

-- ===========================================================================
-- CO-4. A new token ends the one before it, in the same step.
-- ===========================================================================
do $$
declare
  v_owner constant uuid := 'c0ac0000-0000-4000-8000-000000000001';
  v_crew  constant uuid := 'c0ac0000-0000-4000-8000-000000000002';
  v_other constant uuid := 'c0ac0000-0000-4000-8000-000000000004';
  v_c1    constant uuid := 'c0ac0000-0000-4000-8000-0000000000c1';
  v_c2    constant uuid := 'c0ac0000-0000-4000-8000-0000000000c2';
  v_app uuid;
  v_other_app uuid;
  v_connection uuid;
  v_try text[];
begin
  select a.id, c.id into v_app, v_connection
    from public.company_apps a join public.app_connections c on c.company_app_id = a.id
   where a.company_id = v_c1 and a.name = 'Dispatch';

  perform pg_temp.must_refuse('CO-4 a crew member replaces the token', format(
    $q$select public.company_app_token_replace(%L, %L, %L, %L, 'lnx_app_1_Sample')$q$, v_c1, v_app, v_crew, pg_temp.hash_of('four')));
  perform pg_temp.must_refuse('CO-4 another workspace''s owner replaces the token', format(
    $q$select public.company_app_token_replace(%L, %L, %L, %L, 'lnx_app_1_Sample')$q$, v_c2, v_app, v_other, pg_temp.hash_of('four')));
  perform pg_temp.must_refuse('CO-4 a token that is not hashed', format(
    $q$select public.company_app_token_replace(%L, %L, %L, 'lnx_app_sample', 'lnx_app_1_Sample')$q$, v_c1, v_app, v_owner));
  perform pg_temp.must_refuse('CO-4 the token it already carries', format(
    $q$select public.company_app_token_replace(%L, %L, %L, %L, 'lnx_app_1_Sample')$q$, v_c1, v_app, v_owner, pg_temp.hash_of('two')));
  perform pg_temp.must_refuse('CO-4 another app''s token', format(
    $q$select public.company_app_token_replace(%L, %L, %L, %L, 'lnx_app_1_Sample')$q$, v_c1, v_app, v_owner, pg_temp.hash_of('three-far')));
  perform pg_temp.must('CO-4 a refused press leaves the token at work', pg_temp.holds('two') and pg_temp.holds('three-far'));

  perform public.company_app_token_replace(v_c1, v_app, v_owner, pg_temp.hash_of('four'), 'lnx_app_1_Sampl2');
  perform pg_temp.must('CO-4 the new token works and the old one has stopped',
    pg_temp.holds('four') and not pg_temp.holds('two'));
  perform pg_temp.must('CO-4 one token at work for one app',
    pg_temp.owner_counts(format(
      'select count(*) from public.app_tokens where connection_id = %L and ended_at is null', v_connection)) = 1);
  perform pg_temp.must('CO-4 another workspace''s token is untouched', pg_temp.holds('three-far'));
  perform pg_temp.must('CO-4 the workspace''s history says who replaced it',
    (select count(*) from public.audit_log
      where company_id = v_c1 and action = 'company_app.token_replaced' and actor_user_id = v_owner
        and target_id = v_app::text and after ->> 'name' = 'Dispatch') = 1);

  -- Its end is the connection's: past it, the token stops.
  perform public.company_app_change(v_c1, v_app, v_owner, array['contacts:read'], true, null, now() + interval '1 day');
  reset role;
  alter table public.app_connections disable trigger app_connections_rules;
  update public.app_connections set expires_at = clock_timestamp() - interval '1 second' where id = v_connection;
  alter table public.app_connections enable trigger app_connections_rules;
  set local role service_role;
  perform pg_temp.must('CO-4 past its end the token stops', not pg_temp.holds('four'));
  perform public.company_app_change(v_c1, v_app, v_owner, array['contacts:read'], true, null, null);
  perform pg_temp.must('CO-4 given time again by somebody who runs the workspace, it works', pg_temp.holds('four'));

  -- Another name, by somebody who runs the workspace, with a line in its history.
  perform pg_temp.must_refuse('CO-4 the server renames an app itself', format(
    $q$update public.company_apps set name = 'Morning dispatch' where id = %L$q$, v_app));
  perform pg_temp.must_refuse('CO-4 a crew member renames it', format(
    $q$select public.company_app_rename(%L, %L, %L, 'Morning dispatch')$q$, v_c1, v_app, v_crew));
  perform pg_temp.must_refuse('CO-4 another workspace''s owner renames it', format(
    $q$select public.company_app_rename(%L, %L, %L, 'Morning dispatch')$q$, v_c2, v_app, v_other));
  perform pg_temp.must_refuse('CO-4 a name with something in it that cannot be seen', format(
    $q$select public.company_app_rename(%L, %L, %L, %L)$q$, v_c1, v_app, v_owner, E'Morning\u200Bdispatch'));
  perform public.company_app_create(v_c1, v_owner, 'Reminders', array['contacts:read'], true, null, null,
    pg_temp.hash_of('four-reminders'), 'lnx_app_1_Sample');
  perform pg_temp.must_refuse('CO-4 the name of another of the workspace''s apps', format(
    $q$select public.company_app_rename(%L, %L, %L, 'reminders')$q$, v_c1, v_app, v_owner));
  -- Typed with a narrow no-break space and two spaces after it: kept with one plain space.
  perform public.company_app_rename(v_c1, v_app, v_owner, E' Morning\u202F  dispatch\u00A0');
  perform pg_temp.must('CO-4 it has its new name, and the history has both',
    (select name from public.company_apps where id = v_app) = 'Morning dispatch'
    and (select count(*) from public.audit_log
          where company_id = v_c1 and action = 'company_app.renamed' and actor_user_id = v_owner and target_id = v_app::text
            and before ->> 'name' = 'Dispatch' and after ->> 'name' = 'Morning dispatch') = 1);
  perform public.company_app_rename(v_c1, v_app, v_owner, 'Morning dispatch');
  perform public.company_app_rename(v_c1, v_app, v_owner, E'Morning\u3000dispatch ');
  perform pg_temp.must('CO-4 the same name again, however its spaces were typed, is no change',
    (select count(*) from public.audit_log where company_id = v_c1 and action = 'company_app.renamed') = 1);

  -- Names in every alphabet are taken as they are written: an accent typed
  -- apart from its letter, a heart and a keycap with their picture marks, a
  -- joined emoji, Persian and Hindi with their joiners, Hebrew, Japanese with
  -- its wide space.
  select a.id into v_other_app from public.company_apps a where a.company_id = v_c1 and a.name = 'Reminders';
  foreach v_try slice 1 in array array[
    [E'Cafe\u0301 Dispatch',                    E'Caf\u00E9 Dispatch'],
    [E'\u2764\uFE0F Dispatch',                 E'\u2764\uFE0F Dispatch'],
    [E'1\uFE0F\u20E3 Dispatch',                E'1\uFE0F\u20E3 Dispatch'],
    [E'\U0001F468\u200D\U0001F4BB Dispatch',  E'\U0001F468\u200D\U0001F4BB Dispatch'],
    [E'\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645', E'\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645'],
    [E'\u0915\u094D\u200D\u0937',            E'\u0915\u094D\u200D\u0937'],
    [E'\u05E9\u05DC\u05D5\u05DD',            E'\u05E9\u05DC\u05D5\u05DD'],
    [E'\u53D7\u4ED8\u3000\u6771\u4EAC',     E'\u53D7\u4ED8 \u6771\u4EAC'],
    [E'\u2764\uFE0F\u200D\U0001F525 Dispatch', E'\u2764\uFE0F\u200D\U0001F525 Dispatch'],
    [E'Morning\treminders',                     E'Morning reminders'],
    [E'R\u00E9partition\u202F!',               E'R\u00E9partition !']] loop
    perform public.company_app_rename(v_c1, v_other_app, v_owner, v_try[1]);
    perform pg_temp.must('CO-4 a name in its own writing is taken and kept in one spelling: ' || v_try[2],
      (select name from public.company_apps where id = v_other_app) = v_try[2]);
  end loop;
  -- Told apart without regard to which short hyphen, or which form of a letter.
  perform public.company_app_rename(v_c1, v_other_app, v_owner, 'Profile-finder l.2');
  perform pg_temp.must_refuse('CO-4 the name of another app in another spelling', format(
    $q$select public.company_app_rename(%L, %L, %L, %L)$q$, v_c1, v_app, v_owner, E'Profile-finder l.2'));
  -- An arrow with and without its picture mark, a joined emoji and its two halves.
  perform public.company_app_rename(v_c1, v_other_app, v_owner, E'Profile-finder l.2 \u2192');
  perform pg_temp.must_refuse('CO-4 a name that differs by a picture mark only', format(
    $q$select public.company_app_rename(%L, %L, %L, %L)$q$, v_c1, v_app, v_owner, E'Profile-finder l.2 \u2192\uFE0F'));
  perform public.company_app_rename(v_c1, v_other_app, v_owner, E'Profile-finder l.2 \U0001F468\U0001F4BB');
  perform pg_temp.must_refuse('CO-4 a name that differs by a joiner only', format(
    $q$select public.company_app_rename(%L, %L, %L, %L)$q$, v_c1, v_app, v_owner, E'Profile-finder l.2 \U0001F468\u200D\U0001F4BB'));
  perform public.company_app_rename(v_c1, v_other_app, v_owner, 'Profile-finder l.2');
  foreach v_try slice 1 in array array[
    [E'Profile\u2010finder l.2'], [E'Profile\u2011finder l.2'], [E'Pro\uFB01le-finder l.2'], [E'Profile-finder l\u20242'],
    [E'PROFILE-FINDER L.2']] loop
    perform pg_temp.must_refuse('CO-4 the name of another app in another spelling', format(
      $q$select public.company_app_rename(%L, %L, %L, %L)$q$, v_c1, v_app, v_owner, v_try[1]));
  end loop;

  -- Removed: by somebody who runs the workspace, with a line in its history.
  perform pg_temp.must_refuse('CO-4 an app removed in a crew member''s name', format(
    $q$update public.company_apps set removed_at = now(), removed_by = %L where id = %L$q$, v_crew, v_app));
  perform pg_temp.must_refuse('CO-4 an app removed in nobody''s name', format(
    $q$update public.company_apps set removed_at = now() where id = %L$q$, v_app));
  perform pg_temp.must('CO-4 a refused removal leaves it at work', pg_temp.holds('four'));
  update public.company_apps set removed_at = now(), removed_by = v_owner where id = v_app;
  perform pg_temp.must('CO-4 the workspace''s history says who removed which app',
    (select count(*) from public.audit_log
      where company_id = v_c1 and action = 'company_app.removed' and actor_user_id = v_owner
        and target_id = v_app::text and before ->> 'name' = 'Morning dispatch') = 1);
  perform pg_temp.must('CO-4 its connection ended with it',
    (select disconnected_at is not null and disconnected_by = v_owner from public.app_connections where id = v_connection));
  -- One app removed opens nothing for another of the workspace's apps.
  perform pg_temp.must_refuse('CO-4 another app''s connection ended by hand once one app is removed', format(
    $q$update public.app_connections set disconnected_at = now(), disconnected_by = %L where company_app_id = %L$q$,
    v_owner, v_other_app));
  -- Nothing left to change, rename or replace, and its token has stopped.
  perform pg_temp.must_refuse('CO-4 a removed app is renamed', format(
    $q$select public.company_app_rename(%L, %L, %L, 'Evening dispatch')$q$, v_c1, v_app, v_owner));
  perform pg_temp.must('CO-4 a removed app''s token', not pg_temp.holds('four'));
  perform pg_temp.must_refuse('CO-4 a removed app is given a token', format(
    $q$select public.company_app_token_replace(%L, %L, %L, %L, 'lnx_app_1_Sample')$q$, v_c1, v_app, v_owner, pg_temp.hash_of('four-b')));
  perform pg_temp.must_refuse('CO-4 a removed app is changed', format(
    $q$select public.company_app_change(%L, %L, %L, array['contacts:read'], true, null, null)$q$, v_c1, v_app, v_owner));
  raise notice 'CO-4 PASSED: a new token ends the one before it, and a removed app gets none';
end $$;

-- ===========================================================================
-- CO-5. Making and removing apps does not go on without end: the same count of
--       new connections in a day as a press on Allow.
-- ===========================================================================
do $$
declare
  v_admin constant uuid := 'c0ac0000-0000-4000-8000-000000000005';
  v_owner constant uuid := 'c0ac0000-0000-4000-8000-000000000001';
  v_other constant uuid := 'c0ac0000-0000-4000-8000-000000000004';
  v_c1    constant uuid := 'c0ac0000-0000-4000-8000-0000000000c1';
  v_c2    constant uuid := 'c0ac0000-0000-4000-8000-0000000000c2';
  v_made record;
  v_n int;
begin
  for v_n in 1 .. public.app_limit_highest('new_connections') loop
    select * into v_made from public.company_app_create(v_c1, v_admin, 'Sample app ' || v_n, array['contacts:read'], true, null, null,
      pg_temp.hash_of('five-' || v_n), 'lnx_app_1_Sample');
    update public.company_apps set removed_at = now(), removed_by = v_admin where id = v_made.company_app_id;
  end loop;
  perform pg_temp.must_refuse('CO-5 one more app made today than a person may connect', format(
    $q$select public.company_app_create(%L, %L, 'One too many', array['contacts:read'], true, null, null, %L, 'lnx_app_1_Sample')$q$,
    v_c1, v_admin, pg_temp.hash_of('five-more')));
  perform pg_temp.must_refuse('CO-5 nor a registered app allowed after them', format(
    $q$select pg_temp.press(
         public.app_allow_open('sample_bot_two', 'https://sample-bot.example/client.json', 'https://sample-bot.example/callback',
           array['contacts:read'], repeat('a', 43), 'public_api', 'sample-state', false, %L, %L,
           pg_temp.hash_of('ticket ' || gen_random_uuid()::text), clock_timestamp()),
         %L, %L, true, null, %L)$q$, v_admin, v_c1, v_admin, v_c1, pg_temp.hash_of('five bot code')));
  -- Somebody else's count is their own.
  perform public.company_app_create(v_c1, v_owner, 'Evening dispatch', array['contacts:read'], true, null, null,
    pg_temp.hash_of('five-owner'), 'lnx_app_1_Sample');

  -- The other way round: somebody who allowed that many apps today makes none.
  for v_n in 1 .. public.app_limit_highest('new_connections')
                  - (select count(*)::int from public.app_connections c where c.connected_by = v_other) loop
    perform pg_temp.press(
      public.app_allow_open('sample_bot_' || v_n, 'https://sample-bot.example/client.json', 'https://sample-bot.example/callback',
        array['contacts:read'], repeat('a', 43), 'public_api', 'sample-state', false, v_other, v_c2,
        pg_temp.hash_of('ticket ' || gen_random_uuid()::text), clock_timestamp()),
      v_other, v_c2, true, null, pg_temp.hash_of('five bot code ' || v_n));
  end loop;
  perform pg_temp.must_refuse('CO-5 an app made by somebody who allowed that many today', format(
    $q$select public.company_app_create(%L, %L, 'Night dispatch', array['contacts:read'], true, null, null, %L, 'lnx_app_1_Sample')$q$,
    v_c2, v_other, pg_temp.hash_of('five-other')));
  -- A day is a day: two hours on they still count, a day on they do not.
  reset role;
  alter table public.app_connections disable trigger user;
  update public.app_connections set connected_at = clock_timestamp() - interval '2 hours', granted_at = clock_timestamp() - interval '2 hours'
   where connected_by = v_other;
  alter table public.app_connections enable trigger user;
  set local role service_role;
  perform pg_temp.must_refuse('CO-5 an app made two hours after that many', format(
    $q$select public.company_app_create(%L, %L, 'Night dispatch', array['contacts:read'], true, null, null, %L, 'lnx_app_1_Sample')$q$,
    v_c2, v_other, pg_temp.hash_of('five-other')));
  reset role;
  alter table public.app_connections disable trigger user;
  update public.app_connections set connected_at = clock_timestamp() - interval '25 hours', granted_at = clock_timestamp() - interval '25 hours'
   where connected_by = v_other;
  alter table public.app_connections enable trigger user;
  set local role service_role;
  perform public.company_app_create(v_c2, v_other, 'Night dispatch', array['contacts:read'], true, null, null,
    pg_temp.hash_of('five-other'), 'lnx_app_1_Sample');
  raise notice 'CO-5 PASSED: apps made in a day are counted with the connections a person allowed';
end $$;

-- ===========================================================================
-- CO-6. A token answers with the numbers of its own connection, which are the
--       workspace's own at that moment, and with nobody else's.
-- ===========================================================================
do $$
declare
  v_owner constant uuid := 'c0ac0000-0000-4000-8000-000000000001';
  v_other constant uuid := 'c0ac0000-0000-4000-8000-000000000004';
  v_c1    constant uuid := 'c0ac0000-0000-4000-8000-0000000000c1';
  v_c2    constant uuid := 'c0ac0000-0000-4000-8000-0000000000c2';
  v_b1    constant uuid := 'c0ac0000-0000-4000-8000-0000000000b1';
  v_b2    constant uuid := 'c0ac0000-0000-4000-8000-0000000000b2';
  v_b3    constant uuid := 'c0ac0000-0000-4000-8000-0000000000b3';
  v_one uuid;
begin
  -- Room under the count of a day, which is not what this is about.
  reset role;
  alter table public.app_connections disable trigger user;
  update public.app_connections set connected_at = clock_timestamp() - interval '25 hours', granted_at = clock_timestamp() - interval '25 hours';
  alter table public.app_connections enable trigger user;
  set local role service_role;

  select connection_id into v_one from public.company_app_create(v_c1, v_owner, 'Lists one', array['contacts:read'], false,
    array[v_b1], null, pg_temp.hash_of('six-one'), 'lnx_app_1_Sample');
  perform public.company_app_create(v_c1, v_owner, 'Lists two', array['contacts:read'], false,
    array[v_b2], null, pg_temp.hash_of('six-two'), 'lnx_app_1_Sample');
  perform public.company_app_create(v_c1, v_owner, 'Lists both', array['contacts:read'], false,
    array[v_b2, v_b1], null, pg_temp.hash_of('six-both'), 'lnx_app_1_Sample');
  perform public.company_app_create(v_c2, v_other, 'Lists far', array['contacts:read'], false,
    array[v_b3], null, pg_temp.hash_of('six-far'), 'lnx_app_1_Sample');

  perform pg_temp.must('CO-6 each token answers with its own connection''s numbers',
    (select number_ids from public.app_token_holder(pg_temp.hash_of('six-one'), 'public_api')) is not distinct from array[v_b1]
    and (select number_ids from public.app_token_holder(pg_temp.hash_of('six-two'), 'public_api')) is not distinct from array[v_b2]
    and (select number_ids from public.app_token_holder(pg_temp.hash_of('six-both'), 'public_api')) is not distinct from array[v_b1, v_b2]
    and (select number_ids from public.app_token_holder(pg_temp.hash_of('six-far'), 'public_api')) is not distinct from array[v_b3]);

  -- A number that is another workspace's now is on nobody's list here.
  -- The database keeps a number where it is (D320). What reads the list doesn't count on that.
  reset role;
  alter table public.phone_numbers disable trigger company_never_changes;
  update public.phone_numbers set company_id = v_c2 where id = v_b2;
  alter table public.phone_numbers enable trigger company_never_changes;
  set local role service_role;
  perform pg_temp.must('CO-6 a number that moved to another workspace drops out of the list',
    (select number_ids from public.app_token_holder(pg_temp.hash_of('six-both'), 'public_api')) is not distinct from array[v_b1]
    and (select number_ids from public.app_token_holder(pg_temp.hash_of('six-far'), 'public_api')) is not distinct from array[v_b3]);
  perform pg_temp.must('CO-6 an app left with no number answers an empty list, which is not every number',
    (select number_ids is not distinct from '{}'::uuid[] and not all_numbers and cardinality(scopes) = 1
       from public.app_token_holder(pg_temp.hash_of('six-two'), 'public_api')));

  -- The server takes a number away, and the list is then empty too.
  delete from public.app_connection_numbers where connection_id = v_one;
  perform pg_temp.must('CO-6 with its one number taken away the list is empty',
    (select number_ids is not distinct from '{}'::uuid[] and not all_numbers
       from public.app_token_holder(pg_temp.hash_of('six-one'), 'public_api')));
  raise notice 'CO-6 PASSED: a token answers with the numbers of its own connection and workspace';
end $$;

rollback;
