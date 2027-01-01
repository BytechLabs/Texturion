-- A connected app named as the one who did it (D275, D325): a customer's
-- record and its history name the app's connection, always one of the same
-- workspace, and never an app and a member at once.
--
-- Run with:
--   docker exec -i supabase_db_Loonext psql -U postgres -d postgres \
--     -v ON_ERROR_STOP=1 -f - < supabase/tests/connected_app_did_it.test.sql
\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email) values
  ('c0af0000-0000-4000-8000-000000000001', 'did-owner@example.com'),
  ('c0af0000-0000-4000-8000-000000000002', 'did-crew@example.com'),
  ('c0af0000-0000-4000-8000-000000000004', 'did-other-owner@example.com');
insert into public.profiles (user_id, display_name) values
  ('c0af0000-0000-4000-8000-000000000001', 'Avery Stone'),
  ('c0af0000-0000-4000-8000-000000000002', 'Sam Rivera')
on conflict (user_id) do update set display_name = excluded.display_name;
insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at) values
  ('c0af0000-0000-4000-8000-0000000000c1', 'Sample Heating',
   'c0af0000-0000-4000-8000-000000000001', 'US', '415', now()),
  ('c0af0000-0000-4000-8000-0000000000c2', 'Sample Plumbing',
   'c0af0000-0000-4000-8000-000000000004', 'US', '415', now());
insert into public.company_members (company_id, user_id, role) values
  ('c0af0000-0000-4000-8000-0000000000c1', 'c0af0000-0000-4000-8000-000000000001', 'owner'),
  ('c0af0000-0000-4000-8000-0000000000c1', 'c0af0000-0000-4000-8000-000000000002', 'member'),
  ('c0af0000-0000-4000-8000-0000000000c2', 'c0af0000-0000-4000-8000-000000000004', 'owner');

create function pg_temp.refused(p_sql text) returns boolean
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception
    when check_violation or unique_violation or foreign_key_violation or not_null_violation
      or insufficient_privilege or restrict_violation or undefined_function then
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

create function pg_temp.hash_of(p_word text) returns text
language sql as $$ select encode(sha256(convert_to(p_word, 'UTF8')), 'hex') $$;

-- One bot in each workspace. Their connections are kept for the tests below.
create temp table made (workspace text primary key, connection_id uuid not null);
grant select on made to service_role;
insert into made
select 'ours', connection_id from public.company_app_create(
  'c0af0000-0000-4000-8000-0000000000c1', 'c0af0000-0000-4000-8000-000000000001',
  'Dispatch', array['contacts:read', 'contacts:write'], true, null, null, pg_temp.hash_of('did-one'), 'lnx_app_1_Sample');
insert into made
select 'theirs', connection_id from public.company_app_create(
  'c0af0000-0000-4000-8000-0000000000c2', 'c0af0000-0000-4000-8000-000000000004',
  'Dispatch', array['contacts:read', 'contacts:write'], true, null, null, pg_temp.hash_of('did-two'), 'lnx_app_1_Sample');

set local role service_role;

-- ===========================================================================
-- AD-1. A customer a bot adds is the bot's, on the record and in its history.
-- ===========================================================================
do $$
declare
  v_c1   constant uuid := 'c0af0000-0000-4000-8000-0000000000c1';
  v_ours constant uuid := (select connection_id from made where workspace = 'ours');
  v_contact uuid;
  v_line record;
  v_item jsonb;
