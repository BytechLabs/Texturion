-- Lou's search index: what stands for a row's words, who may read it, and how
-- long it lives.
--
--   LS-1  Lou's role reads where an entry came from and its numbers, nothing else
--         in the schema, and no API role reaches the schema at all
--   LS-2  nothing is queued for a workspace where Lou is not switched on
--   LS-3  switching a workspace on queues what it has, and a new or changed row
--         is queued by itself; a change to anything but the words is not
--   LS-4  the job is handed each row once, with its words, and no words for a row
--         in the Trash or one with nothing to say
--   LS-5  an entry is kept only for a row that is still there, 256 numbers long
--   LS-6  with a pass for workspace A the role reads A's entries and none of B's
--   LS-7  an entry is read only while the person may read its row: not on a
--         hidden number, not in the Trash
--   LS-8  the nearest entry to a question comes first
--   LS-9  deleting a row deletes its entry in the same transaction, and
--         switching a workspace off drops everything kept for it
--   LS-10 only the server may run the job's functions
--   LS-11 an entry goes the moment its words change or are blanked, in the same
--         transaction and even when the queue is broken
--   LS-12 a run writes only what it still holds: not after the words changed,
--         and not after another run took the row
--   LS-13 a row that comes back from the Trash is read again
--   LS-14 workspaces take turns, and the job stops at its day's ceiling

\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email, encrypted_password, email_confirmed_at,
                        created_at, updated_at, aud, role)
values ('20000000-0000-4000-8000-000000000001', 'lou-search@test.local', '', now(),
        now(), now(), 'authenticated', 'authenticated')
on conflict (id) do nothing;

insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at,
   subscription_status, plan)
values ('20000000-0000-4000-8000-0000000000a1', 'Sample Plumbing',
        '20000000-0000-4000-8000-000000000001', 'US', '212', now(), 'active', 'pro'),
       ('20000000-0000-4000-8000-0000000000b1', 'Sample Roofing',
        '20000000-0000-4000-8000-000000000001', 'US', '213', now(), 'active', 'pro');

insert into public.contacts (id, company_id, phone_e164, name, notes)
values ('20000000-0000-4000-8000-0000000000d1', '20000000-0000-4000-8000-0000000000a1', '+15555550101',
        'Sam Rivera', 'Gate code is on the fridge'),
       ('20000000-0000-4000-8000-0000000000d2', '20000000-0000-4000-8000-0000000000a1', '+15555550102', null, null),
       ('20000000-0000-4000-8000-0000000000d9', '20000000-0000-4000-8000-0000000000b1', '+15555550109',
        'Alex Roofer', null);

insert into public.phone_numbers (id, company_id, number_e164, status, country, provisioning_key)
values ('20000000-0000-4000-8000-0000000000f1', '20000000-0000-4000-8000-0000000000a1', '+14155550321', 'active', 'US', 'lou-search-1'),
       ('20000000-0000-4000-8000-0000000000f2', '20000000-0000-4000-8000-0000000000a1', '+14155550322', 'active', 'US', 'lou-search-2');

-- e1 is on the open line f1, e2 on the line f2 that LS-7 hides, e3 goes to the Trash.
insert into public.conversations (id, company_id, contact_id, phone_number_id, deleted_at)
values ('20000000-0000-4000-8000-0000000000e1', '20000000-0000-4000-8000-0000000000a1',
        '20000000-0000-4000-8000-0000000000d1', '20000000-0000-4000-8000-0000000000f1', null),
       ('20000000-0000-4000-8000-0000000000e2', '20000000-0000-4000-8000-0000000000a1',
        '20000000-0000-4000-8000-0000000000d2', '20000000-0000-4000-8000-0000000000f2', null);

insert into public.messages (id, company_id, conversation_id, direction, body)
values ('20000000-0000-4000-8000-000000000031', '20000000-0000-4000-8000-0000000000a1',
        '20000000-0000-4000-8000-0000000000e1', 'note', 'water is coming in around the roof window'),
       ('20000000-0000-4000-8000-000000000032', '20000000-0000-4000-8000-0000000000a1',
        '20000000-0000-4000-8000-0000000000e2', 'note', 'the boiler on the closed line is leaking'),
       ('20000000-0000-4000-8000-000000000033', '20000000-0000-4000-8000-0000000000a1',
        '20000000-0000-4000-8000-0000000000e1', 'note', 'ok');

insert into public.tasks (id, company_id, title, description, created_by_user_id, deleted_at)
values ('20000000-0000-4000-8000-000000000071', '20000000-0000-4000-8000-0000000000a1', 'Fix the tap',
        'Kitchen, cold side', '20000000-0000-4000-8000-000000000001', null),
       ('20000000-0000-4000-8000-000000000073', '20000000-0000-4000-8000-0000000000a1', 'Task in the Trash',
        '', '20000000-0000-4000-8000-000000000001', now());

-- A key for this run, and a pass signed with it the way the server signs one.
insert into lou_private.pass_keys (key) values (decode(repeat('5a', 32), 'hex'));

create function pg_temp.lou_b64(b bytea) returns text language sql immutable as $$
  select translate(rtrim(replace(encode(b, 'base64'), E'\n', ''), '='), '+/', '-_')
$$;

