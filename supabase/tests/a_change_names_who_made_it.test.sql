-- D329: a customer's record and history name whoever made each change, and
-- nobody where nobody said so.
--
-- Run with:
--   docker exec -i supabase_db_Loonext psql -U postgres -d postgres \
--     -v ON_ERROR_STOP=1 -f - < supabase/tests/a_change_names_who_made_it.test.sql
\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email) values
  ('d3290000-0000-4000-8000-000000000001', 'who-owner@example.com'),
  ('d3290000-0000-4000-8000-000000000002', 'who-crew@example.com');
insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at) values
  ('d3290000-0000-4000-8000-0000000000c1', 'Sample Heating',
   'd3290000-0000-4000-8000-000000000001', 'US', '415', now());
insert into public.company_members (company_id, user_id, role) values
  ('d3290000-0000-4000-8000-0000000000c1', 'd3290000-0000-4000-8000-000000000001', 'owner'),
  ('d3290000-0000-4000-8000-0000000000c1', 'd3290000-0000-4000-8000-000000000002', 'member');
insert into public.phone_numbers (id, company_id, provisioning_key, country, number_e164, status) values
  ('d3290000-0000-4000-8000-0000000000f1', 'd3290000-0000-4000-8000-0000000000c1',
   'who-d329-1', 'US', '+14155550100', 'active');

create function pg_temp.must(p_name text, p_holds boolean) returns void
language plpgsql as $$
begin
  if p_holds is not true then
    raise exception '% FAILED', p_name;
  end if;
end $$;

-- A customer the crew member changed last, with a second number.
create function pg_temp.customer(p_phone text, p_name text, p_second text default null) returns uuid
language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.contacts (company_id, phone_e164, name, created_by_user_id)
  values ('d3290000-0000-4000-8000-0000000000c1', p_phone, 'New', 'd3290000-0000-4000-8000-000000000001')
  returning id into v_id;
  update public.contacts
     set name = p_name, updated_by_user_id = 'd3290000-0000-4000-8000-000000000002'
   where id = v_id;
  if p_second is not null then
    insert into public.contact_phones (company_id, contact_id, phone_e164)
    values ('d3290000-0000-4000-8000-0000000000c1', v_id, p_second);
  end if;
  return v_id;
end $$;

-- Whom the lines of this kind name since `forget`: a member's id, or the kind
-- of actor. Every line of one transaction has the same moment, so none of them
-- is the newest.
create function pg_temp.line_by(p_contact uuid, p_kind text, p_to text default null) returns text
language sql as $$
  select string_agg(coalesce(a.actor_id::text, a.actor_type), ', ')
    from public.record_activity a
   where a.record_type = 'contact' and a.record_id = p_contact and a.kind = p_kind
     and (p_to is null or a.payload->>'to' = p_to)
$$;

create function pg_temp.forget(p_contact uuid) returns void
language sql as $$ delete from public.record_activity a where a.record_id = p_contact $$;

create function pg_temp.last_by(p_contact uuid) returns uuid
language sql as $$ select c.updated_by_user_id from public.contacts c where c.id = p_contact $$;

set local role service_role;

-- ===========================================================================
-- WH-1. A name counts for the change that gives it, and for no later one.
-- ===========================================================================
do $$
declare
  v_owner constant uuid := 'd3290000-0000-4000-8000-000000000001';
  v_crew  constant uuid := 'd3290000-0000-4000-8000-000000000002';
  v_contact uuid := pg_temp.customer('+14165550201', 'Maria Alvarez');
  v_what text;