begin
  insert into public.contacts (company_id, phone_e164, name, created_by_app_connection_id, creation_origin)
  values (v_c1, '+14165550101', 'Maria Alvarez', v_ours, 'api')
  returning id into v_contact;

  select * into v_line from public.record_activity a
   where a.company_id = v_c1 and a.record_type = 'contact' and a.record_id = v_contact and a.kind = 'created';
  perform pg_temp.must('AD-1 the history says an app added them, and which',
    v_line.actor_type = 'app' and v_line.actor_app_connection_id = v_ours and v_line.actor_id is null);

  select item into v_item
    from jsonb_array_elements(public.api_record_activity(v_c1, 'contact', v_contact)->'items') as items(item)
   where item->>'kind' = 'created';
  perform pg_temp.must('AD-1 the screen is told which app',
    v_item->>'actor_type' = 'app' and (v_item->>'actor_app_connection_id')::uuid = v_ours
    and v_item->>'actor_id' is null);

  -- A change by the bot.
  update public.contacts set name = 'Maria A.', updated_by_app_connection_id = v_ours where id = v_contact;
  perform pg_temp.must('AD-1 a change by the bot is the bot''s too',
    (select count(*) = 1 from public.record_activity a
      where a.record_id = v_contact and a.kind = 'edited'
        and a.actor_type = 'app' and a.actor_app_connection_id = v_ours and a.actor_id is null));

  -- A later change that says nothing of who made it is not the bot's, although
  -- the record still names the bot as the last one who said so.
  update public.contacts set name = 'Maria Alvarez' where id = v_contact;
  perform pg_temp.must('AD-1 a change that names nobody is nobody''s',
    (select a.actor_type = 'system' and a.actor_app_connection_id is null and a.actor_id is null
       from public.record_activity a
      where a.record_id = v_contact and a.kind = 'edited' and a.payload->>'to' = 'Maria Alvarez'));
  perform pg_temp.must('AD-1 and the record stops naming the bot as the last one',
    (select c.updated_by_app_connection_id is null and c.updated_by_user_id is null
        and c.created_by_app_connection_id = v_ours
       from public.contacts c where c.id = v_contact));
  perform pg_temp.must('AD-1 and the bot''s own line stands as it was',
    (select count(*) = 1 from public.record_activity a
      where a.record_id = v_contact and a.kind = 'edited' and a.actor_type = 'app'));
  update public.contacts set notes = 'Side gate', updated_by_app_connection_id = v_ours where id = v_contact;
  update public.contacts set custom_fields = '{"gate":"4411"}'::jsonb where id = v_contact;
  perform pg_temp.must('AD-1 nor is a change of the workspace''s own fields',
    (select a.actor_type = 'system' and a.actor_app_connection_id is null
       from public.record_activity a
      where a.record_id = v_contact and a.kind = 'edited' and a.payload->>'field' = 'custom_fields'));
  update public.contacts set custom_fields = '{"gate":"4412"}'::jsonb, updated_by_app_connection_id = v_ours
   where id = v_contact;
  perform pg_temp.must('AD-1 while the bot''s change of them is the bot''s',
    (select count(*) = 1 from public.record_activity a
      where a.record_id = v_contact and a.kind = 'edited' and a.payload->>'field' = 'custom_fields'
        and a.actor_type = 'app' and a.actor_app_connection_id = v_ours));

  -- Out of the Trash: never an app's doing, whatever the statement names.
  update public.contacts set deleted_at = now() where id = v_contact;
  perform pg_temp.must('AD-1 a customer put in the Trash is no longer the bot''s last change',
    (select c.updated_by_app_connection_id is null from public.contacts c where c.id = v_contact));
  update public.contacts set deleted_at = null where id = v_contact;
  update public.contacts set deleted_at = now(), updated_by_app_connection_id = v_ours where id = v_contact;
  update public.contacts set deleted_at = null where id = v_contact;
  perform pg_temp.must('AD-1 nor is one that somebody took out of it',
    (select c.updated_by_app_connection_id is null from public.contacts c where c.id = v_contact));
  update public.contacts set deleted_at = now() where id = v_contact;
  update public.contacts set deleted_at = null, updated_by_app_connection_id = v_ours where id = v_contact;
  perform pg_temp.must('AD-1 taking a customer out of the Trash is never an app''s',
    (select count(*) = 3 and bool_and(a.actor_type <> 'app' and a.actor_app_connection_id is null)
       from public.record_activity a
      where a.record_id = v_contact and a.kind = 'restored'));
  raise notice 'AD-1 PASSED: what a bot adds and changes is recorded under the bot, and nothing else is';
end $$;

-- ===========================================================================
-- AD-2. The last one to change a record is a member or an app, never both.
-- ===========================================================================
do $$
declare
  v_c1    constant uuid := 'c0af0000-0000-4000-8000-0000000000c1';
  v_owner constant uuid := 'c0af0000-0000-4000-8000-000000000001';
  v_crew  constant uuid := 'c0af0000-0000-4000-8000-000000000002';
  v_ours  constant uuid := (select connection_id from made where workspace = 'ours');
  v_contact uuid;
  v_row public.contacts;