create function pg_temp.lou_pass_for(company text, hidden text default '[]')
returns text language sql as $$
  select b.body || '.' || pg_temp.lou_b64(extensions.hmac(convert_to(b.body, 'utf8'), decode(repeat('5a', 32), 'hex'), 'sha256'))
  from (select 'v1.' || pg_temp.lou_b64(convert_to(format(
    '{"c":%s,"h":%s,"exp":%s}', to_json(company), hidden, extract(epoch from now())::bigint + 60
  ), 'utf8')) as body) b
$$;

-- 256 numbers that point along one axis, so that near and far are plain to see.
create function pg_temp.lou_axis(axis int, also int default null) returns text language sql immutable as $$
  select '[' || string_agg(case when g = axis then '1' when g = also then '0.5' else '0' end, ',' order by g) || ']'
  from generate_series(1, 256) g
$$;

-- What the job writes for one row: under the claim it was handed, or under the
-- one the queue holds now when none is named.
create function pg_temp.lou_put(company text, kind text, source text, axis int, held uuid default null)
returns integer language sql as $$
  select public.api_lou_search_put('sample-model', jsonb_build_array(jsonb_build_object(
    'company_id', company, 'kind', kind, 'source_id', source,
    'claim', coalesce(held, (select t.claim from lou_search.todo t
                              where t.company_id = company::uuid and t.kind = lou_put.kind and t.source_id = source::uuid)),
    'embedding', case when axis is null then null else pg_temp.lou_axis(axis)::jsonb end)), 0)
$$;

-- A row put in the queue and handed out, for a write that has to get as far as
-- the row itself.
create function pg_temp.lou_hand(company text, kind text, source text) returns uuid language sql as $$
  insert into lou_search.todo as t (company_id, kind, source_id, claimed_at, claim)
  values (company::uuid, kind, source::uuid, now(), gen_random_uuid())
  on conflict (company_id, kind, source_id) do update set claimed_at = now(), claim = gen_random_uuid()
  returning t.claim
$$;

-- For the rest of this file only, and rolled back with it.
do $$
begin
  execute format('grant lou_reader to %I with inherit false, set true', current_user);
end $$;

-- ===========================================================================
-- LS-1. What the role may reach.
-- ===========================================================================
do $$
declare
  cols text;
  r text;
  bad text;
begin
  select string_agg(a.attname, ', ' order by a.attname) into cols
  from pg_attribute a
  where a.attrelid = 'lou_search.entries'::regclass and a.attnum > 0 and not a.attisdropped
    and has_column_privilege('lou_reader', a.attrelid, a.attnum, 'SELECT');
  if cols is distinct from 'company_id, embedding, kind, source_id' then
    raise exception 'LS-1: lou_reader reads % of an entry', cols;
  end if;
  if has_table_privilege('lou_reader', 'lou_search.entries', 'INSERT, UPDATE, DELETE, TRUNCATE')
     or has_any_column_privilege('lou_reader', 'lou_search.todo', 'SELECT, INSERT, UPDATE')
     or has_any_column_privilege('lou_reader', 'lou_search.workspaces', 'SELECT, INSERT, UPDATE')
     or has_any_column_privilege('lou_reader', 'lou_search.spend', 'SELECT, INSERT, UPDATE') then
    raise exception 'LS-1: lou_reader can do more in lou_search than read entries';
  end if;

  -- Nothing in the schema runs with its owner's rights for the role.
  select string_agg(p.proname, ', ' order by p.proname) into bad
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'lou_search' and p.prosecdef and has_function_privilege('lou_reader', p.oid, 'EXECUTE');
  if bad is not null then
    raise exception 'LS-1: lou_reader can run % with its owner''s rights', bad;
  end if;
  if has_function_privilege('lou_reader', 'lou_search.words_of(uuid, text, uuid)', 'EXECUTE') then
    raise exception 'LS-1: lou_reader can ask for the words of any row';
  end if;

  foreach r in array array['anon', 'authenticated', 'service_role', 'authenticator'] loop
    if exists (select 1 from pg_roles where rolname = r) and has_schema_privilege(r, 'lou_search', 'USAGE') then
      raise exception 'LS-1: % can reach the search index', r;
    end if;
  end loop;

  if (select count(*) from pg_class c where c.relnamespace = 'lou_search'::regnamespace
        and c.relkind = 'r' and not c.relrowsecurity) > 0 then
    raise exception 'LS-1: a table of the search index has no row security';
  end if;
end $$;

-- ===========================================================================
-- LS-2. Lou is off: nothing is queued, whatever is written.
-- ===========================================================================
do $$
declare
  kept integer;
begin
  insert into public.tasks (company_id, title, created_by_user_id)
  values ('20000000-0000-4000-8000-0000000000a1', 'Before Lou is on', '20000000-0000-4000-8000-000000000001');
  update public.messages set body = 'water is coming in around the skylight'
   where id = '20000000-0000-4000-8000-000000000031';
  if (select count(*) from lou_search.todo) is distinct from 0 then
    raise exception 'LS-2: rows were queued for a workspace where Lou is off';
  end if;
  -- And nothing is kept for one, even when the job writes it.
  kept := pg_temp.lou_put('20000000-0000-4000-8000-0000000000a1', 'message', '20000000-0000-4000-8000-000000000031', 1);
  if kept is distinct from 0 or (select count(*) from lou_search.entries) is distinct from 0 then
    raise exception 'LS-2: an entry was kept for a workspace where Lou is off';
  end if;
end $$;

-- ===========================================================================
-- LS-3. Switched on: what is there is queued, and so is what is new or changed.
-- ===========================================================================
do $$
declare
  n integer;
