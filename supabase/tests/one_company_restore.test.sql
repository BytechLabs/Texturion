-- [D334] One company's records come back from a copy of the database
-- (supabase/migrations/20270102120000_one_company_can_be_restored.sql).
--
-- A made-up company is filled, and what its tables hold is kept aside: that is the copy.
-- Then somebody takes over the owner's sign-in and deletes, and the restore has to put
-- everything back without undoing a STOP, sending, billing twice or touching another company.
--
-- psql-runnable: every test is a DO block that RAISEs EXCEPTION on failure. One transaction,
-- rolled back. 'd334' id prefix.

\set ON_ERROR_STOP on

begin;

-- Who may ask for a restore is in support_portal.test.sql.
create or replace function support.why_not_run(p_run uuid) returns text
language sql stable set search_path = '' as $$ select null::text $$;

-- ---------------------------------------------------------------------------
-- RS-1. Nothing was forgotten: each table, column and unique rule has an answer
-- ---------------------------------------------------------------------------
do $$
declare
  v_found text;
begin
  select string_agg(c.relname, ', ' order by c.relname) into v_found
    from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and not exists (select 1 from restore.tables t where t.name = c.relname);
  if v_found is not null then
    raise exception 'RS-1: say in restore.tables whether a restore brings these back: %', v_found;
  end if;
  select string_agg(t.name, ', ') into v_found from restore.tables t where to_regclass('public.' || t.name) is null;
  if v_found is not null then raise exception 'RS-1: restore.tables names tables that are gone: %', v_found; end if;

  select string_agg(x.relname, ', ' order by x.relname) into v_found
    from pg_index i
    join pg_class x on x.oid = i.indexrelid
    join pg_class c on c.oid = i.indrelid and c.relnamespace = 'public'::regnamespace
    join restore.tables t on t.name = c.relname and t.how not in ('stays', 'stop')
   where i.indisunique and not i.indisprimary
     and not exists (select 1 from restore.uniques u where u.name = x.relname);
  if v_found is not null then
    raise exception 'RS-1: say in restore.uniques what happens when a restored row meets these: %', v_found;
  end if;
  select string_agg(u.name, ', ') into v_found from restore.uniques u where to_regclass('public.' || u.name) is null;
  if v_found is not null then raise exception 'RS-1: restore.uniques names rules that are gone: %', v_found; end if;

  select string_agg(r.table_name || '.' || r.name, ', ') into v_found from restore.columns r
   where not (r.name = any (restore.columns_of(r.table_name)));
  if v_found is not null then raise exception 'RS-1: restore.columns names columns that are gone: %', v_found; end if;

  -- Every table that is read says whose each row is.
  select string_agg(t.name, ', ') into v_found from restore.tables t
   where t.how <> 'stays' and t.name not in ('companies', 'conversation_reads', 'conversation_tags')
     and not ('company_id' = any (restore.columns_of(t.name)));
  if v_found is not null then raise exception 'RS-1: no company_id on %', v_found; end if;
end $$;

-- ---------------------------------------------------------------------------
-- RS-2. Who may run it
-- ---------------------------------------------------------------------------
do $$
declare
  v_found text;
  r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role', 'restore_job'] loop
    select string_agg(c.relname, ', ') into v_found from pg_class c
     where c.relnamespace = 'restore'::regnamespace and c.relkind in ('r', 'v')
       and has_table_privilege(r, c.oid, 'select, insert, update, delete');
    if v_found is not null then raise exception 'RS-2: % reaches %', r, v_found; end if;
    select string_agg(p.proname, ', ' order by p.proname) into v_found from pg_proc p
     where p.pronamespace = 'restore'::regnamespace and has_schema_privilege(r, 'restore', 'usage')
       and has_function_privilege(r, p.oid, 'execute');
    if v_found is distinct from (case when r = 'restore_job' then 'apply, caught_up, compare, ended, migrations_missing, opened, take, tidy, to_read, undo, what_next' end) then
      raise exception 'RS-2: % may run %', r, v_found;
    end if;
  end loop;
  select string_agg(c.relname, ', ') into v_found from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'p')
     and has_table_privilege('restore_job', c.oid, 'select, insert, update, delete');
  if v_found is not null then raise exception 'RS-2: restore_job reaches %', v_found; end if;
  if exists (select 1 from pg_roles where rolname = 'restore_job' and (rolcanlogin or rolbypassrls or rolsuper or rolcreaterole)) then
    raise exception 'RS-2: restore_job has more rights than it needs';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- The made-up company, five days ago. O owns it, A is an admin.
-- ---------------------------------------------------------------------------
create temp table people on commit drop as
  select 'd3340000-0000-4000-8000-00000000000a'::uuid as o, 'd3340000-0000-4000-8000-00000000000b'::uuid as a,
         'd3340000-0000-4000-8000-00000000000c'::uuid as h, 'd3340000-0000-4000-8000-000000000001'::uuid as co,
         'd3340000-0000-4000-8000-000000000002'::uuid as other;

insert into auth.users (id, email)
select id, mail from people, lateral (values (o, 'rs-owner@test.local'), (a, 'rs-admin@test.local'), (h, 'rs-guest@test.local')) v(id, mail);

insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at,
                              stripe_customer_id, subscription_status, away_message, created_at)
select co, 'Alder Plumbing', o, 'US', '512', now(), 'cus_d334', 'active'::public.subscription_status, 'Back at eight', now() - interval '90 days' from people
union all
select other, 'Birch Roofing', a, 'US', '512', now(), 'cus_d334_other', 'active', 'Call you back', now() - interval '90 days' from people;

insert into public.company_members (id, company_id, user_id, role, created_at)
select 'd3340000-0000-4000-8000-000000000010'::uuid, co, o, 'owner'::public.member_role, now() - interval '90 days' from people
union all select 'd3340000-0000-4000-8000-000000000011'::uuid, co, a, 'admin', now() - interval '90 days' from people
union all select 'd3340000-0000-4000-8000-000000000012'::uuid, other, a, 'owner', now() - interval '90 days' from people;

insert into public.phone_numbers (id, company_id, status, provisioning_key, country, number_e164, label)
select 'd3340000-0000-4000-8000-000000000020'::uuid, co, 'active'::public.number_status, 'd334-pk', 'US', '+15125550140', 'Front desk' from people
union all select 'd3340000-0000-4000-8000-000000000021'::uuid, other, 'active', 'd334-pk-other', 'US', '+15125550141', null from people;
insert into public.number_access (company_id, phone_number_id, principal_kind, principal, level)
select co, 'd3340000-0000-4000-8000-000000000020'::uuid, 'user', a::text, 'note' from people;

insert into public.tags (id, company_id, name)
select 'd3340000-0000-4000-8000-000000000030'::uuid, co, 'Warranty' from people
union all select 'd3340000-0000-4000-8000-000000000031'::uuid, co, 'Upstairs' from people;
insert into public.templates (id, company_id, name, body, created_by)
select 'd3340000-0000-4000-8000-000000000035'::uuid, co, 'On the way', 'See you soon', o from people;
insert into public.saved_views (id, company_id, surface, name, filters, position, created_by)
select 'd3340000-0000-4000-8000-000000000036'::uuid, co, 'conversations', 'Warranty jobs',
       '{"tag_ids": ["d3340000-0000-4000-8000-000000000030"]}', 0, o from people;

