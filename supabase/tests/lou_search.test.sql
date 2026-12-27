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

-- What the job writes for one row.
create function pg_temp.lou_put(company text, kind text, source text, axis int) returns integer language sql as $$
  select public.api_lou_search_put('sample-model', jsonb_build_array(jsonb_build_object(
    'company_id', company, 'kind', kind, 'source_id', source,
    'embedding', case when axis is null then null else pg_temp.lou_axis(axis)::jsonb end)))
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
     or has_any_column_privilege('lou_reader', 'lou_search.workspaces', 'SELECT, INSERT, UPDATE') then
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
  select kind into first_kind from public.api_lou_search_next(1);
  if first_kind is distinct from 'task_comment' then
    raise exception 'LS-4: the first row handed out was a %, not the new comment', first_kind;
  end if;

  create temp table lou_handed on commit drop as select * from public.api_lou_search_next(200);
  select count(*) into handed from lou_handed;
  select count(*) into again from public.api_lou_search_next(200);
  if handed is distinct from 7 or again is distinct from 0 then
    raise exception 'LS-4: % rows were handed out and then % again, not 7 and 0', handed, again;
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

  -- Not for a row that is not there, one in the Trash, or one of another workspace.
  kept := pg_temp.lou_put('20000000-0000-4000-8000-0000000000a1', 'message', '20000000-0000-4000-8000-0000000000ff', 6)
        + pg_temp.lou_put('20000000-0000-4000-8000-0000000000a1', 'task', '20000000-0000-4000-8000-000000000073', 6)
        + pg_temp.lou_put('20000000-0000-4000-8000-0000000000b1', 'task', '20000000-0000-4000-8000-000000000071', 6);
  if kept is distinct from 0 then
    raise exception 'LS-5: an entry was kept for a row that is gone, in the Trash or somebody else''s';
  end if;

  -- 256 numbers, no fewer.
  begin
    perform public.api_lou_search_put('sample-model', jsonb_build_array(jsonb_build_object(
      'company_id', '20000000-0000-4000-8000-0000000000a1', 'kind', 'task',
      'source_id', '20000000-0000-4000-8000-000000000071', 'embedding', '[1,0,0]'::jsonb)));
  exception when others then
    refused := true;
  end;
  if refused is distinct from true then
    raise exception 'LS-5: an entry of three numbers was taken';
  end if;

  -- A row whose words change while the job has it stays in the queue.
  update public.tasks set title = 'Fix the tap again' where id = '20000000-0000-4000-8000-000000000071';
  perform * from public.api_lou_search_next(200);
  update public.tasks set title = 'Fix the tap a third time' where id = '20000000-0000-4000-8000-000000000071';
  perform pg_temp.lou_put('20000000-0000-4000-8000-0000000000a1', 'task', '20000000-0000-4000-8000-000000000071', 3);
  if not exists (select 1 from lou_search.todo where source_id = '20000000-0000-4000-8000-000000000071') then
    raise exception 'LS-5: a row that changed while it was being read is not read again';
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
  n := pg_temp.lou_put('20000000-0000-4000-8000-0000000000b1', 'contact', '20000000-0000-4000-8000-0000000000d9', 1);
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

  -- The Trash: a task, then the conversation a note hangs off. The entries stay
  -- where they are and are not read.
  update public.tasks set deleted_at = now() where id = '20000000-0000-4000-8000-000000000071';
  update public.conversations set deleted_at = now() where id = '20000000-0000-4000-8000-0000000000e1';
  perform set_config('lou.pass', pg_temp.lou_pass_for('20000000-0000-4000-8000-0000000000a1'), true);
  set local role lou_reader;
  select string_agg(right(source_id::text, 2), ' ' order by source_id::text) into seen from lou_search.entries;
  reset role;
  if seen is distinct from '32 d1' then
    raise exception 'LS-7: with a task and a conversation in the Trash the role read entries %', seen;
  end if;
  if (select count(*) from lou_search.entries where company_id = '20000000-0000-4000-8000-0000000000a1') is distinct from 5 then
    raise exception 'LS-7: an entry was dropped when its row went to the Trash, so bringing the row back would not find it';
  end if;
  update public.tasks set deleted_at = null where id = '20000000-0000-4000-8000-000000000071';
  update public.conversations set deleted_at = null where id = '20000000-0000-4000-8000-0000000000e1';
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
-- LS-9. An entry never outlives its row.
-- ===========================================================================
do $$
begin
  update public.task_comments set body = 'Needs a new washer and a seat' where id = '20000000-0000-4000-8000-000000000051';
  delete from public.task_comments where id = '20000000-0000-4000-8000-000000000051';
  if exists (select 1 from lou_search.entries where source_id = '20000000-0000-4000-8000-000000000051')
     or exists (select 1 from lou_search.todo where source_id = '20000000-0000-4000-8000-000000000051') then
    raise exception 'LS-9: a deleted comment left its entry or its place in the queue';
  end if;

  -- Every note of a conversation at once, as when it is emptied from the Trash.
  delete from public.messages where conversation_id = '20000000-0000-4000-8000-0000000000e1';
  if exists (select 1 from lou_search.entries where source_id = '20000000-0000-4000-8000-000000000031') then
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
    'public.api_lou_search_next(integer)', 'public.api_lou_search_put(text, jsonb)'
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