begin
  perform pg_temp.must('WH-1 a change that names a member is that member''s',
    pg_temp.line_by(v_contact, 'edited', 'Maria Alvarez') = v_crew::text and pg_temp.last_by(v_contact) = v_crew);

  update public.contacts set name = 'Maria A.' where id = v_contact;
  perform pg_temp.must('WH-1 one that names nobody is nobody''s, in the history and on the record',
    pg_temp.line_by(v_contact, 'edited', 'Maria A.') = 'system' and pg_temp.last_by(v_contact) is null);

  -- The same member twice in a row is named twice.
  update public.contacts set name = 'Maria B.', updated_by_user_id = v_crew where id = v_contact;
  update public.contacts set name = 'Maria C.', updated_by_user_id = v_crew where id = v_contact;
  perform pg_temp.must('WH-1 the same member again is named again',
    pg_temp.line_by(v_contact, 'edited', 'Maria B.') = v_crew::text
    and pg_temp.line_by(v_contact, 'edited', 'Maria C.') = v_crew::text and pg_temp.last_by(v_contact) = v_crew);
  update public.contacts set name = 'Maria D.', updated_by_user_id = v_owner where id = v_contact;
  perform pg_temp.must('WH-1 and somebody else after them is somebody else',
    pg_temp.line_by(v_contact, 'edited', 'Maria D.') = v_owner::text and pg_temp.last_by(v_contact) = v_owner);
  update public.contacts set name = 'Maria E.', updated_by_user_id = null where id = v_contact;
  perform pg_temp.must('WH-1 naming nobody outright names nobody',
    pg_temp.line_by(v_contact, 'edited', 'Maria E.') = 'system' and pg_temp.last_by(v_contact) is null);

  -- Anything of the customer counts as a change.
  foreach v_what in array array[
    $q$email = 'maria@example.com'$q$, $q$notes = 'Call first'$q$, $q$address = '1 Main St'$q$,
    $q$business_name = 'Alvarez Bakery'$q$, $q$timezone = 'America/Toronto'$q$, $q$locale = 'fr-CA'$q$,
    $q$custom_fields = '{"gate":"1"}'::jsonb$q$, $q$phone_e164 = '+14165550202'$q$,
    $q$consent_source = 'inbound_sms', consent_at = now()$q$, $q$deleted_at = now()$q$
  ] loop
    update public.contacts set updated_by_user_id = v_crew where id = v_contact;
    execute format('update public.contacts set %s where id = %L', v_what, v_contact);
    perform pg_temp.must('WH-1 nobody is left standing after: ' || v_what, pg_temp.last_by(v_contact) is null);
  end loop;
  perform pg_temp.must('WH-1 and no line of those names anybody',
    not exists (select 1 from public.record_activity a
      where a.record_id = v_contact and a.kind = 'edited' and a.payload->>'field' <> 'name' and a.actor_id is not null)
    and (select count(*) = 8 from public.record_activity a
      where a.record_id = v_contact and a.kind = 'edited' and a.payload->>'field' <> 'name'));

  -- What Loonext keeps for itself is no change to the customer.
  update public.contacts set deleted_at = null, updated_by_user_id = v_crew where id = v_contact;
  foreach v_what in array array[
    $q$last_activity_at = now() + interval '1 hour'$q$, $q$first_identification_sent_at = now()$q$,
    $q$lat = 43.65, lng = -79.38, geocoded_at = now(), geocode_status = 'ok'$q$, $q$deleted_at = null$q$,
    $q$created_by_user_id = null, deleted_by_user_id = null, merged_by = null$q$
  ] loop
    execute format('update public.contacts set %s where id = %L', v_what, v_contact);
    perform pg_temp.must('WH-1 the member still made the last change after: ' || v_what, pg_temp.last_by(v_contact) = v_crew);
  end loop;
  raise notice 'WH-1 PASSED: a name counts only for the change that gives it';
end $$;

-- ===========================================================================
-- WH-2. Out of the Trash: whoever restored them, or nobody of the crew.
-- ===========================================================================
do $$
declare
  v_co    constant uuid := 'd3290000-0000-4000-8000-0000000000c1';
  v_line  constant uuid := 'd3290000-0000-4000-8000-0000000000f1';
  v_owner constant uuid := 'd3290000-0000-4000-8000-000000000001';
  v_crew  constant uuid := 'd3290000-0000-4000-8000-000000000002';
  v_contact uuid := pg_temp.customer('+14165550211', 'Jordan Lee', '+14165550212');
  v_from text;
  v_n int := 0;