-- 41 Dana, 42 Ray, 43 Mo (erased at his request), 44 Lee (Ray's brother, added later)
insert into public.contacts (id, company_id, phone_e164, name, email, notes, address, created_by_user_id)
select 'd3340000-0000-4000-8000-000000000041'::uuid, co, '+15125550151', 'Dana Kowalski', 'dana@test.local', 'Gate code on file', '12 Elm St', o from people
union all select 'd3340000-0000-4000-8000-000000000042'::uuid, co, '+15125550152', 'Ray Osei', null, 'Two dogs', null, o from people
union all select 'd3340000-0000-4000-8000-000000000043'::uuid, co, '+15125550153', 'Mo Haddad', 'mo@test.local', null, null, o from people
union all select 'd3340000-0000-4000-8000-000000000045'::uuid, other, '+15125550151', 'Dana K', null, null, null, a from people;
insert into public.contact_phones (company_id, contact_id, phone_e164, label)
select co, 'd3340000-0000-4000-8000-000000000041'::uuid, '+15125550161', 'Work' from people
union all select co, 'd3340000-0000-4000-8000-000000000043'::uuid, '+15125550163', 'Work' from people;
insert into public.contact_tags (company_id, contact_id, tag_id)
select co, 'd3340000-0000-4000-8000-000000000041'::uuid, 'd3340000-0000-4000-8000-000000000030'::uuid from people
union all select co, 'd3340000-0000-4000-8000-000000000042'::uuid, 'd3340000-0000-4000-8000-000000000031'::uuid from people;

insert into public.conversations (id, company_id, contact_id, phone_number_id, status)
select ('d3340000-0000-4000-8000-00000000005' || n)::uuid, co, ('d3340000-0000-4000-8000-00000000004' || n)::uuid,
       'd3340000-0000-4000-8000-000000000020'::uuid, 'open'::public.conversation_status from people, generate_series(1, 3) n
union all select 'd3340000-0000-4000-8000-000000000055'::uuid, other, 'd3340000-0000-4000-8000-000000000045'::uuid,
       'd3340000-0000-4000-8000-000000000021'::uuid, 'open' from people;
insert into public.messages (id, company_id, conversation_id, direction, body, status, sent_by_user_id, telnyx_message_id)
select 'd3340000-0000-4000-8000-000000000061'::uuid, co, 'd3340000-0000-4000-8000-000000000051'::uuid, 'inbound'::public.message_direction, 'The heater leaks', 'received'::public.message_status, null::uuid, 'd334-t1' from people
union all select 'd3340000-0000-4000-8000-000000000062'::uuid, co, 'd3340000-0000-4000-8000-000000000051'::uuid, 'outbound', 'On our way', 'delivered', o, 'd334-t2' from people
union all select 'd3340000-0000-4000-8000-000000000063'::uuid, co, 'd3340000-0000-4000-8000-000000000052'::uuid, 'outbound', 'Tuesday at nine?', 'queued', o, null from people
union all select 'd3340000-0000-4000-8000-000000000064'::uuid, co, 'd3340000-0000-4000-8000-000000000053'::uuid, 'inbound', 'Please delete my details', 'received', null, 'd334-t4' from people
union all select 'd3340000-0000-4000-8000-000000000065'::uuid, other, 'd3340000-0000-4000-8000-000000000055'::uuid, 'inbound', 'Roof looks good', 'received', null, 'd334-t5' from people;
insert into public.message_attachments (company_id, message_id, storage_path, content_type, source_url)
select co, 'd3340000-0000-4000-8000-000000000061'::uuid, 'mms-media/' || co || '/d334/0', 'image/jpeg', 'https://test.local/leak' from people;
insert into public.conversation_tags (conversation_id, tag_id) values
  ('d3340000-0000-4000-8000-000000000051'::uuid, 'd3340000-0000-4000-8000-000000000030'::uuid);

insert into public.tasks (id, company_id, conversation_id, message_id, title, description, created_by_user_id, assigned_user_id, due_at)
select 'd3340000-0000-4000-8000-000000000071'::uuid, co, 'd3340000-0000-4000-8000-000000000051'::uuid,
       'd3340000-0000-4000-8000-000000000061'::uuid, 'Replace the valve', 'Bring the 3/4 inch', o, a, now() + interval '2 days' from people
union all select 'd3340000-0000-4000-8000-000000000072'::uuid, co, 'd3340000-0000-4000-8000-000000000052'::uuid, null, 'Quote the boiler', '', o, o, null from people;
insert into public.task_comments (id, company_id, task_id, author_user_id, body)
select 'd3340000-0000-4000-8000-000000000075'::uuid, co, 'd3340000-0000-4000-8000-000000000071'::uuid, a, 'Parts are in the van' from people;
insert into public.task_links (company_id, kind, from_task_id, to_task_id)
select co, 'parent', 'd3340000-0000-4000-8000-000000000071'::uuid, 'd3340000-0000-4000-8000-000000000072'::uuid from people;
insert into public.scheduled_messages (id, company_id, conversation_id, body, send_at, clock_timezone, clock_source, status, expires_at, created_by, origin)
select 'd3340000-0000-4000-8000-000000000076'::uuid, co, 'd3340000-0000-4000-8000-000000000051'::uuid, 'See you tomorrow',
       now() + interval '1 day', 'America/Chicago', 'company', 'pending', now() + interval '2 days', o, 'human' from people;
insert into public.quotes (id, company_id, conversation_id, contact_id, amount_cents, currency, description, status, expires_at, created_by, auto_remind, next_reminder_at)
select 'd3340000-0000-4000-8000-000000000077'::uuid, co, 'd3340000-0000-4000-8000-000000000051'::uuid, 'd3340000-0000-4000-8000-000000000041'::uuid,
       42000, 'usd', 'New valve', 'sent', now() + interval '9 days', o, true, now() + interval '3 days' from people;
insert into public.usage_events (company_id, message_id, type, quantity, channel, unit)
select co, 'd3340000-0000-4000-8000-000000000062'::uuid, 'sms_outbound', 1, d.channel, d.unit
  from people, (select 'sms' as channel, 'segment' as unit) d;
insert into public.opt_outs (company_id, phone_e164, source)
select co, '+15125550170', 'stop_keyword' from people;
insert into public.appointment_reminder_rules (company_id, offset_minutes, body, enabled, created_by)
select co, 60, 'See you in an hour', true, o from people;
insert into public.api_keys (company_id, name, token_prefix, token_hash, scopes, created_by)
select co, 'Old key', 'lnx_sample0', repeat('a', 64), '{contacts:read}', o from people;
insert into public.email_ledger (company_id, email_key) select co, 'd334-welcome' from people;

-- Everything above is older than the break-in.
set local session_replication_role = replica;
update public.record_activity set occurred_at = now() - interval '5 days' where company_id in (select co from people);
update public.audit_log set occurred_at = now() - interval '5 days' where company_id in (select co from people);
update public.task_events set created_at = now() - interval '5 days' where company_id in (select co from people);
do $$
declare
  c record;
begin
  for c in select a.attrelid::regclass as t, a.attname from pg_attribute a join restore.tables x on a.attrelid = ('public.' || x.name)::regclass
            where x.how is distinct from 'stays' and a.attname in ('created_at', 'updated_at') and not a.attisdropped
              and a.attrelid in (select b.attrelid from pg_attribute b where b.attname = 'company_id') loop
    execute format('update %s set %I = now() - interval ''5 days'' where company_id in (select co from people) and %I >= now()', c.t, c.attname, c.attname);
  end loop;
end $$;
set local session_replication_role = origin;

-- ---------------------------------------------------------------------------
-- The copy, and how a restore is run here
-- ---------------------------------------------------------------------------
create temp table copy (table_name text, key text, record jsonb) on commit drop;
insert into copy select t.name, r.key, r.record
  from restore.tables t, people, restore.rows_of(people.co, t.name) r where t.how <> 'stays';
create temp table other_before on commit drop as
  select t.name, r.key, r.record from restore.tables t, people, restore.rows_of(people.other, t.name) r where t.how <> 'stays';

create function pg_temp.restored(p_unsure_too boolean default false, p_from interval default '1 hour') returns uuid
language plpgsql as $f$
declare
  v_run uuid;
begin
  select restore.start(co, now() - p_from - interval '1 hour', now() - p_from, now() + interval '1 hour', array[o]) into v_run from people;
  perform restore.caught_up(v_run, restore.version());
  update restore.runs set unsure_too = p_unsure_too where id = v_run;
  perform restore.take(v_run, c.table_name, jsonb_agg(jsonb_build_object('key', c.key, 'record', c.record)))
     from copy c group by c.table_name;
  perform restore.compare(v_run);
  update restore.runs set approved_at = now() where id = v_run;
  perform restore.apply(v_run);
  return v_run;
end $f$;

create function pg_temp.undone(p_run uuid) returns void language plpgsql as $f$
begin
  update restore.runs set undo_asked_at = now() where id = p_run;
  perform restore.undo(p_run);
end $f$;

-- What differs between the copy and what is here now, as 'table.column'.
create function pg_temp.differs() returns text language sql as $f$
  select string_agg(distinct d, ', ' order by d) from (
    select c.table_name || case when l.key is null then ' is missing' else '.' || k end as d
      from copy c cross join people
      left join lateral (select r.key, r.record from restore.rows_of(people.co, c.table_name) r where r.key = c.key) l on true
      left join lateral (select k from jsonb_object_keys(c.record) k
                          where l.record->k is distinct from c.record->k and k <> 'updated_at') k on true
     where l.key is null or k is not null) x;
$f$;

do $$ begin
  if pg_temp.differs() is not null then raise exception 'RS-0: the copy is not what is here: %', pg_temp.differs(); end if;
end $$;

-- ---------------------------------------------------------------------------
-- RS-3. Every row is gone, as after "Delete forever" on the whole workspace
-- ---------------------------------------------------------------------------
savepoint gone;
do $$
declare
  v_run uuid;
  v_found text;
begin
  update public.companies set deleted_at = now(), purge_after = now() where id = (select co from people);
  update public.companies set purge_after = now() - interval '1 second' where id = (select co from people);
  for i in 1 .. 500 loop
    exit when (select (public.purge_workspace_step(co, 500)->>'done')::boolean from people);
  end loop;
  perform public.anonymize_purged_workspace(co) from people;
  if exists (select 1 from public.messages where company_id = (select co from people)) then raise exception 'RS-3: nothing was deleted'; end if;

  delete from public.state_transition_outbox where company_id = (select co from people);
  v_run := pg_temp.restored();
  v_found := pg_temp.differs();
  -- All that is different: what would send, ring, bill or wait comes back switched off, and the
  -- number that went back to the phone company is a released one.
  if v_found is distinct from
     'appointment_reminder_rules.enabled, companies.stripe_customer_id, '
     'messages.status, phone_numbers.released_at, phone_numbers.status, quotes.next_reminder_at, '
     'quotes.reminded_at, '
     'scheduled_messages.canceled_at, scheduled_messages.status, tasks.reminders_off, usage_events.stripe_reported_at' then
    raise exception 'RS-3: %', v_found;
  end if;
  if (select status from public.messages where id = 'd3340000-0000-4000-8000-000000000063') is distinct from 'failed' then
    raise exception 'RS-3: a text that was waiting to go out still is';
  end if;
  if exists (select 1 from public.usage_events where company_id = (select co from people) and stripe_reported_at is null) then
    raise exception 'RS-3: usage would be billed again';
  end if;
  if exists (select 1 from public.api_keys where company_id = (select co from people)) then raise exception 'RS-3: a key came back'; end if;
  if exists (select 1 from public.state_transition_outbox where company_id = (select co from people)) then
    raise exception 'RS-3: another program would be told';
  end if;
  if (select last_number from public.task_counters where company_id = (select co from people)) < 2 then
    raise exception 'RS-3: a new task would get an old number';
  end if;
  -- It is a workspace again.
  insert into public.messages (company_id, conversation_id, direction, body, status)
  select co, 'd3340000-0000-4000-8000-000000000052', 'inbound', 'Are you still there?', 'received' from people;
  if (select counts->'messages'->>'gone' from restore.runs where id = v_run) is distinct from '4' then
    raise exception 'RS-3: the preview counts wrong: %', (select counts from restore.runs where id = v_run);
  end if;
  -- And empty again, labels included, apart from the text that came since.
  perform pg_temp.undone(v_run);
  if exists (select 1 from public.conversation_tags where conversation_id = 'd3340000-0000-4000-8000-000000000051')
     or (select count(*) from public.messages where company_id = (select co from people)) is distinct from 1 then
    raise exception 'RS-3: it was not taken back';
  end if;
end $$;
rollback to savepoint gone;

-- ---------------------------------------------------------------------------
-- RS-4. A break-in, and everything else that went on meanwhile
-- ---------------------------------------------------------------------------
savepoint hacked;
do $$
declare
  p people;
  v_other uuid;
begin
  select * into p from people;
  -- The admin, whose sign-in was not taken over: changes that stay.
  update public.contacts set notes = 'Three dogs', updated_by_user_id = p.a where id = 'd3340000-0000-4000-8000-000000000042';
  insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before)
  values (p.co, p.a, 'template.deleted', 'template', 'd3340000-0000-4000-8000-000000000035', '{}');
  update public.templates set deleted_at = now() where id = 'd3340000-0000-4000-8000-000000000035';
  -- Mo asked to be erased, and the admin did it.
  perform public.api_contact_erasure(p.co, 'd3340000-0000-4000-8000-000000000043', '{}', p.a);
  for i in 1 .. 20 loop
    exit when not exists (select 1 from public.api_customer_erasure_batch(p.co, 'd3340000-0000-4000-8000-000000000043', 10));
    perform public.api_purge_trash_item(b.kind, b.id)
       from public.api_customer_erasure_batch(p.co, 'd3340000-0000-4000-8000-000000000043', 10) b;
  end loop;
  if not public.api_finish_customer_erasure(p.co, 'd3340000-0000-4000-8000-000000000043') then
    raise exception 'RS-4: the erasure did not finish';
  end if;
  -- A customer said STOP since, and one who had said it is texted again by the hacker.
  insert into public.opt_outs (company_id, phone_e164, source) values (p.co, '+15125550152', 'stop_keyword');
  update public.opt_outs set revoked_at = now() where company_id = p.co and phone_e164 = '+15125550170';

  -- The hacker, in the owner's account.
  perform public.api_trash_conversations(p.co, p.o, array['d3340000-0000-4000-8000-000000000051']::uuid[], null);
  perform public.api_purge_trash_item('conversation', 'd3340000-0000-4000-8000-000000000051', p.o, p.co, null);
  update public.contacts set deleted_at = now(), deleted_by_user_id = p.o, updated_by_user_id = p.o
   where id = 'd3340000-0000-4000-8000-000000000041';
  perform public.api_purge_trash_item('contact', 'd3340000-0000-4000-8000-000000000041', p.o, p.co, null);
  update public.contacts set name = 'Nobody', updated_by_user_id = p.o where id = 'd3340000-0000-4000-8000-000000000042';
  delete from public.tags where id = 'd3340000-0000-4000-8000-000000000030';
  update public.companies set name = 'Closed for good', away_message = 'Call somebody else' where id = p.co;
  insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
  values (p.co, p.o, 'settings.changed', 'company', p.co::text, '{"name": "Alder Plumbing"}', '{"name": "Closed for good"}');
  -- A friend of the hacker joins and is made the owner, and money goes to them.
  insert into public.company_members (id, company_id, user_id, role)
  values ('d3340000-0000-4000-8000-000000000013', p.co, p.h, 'member');
  update public.company_members set role = 'admin' where id = 'd3340000-0000-4000-8000-000000000010';
  update public.company_members set role = 'owner' where id = 'd3340000-0000-4000-8000-000000000013';
  update public.companies set owner_user_id = p.h, backup_owner_user_id = p.h where id = p.co;
  insert into public.stripe_connect_accounts (company_id, stripe_account_id, country, created_by)
  values (p.co, 'acct_d334', 'US', p.o);

  -- Since then: the same label was made again, and a new task took a number.
  insert into public.tags (id, company_id, name) values ('d3340000-0000-4000-8000-000000000039', p.co, 'warranty');
  insert into public.contact_tags (company_id, contact_id, tag_id)
  values (p.co, 'd3340000-0000-4000-8000-000000000042', 'd3340000-0000-4000-8000-000000000039');