begin
  perform pg_temp.must_refuse('AD-2 a customer added by a member and an app at once', format(
    $q$insert into public.contacts (company_id, phone_e164, created_by_user_id, created_by_app_connection_id)
       values (%L, '+14165550102', %L, %L)$q$, v_c1, v_owner, v_ours));

  insert into public.contacts (company_id, phone_e164, name, created_by_user_id)
  values (v_c1, '+14165550103', 'Jordan Lee', v_owner) returning id into v_contact;

  perform pg_temp.must_refuse('AD-2 a change by a member and an app at once', format(
    $q$update public.contacts set updated_by_user_id = %L, updated_by_app_connection_id = %L where id = %L$q$,
    v_crew, v_ours, v_contact));

  -- A member, then the bot: also when the bot's write says nothing of the member.
  update public.contacts set name = 'Jordan L.', updated_by_user_id = v_crew where id = v_contact;
  update public.contacts set name = 'Jordan Lee', updated_by_app_connection_id = v_ours where id = v_contact;
  select * into v_row from public.contacts where id = v_contact;
  perform pg_temp.must('AD-2 the bot changed it last, so no member is named',
    v_row.updated_by_user_id is null and v_row.updated_by_app_connection_id = v_ours);

  -- The bot, then a member: also when the member's write says nothing of the app.
  update public.contacts set name = 'J. Lee', updated_by_user_id = v_crew where id = v_contact;
  select * into v_row from public.contacts where id = v_contact;
  perform pg_temp.must('AD-2 a member changed it last, so no app is named',
    v_row.updated_by_user_id = v_crew and v_row.updated_by_app_connection_id is null);
  perform pg_temp.must('AD-2 who added them is untouched by changes',
    v_row.created_by_user_id = v_owner and v_row.created_by_app_connection_id is null);

  -- The same member again leaves no app behind, and the bot again leaves no member.
  update public.contacts set name = 'Jordan Lee', updated_by_user_id = v_crew where id = v_contact;
  update public.contacts set name = 'Jordan', updated_by_user_id = null, updated_by_app_connection_id = v_ours
   where id = v_contact;
  update public.contacts set name = 'Jordan Lee', updated_by_user_id = null, updated_by_app_connection_id = v_ours
   where id = v_contact;
  select * into v_row from public.contacts where id = v_contact;
  perform pg_temp.must('AD-2 the bot twice in a row is still the bot',
    v_row.updated_by_user_id is null and v_row.updated_by_app_connection_id = v_ours);

  -- Each line of the history names the one who made that change.
  perform pg_temp.must('AD-2 the history names a member for a member''s change and the app for the app''s',
    (select count(*) filter (where a.actor_type = 'member' and a.actor_id = v_crew
                               and a.actor_app_connection_id is null) = 3
        and count(*) filter (where a.actor_type = 'app' and a.actor_app_connection_id = v_ours
                               and a.actor_id is null) = 3
        and count(*) = 6
       from public.record_activity a
      where a.record_id = v_contact and a.kind = 'edited'));

  -- Added again by the bot where a member had added them: the member's name goes.
  update public.contacts set created_by_user_id = null, created_by_app_connection_id = v_ours where id = v_contact;
  select * into v_row from public.contacts where id = v_contact;
  perform pg_temp.must('AD-2 who added them is one of the two as well',
    v_row.created_by_user_id is null and v_row.created_by_app_connection_id = v_ours);
  update public.contacts set created_by_user_id = v_owner where id = v_contact;
  select * into v_row from public.contacts where id = v_contact;
  perform pg_temp.must('AD-2 a member named as the one who added them takes the app away',
    v_row.created_by_user_id = v_owner and v_row.created_by_app_connection_id is null);

  -- Naming the app alone where a member stood, with no word about the member.
  update public.contacts set created_by_app_connection_id = v_ours where id = v_contact;
  select * into v_row from public.contacts where id = v_contact;
  perform pg_temp.must('AD-2 an app named alone as the one who added them takes the member away',
    v_row.created_by_user_id is null and v_row.created_by_app_connection_id = v_ours);

  -- Both written in one statement, where one of the two stood already: the
  -- one newly named is who did it.
  update public.contacts set created_by_user_id = v_owner, created_by_app_connection_id = v_ours where id = v_contact;
  select * into v_row from public.contacts where id = v_contact;
  perform pg_temp.must('AD-2 added: a member written beside the app that stood is the member',
    v_row.created_by_user_id = v_owner and v_row.created_by_app_connection_id is null);
  update public.contacts set created_by_user_id = v_owner, created_by_app_connection_id = v_ours where id = v_contact;
  select * into v_row from public.contacts where id = v_contact;
  perform pg_temp.must('AD-2 added: an app written beside the member that stood is the app',
    v_row.created_by_user_id is null and v_row.created_by_app_connection_id = v_ours);
  -- Both newly named where nobody stood: the table cannot tell who did it, and refuses.
  update public.contacts set created_by_app_connection_id = null where id = v_contact;
  perform pg_temp.must_refuse('AD-2 added: a member and an app both newly named', format(
    $q$update public.contacts set created_by_user_id = %L, created_by_app_connection_id = %L where id = %L$q$,
    v_owner, v_ours, v_contact));

  update public.contacts set updated_by_user_id = v_crew where id = v_contact;
  update public.contacts set updated_by_user_id = v_crew, updated_by_app_connection_id = v_ours where id = v_contact;
  select * into v_row from public.contacts where id = v_contact;
  perform pg_temp.must('AD-2 changed: an app written beside the member that stood is the app',
    v_row.updated_by_user_id is null and v_row.updated_by_app_connection_id = v_ours);
  update public.contacts set updated_by_user_id = v_crew, updated_by_app_connection_id = v_ours where id = v_contact;
  select * into v_row from public.contacts where id = v_contact;
  perform pg_temp.must('AD-2 changed: a member written beside the app that stood is the member',
    v_row.updated_by_user_id = v_crew and v_row.updated_by_app_connection_id is null);
  -- Taking the names away names nobody.
  update public.contacts set updated_by_user_id = null, updated_by_app_connection_id = null where id = v_contact;
  select * into v_row from public.contacts where id = v_contact;
  perform pg_temp.must('AD-2 changed: both taken away is nobody',
    v_row.updated_by_user_id is null and v_row.updated_by_app_connection_id is null);
  perform pg_temp.must_refuse('AD-2 changed: a member and an app both newly named', format(
    $q$update public.contacts set updated_by_user_id = %L, updated_by_app_connection_id = %L where id = %L$q$,
    v_crew, v_ours, v_contact));
  raise notice 'AD-2 PASSED: a record names a member or an app, and naming one clears the other';