begin
  update public.contacts set deleted_at = now(), deleted_by_user_id = v_crew where id = v_contact;
  perform pg_temp.must('WH-2 deleting them is the one who deleted them',
    pg_temp.line_by(v_contact, 'deleted') = v_crew::text);
  perform public.api_restore_trash(v_co, v_owner, 'contact', v_contact);
  perform pg_temp.must('WH-2 pressing Restore is the one who pressed it',
    pg_temp.line_by(v_contact, 'restored') = v_owner::text and pg_temp.last_by(v_contact) = v_owner);

  -- A customer who texts or calls comes back by themselves, on either number.
  foreach v_from in array array['+14165550211', '+14165550212'] loop
    v_n := v_n + 1;
    update public.contacts set deleted_at = now(), deleted_by_user_id = v_crew, updated_by_user_id = v_crew where id = v_contact;
    perform pg_temp.forget(v_contact);
    perform public.thread_inbound_message(v_co, v_line, v_from, 'Still there?', 'who-text-' || v_n);
    perform pg_temp.must('WH-2 a text from them names nobody of the crew, from ' || v_from,
      (select c.deleted_at is null from public.contacts c where c.id = v_contact)
      and pg_temp.line_by(v_contact, 'restored') = 'system' and pg_temp.last_by(v_contact) is null);
    update public.contacts set deleted_at = now(), deleted_by_user_id = v_crew, updated_by_user_id = v_crew where id = v_contact;
    perform pg_temp.forget(v_contact);
    perform public.api_thread_call(v_co, v_line, v_from, 'who-call-' || v_n, 'missed', 0, true);
    perform pg_temp.must('WH-2 nor does a call from them, from ' || v_from,
      (select c.deleted_at is null from public.contacts c where c.id = v_contact)
      and pg_temp.line_by(v_contact, 'restored') = 'system' and pg_temp.last_by(v_contact) is null);
  end loop;
  -- A text or a call from somebody who is here already changes nothing about them.
  update public.contacts set updated_by_user_id = v_crew where id = v_contact;
  perform public.thread_inbound_message(v_co, v_line, '+14165550211', 'Hello', 'who-text-9');
  perform public.api_thread_call(v_co, v_line, '+14165550212', 'who-call-9', 'missed', 0, true);
  perform pg_temp.must('WH-2 a text or call from somebody who is here is no change', pg_temp.last_by(v_contact) = v_crew);
  raise notice 'WH-2 PASSED: coming back names whoever restored them, or nobody of the crew';
end $$;

-- ===========================================================================
-- WH-3. A call the crew makes leaves a customer in the Trash where they are.
-- ===========================================================================
do $$
declare
  v_co   constant uuid := 'd3290000-0000-4000-8000-0000000000c1';
  v_line constant uuid := 'd3290000-0000-4000-8000-0000000000f1';
  v_crew constant uuid := 'd3290000-0000-4000-8000-000000000002';
  v_contact uuid := pg_temp.customer('+14165550221', 'Priya Shah', '+14165550222');
  v_to text;
  v_create boolean;
  v_answer jsonb;
  v_n int := 0;
begin
  perform public.thread_inbound_message(v_co, v_line, '+14165550221', 'Hello', 'who-text-21');
  perform public.thread_inbound_message(v_co, v_line, '+14165550222', 'Hello', 'who-text-22');
  update public.contacts set deleted_at = now(), deleted_by_user_id = v_crew where id = v_contact;

  -- Also when it may make a customer, which no call of the crew asks for today.
  foreach v_to in array array['+14165550221', '+14165550222'] loop
    foreach v_create in array array[false, true] loop
      v_n := v_n + 1;
      v_answer := public.api_thread_call(v_co, v_line, v_to, 'who-out-' || v_n, 'answered', 20, v_create, 'outbound');
      perform pg_temp.must(format('WH-3 a call to %s (may create: %s) leaves them in the Trash', v_to, v_create),
        (select c.deleted_at is not null from public.contacts c where c.id = v_contact)
        and not exists (select 1 from public.record_activity a where a.record_id = v_contact and a.kind = 'restored'));
      if not v_create then
        perform pg_temp.must('WH-3 and is filed nowhere, the same on either number: ' || v_to, v_answer = '{}'::jsonb);
      end if;
    end loop;
  end loop;

  -- Out of the Trash the same calls land in their conversations as before.
  perform public.api_restore_trash(v_co, v_crew, 'contact', v_contact);
  foreach v_to in array array['+14165550221', '+14165550222'] loop
    v_n := v_n + 1;
    v_answer := public.api_thread_call(v_co, v_line, v_to, 'who-out-' || v_n, 'answered', 20, false, 'outbound');
    perform pg_temp.must('WH-3 a call to somebody who is here is filed with them: ' || v_to,
      (v_answer->>'contact_id')::uuid = v_contact and (v_answer->>'event_inserted')::boolean);
  end loop;
  perform pg_temp.must('WH-3 and changes nothing about them', pg_temp.last_by(v_contact) = v_crew);
  raise notice 'WH-3 PASSED: a call the crew makes takes nobody out of the Trash';