end $$;

create temp table hacked_rows on commit drop as
  select t.name, r.key, r.record from restore.tables t, people, restore.rows_of(people.co, t.name) r where t.how <> 'stays';

do $$
declare
  p people;
  v_run uuid;
  v_row record;
  v_found text;
begin
  select * into p from people;
  v_run := pg_temp.restored();

  -- What the hacker deleted is back, with everything that belongs to it.
  select * into v_row from public.contacts where id = 'd3340000-0000-4000-8000-000000000041';
  if v_row.name is distinct from 'Dana Kowalski' or v_row.notes is distinct from 'Gate code on file' or v_row.deleted_at is not null or v_row.purged_at is not null then
    raise exception 'RS-4: Dana is not back: %', to_jsonb(v_row);
  end if;
  if not exists (select 1 from public.contact_phones where contact_id = v_row.id and phone_e164 = '+15125550161') then raise exception 'RS-4: her work number is not back'; end if;
  select * into v_row from public.conversations where id = 'd3340000-0000-4000-8000-000000000051';
  if v_row.deleted_at is not null or v_row.purged_at is not null then raise exception 'RS-4: her conversation is not back'; end if;
  if (select string_agg(body, ' / ' order by id) from public.messages where conversation_id = v_row.id) is distinct from 'The heater leaks / On our way' then
    raise exception 'RS-4: her texts are not back';
  end if;
  if not exists (select 1 from public.message_attachments where message_id = 'd3340000-0000-4000-8000-000000000061') then raise exception 'RS-4: her photo is not back'; end if;
  select * into v_row from public.tasks where id = 'd3340000-0000-4000-8000-000000000071';
  if v_row.title is distinct from 'Replace the valve' or v_row.deleted_at is not null or not v_row.reminders_off then raise exception 'RS-4: the task is not back: %', to_jsonb(v_row); end if;
  if not exists (select 1 from public.task_comments where task_id = v_row.id and body = 'Parts are in the van') then raise exception 'RS-4: the comment is not back'; end if;
  if not exists (select 1 from public.record_activity where record_id = v_row.id and payload->>'title' = 'Replace the valve') then
    raise exception 'RS-4: the history has no words';
  end if;

  -- Changed by the hacker: the old value. By the admin: the new one.
  select * into v_row from public.contacts where id = 'd3340000-0000-4000-8000-000000000042';
  if v_row.name is distinct from 'Ray Osei' or v_row.notes is distinct from 'Three dogs' then raise exception 'RS-4: Ray is %', to_jsonb(v_row); end if;
  select * into v_row from public.companies where id = p.co;
  if v_row.name is distinct from 'Alder Plumbing' then raise exception 'RS-4: the company is called %', v_row.name; end if;
  -- The log doesn't say who changed this one, so the preview only counts it.
  if v_row.away_message is distinct from 'Call somebody else' then raise exception 'RS-4: a change nobody is named for was undone'; end if;
  if not exists (select 1 from restore.rows where run_id = v_run and table_name = 'companies' and unsure = '{away_message}') then raise exception 'RS-4: the preview does not count it'; end if;

  -- The owner is the owner again, and the friend is out.
  if v_row.owner_user_id is distinct from p.o or v_row.backup_owner_user_id is not null then raise exception 'RS-4: the owner is %', v_row.owner_user_id; end if;
  select string_agg(user_id || ' ' || role || case when deactivated_at is null then '' else ' off' end, ', ' order by user_id) into v_found
    from public.company_members where company_id = p.co;
  if v_found is distinct from p.o || ' owner, ' || p.a || ' admin, ' || p.h || ' member off' then raise exception 'RS-4: the team is %', v_found; end if;
  if exists (select 1 from public.stripe_connect_accounts where company_id = p.co) then raise exception 'RS-4: money still goes to the hacker'; end if;

  -- What somebody else deleted stays deleted, and Mo stays erased.
  if (select deleted_at from public.templates where id = 'd3340000-0000-4000-8000-000000000035') is null then raise exception 'RS-4: the admin''s delete was undone'; end if;
  if exists (select 1 from public.contacts where id = 'd3340000-0000-4000-8000-000000000043' and (name is not null or email is not null or erasure_completed_at is null)) then raise exception 'RS-4: Mo is back'; end if;
  if exists (select 1 from public.contact_phones where contact_id = 'd3340000-0000-4000-8000-000000000043') then raise exception 'RS-4: Mo''s number is back'; end if;
  if exists (select 1 from public.messages where id = 'd3340000-0000-4000-8000-000000000064' and body is distinct from '') then raise exception 'RS-4: Mo''s text is back'; end if;
  if exists (select 1 from public.record_activity where company_id = p.co and payload::text like '%Mo Haddad%')
     or exists (select 1 from public.audit_log where company_id = p.co and (before::text || after::text) like '%Mo Haddad%') then
    raise exception 'RS-4: Mo''s name is back';
  end if;

  -- The label that was made again is used, and nobody has it twice.
  if (select count(*) from public.tags where company_id = p.co) is distinct from 2 then raise exception 'RS-4: the label is there twice'; end if;
  if not exists (select 1 from public.contact_tags where contact_id = 'd3340000-0000-4000-8000-000000000041' and tag_id = 'd3340000-0000-4000-8000-000000000039')
     or not exists (select 1 from public.conversation_tags where conversation_id = 'd3340000-0000-4000-8000-000000000051' and tag_id = 'd3340000-0000-4000-8000-000000000039') then
    raise exception 'RS-4: Dana lost her label';
  end if;

  -- The do-not-text list has everybody who was ever on it.
  if (select count(*) from public.opt_outs where company_id = p.co and revoked_at is null) is distinct from 2 then raise exception 'RS-4: a STOP was undone'; end if;

  -- And back: everything as it was before the restore, apart from that list and the reminders.
  perform pg_temp.undone(v_run);
  select string_agg(distinct d, ', ') into v_found from (
    select coalesce(b.name, n.name) || case when b.key is null then ' has more' when n.key is null then ' has less'
             else ': ' || (select string_agg(k, ' ') from jsonb_object_keys(b.record) k where b.record->k is distinct from n.record->k) end as d
      from hacked_rows b
      full join (select t.name, r.key, r.record from restore.tables t, restore.rows_of(p.co, t.name) r where t.how is distinct from 'stays') n
        on n.name = b.name and n.key = b.key
     where n.record is distinct from b.record) x;
  if v_found is distinct from 'opt_outs: revoked_at, tasks: reminders_off' then raise exception 'RS-4: after undoing: %', v_found; end if;
end $$;
rollback to savepoint hacked;

-- ---------------------------------------------------------------------------
-- RS-5. Things that exist twice
-- ---------------------------------------------------------------------------
savepoint twice;
do $$
declare
  p people;
  v_run uuid;
  v_row record;
  v_found text;