end $$;

-- ===========================================================================
-- AD-3. Only a connection of the same workspace can be named.
-- ===========================================================================
do $$
declare
  v_c1     constant uuid := 'c0af0000-0000-4000-8000-0000000000c1';
  v_ours   constant uuid := (select connection_id from made where workspace = 'ours');
  v_theirs constant uuid := (select connection_id from made where workspace = 'theirs');
  v_contact uuid;
begin
  perform pg_temp.must_refuse('AD-3 a customer added by another workspace''s app', format(
    $q$insert into public.contacts (company_id, phone_e164, created_by_app_connection_id)
       values (%L, '+14165550104', %L)$q$, v_c1, v_theirs));
  perform pg_temp.must_refuse('AD-3 a customer added by a connection nobody has', format(
    $q$insert into public.contacts (company_id, phone_e164, created_by_app_connection_id)
       values (%L, '+14165550104', 'c0af0000-0000-4000-8000-0000000000ff')$q$, v_c1));

  insert into public.contacts (company_id, phone_e164, created_by_app_connection_id)
  values (v_c1, '+14165550105', v_ours) returning id into v_contact;
  perform pg_temp.must_refuse('AD-3 a change by another workspace''s app', format(
    $q$update public.contacts set updated_by_app_connection_id = %L where id = %L$q$, v_theirs, v_contact));
  perform pg_temp.must_refuse('AD-3 another workspace''s app written in as the one who added them', format(
    $q$update public.contacts set created_by_app_connection_id = %L where id = %L$q$, v_theirs, v_contact));
  perform pg_temp.must('AD-3 and the record still names its own',
    (select c.created_by_app_connection_id = v_ours and c.updated_by_app_connection_id is null
       from public.contacts c where c.id = v_contact));
  perform pg_temp.must_refuse('AD-3 a line of history by another workspace''s app', format(
    $q$insert into public.record_activity (company_id, record_type, record_id, kind, actor_type, actor_app_connection_id)
       values (%L, 'contact', %L, 'edited', 'app', %L)$q$, v_c1, v_contact, v_theirs));
  perform pg_temp.must_refuse('AD-3 the one writer, handed another workspace''s app', format(
    $q$select public.record_activity_add(%L, 'contact', %L, 'edited', null, 'system', '{}'::jsonb,
         'contact', %L, null, null, null, null, false, %L)$q$, v_c1, v_contact, v_contact, v_theirs));
  raise notice 'AD-3 PASSED: an app is named only in its own workspace';
end $$;

-- ===========================================================================
-- AD-4. A line of history is an app's exactly when it names a connection.
-- ===========================================================================
do $$
declare
  v_c1    constant uuid := 'c0af0000-0000-4000-8000-0000000000c1';
  v_owner constant uuid := 'c0af0000-0000-4000-8000-000000000001';
  v_ours  constant uuid := (select connection_id from made where workspace = 'ours');
  v_contact uuid;
  v_line record;