end $$;

-- ===========================================================================
-- WH-4. Merging, taking apart, and another main number.
-- ===========================================================================
do $$
declare
  v_co    constant uuid := 'd3290000-0000-4000-8000-0000000000c1';
  v_owner constant uuid := 'd3290000-0000-4000-8000-000000000001';
  v_crew  constant uuid := 'd3290000-0000-4000-8000-000000000002';
  v_into uuid := pg_temp.customer('+14165550231', 'Lena Fischer');
  v_from uuid := pg_temp.customer('+14165550232', 'L. Fischer');
  v_phone uuid;
begin
  update public.contacts set email = 'lena@example.com', updated_by_user_id = v_crew where id = v_from;

  perform pg_temp.must('WH-4 merged',
    public.api_merge_contacts(v_co, v_from, v_into, v_owner)->>'outcome' = 'merged');
  perform pg_temp.must('WH-4 both customers were changed by whoever merged them',
    pg_temp.last_by(v_into) = v_owner and pg_temp.last_by(v_from) = v_owner
    and pg_temp.line_by(v_into, 'merged') = v_owner::text and pg_temp.line_by(v_from, 'merged') = v_owner::text);
  perform pg_temp.must('WH-4 and so is the number that moved with it',
    (select count(*) = 1 and bool_and(a.actor_id = v_owner) from public.record_activity a
      where a.record_id = v_from and a.kind = 'edited' and a.payload->>'field' = 'phone'));

  -- A merge keeps the history quiet to the end of its transaction, and this
  -- file is one transaction.
  perform set_config('loonext.activity_quiet', 'off', true);
  -- The number that came with the merge is made the main one, so taking them
  -- apart has to choose another as well.
  insert into public.contact_phones (company_id, contact_id, phone_e164) values (v_co, v_into, '+14165550233');
  select p.id into v_phone from public.contact_phones p where p.contact_id = v_into and p.phone_e164 = '+14165550232';
  perform pg_temp.must('WH-4 the main number changed',
    public.api_make_primary_contact_number(v_co, v_into, v_phone, v_crew)->>'outcome' = 'updated');
  perform pg_temp.must('WH-4 and by whom', pg_temp.last_by(v_into) = v_crew
    and pg_temp.line_by(v_into, 'edited', '+14165550232') = v_crew::text);

  perform pg_temp.must('WH-4 taken apart',
    public.api_unmerge_contact(v_co, v_from, v_owner)->>'outcome' = 'unmerged');
  perform pg_temp.must('WH-4 every line of that names whoever took them apart',
    pg_temp.line_by(v_into, 'unmerged') = v_owner::text and pg_temp.line_by(v_from, 'unmerged') = v_owner::text
    and pg_temp.last_by(v_into) = v_owner and pg_temp.last_by(v_from) = v_owner
    and exists (select 1 from public.record_activity a
      where a.record_id = v_into and a.kind = 'edited' and a.payload->>'field' = 'email'
        and a.payload->>'to' is null and a.actor_id = v_owner)
    and exists (select 1 from public.record_activity a
      where a.record_id = v_into and a.kind = 'edited' and a.payload->>'field' = 'phone'
        and a.payload->>'from' = '+14165550232' and a.actor_id = v_owner));

  -- Without a name each of them names nobody, never whoever came before.
  update public.contacts set updated_by_user_id = v_crew where id in (v_into, v_from);
  select p.id into v_phone from public.contact_phones p where p.contact_id = v_into order by p.phone_e164 limit 1;
  perform public.api_make_primary_contact_number(v_co, v_into, v_phone);
  perform pg_temp.must('WH-4 a main number changed by nobody', pg_temp.last_by(v_into) is null);
  update public.contacts set updated_by_user_id = v_crew where id = v_into;
  perform pg_temp.forget(v_into);
  perform public.api_merge_contacts(v_co, v_from, v_into);
  perform pg_temp.must('WH-4 a merge by nobody', pg_temp.last_by(v_into) is null and pg_temp.last_by(v_from) is null
    and pg_temp.line_by(v_into, 'merged') = 'system');
  perform set_config('loonext.activity_quiet', 'off', true);
  update public.contacts set updated_by_user_id = v_crew where id in (v_into, v_from);
  perform pg_temp.forget(v_into), pg_temp.forget(v_from);
  perform public.api_unmerge_contact(v_co, v_from);
  perform pg_temp.must('WH-4 taken apart by nobody', pg_temp.last_by(v_from) is null
    and pg_temp.line_by(v_into, 'unmerged') = 'system' and pg_temp.line_by(v_from, 'unmerged') = 'system');
  raise notice 'WH-4 PASSED: a merge, and its undoing, name whoever did them';