begin
  select * into p from people;
  -- Everything Ray had is gone without a trace, and he was added again.
  delete from public.tasks where id = 'd3340000-0000-4000-8000-000000000072';
  delete from public.messages where conversation_id = 'd3340000-0000-4000-8000-000000000052';
  delete from public.conversations where id = 'd3340000-0000-4000-8000-000000000052';
  delete from public.contact_tags where contact_id = 'd3340000-0000-4000-8000-000000000042';
  delete from public.contacts where id = 'd3340000-0000-4000-8000-000000000042';
  delete from public.saved_views where company_id = p.co;
  delete from public.templates where company_id = p.co;
  insert into public.contacts (id, company_id, phone_e164, name, notes) values ('d3340000-0000-4000-8000-000000000049', p.co, '+15125550152', 'Ray O.', 'Call after five');
  insert into public.conversations (id, company_id, contact_id, phone_number_id, status)
  values ('d3340000-0000-4000-8000-000000000059', p.co, 'd3340000-0000-4000-8000-000000000049', 'd3340000-0000-4000-8000-000000000020', 'open');
  insert into public.tasks (id, company_id, conversation_id, title, created_by_user_id)
  values ('d3340000-0000-4000-8000-000000000079', p.co, 'd3340000-0000-4000-8000-000000000059', 'New one', p.a);
  set local session_replication_role = replica;
  update public.tasks set number = (select (record->>'number')::bigint from copy where table_name = 'tasks' and key = 'd3340000-0000-4000-8000-000000000072')
   where id = 'd3340000-0000-4000-8000-000000000079';
  set local session_replication_role = origin;
  insert into public.templates (company_id, name, body, created_by) values (p.co, 'on the way', 'Ten minutes', p.a);
  insert into public.saved_views (company_id, surface, name, filters, position, created_by) values (p.co, 'conversations', 'Warranty jobs', '{}', 0, p.a);

  v_run := pg_temp.restored();
  select * into v_row from public.contacts where company_id = p.co and phone_e164 = '+15125550152';
  if v_row.id is distinct from 'd3340000-0000-4000-8000-000000000049' or v_row.name is distinct from 'Ray O.'
     or v_row.notes is distinct from E'Call after five\nTwo dogs\nRay Osei' then raise exception 'RS-5: Ray is %', to_jsonb(v_row); end if;
  select string_agg(id || ' ' || contact_id || case when closed_at is null then ' open' else ' closed' end, ', ' order by id) into v_found
    from public.conversations where contact_id = v_row.id;
  if v_found is distinct from 'd3340000-0000-4000-8000-000000000052 d3340000-0000-4000-8000-000000000049 closed, '
                              'd3340000-0000-4000-8000-000000000059 d3340000-0000-4000-8000-000000000049 open' then
    raise exception 'RS-5: his conversations are %', v_found;
  end if;
  if not exists (select 1 from public.contact_tags where contact_id = v_row.id and tag_id = 'd3340000-0000-4000-8000-000000000031') then raise exception 'RS-5: his label is lost'; end if;
  if (select count(distinct number) from public.tasks where company_id = p.co) is distinct from 3 then raise exception 'RS-5: two tasks have one number'; end if;
  if (select number from public.tasks where id = 'd3340000-0000-4000-8000-000000000072') is distinct from (select max(number) from public.tasks where company_id = p.co) then
    raise exception 'RS-5: the task that came back did not get the next number';
  end if;
  select string_agg(name, ', ' order by lower(name)) into v_found from public.templates where company_id = p.co;
  if v_found is distinct from 'on the way, On the way 2' then raise exception 'RS-5: the saved replies are %', v_found; end if;
  select string_agg(name, ', ' order by name) into v_found from public.saved_views where company_id = p.co;
  if v_found is distinct from 'Warranty jobs, Warranty jobs 2' then raise exception 'RS-5: the saved views are %', v_found; end if;

  -- Somebody works on with what came back. Undoing leaves that, and what it stands on.
  insert into public.messages (company_id, conversation_id, direction, body, status)
  values (p.co, 'd3340000-0000-4000-8000-000000000052', 'note', 'Called him back', null);
  perform pg_temp.undone(v_run);
  if not exists (select 1 from public.messages where conversation_id = 'd3340000-0000-4000-8000-000000000052' and body = 'Called him back')
     or not exists (select 1 from public.conversations where id = 'd3340000-0000-4000-8000-000000000052') then
    raise exception 'RS-5: undoing took away somebody''s work';
  end if;
  if exists (select 1 from public.tasks where id = 'd3340000-0000-4000-8000-000000000072') then raise exception 'RS-5: the task was not taken back'; end if;
end $$;
rollback to savepoint twice;

-- ---------------------------------------------------------------------------
-- RS-6. What it refuses
-- ---------------------------------------------------------------------------
create function pg_temp.refuses(p_what text, p_sql text, p_says text) returns void language plpgsql as $f$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm not like p_says then raise exception '%: another reason: %', p_what, sqlerrm; end if;
    return;
  end;
  raise exception '% was allowed', p_what;
end $f$;

savepoint refused;
do $$
declare
  p people;
  v_run uuid;
begin
  select * into p from people;
  select restore.start(p.co, now() - interval '2 hours', now() - interval '1 hour', now(), array[p.o]) into v_run;
  perform restore.caught_up(v_run, restore.version());
  perform pg_temp.refuses('RS-6 a second restore of the same company',
    format('select restore.start(%L, now(), now(), now(), array[%L]::uuid[])', p.co, p.o), '%restore_runs_one_at_a_time%');
  perform pg_temp.refuses('RS-6 a row of another company',
    format('select restore.take(%L, ''messages'', %L)', v_run, (select jsonb_agg(jsonb_build_object('key', b.key, 'record', b.record)) from other_before b where b.name = 'messages')),
    '%belongs to another company%');
  perform pg_temp.refuses('RS-6 a table that does not come back', format('select * from restore.rows_of(%L, ''api_keys'')', p.co), '%is not read%');
  perform pg_temp.refuses('RS-6 a preview of nothing', format('select restore.compare(%L)', v_run), '%no such company%');
  perform restore.take(v_run, 'companies', (select jsonb_agg(jsonb_build_object('key', c.key, 'record', c.record)) from copy c where c.table_name = 'companies'));
  perform pg_temp.refuses('RS-6 restoring without a preview', format('select restore.apply(%L)', v_run), '%has no preview%');
  perform restore.compare(v_run);
  perform pg_temp.refuses('RS-6 restoring without a yes', format('select restore.apply(%L)', v_run), '%nobody approved%');
  update restore.runs set approved_at = now(), version = 'another' where id = v_run;
  perform pg_temp.refuses('RS-6 restoring after a release', format('select restore.apply(%L)', v_run), '%changed since the preview%');
  perform restore.compare(v_run);
  if (select approved_at from restore.runs where id = v_run) is not null then raise exception 'RS-6: the yes was for another preview'; end if;
  perform pg_temp.refuses('RS-6 undoing what was not done', format('select restore.undo(%L)', v_run), '%was not applied%');
end $$;
rollback to savepoint refused;

-- ---------------------------------------------------------------------------
-- RS-7. Later
-- ---------------------------------------------------------------------------
savepoint later;
do $$
declare
  v_run uuid := pg_temp.restored();
begin
  if exists (select 1 from restore.rows where run_id = v_run and put is not null) then
    raise exception 'RS-7: a restore with nothing to do did something: %', (select string_agg(table_name || ' ' || what, ', ') from restore.rows where run_id = v_run and put is not null);
  end if;
  perform pg_temp.refuses('RS-7 undoing that nobody asked for', format('select restore.undo(%L)', v_run), '%nobody asked%');
  perform restore.tidy();
  if not exists (select 1 from restore.rows where run_id = v_run) then raise exception 'RS-7: it was forgotten too early'; end if;
  update restore.runs set applied_at = now() - interval '8 days', undo_asked_at = now() where id = v_run;
  perform pg_temp.refuses('RS-7 undoing after seven days', format('select restore.undo(%L)', v_run), '%too old%');
  perform restore.tidy();
  if exists (select 1 from restore.rows where run_id = v_run) then raise exception 'RS-7: old texts are still kept'; end if;
end $$;
rollback to savepoint later;
do $$
declare
  v_run uuid := pg_temp.restored();
begin
  update restore.runs set back_to = now() - interval '91 days', undo_asked_at = now() where id = v_run;
  perform pg_temp.refuses('RS-7 undoing with a copy we promised to forget', format('select restore.undo(%L)', v_run), '%too old%');
  perform restore.tidy();
  if exists (select 1 from restore.rows where run_id = v_run) then raise exception 'RS-7: a copy is kept for more than 90 days'; end if;
end $$;
rollback to savepoint later;

-- ---------------------------------------------------------------------------
-- RS-9. Somebody the hacker let in, through the functions the product uses
-- ---------------------------------------------------------------------------
create function pg_temp.friend_joins(p_role public.member_role) returns void language sql as $f$
  insert into public.company_members (id, company_id, user_id, role)
  select 'd3340000-0000-4000-8000-000000000013', co, h, p_role from people;
$f$;
create function pg_temp.erase(p_contact uuid, p_who uuid) returns void language plpgsql as $f$
declare
  v_co uuid := (select co from people);
begin
  perform public.api_contact_erasure(v_co, p_contact, '{}', p_who);
  for i in 1 .. 20 loop
    exit when not exists (select 1 from public.api_customer_erasure_batch(v_co, p_contact, 10));
    perform public.api_purge_trash_item(b.kind, b.id) from public.api_customer_erasure_batch(v_co, p_contact, 10) b;
  end loop;
  if not public.api_finish_customer_erasure(v_co, p_contact) then raise exception 'the erasure did not finish'; end if;
end $f$;
-- Everything up to the yes.
create function pg_temp.approved() returns uuid language plpgsql as $f$
declare
  v_run uuid;
begin
  select restore.start(co, now() - interval '2 hours', now() - interval '1 hour', now() + interval '1 hour', array[o]) into v_run from people;
  perform restore.caught_up(v_run, restore.version());
  perform restore.take(v_run, c.table_name, jsonb_agg(jsonb_build_object('key', c.key, 'record', c.record)))
     from copy c group by c.table_name;
  perform restore.compare(v_run);
  perform restore.approve(v_run, (select counts from restore.runs where id = v_run));
  return v_run;
end $f$;

savepoint friend;
do $$
declare
  p people;
  v_run uuid;
  v_found text;