begin
  n := public.api_lou_search_start('20000000-0000-4000-8000-0000000000a1');
  -- Three notes, two tasks that are not in the Trash, two contacts. No call: none has a voicemail.
  if n is distinct from 7 then
    raise exception 'LS-3: switching on queued % rows, not 7', n;
  end if;
  if (select count(*) from lou_search.todo where not backfill) is distinct from 0 then
    raise exception 'LS-3: what was already there did not go behind what is new';
  end if;
  -- Switching on again queues nothing twice.
  if public.api_lou_search_start('20000000-0000-4000-8000-0000000000a1') is distinct from 0 then
    raise exception 'LS-3: switching on twice queued rows twice';
  end if;

  insert into public.task_comments (id, company_id, task_id, author_user_id, body)
  values ('20000000-0000-4000-8000-000000000051', '20000000-0000-4000-8000-0000000000a1',
          '20000000-0000-4000-8000-000000000071', '20000000-0000-4000-8000-000000000001', 'Needs a new washer');
  if (select count(*) from lou_search.todo where kind = 'task_comment' and not backfill) is distinct from 1 then
    raise exception 'LS-3: a new comment was not queued ahead of the old rows';
  end if;

  -- A change to the words moves a row to the front. A change to anything else does not.
  update public.tasks set description = 'Kitchen, hot side' where id = '20000000-0000-4000-8000-000000000071';
  update public.contacts set email = 'sam@example.com' where id = '20000000-0000-4000-8000-0000000000d1';
  if (select backfill from lou_search.todo where source_id = '20000000-0000-4000-8000-000000000071') is distinct from false then
    raise exception 'LS-3: a task whose words changed was not queued again';
  end if;
  if (select backfill from lou_search.todo where source_id = '20000000-0000-4000-8000-0000000000d1') is distinct from true then
    raise exception 'LS-3: a contact was queued again for a change that was not to its words';
  end if;

  -- The other workspace is still off.
  insert into public.tasks (company_id, title, created_by_user_id)
  values ('20000000-0000-4000-8000-0000000000b1', 'Replace the flashing', '20000000-0000-4000-8000-000000000001');
  if (select count(*) from lou_search.todo where company_id = '20000000-0000-4000-8000-0000000000b1') is distinct from 0 then
    raise exception 'LS-3: another workspace''s row was queued';
  end if;
end $$;

-- ===========================================================================
-- LS-4. The job's turn: each row once, new rows first, with the words it has.
-- ===========================================================================
do $$
declare
  first_kind text;
  handed integer;
  again integer;
  short_words text;
  note_words text;
  task_words text;
  contact_words text;
  long_id uuid;
begin
  select kind into first_kind from public.api_lou_search_next(1, 100, 0.001);
  if first_kind is distinct from 'task_comment' then
    raise exception 'LS-4: the first row handed out was a %, not the new comment', first_kind;
  end if;

  create temp table lou_handed on commit drop as select * from public.api_lou_search_next(200, 100, 0.001);
  select count(*) into handed from lou_handed;
  select count(*) into again from public.api_lou_search_next(200, 100, 0.001);
  if handed is distinct from 7 or again is distinct from 0 then
    raise exception 'LS-4: % rows were handed out and then % again, not 7 and 0', handed, again;
  end if;
  if (select count(distinct claim) from lou_handed) is distinct from 1
     or exists (select 1 from lou_handed where claim is null) then
    raise exception 'LS-4: the rows of one run were not handed out under one claim';
  end if;

  select words into short_words from lou_handed where source_id = '20000000-0000-4000-8000-000000000033';
  select words into note_words from lou_handed where source_id = '20000000-0000-4000-8000-000000000031';
  select words into task_words from lou_handed where source_id = '20000000-0000-4000-8000-000000000071';
  select words into contact_words from lou_handed where source_id = '20000000-0000-4000-8000-0000000000d1';
  if short_words is not null then
    raise exception 'LS-4: "ok" was handed out as words worth reading';
  end if;
  if note_words is distinct from 'water is coming in around the skylight'
     or task_words is distinct from E'Fix the tap\nKitchen, hot side'
     or contact_words is distinct from E'Sam Rivera\nGate code is on the fridge' then
    raise exception 'LS-4: the words handed out are not the rows'' own: %, %, %', note_words, task_words, contact_words;
  end if;
  if (select words from lou_handed where source_id = '20000000-0000-4000-8000-0000000000d2') is not null then
    raise exception 'LS-4: a contact with no name and no notes was handed out with words';
  end if;
  if lou_search.words_of('20000000-0000-4000-8000-0000000000a1', 'task', '20000000-0000-4000-8000-000000000073') is not null
     or lou_search.words_of('20000000-0000-4000-8000-0000000000b1', 'task', '20000000-0000-4000-8000-000000000071') is not null
     or lou_search.words_of('20000000-0000-4000-8000-0000000000a1', 'quote', '20000000-0000-4000-8000-000000000071') is not null then
    raise exception 'LS-4: words were given for a row in the Trash, another workspace''s row, or a kind there is none of';
  end if;
  insert into public.messages (company_id, conversation_id, direction, body)
  values ('20000000-0000-4000-8000-0000000000a1', '20000000-0000-4000-8000-0000000000e1', 'note', repeat('long ', 1000))
  returning id into long_id;
  if char_length(lou_search.words_of('20000000-0000-4000-8000-0000000000a1', 'message', long_id)) is distinct from 2000 then
    raise exception 'LS-4: long words were not cut to what is read at once';
  end if;