end $$;

-- ===========================================================================
-- WH-5. What a file changes is whoever imported it.
-- ===========================================================================
do $$
declare
  v_co    constant uuid := 'd3290000-0000-4000-8000-0000000000c1';
  v_owner constant uuid := 'd3290000-0000-4000-8000-000000000001';
  v_crew  constant uuid := 'd3290000-0000-4000-8000-000000000002';
  v_contact uuid := pg_temp.customer('+14165550241', 'Noor Haddad');
begin
  perform public.api_merge_import_contact_details(v_co, jsonb_build_array(jsonb_build_object(
    'contact_id', v_contact, 'profile', '{"name":"Noor H.","email":"noor@example.com"}'::jsonb)), true, false, v_owner);
  perform pg_temp.must('WH-5 the importer changed them',
    pg_temp.line_by(v_contact, 'edited', 'Noor H.') = v_owner::text
    and pg_temp.line_by(v_contact, 'edited', 'noor@example.com') = v_owner::text and pg_temp.last_by(v_contact) = v_owner);

  -- A file that says what is known already changes nothing.
  update public.contacts set updated_by_user_id = v_crew where id = v_contact;
  perform public.api_merge_import_contact_details(v_co, jsonb_build_array(jsonb_build_object(
    'contact_id', v_contact, 'profile', '{"name":"Someone else"}'::jsonb)), false, false, v_owner);
  perform pg_temp.must('WH-5 a file that changed nothing names nobody new', pg_temp.last_by(v_contact) = v_crew);
  perform public.api_merge_import_contact_details(v_co, jsonb_build_array(jsonb_build_object(
    'contact_id', v_contact, 'profile', '{"name":"Noor H.","email":"noor@example.com"}'::jsonb)), true, false, v_owner);
  perform pg_temp.must('WH-5 nor does one that replaces what is there with the same', pg_temp.last_by(v_contact) = v_crew);

  perform public.api_merge_import_contact_details(v_co, jsonb_build_array(jsonb_build_object(
    'contact_id', v_contact, 'profile', '{"notes":"Side gate"}'::jsonb)), false, false);
  perform pg_temp.must('WH-5 without an importer it is nobody''s',
    pg_temp.line_by(v_contact, 'edited', 'Side gate') = 'system' and pg_temp.last_by(v_contact) is null);
  raise notice 'WH-5 PASSED: an import names whoever imported';
end $$;

-- ===========================================================================
-- WH-6. Who may call what, and the order the rules of the table need.
-- ===========================================================================
do $$
declare
  v_fn text;