begin
  select * into p from people;
  perform pg_temp.friend_joins('member');
  perform public.api_offer_ownership(p.co, p.o, 'd3340000-0000-4000-8000-000000000013');
  if public.api_accept_ownership(p.co, p.h)->>'outcome' is distinct from 'accepted' then
    raise exception 'RS-9: the handover did not happen';
  end if;
  insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after) values
    (p.co, p.h, 'ownership.transferred', 'company', p.co::text, '{"owner_member_id": "x"}', '{"owner_member_id": "y", "kind": "offer"}'),
    -- An admin, who has nothing to do with it, changed something of the workspace.
    (p.co, p.a, 'billing.module_changed', 'company', p.co::text, '{}', '{"module": "x", "enabled": true}');
  -- The friend deletes, edits, and has customers pay them.
  update public.contacts set deleted_at = now(), deleted_by_user_id = p.h, updated_by_user_id = p.h where id = 'd3340000-0000-4000-8000-000000000041';
  update public.contacts set name = 'Gone', updated_by_user_id = p.h where id = 'd3340000-0000-4000-8000-000000000042';
  insert into public.stripe_connect_accounts (company_id, stripe_account_id, country, created_by) values (p.co, 'acct_d334', 'US', p.h);
  -- The crew is put out.
  update public.company_members set deactivated_at = now() where id = 'd3340000-0000-4000-8000-000000000011';
  insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
  values (p.co, p.h, 'member.deactivated', 'member', 'd3340000-0000-4000-8000-000000000011', '{"active": true}', '{"active": false}');

  -- What the preview says about the team, and who is on it afterwards.
  v_run := pg_temp.approved();
  select string_agg(t.user_id || ' ' || t.role || case when t.active then '' else ' off' end || case when t.owns then ' owns' else '' end, ', ' order by t.user_id)
    into v_found from restore.team_after(v_run) t;
  if v_found is distinct from p.o || ' owner owns, ' || p.a || ' admin, ' || p.h || ' admin off'
     and v_found is distinct from p.o || ' owner owns, ' || p.a || ' admin, ' || p.h || ' member off' then
    raise exception 'RS-9: the preview of the team is %', v_found;
  end if;
  perform restore.apply(v_run);
  if (select owner_user_id from public.companies where id = p.co) is distinct from p.o then raise exception 'RS-9: the friend still owns it'; end if;
  select string_agg(user_id || ' ' || role || case when deactivated_at is null then '' else ' off' end, ', ' order by user_id) into v_found
    from public.company_members where company_id = p.co;
  if v_found is distinct from p.o || ' owner, ' || p.a || ' admin, ' || p.h || ' member off' then raise exception 'RS-9: the team is %', v_found; end if;
  if exists (select 1 from public.contacts where company_id = p.co and (deleted_at is not null or name = 'Gone')) then
    raise exception 'RS-9: what the friend did stayed';
  end if;
  if exists (select 1 from public.stripe_connect_accounts where company_id = p.co) then raise exception 'RS-9: money still goes to the friend'; end if;
  -- Whoever ran it a week ago hears about big changes, and the friend doesn't.
  if (select string_agg(user_id::text, ',' order by user_id) from public.workspace_leaders where company_id = p.co and stopped_at is null)
     is distinct from p.o || ',' || p.a then raise exception 'RS-9: the wrong people hear about big changes'; end if;
end $$;
rollback to savepoint friend;

-- ---------------------------------------------------------------------------
-- RS-10. What was prepared doesn't go out, and no new way in stays
-- ---------------------------------------------------------------------------
do $$
declare
  p people;
  v_run uuid;
  v_found text;
begin
  select * into p from people;
  perform pg_temp.friend_joins('admin');
  insert into public.scheduled_messages (id, company_id, conversation_id, body, send_at, clock_timezone, clock_source, status, expires_at, created_by, origin)
  values ('d3340000-0000-4000-8000-0000000000f6', p.co, 'd3340000-0000-4000-8000-000000000051', 'Pay here instead', now() + interval '1 day', 'America/Chicago', 'company', 'pending', now() + interval '2 days', p.o, 'human'),
         ('d3340000-0000-4000-8000-0000000000f7', p.co, 'd3340000-0000-4000-8000-000000000052', 'See you at ten', now() + interval '1 day', 'America/Chicago', 'company', 'pending', now() + interval '2 days', p.a, 'human');
  update public.scheduled_messages set body = 'Changed', updated_at = now() where id = 'd3340000-0000-4000-8000-000000000076';
  insert into public.appointment_reminder_rules (company_id, offset_minutes, body, enabled, created_by) values (p.co, 30, 'Pay here instead', true, p.o);
  insert into public.number_access (company_id, phone_number_id, principal_kind, principal, level)
  values (p.co, 'd3340000-0000-4000-8000-000000000020', 'user', p.h::text, 'text');
  insert into public.blocked_senders (company_id, phone_e164, blocked_by) values (p.co, '+15125550151', p.o), (p.co, '+15125550190', p.a);
  insert into public.api_keys (company_id, name, token_prefix, token_hash, scopes, created_by, created_at)
  values (p.co, 'New key', 'lnx_sample1', repeat('b', 64), '{contacts:read}', p.o, now());
  insert into public.webhook_endpoints (company_id, url, secret, events, created_by)
  select p.co, 'https://test.local/hook', 'shown once', '{contact.created}', p.o;
  update public.api_keys set created_at = now() - interval '5 days' where company_id = p.co and name = 'Old key';
  insert into public.quotes (id, company_id, conversation_id, contact_id, amount_cents, currency, description, status, expires_at, created_by, auto_remind, next_reminder_at)
  select ('d3340000-0000-4000-8000-0000000000' || id)::uuid, p.co, 'd3340000-0000-4000-8000-000000000052', 'd3340000-0000-4000-8000-000000000042', 1, 'usd', 'Pay here instead', 'sent',
         now() + interval '9 days', by_whom, true, now() + interval '3 days' from (values ('f8', p.o), ('f9', p.a)) v (id, by_whom);
  v_run := pg_temp.restored(true);

  if (select string_agg(right(id::text, 2), ',' order by id) from public.quotes where company_id = p.co and next_reminder_at is not null) is distinct from '77,f9' then
    raise exception 'RS-10: the wrong quotes remind by themselves';
  end if;
  select string_agg(x->>'body', ', ') into v_found from jsonb_array_elements(public.api_claim_due_scheduled_messages(now() + interval '25 hours', 50)) x;
  if v_found is distinct from 'See you at ten' then raise exception 'RS-10: these go out: %', v_found; end if;
  select string_agg(offset_minutes || ' ' || enabled, ', ' order by offset_minutes) into v_found from public.appointment_reminder_rules where company_id = p.co;
  if v_found is distinct from '30 false, 60 true' then raise exception 'RS-10: the reminders are %', v_found; end if;
  if exists (select 1 from public.number_access where company_id = p.co and principal = p.h::text) then raise exception 'RS-10: the friend may use the number'; end if;
  if (select string_agg(phone_e164, ',') from public.blocked_senders where company_id = p.co) is distinct from '+15125550190' then raise exception 'RS-10: a customer is still blocked'; end if;
  if (select string_agg(name, ',') from public.api_keys where company_id = p.co and revoked_at is null) is distinct from 'Old key' then raise exception 'RS-10: the new key still opens'; end if;
  if exists (select 1 from public.webhook_endpoints where company_id = p.co and active) then raise exception 'RS-10: records are still sent away'; end if;
  if (select counts->'scheduled_messages'->>'switched_off' from restore.runs where id = v_run) is distinct from '2' then
    raise exception 'RS-10: the preview does not say so: %', (select counts from restore.runs where id = v_run);
  end if;
end $$;
rollback to savepoint friend;

-- ---------------------------------------------------------------------------
-- RS-11. Somebody who asked to be erased stays erased, whenever it happened
-- ---------------------------------------------------------------------------
do $$
declare
  p people;
  v_run uuid;
begin
  select * into p from people;
  -- The hacker put Mo in the Trash, and then Mo asked to be erased.
  update public.contacts set deleted_at = now(), deleted_by_user_id = p.o where id = 'd3340000-0000-4000-8000-000000000043';
  insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id) values (p.co, p.o, 'record.deleted', 'contact', 'd3340000-0000-4000-8000-000000000043');
  perform pg_temp.erase('d3340000-0000-4000-8000-000000000043', p.a);
  v_run := pg_temp.restored(true);
  if exists (select 1 from public.contacts where id = 'd3340000-0000-4000-8000-000000000043' and (name is not null or erasure_completed_at is null))
     or exists (select 1 from public.messages where id = 'd3340000-0000-4000-8000-000000000064' and body is distinct from '') then
    raise exception 'RS-11: Mo is back';
  end if;
end $$;
rollback to savepoint friend;
do $$
declare
  p people;
  v_run uuid;
  v_said jsonb;
begin
  select * into p from people;
  -- Between the preview and the restore: it has to be looked at again, and then Mo stays erased.
  delete from public.messages where id = 'd3340000-0000-4000-8000-000000000064';
  v_run := pg_temp.approved();
  perform pg_temp.erase('d3340000-0000-4000-8000-000000000043', p.a);
  v_said := restore.apply(v_run);
  if v_said->'look_again' is distinct from 'true' or exists (select 1 from public.messages where id = 'd3340000-0000-4000-8000-000000000064') then
    raise exception 'RS-11: something else than what was approved was written: %', v_said;
  end if;
  begin
    perform restore.approve(v_run, '{}');
    raise exception 'RS-11: other numbers were approved';
  exception when others then
    if sqlerrm not like '%another one by now%' then raise; end if;
  end;
  perform restore.approve(v_run, (select counts from restore.runs where id = v_run));
  perform restore.apply(v_run);
  if exists (select 1 from public.messages where id = 'd3340000-0000-4000-8000-000000000064') then raise exception 'RS-11: Mo''s text is back'; end if;
end $$;
rollback to savepoint friend;
-- Rows that only hold his number or his name.
insert into public.blocked_senders (company_id, phone_e164, blocked_by) select co, '+15125550153', a from people;
insert into public.payment_requests (id, company_id, conversation_id, contact_id, amount_cents, currency, description, status, expires_at, created_by)
select 'd3340000-0000-4000-8000-0000000000c1', co, 'd3340000-0000-4000-8000-000000000053', 'd3340000-0000-4000-8000-000000000043', 500, 'usd', 'Mo Haddad boiler', 'requested', now() + interval '5 days', o from people;
insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, after, occurred_at)
select co, o, 'payments.request_sent', 'payment_request', 'd3340000-0000-4000-8000-0000000000c1', '{"description": "Mo Haddad boiler"}', now() - interval '5 days' from people;
create temp table copy_before on commit drop as select * from copy;
truncate copy;
insert into copy select t.name, r.key, r.record from restore.tables t, people, restore.rows_of(people.co, t.name) r where t.how <> 'stays';
do $$
declare
  p people;
  v_before bigint;
  v_found text;
begin
  select * into p from people;
  perform pg_temp.erase('d3340000-0000-4000-8000-000000000043', p.a);
  create temp table traces on commit drop as
    select t.name, r.key from restore.tables t, restore.rows_of(p.co, t.name) r
     where t.how <> 'stays' and (r.record::text like '%Mo Haddad%' or r.record::text like '%5550153%' or r.record::text like '%5550163%' or r.record::text like '%mo@test%');
  perform pg_temp.restored(true);
  select string_agg(distinct t.name, ', ') into v_found from restore.tables t, restore.rows_of(p.co, t.name) r
   where t.how <> 'stays' and (r.record::text like '%Mo Haddad%' or r.record::text like '%5550153%' or r.record::text like '%5550163%' or r.record::text like '%mo@test%')
     and not exists (select 1 from traces b where b.name = t.name and b.key = r.key);
  if v_found is not null then raise exception 'RS-11: Mo is named again in %', v_found; end if;