begin
  insert into public.contacts (company_id, phone_e164) values (v_c1, '+14165550106') returning id into v_contact;

  perform pg_temp.must_refuse('AD-4 the word app with no connection', format(
    $q$insert into public.record_activity (company_id, record_type, record_id, kind, actor_type)
       values (%L, 'contact', %L, 'edited', 'app')$q$, v_c1, v_contact));
  perform pg_temp.must_refuse('AD-4 a connection under another word', format(
    $q$insert into public.record_activity (company_id, record_type, record_id, kind, actor_type, actor_app_connection_id)
       values (%L, 'contact', %L, 'edited', 'system', %L)$q$, v_c1, v_contact, v_ours));
  perform pg_temp.must_refuse('AD-4 a member and a connection in one line', format(
    $q$insert into public.record_activity (company_id, record_type, record_id, kind, actor_type, actor_id, actor_app_connection_id)
       values (%L, 'contact', %L, 'edited', 'member', %L, %L)$q$, v_c1, v_contact, v_owner, v_ours));

  -- The one writer never makes an app out of the word alone.
  perform public.record_activity_add(v_c1, 'contact', v_contact, 'edited', null, 'app', '{}'::jsonb,
    'contact', v_contact, null, null, null, 'ad-4:word');
  select * into v_line from public.record_activity a where a.record_id = v_contact and a.dedupe_key = 'ad-4:word';
  perform pg_temp.must('AD-4 the word alone names nobody',
    v_line.actor_type = 'system' and v_line.actor_app_connection_id is null and v_line.actor_id is null);

  -- A member handed in beside an app is the member's line.
  perform public.record_activity_add(v_c1, 'contact', v_contact, 'edited', v_owner, 'system', '{}'::jsonb,
    'contact', v_contact, null, null, null, 'ad-4:both', false, v_ours);
  select * into v_line from public.record_activity a where a.record_id = v_contact and a.dedupe_key = 'ad-4:both';
  perform pg_temp.must('AD-4 a member beside an app is the member',
    v_line.actor_type = 'member' and v_line.actor_id = v_owner and v_line.actor_app_connection_id is null);

  -- Every caller that hands in no app still writes what it wrote before.
  perform public.record_activity_add(v_c1, 'contact', v_contact, 'edited', null, 'automation', '{}'::jsonb,
    'contact', v_contact, null, null, null, 'ad-4:plain');
  select * into v_line from public.record_activity a where a.record_id = v_contact and a.dedupe_key = 'ad-4:plain';
  perform pg_temp.must('AD-4 without an app nothing changed',
    v_line.actor_type = 'automation' and v_line.actor_app_connection_id is null);
  raise notice 'AD-4 PASSED: a line is an app''s exactly when it names the app''s connection';
end $$;

-- ===========================================================================
-- AD-5. Who may call what, and what erasing a workspace needs.
-- ===========================================================================
do $$
declare
  v_new constant text :=
    'public.record_activity_add(uuid, text, uuid, text, uuid, text, jsonb, text, uuid, uuid, uuid, timestamptz, text, boolean, uuid)';
  v_purge text;
begin
  perform pg_temp.must('AD-5 the one writer exists once',
    (select count(*) = 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'record_activity_add'));
  perform pg_temp.must('AD-5 the server may call the writer, and nobody signed in may',
    has_function_privilege('service_role', v_new, 'execute')
    and not has_function_privilege('authenticated', v_new, 'execute')
    and not has_function_privilege('anon', v_new, 'execute'));
  perform pg_temp.must('AD-5 nobody calls the rule of the table by hand',
    (select count(*) = 12 and bool_and(not has_function_privilege(r.role, f.rule, 'execute'))
       from unnest(array['service_role', 'authenticated', 'anon']) as r(role),
            unnest(array['public.contacts_one_added_it()', 'public.contacts_one_changed_it()',
                         'public.contacts_app_named_it()', 'public.contacts_unnamed_change_names_nobody()']) as f(rule)));
  -- The rule that ends an app's standing reads the note the other leaves, so it runs after it.
  perform pg_temp.must('AD-5 the rules of the table run in the order they need',
    (select array_agg(t.tgname::text order by t.tgname)
              filter (where t.tgname in ('contacts_app_named_it', 'contacts_unnamed_change_names_nobody'))
            = array['contacts_app_named_it', 'contacts_unnamed_change_names_nobody']
       from pg_trigger t where t.tgrelid = 'public.contacts'::regclass and not t.tgisinternal));
  perform pg_temp.must('AD-5 the old rule of the table is gone',
    to_regprocedure('public.contacts_one_did_it()') is null);

  -- Nothing that names a connection goes with it when it is erased, and
  -- nothing lets it be erased from under a name: restrict, three times.
  perform pg_temp.must('AD-5 a named connection cannot be erased, and takes nothing with it',
    (select count(*) = 3 and bool_and(k.confdeltype = 'r')
       from pg_constraint k
      where k.contype = 'f'
        and k.conname in ('contacts_created_by_app_connection_fkey', 'contacts_updated_by_app_connection_fkey',
                          'record_activity_actor_app_connection_fkey')));

  -- A connection that is named somewhere cannot be erased from under it, so
  -- erasing a workspace takes what names connections first.
  select pg_get_functiondef(p.oid) into v_purge
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'purge_workspace_step';
  perform pg_temp.must('AD-5 erasing a workspace takes customers and history before connections',
    position('''contacts''' in v_purge) > 0
    and position('''record_activity''' in v_purge) > 0
    and position('''contacts''' in v_purge) < position('''app_connections''' in v_purge)
    and position('''record_activity''' in v_purge) < position('''app_connections''' in v_purge));
  raise notice 'AD-5 PASSED: the writer is the server''s alone, and erasing goes in an order that works';
end $$;

-- ===========================================================================
-- AD-6. The table notes when a statement said who changed a customer.
-- ===========================================================================
do $$
declare
  v_c1    constant uuid := 'c0af0000-0000-4000-8000-0000000000c1';
  v_crew  constant uuid := 'c0af0000-0000-4000-8000-000000000002';
  v_ours  constant uuid := (select connection_id from made where workspace = 'ours');
  v_contact uuid;
  v_first timestamptz;
  v_next timestamptz;