end $$;

-- ===========================================================================
-- LS-5. What the job writes back.
-- ===========================================================================
do $$
declare
  kept integer;
  refused boolean := false;
begin
  -- The open line's note along axis 1, the closed line's along axis 2, the task along 3.
  kept := pg_temp.lou_put('20000000-0000-4000-8000-0000000000a1', 'message', '20000000-0000-4000-8000-000000000031', 1)
        + pg_temp.lou_put('20000000-0000-4000-8000-0000000000a1', 'message', '20000000-0000-4000-8000-000000000032', 2)
        + pg_temp.lou_put('20000000-0000-4000-8000-0000000000a1', 'task', '20000000-0000-4000-8000-000000000071', 3)
        + pg_temp.lou_put('20000000-0000-4000-8000-0000000000a1', 'contact', '20000000-0000-4000-8000-0000000000d1', 4)
        + pg_temp.lou_put('20000000-0000-4000-8000-0000000000a1', 'task_comment', '20000000-0000-4000-8000-000000000051', 5);
  if kept is distinct from 5 or (select count(*) from lou_search.entries) is distinct from 5 then
    raise exception 'LS-5: % of 5 entries were kept', kept;
  end if;
  -- Written, so no longer waiting.
  if (select count(*) from lou_search.todo where source_id in (
        '20000000-0000-4000-8000-000000000031', '20000000-0000-4000-8000-000000000071')) is distinct from 0 then
    raise exception 'LS-5: a row that was written is still waiting';
  end if;

  -- Nothing to say now: no entry, and it stops waiting.
  kept := pg_temp.lou_put('20000000-0000-4000-8000-0000000000a1', 'message', '20000000-0000-4000-8000-000000000033', null);
  if kept is distinct from 0
     or exists (select 1 from lou_search.todo where source_id = '20000000-0000-4000-8000-000000000033') then
    raise exception 'LS-5: a row with nothing to say was kept or is still waiting';
  end if;

  -- Not for a row that is not there, one in the Trash, or one of another workspace,
  -- even when the queue says the run holds it.
  kept := pg_temp.lou_put('20000000-0000-4000-8000-0000000000a1', 'message', '20000000-0000-4000-8000-0000000000ff', 6,
            pg_temp.lou_hand('20000000-0000-4000-8000-0000000000a1', 'message', '20000000-0000-4000-8000-0000000000ff'))
        + pg_temp.lou_put('20000000-0000-4000-8000-0000000000a1', 'task', '20000000-0000-4000-8000-000000000073', 6,
            pg_temp.lou_hand('20000000-0000-4000-8000-0000000000a1', 'task', '20000000-0000-4000-8000-000000000073'))
        + pg_temp.lou_put('20000000-0000-4000-8000-0000000000b1', 'task', '20000000-0000-4000-8000-000000000071', 6,
            pg_temp.lou_hand('20000000-0000-4000-8000-0000000000b1', 'task', '20000000-0000-4000-8000-000000000071'));
  if kept is distinct from 0 or (select count(*) from lou_search.entries) is distinct from 5 then
    raise exception 'LS-5: an entry was kept for a row that is gone, in the Trash or somebody else''s';
  end if;
  -- Not for a workspace where Lou is off, though the row is its own and has words.
  kept := pg_temp.lou_put('20000000-0000-4000-8000-0000000000b1', 'contact', '20000000-0000-4000-8000-0000000000d9', 6,
            pg_temp.lou_hand('20000000-0000-4000-8000-0000000000b1', 'contact', '20000000-0000-4000-8000-0000000000d9'));
  if kept is distinct from 0 or exists (select 1 from lou_search.entries where company_id = '20000000-0000-4000-8000-0000000000b1') then
    raise exception 'LS-5: an entry was kept for a workspace where Lou is off';
  end if;
  delete from lou_search.todo where source_id in (
    '20000000-0000-4000-8000-0000000000ff', '20000000-0000-4000-8000-000000000073')
    or company_id = '20000000-0000-4000-8000-0000000000b1';

  -- Not for a row the run was never handed.
  update lou_search.todo set claim = null, claimed_at = null where source_id = '20000000-0000-4000-8000-0000000000d2';
  kept := pg_temp.lou_put('20000000-0000-4000-8000-0000000000a1', 'contact', '20000000-0000-4000-8000-0000000000d1', 4, gen_random_uuid());
  if kept is distinct from 0 then
    raise exception 'LS-5: a run wrote a row under a claim it made up';
  end if;

  -- 256 numbers, no fewer.
  begin
    perform public.api_lou_search_put('sample-model', jsonb_build_array(jsonb_build_object(
      'company_id', '20000000-0000-4000-8000-0000000000a1', 'kind', 'task',
      'source_id', '20000000-0000-4000-8000-000000000071', 'embedding', '[1,0,0]'::jsonb)), 0);
  exception when others then
    refused := true;
  end;
  if refused is distinct from true then
    raise exception 'LS-5: an entry of three numbers was taken';
  end if;

end $$;

-- ===========================================================================
-- LS-6. One workspace.
-- ===========================================================================
do $$
declare
  n integer;
  rules text;