end $$;
rollback to savepoint friend;

-- ---------------------------------------------------------------------------
-- RS-12. Only deleted, merged, or already in the Trash
-- ---------------------------------------------------------------------------
do $$
declare
  p people;
  v_run uuid;
  v_found text;
begin
  select * into p from people;
  -- The admin writes something down, then the hacker deletes her: what the admin wrote stays.
  update public.contacts set notes = 'New gate code', updated_by_user_id = p.a where id = 'd3340000-0000-4000-8000-000000000041';
  update public.contacts set deleted_at = now(), deleted_by_user_id = p.o, updated_by_user_id = p.o where id = 'd3340000-0000-4000-8000-000000000041';
  -- The admin closed the conversation before the hacker deleted it.
  update public.conversations set status = 'closed', closed_at = now() - interval '90 minutes' where id = 'd3340000-0000-4000-8000-000000000052';
  perform public.api_trash_conversations(p.co, p.o, array['d3340000-0000-4000-8000-000000000052']::uuid[], null);
  v_run := pg_temp.restored();
  select name || ' / ' || notes || ' / ' || coalesce(deleted_at::text, 'here') into v_found from public.contacts where id = 'd3340000-0000-4000-8000-000000000041';
  if v_found is distinct from 'Dana Kowalski / New gate code / here' then raise exception 'RS-12: Dana is %', v_found; end if;
  select status || ' ' || coalesce(deleted_at::text, 'here') into v_found from public.conversations where id = 'd3340000-0000-4000-8000-000000000052';
  if v_found is distinct from 'closed here' then raise exception 'RS-12: the conversation is %', v_found; end if;
  perform pg_temp.undone(v_run);
  if (select deleted_at from public.contacts where id = 'd3340000-0000-4000-8000-000000000041') is null then raise exception 'RS-12: it was not taken back'; end if;
end $$;
rollback to savepoint friend;
do $$
declare
  p people;
  v_run uuid;
  v_found text;
begin
  select * into p from people;
  -- Ray is merged into Dana: afterwards each of them has their own number, label and conversation.
  if public.api_merge_contacts(p.co, 'd3340000-0000-4000-8000-000000000042', 'd3340000-0000-4000-8000-000000000041', p.o)->>'outcome' is distinct from 'merged' then
    raise exception 'RS-12: they were not merged';
  end if;
  v_run := pg_temp.restored();
  if exists (select 1 from public.contact_phones cp join public.contacts c on c.company_id = cp.company_id and c.phone_e164 = cp.phone_e164 where cp.company_id = p.co) then
    raise exception 'RS-12: a number belongs to two customers';
  end if;
  select string_agg(c.name || ' ' || c.phone_e164 || ' ' || (select count(*) from public.contact_tags t where t.contact_id = c.id)
                    || ' ' || (select string_agg(v.status::text, ',') from public.conversations v where v.contact_id = c.id), ' / ' order by c.name) into v_found
    from public.contacts c where c.company_id = p.co and c.merged_into is null and c.id in ('d3340000-0000-4000-8000-000000000041', 'd3340000-0000-4000-8000-000000000042');
  if v_found is distinct from 'Dana Kowalski +15125550151 1 open / Ray Osei +15125550152 1 open' then raise exception 'RS-12: after the merge: %', v_found; end if;
  perform pg_temp.undone(v_run);
  if (select merged_into from public.contacts where id = 'd3340000-0000-4000-8000-000000000042') is null
     or not exists (select 1 from public.contact_phones where company_id = p.co and phone_e164 = '+15125550152') then
    raise exception 'RS-12: the merge was not put back';
  end if;
end $$;
rollback to savepoint friend;
-- Ray was in the Trash when the copy was made, and somebody empties it.
update public.contacts set deleted_at = now() - interval '20 days', deleted_by_user_id = a from people where id = 'd3340000-0000-4000-8000-000000000042';
truncate copy;
insert into copy select t.name, r.key, r.record from restore.tables t, people, restore.rows_of(people.co, t.name) r where t.how <> 'stays';
do $$
declare
  p people;
  v_left interval;
begin
  select * into p from people;
  perform public.api_purge_trash_item('contact', 'd3340000-0000-4000-8000-000000000042', p.o, p.co, null);
  perform pg_temp.restored();
  select deleted_at - (now() - interval '20 days') into v_left from public.contacts
   where id = 'd3340000-0000-4000-8000-000000000042' and name = 'Ray Osei' and purged_at is null;
  -- Two hours later than it was: it has as many days left as it had.
  if v_left is distinct from interval '2 hours' then raise exception 'RS-12: Ray is not back in the Trash: %', v_left; end if;
end $$;
rollback to savepoint friend;
do $$
declare
  p people;
begin
  select * into p from people;
  -- A task whose message somebody else deleted comes back without it.
  delete from public.tasks where id = 'd3340000-0000-4000-8000-000000000071';
  delete from public.messages where id = 'd3340000-0000-4000-8000-000000000061';
  insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id)
  values (p.co, p.a, 'record.purged', 'message', 'd3340000-0000-4000-8000-000000000061'), (p.co, p.o, 'record.purged', 'task', 'd3340000-0000-4000-8000-000000000071');
  perform pg_temp.restored();
  if not exists (select 1 from public.tasks where id = 'd3340000-0000-4000-8000-000000000071' and message_id is null) then raise exception 'RS-12: the task is not back'; end if;
  if exists (select 1 from public.messages where id = 'd3340000-0000-4000-8000-000000000061') then raise exception 'RS-12: the admin''s delete was undone'; end if;
end $$;
rollback to savepoint friend;

-- ---------------------------------------------------------------------------
-- RS-13. Nothing is paid, emailed or notified twice
-- ---------------------------------------------------------------------------
insert into public.messaging_registrations (company_id, kind, status, sole_proprietor, telnyx_id, submitted_at)
select co, 'brand', 'submitted', true, 'd334-brand', now() - interval '20 days' from people;
insert into public.prepayments (company_id, stripe_session_id, plan, amount_cents, months_granted, converted_at, converted_to_plan, credit_cents)
select co, 'cs_d334', 'starter', 10000, 6, now() - interval '5 days', 'pro', 4000 from people;
insert into public.referrals (company_id, referee_company_id, code, qualified_at) select co, other, 'd334', now() - interval '40 days' from people;
update public.tasks set due_at = now() - interval '20 minutes' where id = 'd3340000-0000-4000-8000-000000000071';
truncate copy;
insert into copy select t.name, r.key, r.record from restore.tables t, people, restore.rows_of(people.co, t.name) r where t.how <> 'stays';
do $$
declare
  p people;
begin
  select * into p from people;
  delete from public.prepayments where company_id = p.co;
  delete from public.referrals where company_id = p.co;
  delete from public.messaging_registrations where company_id = p.co;
  update public.tasks set due_at = now() + interval '9 days' where id = 'd3340000-0000-4000-8000-000000000071';
  insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
  values (p.co, p.o, 'task.changed', 'task', 'd3340000-0000-4000-8000-000000000071', '{"due_at": 1}', '{"due_at": 2}');
  perform pg_temp.restored();
  if public.prepayments_awaiting_credit(50)::text like '%' || p.co || '%' then raise exception 'RS-13: a credit would be given twice'; end if;
  if exists (select 1 from public.referrals where company_id = p.co and (referrer_rewarded_at is null or referee_rewarded_at is null)) then raise exception 'RS-13: a reward would be given twice'; end if;
  if exists (select 1 from public.messaging_registrations where company_id = p.co and (otp_nudged_at is null or deactivated_at is null)) then raise exception 'RS-13: a registration would be followed up'; end if;
  if (select due_at from public.tasks where id = 'd3340000-0000-4000-8000-000000000071') > now() then raise exception 'RS-13: the old time is not back'; end if;
  if exists (select 1 from public.api_due_task_notices('due', now() - interval '1 hour', now(), 50, 50) where company_id = p.co)
     or exists (select 1 from public.api_due_task_notices('overdue', now() - interval '1 hour', now(), 50, 50) where company_id = p.co) then
    raise exception 'RS-13: somebody would be told of a time that has passed';
  end if;
end $$;
rollback to savepoint friend;

-- ---------------------------------------------------------------------------
-- RS-14. Undoing loses nothing
-- ---------------------------------------------------------------------------
do $$
declare
  p people;
  v_run uuid;
begin
  select * into p from people;
  update public.contacts set phone_e164 = '+15125550199', updated_by_user_id = p.o where id = 'd3340000-0000-4000-8000-000000000041';
  insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
  values (p.co, p.o, 'contact.changed', 'contact', 'd3340000-0000-4000-8000-000000000041', '{"phone_e164": "1"}', '{"phone_e164": "2"}');
  insert into public.lead_sources (id, company_id, name) values ('d3340000-0000-4000-8000-0000000000e1', p.co, 'Flyer');
  update public.phone_numbers set lead_source_id = 'd3340000-0000-4000-8000-0000000000e1' where id = 'd3340000-0000-4000-8000-000000000020';
  delete from public.task_comments where task_id = 'd3340000-0000-4000-8000-000000000072';
  delete from public.tasks where id = 'd3340000-0000-4000-8000-000000000072';
  v_run := pg_temp.restored(true);
  -- Since then: her number belongs to somebody else, a source is gone, a file is on the task.
  insert into public.contacts (company_id, phone_e164, name) values (p.co, '+15125550199', 'Somebody new');
  delete from public.lead_sources where id = 'd3340000-0000-4000-8000-0000000000e1';
  insert into public.attachments (company_id, owner_type, owner_id, storage_path, uploaded_by_user_id)
  values (p.co, 'task', 'd3340000-0000-4000-8000-000000000072', 'co/note.jpg', p.a);
  perform pg_temp.undone(v_run);
  if (select phone_e164 from public.contacts where id = 'd3340000-0000-4000-8000-000000000041') is distinct from '+15125550151' then raise exception 'RS-14: Dana is lost'; end if;
  if exists (select 1 from public.phone_numbers n where n.company_id = p.co and n.lead_source_id is not null
                and not exists (select 1 from public.lead_sources l where l.id = n.lead_source_id)) then raise exception 'RS-14: a number points at nothing'; end if;
  if not exists (select 1 from public.tasks where id = 'd3340000-0000-4000-8000-000000000072') then raise exception 'RS-14: a file lost its task'; end if;
end $$;
rollback to savepoint friend;

-- ---------------------------------------------------------------------------
-- RS-15. Rows that point into another company don't get there
-- ---------------------------------------------------------------------------
do $$
declare
  p people;
  v_run uuid;
  v_text jsonb;
  v_found text;