begin
  insert into public.contacts (company_id, phone_e164, created_by_app_connection_id)
  values (v_c1, '+14165550107', v_ours) returning id into v_contact;
  perform pg_temp.must('AD-6 nobody has changed a new customer',
    (select c.updated_by_named_at is null from public.contacts c where c.id = v_contact));
  update public.contacts set name = 'Priya Shah' where id = v_contact;
  perform pg_temp.must('AD-6 a change that names nobody leaves the note alone',
    (select c.updated_by_named_at is null from public.contacts c where c.id = v_contact));

  update public.contacts set name = 'Priya S.', updated_by_app_connection_id = v_ours where id = v_contact
  returning updated_by_named_at into v_first;
  perform pg_temp.must('AD-6 a change that names who is noted', v_first is not null);
  update public.contacts set name = 'Priya' where id = v_contact;
  perform pg_temp.must('AD-6 and stays as it was under a change that names nobody',
    (select c.updated_by_named_at = v_first from public.contacts c where c.id = v_contact));

  -- The same app again, and again: each is later than the last, so each is the app's.
  update public.contacts set name = 'Priya Shah', updated_by_app_connection_id = v_ours where id = v_contact
  returning updated_by_named_at into v_next;
  perform pg_temp.must('AD-6 the same app again is noted again, later', v_next > v_first);
  -- Also when the clock has not moved: handed a note from the future, the next is later still.
  update public.contacts set updated_by_named_at = now() + interval '1 day' where id = v_contact;
  update public.contacts set name = 'P. Shah', updated_by_app_connection_id = v_ours where id = v_contact
  returning updated_by_named_at into v_next;
  perform pg_temp.must('AD-6 a note is always later than the one before',
    v_next = date_trunc('microseconds', now() + interval '1 day') + interval '1 microsecond');
  perform pg_temp.must('AD-6 and that change is the app''s in the history',
    (select a.actor_type = 'app' and a.actor_app_connection_id = v_ours
       from public.record_activity a
      where a.record_id = v_contact and a.kind = 'edited' and a.payload->>'to' = 'P. Shah'));

  -- A member's statement says who did it too, so it is noted, and it says nothing of an app (D329).
  update public.contacts set name = 'Priya Shah', updated_by_user_id = v_crew where id = v_contact;
  perform pg_temp.must('AD-6 a member''s change is noted, is the member''s, and takes the app off',
    (select c.updated_by_named_at > v_next and c.updated_by_user_id = v_crew
        and c.updated_by_app_connection_id is null
       from public.contacts c where c.id = v_contact)
    and (select a.actor_type = 'member' and a.actor_id = v_crew and a.actor_app_connection_id is null
           from public.record_activity a
          where a.record_id = v_contact and a.kind = 'edited' and a.payload->>'from' = 'P. Shah'));

  -- A statement that only takes the member's name away, where the app stands, names no app.
  update public.contacts set updated_by_user_id = null, updated_by_app_connection_id = v_ours where id = v_contact;
  update public.contacts set name = 'Priya S. Shah', updated_by_user_id = null where id = v_contact;
  perform pg_temp.must('AD-6 taking a member''s name away is not naming the app',
    (select c.updated_by_app_connection_id is null from public.contacts c where c.id = v_contact)
    and (select a.actor_type = 'system' and a.actor_app_connection_id is null
           from public.record_activity a
          where a.record_id = v_contact and a.kind = 'edited' and a.payload->>'to' = 'Priya S. Shah'));
  raise notice 'AD-6 PASSED: the history takes an app''s name only from the statement that gave it';
end $$;

-- ===========================================================================
-- AD-7. An app is the last one to change a customer only until the next change.
-- ===========================================================================
do $$
declare
  v_c1    constant uuid := 'c0af0000-0000-4000-8000-0000000000c1';
  v_owner constant uuid := 'c0af0000-0000-4000-8000-000000000001';
  v_ours  constant uuid := (select connection_id from made where workspace = 'ours');
  v_contact uuid;
  v_other uuid;
  v_what text;