begin
  -- Exactly two rules, word for word: the one that lets a workspace's entries
  -- through, and the one that asks each entry's own row whether it may be read.
  select string_agg(p.polname || case when p.polpermissive then ' lets through ' else ' narrows to ' end
           || btrim(regexp_replace(pg_get_expr(p.polqual, p.polrelid), '\s+', ' ', 'g')), E'\n' order by p.polname)
    into rules
  from pg_policy p
  where p.polrelid = 'lou_search.entries'::regclass and p.polcmd = 'r'
    and ((select oid from pg_roles where rolname = 'lou_reader') = any (p.polroles) or 0 = any (p.polroles));
  if rules is distinct from
       'lou_reads_as_one_person narrows to CASE kind'
    || ' WHEN ''message''::text THEN (EXISTS ( SELECT 1 FROM messages seen WHERE (seen.id = entries.source_id)))'
    || ' WHEN ''task''::text THEN (EXISTS ( SELECT 1 FROM tasks seen WHERE (seen.id = entries.source_id)))'
    || ' WHEN ''contact''::text THEN (EXISTS ( SELECT 1 FROM contacts seen WHERE (seen.id = entries.source_id)))'
    || ' WHEN ''call''::text THEN (EXISTS ( SELECT 1 FROM calls seen WHERE (seen.id = entries.source_id)))'
    || ' WHEN ''task_comment''::text THEN (EXISTS ( SELECT 1 FROM task_comments seen WHERE (seen.id = entries.source_id)))'
    || ' ELSE false END'
    || E'\nlou_reads_one_workspace lets through (company_id = ( SELECT lou_company_id() AS lou_company_id))'
     or (select count(*) from pg_policy p where p.polrelid = 'lou_search.entries'::regclass) is distinct from 2 then
    raise exception 'LS-6: the rules the role reads entries by are not the two that were written: %', rules;
  end if;

  perform public.api_lou_search_start('20000000-0000-4000-8000-0000000000b1');
  n := pg_temp.lou_put('20000000-0000-4000-8000-0000000000b1', 'contact', '20000000-0000-4000-8000-0000000000d9', 1,
         pg_temp.lou_hand('20000000-0000-4000-8000-0000000000b1', 'contact', '20000000-0000-4000-8000-0000000000d9'));
  if n is distinct from 1 then
    raise exception 'LS-6: the other workspace''s entry was not kept';
  end if;

  perform set_config('lou.pass', pg_temp.lou_pass_for('20000000-0000-4000-8000-0000000000a1'), true);
  set local role lou_reader;
  select count(*) into n from lou_search.entries where company_id <> '20000000-0000-4000-8000-0000000000a1';
  reset role;
  if n is distinct from 0 then
    raise exception 'LS-6: with a pass for one workspace the role read % entries of another', n;
  end if;

  perform set_config('lou.pass', '', true);
  set local role lou_reader;
  begin
    select count(*) into n from lou_search.entries;
  exception when others then
    n := 0;
  end;
  reset role;
  if n is distinct from 0 then
    raise exception 'LS-6: with no pass the role read % entries', n;
  end if;
end $$;

-- ===========================================================================
-- LS-7. As one person: an entry is read only while its row can be.
-- ===========================================================================
do $$
declare
  seen text;
begin
  -- Nothing hidden: both notes, the task, the contact and the comment.
  perform set_config('lou.pass', pg_temp.lou_pass_for('20000000-0000-4000-8000-0000000000a1'), true);
  set local role lou_reader;
  select string_agg(right(source_id::text, 2), ' ' order by source_id::text) into seen from lou_search.entries;
  reset role;
  if seen is distinct from '31 32 51 71 d1' then
    raise exception 'LS-7: with nothing hidden the role read entries %', seen;
  end if;

  -- The second line hidden from this person: its note is gone from the search too.
  perform set_config('lou.pass',
    pg_temp.lou_pass_for('20000000-0000-4000-8000-0000000000a1', '["20000000-0000-4000-8000-0000000000f2"]'), true);
  set local role lou_reader;
  select string_agg(right(source_id::text, 2), ' ' order by source_id::text) into seen from lou_search.entries;
  reset role;
  if seen is distinct from '31 51 71 d1' then
    raise exception 'LS-7: with a number hidden the role read entries %', seen;
  end if;

  -- The Trash: a task, then the conversation a note hangs off. The task's entry
  -- goes with it. The notes' entries stay where they are and are not read.
  update public.tasks set deleted_at = now() where id = '20000000-0000-4000-8000-000000000071';
  update public.conversations set deleted_at = now() where id = '20000000-0000-4000-8000-0000000000e1';
  perform set_config('lou.pass', pg_temp.lou_pass_for('20000000-0000-4000-8000-0000000000a1'), true);
  set local role lou_reader;
  select string_agg(right(source_id::text, 2), ' ' order by source_id::text) into seen from lou_search.entries;
  reset role;
  if seen is distinct from '32 d1' then
    raise exception 'LS-7: with a task and a conversation in the Trash the role read entries %', seen;
  end if;
  if (select string_agg(right(source_id::text, 2), ' ' order by source_id::text) from lou_search.entries
       where company_id = '20000000-0000-4000-8000-0000000000a1') is distinct from '31 32 51 d1' then
    raise exception 'LS-7: the Trash did not take the task''s entry and leave the others';
  end if;
  update public.tasks set deleted_at = null where id = '20000000-0000-4000-8000-000000000071';
  update public.conversations set deleted_at = null where id = '20000000-0000-4000-8000-0000000000e1';
  -- Back from the Trash, the task waits to be read again (LS-13). Read it.
  if pg_temp.lou_put('20000000-0000-4000-8000-0000000000a1', 'task', '20000000-0000-4000-8000-000000000071', 3,
       pg_temp.lou_hand('20000000-0000-4000-8000-0000000000a1', 'task', '20000000-0000-4000-8000-000000000071')) is distinct from 1 then
    raise exception 'LS-7: a task back from the Trash could not be given its entry again';
  end if;