begin
  select * into p from people;
  select restore.start(p.co, now() - interval '2 hours', now() - interval '1 hour', now() + interval '1 hour', array[p.o]) into v_run;
  perform restore.caught_up(v_run, restore.version());
  perform restore.take(v_run, c.table_name, jsonb_agg(jsonb_build_object('key', c.key, 'record', c.record))) from copy c group by c.table_name;
  select record into v_text from copy where table_name = 'messages' and key = 'd3340000-0000-4000-8000-000000000061';
  perform restore.take(v_run, 'conversation_reads', jsonb_build_array(jsonb_build_object(
    'key', 'd3340000-0000-4000-8000-000000000055|' || p.a,
    'record', jsonb_build_object('conversation_id', 'd3340000-0000-4000-8000-000000000055', 'user_id', p.a, 'last_read_at', now() + interval '5 years'))));
  perform restore.take(v_run, 'conversation_tags', jsonb_build_array(jsonb_build_object(
    'key', 'd3340000-0000-4000-8000-000000000055|d3340000-0000-4000-8000-000000000030',
    'record', jsonb_build_object('conversation_id', 'd3340000-0000-4000-8000-000000000055', 'tag_id', 'd3340000-0000-4000-8000-000000000030', 'created_at', now()))));
  perform restore.take(v_run, 'messages', jsonb_build_array(jsonb_build_object(
    'key', 'd3340000-0000-4000-8000-0000000000aa',
    'record', v_text || '{"id": "d3340000-0000-4000-8000-0000000000aa", "conversation_id": "d3340000-0000-4000-8000-000000000055", "telnyx_message_id": "d334-t9"}')));
  perform pg_temp.refuses('RS-15 a row under another name', format('select restore.take(%L, ''messages'', %L)', v_run,
    jsonb_build_array(jsonb_build_object('key', 'd3340000-0000-4000-8000-0000000000ab', 'record', v_text))), '%called something else%');
  perform restore.compare(v_run);
  perform restore.approve(v_run, (select counts from restore.runs where id = v_run));
  perform restore.apply(v_run);
  if exists (select 1 from public.messages where conversation_id = 'd3340000-0000-4000-8000-000000000055' and company_id is distinct from p.other)
     or exists (select 1 from public.conversation_tags where conversation_id = 'd3340000-0000-4000-8000-000000000055')
     or exists (select 1 from public.conversation_reads where conversation_id = 'd3340000-0000-4000-8000-000000000055' and last_read_at > now()) then
    raise exception 'RS-15: something got into another company';
  end if;
end $$;
rollback to savepoint friend;

-- ---------------------------------------------------------------------------
-- RS-16. A deleted task comes back with its notes, and one a colleague deleted stays in the Trash
-- ---------------------------------------------------------------------------
update public.messages set task_id = 'd3340000-0000-4000-8000-000000000071' where id = 'd3340000-0000-4000-8000-000000000062';
truncate copy;
insert into copy select t.name, r.key, r.record from restore.tables t, people, restore.rows_of(people.co, t.name) r where t.how <> 'stays';
do $$
declare
  p people;
  v_task public.tasks%rowtype;
begin
  select * into p from people;
  perform public.delete_task(p.co, 'd3340000-0000-4000-8000-000000000071', p.o);
  perform public.api_purge_trash_item('task', 'd3340000-0000-4000-8000-000000000071', p.o, p.co, null);
  perform public.delete_task(p.co, 'd3340000-0000-4000-8000-000000000072', p.a);
  if (select title from public.tasks where id = 'd3340000-0000-4000-8000-000000000071') is distinct from 'Removed'
     or (select task_id from public.messages where id = 'd3340000-0000-4000-8000-000000000062') is not null then
    raise exception 'RS-16: the task was not emptied';
  end if;
  perform pg_temp.restored();
  select * into v_task from public.tasks where id = 'd3340000-0000-4000-8000-000000000071';
  if v_task.title is not distinct from 'Removed' or v_task.deleted_at is not null or v_task.trashed_at is not null or v_task.purged_at is not null then
    raise exception 'RS-16: the task is not back: %', to_jsonb(v_task);
  end if;
  if not exists (select 1 from public.task_comments where task_id = v_task.id and body = 'Parts are in the van') then raise exception 'RS-16: its comment is not back'; end if;
  if (select task_id from public.messages where id = 'd3340000-0000-4000-8000-000000000062') is distinct from v_task.id then
    raise exception 'RS-16: its note is not on it';
  end if;
  if not exists (select 1 from public.trashed_tasks(p.co, null) where id = 'd3340000-0000-4000-8000-000000000072') then
    raise exception 'RS-16: the colleague''s is not in the Trash any more';
  end if;
end $$;
rollback to savepoint friend;

-- ---------------------------------------------------------------------------
-- RS-17. The job's steps, in order and one restore at a time
-- ---------------------------------------------------------------------------
do $$
declare
  p people;
  v_run uuid;
  v_other uuid;
  v_found jsonb;
begin
  select * into p from people;
  select restore.start(p.co, now() - interval '2 hours', now() - interval '1 hour', now(), array[p.o]),
         restore.start(p.other, now() - interval '2 hours', now() - interval '1 hour', now(), array[p.o]) into v_run, v_other;
  v_found := restore.what_next(v_run, 'one');
  if v_found->>'do' is distinct from 'open' or (v_found->>'back_to')::timestamptz is distinct from date_trunc('second', now() - interval '2 hours') then
    raise exception 'RS-17: the first step is %', v_found;
  end if;
  perform pg_temp.refuses('RS-17 a second one meanwhile', format('select restore.what_next(%L, ''two'')', v_other), '%one is being worked on%');
  perform pg_temp.refuses('RS-17 a later copy', format('select restore.opened(%L, now())', v_run), '%can''t be read from a copy of%');
  -- Only a weekly copy is left, and it lacks a migration at first.
  perform restore.opened(v_run, now() - interval '3 days');
  perform pg_temp.refuses('RS-17 a copy with other migrations', format('select restore.caught_up(%L, ''1 x'')', v_run), '%has other migrations%');
  perform pg_temp.refuses('RS-17 reading it all the same', format('select restore.take(%L, ''companies'', ''[]'')', v_run), '%is not being read%');
  perform restore.caught_up(v_run, restore.version());
  perform restore.take(v_run, c.table_name, jsonb_agg(jsonb_build_object('key', c.key, 'record', c.record))) from copy c group by c.table_name;
  perform restore.compare(v_run);
  perform restore.ended(v_run);
  if restore.what_next(v_run, 'one')->>'do' is distinct from 'compare' then raise exception 'RS-17: nobody can have it compared again'; end if;
  perform restore.ended(v_run, 'It stopped');
  if (select problem from restore.runs where id = v_run) is distinct from 'It stopped' then raise exception 'RS-17: nobody hears why it stopped'; end if;
  perform restore.approve(v_run, (select counts from restore.runs where id = v_run));
  if restore.what_next(v_run, 'one')->>'do' is distinct from 'write' then raise exception 'RS-17: what was approved is not written'; end if;
  perform restore.ended(v_run);
  -- A release goes out before it is written: a new copy, and a new look at the numbers.
  update restore.runs set copy_version = '1 x' where id = v_run;
  perform pg_temp.refuses('RS-17 comparing with an older copy', format('select restore.compare(%L)', v_run), '%has other migrations%');
  if restore.what_next(v_run, 'one')->>'do' is distinct from 'open' then raise exception 'RS-17: the old copy is used'; end if;
  if (select approved_at from restore.runs where id = v_run) is not null then raise exception 'RS-17: the old numbers are still approved'; end if;
  perform restore.opened(v_run, now() - interval '3 days');
  if exists (select 1 from restore.rows where run_id = v_run) then raise exception 'RS-17: rows of two copies are mixed'; end if;
  perform restore.ended(v_run);
  update restore.runs set state = 'undone' where id = v_run;
  perform pg_temp.refuses('RS-17 one that is done', format('select restore.what_next(%L, ''two'')', v_run), '%nothing to do%');
  -- One whose job died doesn't stand in the way for ever.
  update restore.runs set working_since = now() - interval '5 hours' where id = v_run;
  perform restore.what_next(v_other, 'one');
end $$;
rollback to savepoint friend;

-- ---------------------------------------------------------------------------
-- RS-18. Taking a restore back sends nothing, names nobody who was erased, and survives a release
-- ---------------------------------------------------------------------------
do $$
declare
  p people;
  v_run uuid;
  v_found text;
begin
  select * into p from people;
  insert into public.scheduled_messages (id, company_id, conversation_id, body, send_at, clock_timezone, clock_source, status, expires_at, created_by, origin)
  values ('d3340000-0000-4000-8000-0000000000f6', p.co, 'd3340000-0000-4000-8000-000000000051', 'Pay here instead', now() + interval '1 day', 'America/Chicago', 'company', 'pending', now() + interval '2 days', p.o, 'human');
  insert into public.appointment_reminder_rules (company_id, offset_minutes, body, enabled, created_by) values (p.co, 30, 'Pay here instead', true, p.o);
  insert into public.quotes (id, company_id, conversation_id, contact_id, amount_cents, currency, description, status, expires_at, created_by, auto_remind, next_reminder_at)
  values ('d3340000-0000-4000-8000-0000000000f8', p.co, 'd3340000-0000-4000-8000-000000000052', 'd3340000-0000-4000-8000-000000000042', 1, 'usd', 'Pay here instead', 'sent',
          now() + interval '9 days', p.o, true, now() + interval '3 days');
  update public.companies set deleted_at = now(), purge_after = now() + interval '30 days' where id = p.co;
  v_run := pg_temp.restored(true);
  update restore.runs set applied_at = now() - interval '3 days' where id = v_run;
  perform pg_temp.undone(v_run);
  if (select purge_after from public.companies where id = p.co) is distinct from now() + interval '33 days' then
    raise exception 'RS-18: it is erased on %', (select purge_after from public.companies where id = p.co);
  end if;
  update public.companies set deleted_at = null, purge_after = null where id = p.co;
  select string_agg(x->>'body', ', ') into v_found from jsonb_array_elements(public.api_claim_due_scheduled_messages(now() + interval '25 hours', 50)) x;
  if v_found is distinct from 'See you tomorrow' then raise exception 'RS-18: these go out: %', v_found; end if;
  if exists (select 1 from public.appointment_reminder_rules where company_id = p.co and offset_minutes = 30 and enabled) then raise exception 'RS-18: a reminder goes out'; end if;
  if exists (select 1 from public.quotes where id = 'd3340000-0000-4000-8000-0000000000f8' and next_reminder_at is not null) then raise exception 'RS-18: a quote reminds by itself'; end if;