begin
  insert into public.contacts (company_id, phone_e164, name, created_by_app_connection_id)
  values (v_c1, '+14165550108', 'Noor Haddad', v_ours) returning id into v_contact;
  insert into public.contacts (company_id, phone_e164, name, created_by_app_connection_id)
  values (v_c1, '+14165550109', 'Lena Fischer', v_ours) returning id into v_other;

  -- What the system keeps for itself is no change to the customer.
  foreach v_what in array array[
    $q$last_activity_at = now() + interval '1 hour'$q$,
    $q$lat = 43.65, lng = -79.38, geocoded_at = now(), geocode_status = 'ok'$q$,
    $q$name = name$q$
  ] loop
    update public.contacts set name = 'Noor H.', updated_by_app_connection_id = v_ours where id = v_contact;
    update public.contacts set name = 'Noor Haddad', updated_by_app_connection_id = v_ours where id = v_contact;
    execute format('update public.contacts set %s where id = %L', v_what, v_contact);
    perform pg_temp.must('AD-7 the app stays the last one after: ' || v_what,
      (select c.updated_by_app_connection_id = v_ours from public.contacts c where c.id = v_contact));
  end loop;

  -- Anything else that names no app ends it, whoever or whatever made it.
  foreach v_what in array array[
    $q$name = 'N. Haddad'$q$,
    $q$email = 'noor@example.com'$q$,
    $q$notes = 'Call first'$q$,
    $q$address = '1 Main St'$q$,
    $q$business_name = 'Haddad Bakery'$q$,
    $q$custom_fields = '{"gate":"1"}'::jsonb$q$,
    $q$consent_source = 'attested', consent_at = now()$q$,
    $q$deleted_at = now()$q$,
    $q$creation_origin = 'import'$q$,
    $q$created_by_user_id = 'c0af0000-0000-4000-8000-000000000001'$q$,
    $q$name = 'Noor', updated_by_user_id = null$q$
  ] loop
    update public.contacts
       set deleted_at = null, name = 'Noor Haddad', email = null, notes = null, address = null,
           business_name = null, custom_fields = '{}'::jsonb, updated_by_app_connection_id = v_ours
     where id = v_contact;
    perform pg_temp.must('AD-7 the app is the last one before: ' || v_what,
      (select c.updated_by_app_connection_id = v_ours from public.contacts c where c.id = v_contact));
    execute format('update public.contacts set %s where id = %L', v_what, v_contact);
    perform pg_temp.must('AD-7 the app is not the last one after: ' || v_what,
      (select c.updated_by_app_connection_id is null from public.contacts c where c.id = v_contact));
  end loop;

  -- An add that lands on the row that is there (the member's and a key's upsert) names no app.
  update public.contacts set name = 'Noor Haddad', updated_by_app_connection_id = v_ours where id = v_contact;
  insert into public.contacts (company_id, phone_e164, name, created_by_user_id)
  values (v_c1, '+14165550108', 'Noor Haddad-Lee', v_owner)
  on conflict (company_id, phone_e164) do update
    set name = excluded.name, created_by_user_id = excluded.created_by_user_id;
  perform pg_temp.must('AD-7 an add that lands on the customer ends the app''s standing, on the record and in the history',
    (select c.updated_by_app_connection_id is null and c.created_by_user_id = v_owner
        and c.created_by_app_connection_id is null
       from public.contacts c where c.id = v_contact)
    and (select a.actor_type <> 'app' and a.actor_app_connection_id is null
           from public.record_activity a
          where a.record_id = v_contact and a.kind = 'edited' and a.payload->>'to' = 'Noor Haddad-Lee'));

  -- One statement over two customers: each row is judged by itself.
  update public.contacts set name = 'Noor Haddad', updated_by_app_connection_id = v_ours where id = v_contact;
  update public.contacts set updated_by_app_connection_id = v_ours where id = v_other;
  update public.contacts set notes = case when id = v_contact then 'Changed' else notes end
   where id in (v_contact, v_other);
  perform pg_temp.must('AD-7 of two customers in one statement, only the changed one loses the app',
    (select c.updated_by_app_connection_id is null from public.contacts c where c.id = v_contact)
    and (select c.updated_by_app_connection_id = v_ours from public.contacts c where c.id = v_other));

  -- The whole rule rests on the list of what is no change. It is these twelve,
  -- each a column of the table, and one more is a decision somebody has to make here.
  perform pg_temp.must('AD-7 what counts as no change is exactly the twelve columns that say nothing of the customer',
    (select count(*) = 12 and array_agg(m[1]) @> array['custom_values', 'geocode_status', 'geocoded_at',
                                                       'last_activity_at', 'lat', 'lng', 'name_t9', 'updated_at',
                                                       'first_identification_sent_at',
                                                       'created_by_user_id', 'deleted_by_user_id', 'merged_by']
       from regexp_matches(
              (regexp_match(pg_get_functiondef('public.contacts_unnamed_change_names_nobody'::regproc),
                            'kept constant text\[\] := array\[([^\]]*)\]'))[1],
              '''([a-z0-9_]+)''', 'g') as m)
    and (select count(*) = 12 from information_schema.columns k
          where k.table_schema = 'public' and k.table_name = 'contacts'
            and k.column_name in ('custom_values', 'geocode_status', 'geocoded_at', 'last_activity_at',
                                  'lat', 'lng', 'name_t9', 'updated_at', 'first_identification_sent_at',
                                  'created_by_user_id', 'deleted_by_user_id', 'merged_by')));
  raise notice 'AD-7 PASSED: no later change is left standing under an app''s name';
end $$;