end $$;

-- ===========================================================================
-- LS-8. Nearest first, asked the way the server asks.
-- ===========================================================================
do $$
declare
  seen text;
  -- A question that points mostly along axis 3 (the task) and a little along 1 (the note).
  asked constant text := pg_temp.lou_axis(3, 1);
begin
  perform set_config('lou.pass', pg_temp.lou_pass_for('20000000-0000-4000-8000-0000000000a1'), true);
  set local role lou_reader;
  select string_agg(right(n.source_id::text, 2), ' ' order by n.rank) into seen
  from (
    select e.source_id, row_number() over (order by e.embedding operator(lou_search.<=>) asked::lou_search.halfvec(256)) as rank
    from lou_search.entries e
    order by rank limit 2
  ) n;
  reset role;
  if seen is distinct from '71 31' then
    raise exception 'LS-8: the nearest two entries were %, not the task and then the note', seen;
  end if;
end $$;

-- ===========================================================================
-- LS-11. An entry goes the moment its words change or are blanked.
-- ===========================================================================
do $$
declare
  v_call uuid := '20000000-0000-4000-8000-000000000091';
begin
  -- The app deletes for ever by emptying a row and keeping it. A voicemail, here.
  insert into public.calls (id, company_id, call_session_id, phone_number_id, voicemail_transcript)
  values (v_call, '20000000-0000-4000-8000-0000000000a1', 'lou-search-vm-1',
          '20000000-0000-4000-8000-0000000000f1', null);
  update public.calls set voicemail_transcript = 'please call me back about the estimate' where id = v_call;
  perform * from public.api_lou_search_next(200, 100, 0.001);
  if pg_temp.lou_put('20000000-0000-4000-8000-0000000000a1', 'call', v_call::text, 9) is distinct from 1 then
    raise exception 'LS-11: the voicemail got no entry to begin with';
  end if;

  -- The queue is broken from here: nothing can be put in it.
  alter table lou_search.todo add constraint lou_test_broken check (kind = 'nothing') not valid;

  update public.calls set voicemail_transcript = null where id = v_call;
  if exists (select 1 from lou_search.entries where source_id = v_call) then
    raise exception 'LS-11: an emptied voicemail kept its entry';
  end if;
  update public.messages set body = '' where id = '20000000-0000-4000-8000-000000000031';
  if exists (select 1 from lou_search.entries where source_id = '20000000-0000-4000-8000-000000000031') then
    raise exception 'LS-11: an emptied text kept its entry';
  end if;
  update public.contacts set name = null, notes = null where id = '20000000-0000-4000-8000-0000000000d1';
  if exists (select 1 from lou_search.entries where source_id = '20000000-0000-4000-8000-0000000000d1') then
    raise exception 'LS-11: an emptied customer kept their entry';
  end if;
  update public.task_comments set body = 'Needs a new washer and a seat' where id = '20000000-0000-4000-8000-000000000051';
  if exists (select 1 from lou_search.entries where source_id = '20000000-0000-4000-8000-000000000051') then
    raise exception 'LS-11: a comment that says something else kept the entry for what it said';
  end if;
  update public.tasks set deleted_at = now() where id = '20000000-0000-4000-8000-000000000071';
  if exists (select 1 from lou_search.entries where source_id = '20000000-0000-4000-8000-000000000071') then
    raise exception 'LS-11: a task in the Trash kept its entry';
  end if;
  -- And the rows themselves were saved, broken queue or not.
  if (select body from public.messages where id = '20000000-0000-4000-8000-000000000031') is distinct from ''
     or (select deleted_at from public.tasks where id = '20000000-0000-4000-8000-000000000071') is null then
    raise exception 'LS-11: a broken queue stopped a row from being saved';
  end if;
  -- The closed line's note was not touched and keeps its entry.
  if not exists (select 1 from lou_search.entries where source_id = '20000000-0000-4000-8000-000000000032') then
    raise exception 'LS-11: a row that did not change lost its entry';
  end if;

  alter table lou_search.todo drop constraint lou_test_broken;
end $$;

-- ===========================================================================
-- LS-12. A run writes only what it still holds.
-- LS-13. A row that comes back from the Trash is read again.
-- ===========================================================================
do $$
declare
  v_task uuid := '20000000-0000-4000-8000-000000000071';
  v_first uuid;
  v_second uuid;
  kept integer;