end $$;
rollback to savepoint friend;
do $$
declare
  p people;
  v_run uuid;
  v_found text;
begin
  select * into p from people;
  update public.contacts set address = '7 Oak Ave' where id = 'd3340000-0000-4000-8000-000000000042';
  perform public.api_merge_contacts(p.co, 'd3340000-0000-4000-8000-000000000042', 'd3340000-0000-4000-8000-000000000041', p.o);
  insert into public.contacts (id, company_id, phone_e164, name) values ('d3340000-0000-4000-8000-000000000046', p.co, '+15125550156', 'Ida');
  insert into public.blocked_senders (company_id, phone_e164, blocked_by) values (p.co, '+15125550153', p.o), (p.co, '+15125550156', p.o), (p.co, '+15125550190', p.o);
  v_run := pg_temp.restored(true);
  if exists (select 1 from public.blocked_senders where company_id = p.co) then raise exception 'RS-18: a customer is still blocked'; end if;
  perform pg_temp.erase('d3340000-0000-4000-8000-000000000041', p.a);
  perform pg_temp.erase('d3340000-0000-4000-8000-000000000042', p.a);
  perform pg_temp.erase('d3340000-0000-4000-8000-000000000043', p.a);
  perform pg_temp.erase('d3340000-0000-4000-8000-000000000046', p.a);
  create temp table traces on commit drop as
    select t.name, r.key from restore.tables t, restore.rows_of(p.co, t.name) r
     where t.how <> 'stays' and r.record::text ~ '555015[123]|5550161|5550163|Kowalski|Osei|Haddad|Oak Ave';
  perform pg_temp.undone(v_run);
  select string_agg(distinct t.name, ', ') into v_found from restore.tables t, restore.rows_of(p.co, t.name) r
   where t.how <> 'stays' and r.record::text ~ '555015[123]|5550161|5550163|Kowalski|Osei|Haddad|Oak Ave'
     and not exists (select 1 from traces b where b.name = t.name and b.key = r.key);
  if v_found is not null then raise exception 'RS-18: an erased customer is named again in %', v_found; end if;
  if (select string_agg(phone_e164, ',') from public.blocked_senders where company_id = p.co) is distinct from '+15125550190' then
    raise exception 'RS-18: what the restore took away is not back';
  end if;
end $$;
rollback to savepoint friend;
update public.contacts set name = 'Pay here' where id = 'd3340000-0000-4000-8000-000000000041';
insert into public.blocked_senders (company_id, phone_e164, blocked_by) select co, '+15125550190', o from people;
insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
select co, o, 'contact.changed', 'contact', 'd3340000-0000-4000-8000-000000000041', '{"name": "1"}', '{"name": "2"}' from people;
delete from public.tasks where id = 'd3340000-0000-4000-8000-000000000072';
create temp table undone_run on commit drop as select pg_temp.restored(true) as id;
set constraints all immediate;
alter table public.contacts add column sample_new text not null default 'new', drop column first_identification_sent_at;
alter table public.tasks add column sample_new integer;
alter table public.blocked_senders add column sample_new integer not null default 7;
update public.contacts set sample_new = 'mine' where id = 'd3340000-0000-4000-8000-000000000041';
do $$
declare
  v_row record;
begin
  perform pg_temp.undone(id) from undone_run;
  select name, sample_new into v_row from public.contacts where id = 'd3340000-0000-4000-8000-000000000041';
  if v_row.name is distinct from 'Pay here' then raise exception 'RS-18: after a release nothing was taken back: %', v_row.name; end if;
  if v_row.sample_new is distinct from 'mine' then raise exception 'RS-18: a new column lost its value'; end if;
  if exists (select 1 from public.tasks where id = 'd3340000-0000-4000-8000-000000000072') then raise exception 'RS-18: a task stayed'; end if;
  if (select sample_new from public.blocked_senders where phone_e164 = '+15125550190' and company_id = (select co from people)) is distinct from 7 then
    raise exception 'RS-18: a row that comes back has no value in a new column';
  end if;
end $$;
rollback to savepoint friend;

-- ---------------------------------------------------------------------------
-- RS-19. Whom the owner erased themselves, another company's file, and giving one up
-- ---------------------------------------------------------------------------
do $$
declare
  p people;
  v_run uuid;
  v_file jsonb;
begin
  select * into p from people;
  perform pg_temp.erase('d3340000-0000-4000-8000-000000000042', p.o);
  perform pg_temp.erase('d3340000-0000-4000-8000-000000000043', p.o);
  perform pg_temp.refuses('RS-19 writing before the owner was asked', 'select pg_temp.approved()', '%nobody asked the owner%');
  select restore.start(p.co, now() - interval '2 hours', now() - interval '1 hour', now() + interval '1 hour', array[p.o]) into v_run;
  perform restore.caught_up(v_run, restore.version());
  select jsonb_build_array(jsonb_build_object('key', c.key, 'record', c.record || jsonb_build_object('storage_path', f.path)))
    into v_file from copy c, (select 'mms-media/' || p.other || '/roof.jpg' as path) f where c.table_name = 'message_attachments';
  perform pg_temp.refuses('RS-19 another company''s file', format('select restore.take(%L, ''message_attachments'', %L)', v_run, v_file), '%names a file of another company%');
  v_file := jsonb_set(v_file, '{0,record,storage_path}', to_jsonb('mms-media/' || p.co || '/../' || p.other || '/roof.jpg'));
  perform pg_temp.refuses('RS-19 a way round it', format('select restore.take(%L, ''message_attachments'', %L)', v_run, v_file), '%names a file of another company%');
  perform restore.take(v_run, c.table_name, jsonb_agg(jsonb_build_object('key', c.key, 'record', c.record))) from copy c group by c.table_name;
  perform restore.compare(v_run);
  if (select counts->'contacts'->>'erased_then' from restore.runs where id = v_run) is distinct from '2' then raise exception 'RS-19: the preview does not say that two were erased'; end if;
  if restore.erased_by_owner(v_run, '{+15125550163,+15125550000}') is distinct from '{+15125550000}' then raise exception 'RS-19: nobody hears that a number is wrong'; end if;
  perform pg_temp.refuses('RS-19 approving after a wrong number', format('select restore.approve(%L, counts) from restore.runs where id = %L', v_run, v_run), '%nobody asked the owner%');
  if restore.erased_by_owner(v_run, '{MO@test.local}') is distinct from '{}' or restore.erased_by_owner(v_run, '{+15125550163}') is distinct from '{}' then
    raise exception 'RS-19: Mo is not found';
  end if;
  perform restore.compare(v_run);
  perform restore.approve(v_run, (select counts from restore.runs where id = v_run));
  perform restore.apply(v_run);
  if (select string_agg(name, ',') from public.contacts where id in ('d3340000-0000-4000-8000-000000000042', 'd3340000-0000-4000-8000-000000000043')) is distinct from 'Ray Osei' then
    raise exception 'RS-19: the wrong one is back';
  end if;
  if exists (select 1 from public.contact_phones where contact_id = 'd3340000-0000-4000-8000-000000000043') then raise exception 'RS-19: Mo''s number is back'; end if;
  -- Taken back, Ray is erased again.
  perform pg_temp.undone(v_run);
  if (select name from public.contacts where id = 'd3340000-0000-4000-8000-000000000042') is not null then raise exception 'RS-19: Ray is still named'; end if;

  select restore.start(p.co, now() - interval '3 hours', now() - interval '1 hour', now() + interval '1 hour', array[p.o]) into v_run;
  perform restore.what_next(v_run, 'one');
  perform restore.what_next(v_run, 'one');
  perform pg_temp.refuses('RS-19 giving up one that is worked on', format('select restore.drop(%L)', v_run), '%can''t be given up%');
  perform restore.ended(v_run);
  perform restore.drop(v_run);
  perform restore.start(p.co, now() - interval '4 hours', now() - interval '1 hour', now() + interval '1 hour', array[p.o]);
end $$;
rollback to savepoint friend;

-- Every column that names a file is looked at.
do $$
declare
  v_found text;
begin
  select string_agg(c.table_name || '.' || c.column_name, ', ' order by 1) into v_found
    from information_schema.columns c join restore.tables t on t.name = c.table_name and t.how not in ('stays', 'add')
   where c.table_schema = 'public' and c.column_name ~ '_path$' and c.column_name not in ('storage_path', 'preview_path', 'voicemail_path', 'signup_landing_path');
  if v_found is not null then raise exception 'RS-19: these name a file too, add them to restore.files_of: %', v_found; end if;
end $$;

-- ---------------------------------------------------------------------------
-- RS-20. A customer's last activity goes by the conversations they have
-- ---------------------------------------------------------------------------
savepoint activity;
do $$
declare
  p people;
  v_run uuid;
  v_ray constant uuid := 'd3340000-0000-4000-8000-000000000042';
  v_was timestamptz;
begin
  select * into p from people;
  select c.last_activity_at into v_was from public.contacts c where c.id = v_ray;
  if v_was is null then raise exception 'RS-20: nobody wrote to Ray, so this shows nothing'; end if;
  -- Ray himself isn't touched, only what he wrote.
  delete from public.tasks where id = 'd3340000-0000-4000-8000-000000000072';
  delete from public.messages where conversation_id = 'd3340000-0000-4000-8000-000000000052';
  delete from public.conversations where id = 'd3340000-0000-4000-8000-000000000052';
  v_run := pg_temp.restored();
  if (select c.last_activity_at from public.contacts c where c.id = v_ray) is distinct from v_was then
    raise exception 'RS-20: his conversation is back, and his last activity is not';
  end if;
  perform pg_temp.undone(v_run);
  if (select c.last_activity_at from public.contacts c where c.id = v_ray) is not null then
    raise exception 'RS-20: his conversation is gone again, and he still has a last activity';
  end if;
end $$;
rollback to savepoint activity;

-- ---------------------------------------------------------------------------
-- RS-8. The other company never noticed
-- ---------------------------------------------------------------------------
do $$
declare
  v_found text;
begin
  perform pg_temp.restored(true);
  select string_agg(distinct coalesce(b.name, n.name), ', ') into v_found
    from other_before b
    full join (select t.name, r.key, r.record from restore.tables t, people, restore.rows_of(people.other, t.name) r where t.how <> 'stays') n
      on n.name = b.name and n.key = b.key
   where n.record is distinct from b.record;
  if v_found is not null then raise exception 'RS-8: another company changed: %', v_found; end if;
end $$;

rollback;
\echo 'one_company_restore: every test passed'