-- ===========================================================================
-- AD-8. A bot adds a customer over the row a purge left, as the route writes it.
-- ===========================================================================
do $$
declare
  v_c1    constant uuid := 'c0af0000-0000-4000-8000-0000000000c1';
  v_crew  constant uuid := 'c0af0000-0000-4000-8000-000000000002';
  v_owner constant uuid := 'c0af0000-0000-4000-8000-000000000001';
  v_ours  constant uuid := (select connection_id from made where workspace = 'ours');
  v_contact uuid;
  v_row public.contacts;
  v_hit int;
begin
  insert into public.contacts (company_id, phone_e164, name, notes, created_by_user_id)
  values (v_c1, '+14165550110', 'Old Name', 'Old notes', v_owner) returning id into v_contact;
  update public.contacts set name = 'Older Name', updated_by_user_id = v_crew where id = v_contact;

  -- Live, and then in the Trash: the statement holds only for a purged row, so it writes nothing.
  update public.contacts
     set name = 'Dana Whitfield', deleted_at = null, creation_origin = 'api',
         created_by_app_connection_id = v_ours, updated_by_app_connection_id = v_ours
   where company_id = v_c1 and id = v_contact and purged_at is not null
     and erasure_started_at is null and merged_into is null;
  get diagnostics v_hit = row_count;
  perform pg_temp.must('AD-8 a live customer is not written over', v_hit = 0);
  update public.contacts set deleted_at = now(), deleted_by_user_id = v_owner where id = v_contact;
  update public.contacts
     set name = 'Dana Whitfield', deleted_at = null, creation_origin = 'api',
         created_by_app_connection_id = v_ours, updated_by_app_connection_id = v_ours
   where company_id = v_c1 and id = v_contact and purged_at is not null
     and erasure_started_at is null and merged_into is null;
  get diagnostics v_hit = row_count;
  perform pg_temp.must('AD-8 a customer in the Trash is not taken out',
    v_hit = 0 and (select c.deleted_at is not null from public.contacts c where c.id = v_contact));

  perform pg_temp.must('AD-8 the purge went through',
    public.purge_contact_from_trash(v_contact, v_c1, v_owner)->>'outcome' = 'purged');
  update public.contacts
     set name = 'Dana Whitfield', deleted_at = null, creation_origin = 'api',
         created_by_app_connection_id = v_ours, updated_by_app_connection_id = v_ours
   where company_id = v_c1 and id = v_contact and purged_at is not null
     and erasure_started_at is null and merged_into is null;
  get diagnostics v_hit = row_count;
  select * into v_row from public.contacts where id = v_contact;
  perform pg_temp.must('AD-8 the purged row is the bot''s customer now, and nobody else is named on it',
    v_hit = 1 and v_row.deleted_at is null and v_row.purged_at is null
    and v_row.name = 'Dana Whitfield' and v_row.notes is null
    and v_row.created_by_app_connection_id = v_ours and v_row.created_by_user_id is null
    and v_row.updated_by_app_connection_id = v_ours and v_row.updated_by_user_id is null);
  perform pg_temp.must('AD-8 no line of that add is put down to the crew member who changed the old customer last',
    (select count(*) = 0 from public.record_activity a
      where a.record_id = v_contact and a.actor_id = v_crew
        and (a.kind = 'restored' or a.payload->>'to' = 'Dana Whitfield')));
  perform pg_temp.must('AD-8 the name is the bot''s line, and coming back is nobody''s',
    (select a.actor_type = 'app' and a.actor_app_connection_id = v_ours
       from public.record_activity a
      where a.record_id = v_contact and a.kind = 'edited' and a.payload->>'to' = 'Dana Whitfield')
    and (select count(*) = 1 and bool_and(a.actor_type = 'system' and a.actor_id is null
                                           and a.actor_app_connection_id is null)
           from public.record_activity a where a.record_id = v_contact and a.kind = 'restored'));

  -- Erased on request: purged as well, and never the bot's to bring back.
  update public.contacts set deleted_at = now(), deleted_by_user_id = v_owner where id = v_contact;
  perform pg_temp.must('AD-8 the second purge went through',
    public.purge_contact_from_trash(v_contact, v_c1, v_owner)->>'outcome' = 'purged');
  update public.contacts set erasure_started_at = now() where id = v_contact;
  update public.contacts
     set name = 'Dana Whitfield', deleted_at = null, creation_origin = 'api',
         created_by_app_connection_id = v_ours, updated_by_app_connection_id = v_ours
   where company_id = v_c1 and id = v_contact and purged_at is not null
     and erasure_started_at is null and merged_into is null;
  get diagnostics v_hit = row_count;
  perform pg_temp.must('AD-8 a customer whose erasure was asked for stays gone',
    v_hit = 0 and (select c.deleted_at is not null and c.name is null from public.contacts c where c.id = v_contact));
  raise notice 'AD-8 PASSED: over a purged row a bot adds its own customer, and only over a purged row';
end $$;

rollback;