begin
  -- LS-13: out of the Trash, and waiting to be read.
  delete from lou_search.todo where source_id = v_task;
  update public.tasks set deleted_at = null, title = 'Gate code is 4411' where id = v_task;
  if not exists (select 1 from lou_search.todo where source_id = v_task and claim is null) then
    raise exception 'LS-13: a task that came back from the Trash is not read again';
  end if;

  -- LS-12: the first run takes it. Then its words change, and a second run takes it.
  select claim into v_first from public.api_lou_search_next(200, 100, 0.001) where source_id = v_task;
  update public.tasks set title = 'No code here' where id = v_task;
  if (select claim from lou_search.todo where source_id = v_task) is not null then
    raise exception 'LS-12: a row whose words changed is still held by the run that read the old ones';
  end if;
  -- The first run comes back before anybody else has taken the row.
  kept := pg_temp.lou_put('20000000-0000-4000-8000-0000000000a1', 'task', v_task::text, 6, v_first);
  if kept is distinct from 0 or exists (select 1 from lou_search.entries where source_id = v_task)
     or not exists (select 1 from lou_search.todo where source_id = v_task) then
    raise exception 'LS-12: a run wrote old words, or took the row out of the queue';
  end if;

  select claim into v_second from public.api_lou_search_next(200, 100, 0.001) where source_id = v_task;
  if v_second is null or v_second is not distinct from v_first then
    raise exception 'LS-12: the second run was not handed the row under a claim of its own';
  end if;
  -- The first run comes back while the second holds it.
  kept := pg_temp.lou_put('20000000-0000-4000-8000-0000000000a1', 'task', v_task::text, 6, v_first);
  if kept is distinct from 0 or (select claim from lou_search.todo where source_id = v_task) is distinct from v_second then
    raise exception 'LS-12: a run wrote a row another run holds';
  end if;
  kept := pg_temp.lou_put('20000000-0000-4000-8000-0000000000a1', 'task', v_task::text, 7, v_second);
  if kept is distinct from 1 or exists (select 1 from lou_search.todo where source_id = v_task) then
    raise exception 'LS-12: the run that holds the row could not write it';
  end if;
  -- And the first run once more, after the second is done: the newer entry stays.
  kept := pg_temp.lou_put('20000000-0000-4000-8000-0000000000a1', 'task', v_task::text, 6, v_first);
  if kept is distinct from 0
     or (select embedding::text from lou_search.entries where source_id = v_task) is distinct from pg_temp.lou_axis(7)::lou_search.halfvec(256)::text then
    raise exception 'LS-12: a slow run put old words back over new ones';
  end if;
  -- A run that names no words for a row it does not hold removes nothing.
  kept := pg_temp.lou_put('20000000-0000-4000-8000-0000000000a1', 'task', v_task::text, null, v_first);
  if not exists (select 1 from lou_search.entries where source_id = v_task) then
    raise exception 'LS-12: a run removed the entry of a row it does not hold';
  end if;
end $$;

-- ===========================================================================
-- LS-14. Workspaces take turns, and the job stops at its day's ceiling.
-- ===========================================================================
do $$
declare
  v_today date := (now() at time zone 'utc')::date;
  n integer;
  v_a integer;
  v_b integer;
  v_spent numeric;
begin
  delete from lou_search.todo;
  delete from lou_search.spend;
  perform public.api_lou_search_start('20000000-0000-4000-8000-0000000000b1');
  delete from lou_search.todo;
  insert into public.tasks (company_id, title, created_by_user_id)
  select '20000000-0000-4000-8000-0000000000a1', 'Plumbing task ' || g, '20000000-0000-4000-8000-000000000001'
    from generate_series(1, 6) g;
  insert into public.tasks (company_id, title, created_by_user_id)
  select '20000000-0000-4000-8000-0000000000b1', 'Roofing task ' || g, '20000000-0000-4000-8000-000000000001'
    from generate_series(1, 2) g;

  -- Six wait for one workspace and two for the other. Four are handed out: two each.
  select count(*) filter (where company_id = '20000000-0000-4000-8000-0000000000a1'),
         count(*) filter (where company_id = '20000000-0000-4000-8000-0000000000b1')
    into v_a, v_b
    from public.api_lou_search_next(4, 100, 0.5);
  if v_a is distinct from 2 or v_b is distinct from 2 then
    raise exception 'LS-14: % and % rows were handed out, not two for each workspace', v_a, v_b;
  end if;
  -- Paid for before they are read.
  select cents into v_spent from lou_search.spend where day = v_today;
  if v_spent is distinct from 2::numeric then
    raise exception 'LS-14: four rows at half a cent were counted as %', v_spent;
  end if;

  -- Room for one more row and no more.
  select count(*) into n from public.api_lou_search_next(200, 2.7, 0.5);
  if n is distinct from 1 then
    raise exception 'LS-14: % rows were handed out with room for one', n;
  end if;
  select count(*) into n from public.api_lou_search_next(200, 2.7, 0.5);
  if n is distinct from 0 or (select cents from lou_search.spend where day = v_today) is distinct from 2.5::numeric then
    raise exception 'LS-14: the job went past its ceiling';
  end if;

  -- A ceiling or a price that is not an amount above zero hands out nothing.
  select (select count(*) from public.api_lou_search_next(200, 0, 0.5))
       + (select count(*) from public.api_lou_search_next(200, -1, 0.5))
       + (select count(*) from public.api_lou_search_next(200, null, 0.5))
       + (select count(*) from public.api_lou_search_next(200, 'NaN', 0.5))
       + (select count(*) from public.api_lou_search_next(200, 'Infinity', 0.5))
       + (select count(*) from public.api_lou_search_next(200, 100, 0))
       + (select count(*) from public.api_lou_search_next(200, 100, -0.5))
       + (select count(*) from public.api_lou_search_next(200, 100, null))
       + (select count(*) from public.api_lou_search_next(200, 100, 'NaN'))
       + (select count(*) from public.api_lou_search_next(0, 100, 0.5))
       + (select count(*) from public.api_lou_search_next(-3, 100, 0.5))
       + (select count(*) from public.api_lou_search_next(null, 100, 0.5))
    into n;
  if n is distinct from 0 or (select cents from lou_search.spend where day = v_today) is distinct from 2.5::numeric then
    raise exception 'LS-14: rows were handed out without a ceiling, a price or a number of rows';
  end if;
  -- A price so small that the day would hold more rows than can be counted still hands out 200 at most.
  select count(*) into n from public.api_lou_search_next(200, 999999, 0.000000001);
  if n is distinct from 3 then
    raise exception 'LS-14: % rows were handed out, not the three still waiting', n;
  end if;

  -- What was not used comes back, and today never goes under zero.
  perform public.api_lou_search_put('sample-model', '[]'::jsonb, 2);
  if (select cents from lou_search.spend where day = v_today) is distinct from 0.500000003::numeric then
    raise exception 'LS-14: what a run did not use was not put back';
  end if;
  perform public.api_lou_search_put('sample-model', '[]'::jsonb, 50);
  if (select cents from lou_search.spend where day = v_today) is distinct from 0::numeric then
    raise exception 'LS-14: the day went under zero';
  end if;
  perform public.api_lou_search_put('sample-model', '[]'::jsonb, 'NaN');
  perform public.api_lou_search_put('sample-model', '[]'::jsonb, -5);
  perform public.api_lou_search_put('sample-model', null, null);
  if (select cents from lou_search.spend where day = v_today) is distinct from 0::numeric then
    raise exception 'LS-14: an amount that is not one changed the count';
  end if;

  -- Leave the other workspace as LS-9 expects it: with the one entry it had.
  delete from lou_search.todo where company_id = '20000000-0000-4000-8000-0000000000b1';