begin
  foreach v_fn in array array['api_unmerge_contact', 'api_merge_import_contact_details'] loop
    perform pg_temp.must('WH-6 exists once and is the server''s alone: ' || v_fn,
      (select count(*) = 1 and bool_and(has_function_privilege('service_role', p.oid, 'execute')
          and not has_function_privilege('authenticated', p.oid, 'execute')
          and not has_function_privilege('anon', p.oid, 'execute'))
         from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = v_fn));
  end loop;
  foreach v_fn in array array['contacts_member_named_it', 'contacts_unnamed_change_names_nobody'] loop
    perform pg_temp.must('WH-6 nobody calls the rule of the table by hand: ' || v_fn,
      (select count(*) = 1 and bool_and(not has_function_privilege('service_role', p.oid, 'execute')
          and not has_function_privilege('authenticated', p.oid, 'execute')
          and not has_function_privilege('anon', p.oid, 'execute'))
         from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = v_fn));
  end loop;
  perform pg_temp.must('WH-6 the rules run in the order they read each other''s note',
    (select array_agg(t.tgname::text order by t.tgname collate "C")
              = array['contacts_app_named_it', 'contacts_member_named_it', 'contacts_unnamed_change_names_nobody']
       from pg_trigger t
      where t.tgrelid = 'public.contacts'::regclass
        and t.tgname in ('contacts_app_named_it', 'contacts_member_named_it', 'contacts_unnamed_change_names_nobody')));
  raise notice 'WH-6 PASSED: the functions are the server''s alone and the rules run in order';
end $$;

-- ===========================================================================
-- WH-7. Every statement that writes customers says who did it, or its function
-- is listed here.
-- ===========================================================================
do $$
declare
  -- The customer did it, or it is what Loonext keeps for itself, or nothing
  -- of the customer is left to have changed.
  v_nobody constant text[] := array[
    'thread_inbound_message', 'thread_widget_message', 'api_thread_call', 'claim_missed_call_text',
    'record_inbound_call_consent', 'front_desk_learn', 'refresh_contact_last_activity', 'count_activity',
    'purge_contact_from_trash', 'api_finish_customer_erasure'];
  v_write constant text := '\m(update|insert\s+into|merge\s+into)\s+(only\s+)?(public\.)?contacts\M';
  v_statements int;
  v_silent text[];
begin
  with statements as (
    select p.proname::text as name, s.text
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace,
           -- One statement each, without its comments.
           regexp_split_to_table(regexp_replace(pg_get_functiondef(p.oid), '--[^\n]*', '', 'g'), ';') as s(text)
     where n.nspname not in ('pg_catalog', 'information_schema') and n.nspname !~ '^pg_'
       and p.prokind in ('f', 'p') and s.text ~* v_write
  ), written as (
    -- What the statement sets or puts in: after the table's name, before its WHERE.
    select name, text ~* '\minsert\s+into\s+(public\.)?contacts\M' as adds, regexp_replace(regexp_replace(text, '^.*?' || v_write, '', 'i'), '\mwhere\M.*$', '', 'i') as what
      from statements
  )
  select count(*), array_agg(distinct name) filter (
           where what !~* case when adds then '\mcreated_by_(user|app_connection)_id\M'
                               else '\m(updated|deleted)_by_(user|app_connection)_id\s*=' end
              -- Falling back on the last one is a guess.
              or what ~* 'coalesce\([^)]*,\s*(\w+\.)?updated_by_user_id')
    into v_statements, v_silent
    from written;
  perform pg_temp.must('WH-7 the search finds the statements', v_statements >= 21);
  if exists (select unnest(v_silent) except select unnest(v_nobody)) then
    raise exception 'WH-7 FAILED: these change a customer and say nothing of who did it: %',
      (select string_agg(s.name, ', ') from (select unnest(v_silent) except select unnest(v_nobody)) as s(name));
  end if;
  perform pg_temp.must('WH-7 and the list holds no function that is gone or speaks by now',
    not exists (select unnest(v_nobody) except select unnest(v_silent)));
  raise notice 'WH-7 PASSED: every statement that changes a customer says who, or why not';
end $$;

rollback;