end $$;

-- ===========================================================================
-- LS-9. An entry never outlives its row.
-- ===========================================================================
do $$
begin
  -- A task that has an entry and is waiting again, deleted outright.
  update public.tasks set description = 'Changed again' where id = '20000000-0000-4000-8000-000000000071';
  perform pg_temp.lou_put('20000000-0000-4000-8000-0000000000a1', 'task', '20000000-0000-4000-8000-000000000071', 7,
            pg_temp.lou_hand('20000000-0000-4000-8000-0000000000a1', 'task', '20000000-0000-4000-8000-000000000071'));
  update public.tasks set priority = priority where id = '20000000-0000-4000-8000-000000000071';
  insert into lou_search.todo (company_id, kind, source_id)
  values ('20000000-0000-4000-8000-0000000000a1', 'task', '20000000-0000-4000-8000-000000000071');
  if not exists (select 1 from lou_search.entries where source_id = '20000000-0000-4000-8000-000000000071') then
    raise exception 'LS-9: the task has no entry to lose';
  end if;
  delete from public.task_comments where task_id = '20000000-0000-4000-8000-000000000071';
  delete from public.tasks where id = '20000000-0000-4000-8000-000000000071';
  if exists (select 1 from lou_search.entries where source_id = '20000000-0000-4000-8000-000000000071')
     or exists (select 1 from lou_search.todo where source_id = '20000000-0000-4000-8000-000000000071') then
    raise exception 'LS-9: a deleted task left its entry or its place in the queue';
  end if;

  -- Every note of a conversation at once, as when it is emptied from the Trash.
  if not exists (select 1 from lou_search.entries where source_id = '20000000-0000-4000-8000-000000000032') then
    raise exception 'LS-9: the closed line''s note has no entry to lose';
  end if;
  delete from public.messages where conversation_id = '20000000-0000-4000-8000-0000000000e2';
  if exists (select 1 from lou_search.entries where source_id = '20000000-0000-4000-8000-000000000032') then
    raise exception 'LS-9: a note deleted with its conversation left its entry';
  end if;

  perform public.api_lou_search_stop('20000000-0000-4000-8000-0000000000a1');
  if exists (select 1 from lou_search.entries where company_id = '20000000-0000-4000-8000-0000000000a1')
     or exists (select 1 from lou_search.todo where company_id = '20000000-0000-4000-8000-0000000000a1')
     or (select count(*) from lou_search.entries where company_id = '20000000-0000-4000-8000-0000000000b1') is distinct from 1 then
    raise exception 'LS-9: switching a workspace off left its entries, or took another workspace''s';
  end if;
  insert into public.tasks (company_id, title, created_by_user_id)
  values ('20000000-0000-4000-8000-0000000000a1', 'After Lou is off', '20000000-0000-4000-8000-000000000001');
  if exists (select 1 from lou_search.todo where company_id = '20000000-0000-4000-8000-0000000000a1') then
    raise exception 'LS-9: a row was queued after the workspace was switched off';
  end if;
end $$;

-- ===========================================================================
-- LS-10. The job's functions are the server's alone.
-- ===========================================================================
do $$
declare
  f text;
  r text;
begin
  foreach f in array array[
    'public.api_lou_search_start(uuid)', 'public.api_lou_search_stop(uuid)',
    'public.api_lou_search_next(integer, numeric, numeric)', 'public.api_lou_search_put(text, jsonb, numeric)'
  ] loop
    foreach r in array array['lou_reader', 'anon', 'authenticated', 'authenticator'] loop
      if exists (select 1 from pg_roles where rolname = r) and has_function_privilege(r, f, 'EXECUTE') then
        raise exception 'LS-10: % can run %', r, f;
      end if;
    end loop;
    if exists (select 1 from pg_roles where rolname = 'service_role')
       and not has_function_privilege('service_role', f, 'EXECUTE') then
      raise exception 'LS-10: the server cannot run %', f;
    end if;
  end loop;
end $$;

rollback;
