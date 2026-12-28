-- A record stays in its workspace, and points only at records there (D320).
--
-- psql-runnable: every test is a DO block that raises on failure, and the whole
-- suite rolls back.

\set ON_ERROR_STOP on

begin;

-- ===========================================================================
-- LW-1. Every foreign key between two tables that are a workspace's either holds
--       company_id itself, or has the rule on both ways to write it, asking
--       exactly when it should. In companies, id says whose row it is. A table
--       that only joins two others has a rule of its own.
--
--       The one that fails here is a new table or column. Its migration needs
--       one more line:  select public.keep_in_company('public.<table>');
--       The same goes for LW-2 and a new table with a company_id.
-- ===========================================================================
do $$
declare
  v_bare text;
  v_links int;
begin
  with company_tables as (
    select c.oid from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
       and exists (select 1 from pg_attribute a
                    where a.attrelid = c.oid and a.attname = 'company_id' and not a.attisdropped)
  ), pointing as (
    select oid, 'company_id' as own from company_tables
    union all select 'public.companies'::regclass, 'id'
  ), links as (
    select k.conrelid as rel, p.own, t.relname::text as target,
           (select array_agg(a.attname::text) from pg_attribute a
             where a.attrelid = k.conrelid and a.attnum = any (k.conkey)) as cols
      from pg_constraint k
      join pointing p on p.oid = k.conrelid
      join pg_class t on t.oid = k.confrelid
     where k.contype = 'f' and k.confrelid in (select oid from company_tables)
  ), rules as (
    select t.tgrelid as rel, (t.tgtype & 4) > 0 as on_insert, (t.tgtype & 16) > 0 as on_update,
           arg.words[1] as col, arg.words[2] as target, arg.words[3] as own, pg_get_triggerdef(t.oid) as made
      from pg_trigger t,
           lateral (select string_to_array(encode(t.tgargs, 'escape'), '\000') as words) arg
     where t.tgfoid = 'public.same_company()'::regprocedure and t.tgenabled = 'O'
  )
  select string_agg(format('%s.%s', links.rel::regclass, links.cols[1]), ', ' order by links.rel::regclass::text)
           filter (where not (
             exists (select 1 from rules r
                      where r.rel = links.rel and r.own = links.own and r.col = links.cols[1] and r.target = links.target
                        and r.on_insert and r.made like format('%% AFTER INSERT ON %% WHEN ((new.%s IS NOT NULL)) %%', r.col))
             and exists (select 1 from rules r
                      where r.rel = links.rel and r.own = links.own and r.col = links.cols[1] and r.target = links.target
                        and r.on_update and r.made like format('%% AFTER UPDATE ON %% WHEN (((new.%1$s IS NOT NULL) AND '
                          '((new.%1$s IS DISTINCT FROM old.%1$s) OR (new.%2$s IS DISTINCT FROM old.%2$s)))) %%', r.col, r.own)))),
         count(*)
    into v_bare, v_links
    from links
   where not ('company_id' = any (links.cols));
  if v_bare is not null then
    raise exception 'LW-1 FAILED: nothing keeps these links in their workspace: %. '
      'Call public.keep_in_company for the table, in the migration that adds the link.', v_bare;
  end if;
  if v_links < 85 then
    raise exception 'LW-1 FAILED: only % links found, so this looked at too little', v_links;
  end if;

  select string_agg(j.conrelid::regclass::text, ', ') into v_bare
    from (select k.conrelid from pg_constraint k join pg_class c on c.oid = k.conrelid
           where k.contype = 'f' and c.relnamespace = 'public'::regnamespace and c.oid <> 'public.companies'::regclass
             and not exists (select 1 from pg_attribute a
                              where a.attrelid = c.oid and a.attname = 'company_id' and not a.attisdropped)
             and exists (select 1 from pg_attribute a
                          where a.attrelid = k.confrelid and a.attname = 'company_id' and not a.attisdropped)
           group by k.conrelid having count(*) > 1) j
   where not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
                      where t.tgrelid = j.conrelid and t.tgenabled = 'O' and p.proname like '%\_same\_company');
  if v_bare is not null then
    raise exception 'LW-1 FAILED: these join two records and nothing compares them: %. '
      'Give the table a company_id, or a rule as conversation_tags has.', v_bare;
  end if;
  raise notice 'LW-1 PASSED: all % links are kept in their workspace', v_links;
end $$;

-- ===========================================================================
-- LW-2. No row of any table with a company_id moves to another workspace, and
--       the rule can see what it compares with, whoever writes.
-- ===========================================================================
do $$
declare
  v_loose text;
begin
  select string_agg(c.relname, ', ' order by c.relname) into v_loose
    from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and c.relname <> 'provider_costs' -- A second notice about a call may correct whose it was.
     and exists (select 1 from pg_attribute a
                  where a.attrelid = c.oid and a.attname = 'company_id' and not a.attisdropped)
     and not exists (select 1 from pg_trigger t
                      where t.tgrelid = c.oid and t.tgenabled = 'O'
                        and pg_get_triggerdef(t.oid) like 'CREATE TRIGGER company_never_changes BEFORE UPDATE ON % '
                          'FOR EACH ROW WHEN ((new.company_id <> old.company_id)) EXECUTE FUNCTION company_never_changes()');
  if v_loose is not null then
    raise exception 'LW-2 FAILED: rows of these can move to another workspace: %. '
      'Call public.keep_in_company for the table, in the migration that makes it.', v_loose;
  end if;
  select string_agg(distinct p.relname, ', ') into v_loose
    from pg_trigger t
    join pg_class p on p.oid = format('public.%I', (string_to_array(encode(t.tgargs, 'escape'), '\000'))[2])::regclass
    join pg_attribute a on a.attrelid = p.oid and a.attname = 'company_id'
   where t.tgfoid = 'public.same_company()'::regprocedure and (p.relforcerowsecurity or not a.attnotnull);
  if v_loose is not null then
    raise exception 'LW-2 FAILED: the rule can''t see whose these are: %', v_loose;
  end if;
  if exists (select 1 from pg_proc p
              where p.proname in ('same_company', 'conversation_tag_same_company')
                and (not p.prosecdef or p.proowner <> (select relowner from pg_class where oid = 'public.tasks'::regclass))) then
    raise exception 'LW-2 FAILED: the rule must run as the tables'' owner';
  end if;
  if exists (select 1 from pg_proc p, unnest(array['anon', 'authenticated', 'service_role']) who
              where p.pronamespace = 'public'::regnamespace
                and p.proname in ('same_company', 'company_never_changes', 'conversation_tag_same_company',
                                  'keep_link_in_company', 'keep_in_company')
                and has_function_privilege(who, p.oid, 'execute')) then
    raise exception 'LW-2 FAILED: nobody but the owner runs these';
  end if;
  raise notice 'LW-2 PASSED: a row stays in its workspace, in every table';
end $$;

-- ===========================================================================
-- Two workspaces, a and b, with one of everything.
-- ===========================================================================
create function pg_temp.id(p_side text, p_kind text) returns uuid
language sql immutable as $$
  select (md5('links ' || p_side || ' ' || p_kind))::uuid
$$;

insert into auth.users (id, email)
select pg_temp.id(side, 'person'), format('links-%s@test.local', side) from (values ('a'), ('b')) v(side);
insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at)
select pg_temp.id(side, 'company'), 'Workspace ' || side, pg_temp.id(side, 'person'), 'US', '415', now()
  from (values ('a'), ('b')) v(side);
insert into public.phone_numbers (id, company_id, number_e164, status, provisioning_key, country)
select pg_temp.id(side, 'number'), pg_temp.id(side, 'company'), phone, 'active', 'links-' || side, 'US'
  from (values ('a', '+14155550301'), ('b', '+14155550302')) v(side, phone);
insert into public.contacts (id, company_id, phone_e164)
select pg_temp.id(side, 'contact'), pg_temp.id(side, 'company'), phone
  from (values ('a', '+14155550401'), ('b', '+14155550402')) v(side, phone);
insert into public.conversations (id, company_id, contact_id, phone_number_id)
select pg_temp.id(side, 'conversation'), pg_temp.id(side, 'company'), pg_temp.id(side, 'contact'), pg_temp.id(side, 'number')
  from (values ('a'), ('b')) v(side);
insert into public.messages (id, company_id, conversation_id, direction, body)
select pg_temp.id(side, 'note'), pg_temp.id(side, 'company'), pg_temp.id(side, 'conversation'), 'note', 'The gate sticks.'
  from (values ('a'), ('b')) v(side);
insert into public.tasks (id, company_id, title, created_by_user_id, conversation_id)
select pg_temp.id(side, 'task'), pg_temp.id(side, 'company'), 'Fix the gate', pg_temp.id(side, 'person'), pg_temp.id(side, 'conversation')
  from (values ('a'), ('b')) v(side);
insert into public.task_comments (id, company_id, task_id, author_user_id, body)
select pg_temp.id(side, 'comment'), pg_temp.id(side, 'company'), pg_temp.id(side, 'task'), pg_temp.id(side, 'person'), 'Done.'
  from (values ('a'), ('b')) v(side);
insert into public.tags (id, company_id, name)
select pg_temp.id(side, 'tag'), pg_temp.id(side, 'company'), 'Urgent'
  from (values ('a'), ('b')) v(side);
insert into public.voicemail_greetings (id, company_id, name, storage_path, duration_ms, mime_type, byte_size)
select pg_temp.id(side, 'greeting'), pg_temp.id(side, 'company'), 'Hello', 'links/' || side, 1000, 'audio/mpeg', 1000
  from (values ('a'), ('b')) v(side);
insert into public.quotes (id, company_id, conversation_id, contact_id, amount_cents, currency, description, expires_at)
select pg_temp.id(side, 'quote'), pg_temp.id(side, 'company'), pg_temp.id(side, 'conversation'), pg_temp.id(side, 'contact'),
       10000, 'usd', 'A new gate', now() + interval '7 days'
  from (values ('a'), ('b')) v(side);
insert into public.payment_requests (id, company_id, conversation_id, contact_id, amount_cents, currency, description, expires_at)
select pg_temp.id(side, 'payment'), pg_temp.id(side, 'company'), pg_temp.id(side, 'conversation'), pg_temp.id(side, 'contact'),
       10000, 'usd', 'A new gate', now() + interval '7 days'
  from (values ('a'), ('b')) v(side);

-- Runs a write that this rule has to refuse, and nothing else.
create function pg_temp.refused(p_what text, p_write text) returns void
language plpgsql as $$
declare
  v_by text;
begin
  begin
    execute p_write;
  exception when foreign_key_violation then
    get stacked diagnostics v_by = constraint_name;
    if v_by in ('same_company', 'company_never_changes') then return; end if;
    raise exception 'LW FAILED: % was refused by % instead', p_what, v_by;
  end;
  raise exception 'LW FAILED: % was kept', p_what;
end $$;

-- ===========================================================================
-- LW-3. A new row can't point at the other workspace. In its own it can.
-- ===========================================================================
do $$
declare
  a uuid := pg_temp.id('a', 'company');
  me uuid := pg_temp.id('a', 'person');
begin
  perform pg_temp.refused('a task on another workspace''s conversation', format(
    'insert into public.tasks (company_id, title, created_by_user_id, conversation_id) values (%L, ''x'', %L, %L)',
    a, me, pg_temp.id('b', 'conversation')));
  perform pg_temp.refused('a task for another workspace''s customer', format(
    'insert into public.tasks (company_id, title, created_by_user_id, contact_id) values (%L, ''x'', %L, %L)',
    a, me, pg_temp.id('b', 'contact')));
  perform pg_temp.refused('a conversation with another workspace''s customer', format(
    'insert into public.conversations (company_id, contact_id, phone_number_id) values (%L, %L, %L)',
    a, pg_temp.id('b', 'contact'), pg_temp.id('a', 'number')));
  perform pg_temp.refused('a conversation on another workspace''s number', format(
    'insert into public.conversations (company_id, contact_id, phone_number_id) values (%L, %L, %L)',
    a, pg_temp.id('a', 'contact'), pg_temp.id('b', 'number')));
  perform pg_temp.refused('a message in another workspace''s conversation', format(
    'insert into public.messages (company_id, conversation_id, direction, body) values (%L, %L, ''note'', ''x'')',
    a, pg_temp.id('b', 'conversation')));
  perform pg_temp.refused('a second link, when the first one is fine', format(
    'insert into public.contact_tags (company_id, contact_id, tag_id) values (%L, %L, %L)',
    a, pg_temp.id('a', 'contact'), pg_temp.id('b', 'tag')));
  perform pg_temp.refused('a label of another workspace on a conversation', format(
    'insert into public.conversation_tags (conversation_id, tag_id) values (%L, %L)',
    pg_temp.id('a', 'conversation'), pg_temp.id('b', 'tag')));
  perform pg_temp.refused('a new workspace with another one''s greeting', format(
    'insert into public.companies (name, owner_user_id, country, requested_area_code, aup_accepted_at, voicemail_greeting_id)
     values (''New'', %L, ''US'', ''415'', now(), %L)', me, pg_temp.id('b', 'greeting')));
  perform pg_temp.refused('one such row among good ones', format(
    'insert into public.contact_tags (company_id, contact_id, tag_id) values (%1$L, %2$L, %3$L), (%1$L, %2$L, %4$L)',
    a, pg_temp.id('a', 'contact'), pg_temp.id('a', 'tag'), pg_temp.id('b', 'tag')));

  insert into public.tasks (company_id, title, created_by_user_id, conversation_id, contact_id)
  values (a, 'Paint the gate', me, pg_temp.id('a', 'conversation'), pg_temp.id('a', 'contact'));
  insert into public.contact_tags (company_id, contact_id, tag_id) values (a, pg_temp.id('a', 'contact'), pg_temp.id('a', 'tag'));
  insert into public.conversation_tags (conversation_id, tag_id) values (pg_temp.id('a', 'conversation'), pg_temp.id('a', 'tag'));
  raise notice 'LW-3 PASSED: a new row points only at its own workspace';
end $$;

-- ===========================================================================
-- LW-4. Neither can a change to a row that is there, and nothing moves to
--       another workspace by itself.
-- ===========================================================================
do $$
declare
  t uuid := pg_temp.id('a', 'task');
begin
  perform pg_temp.refused('moving a task to another workspace''s conversation', format(
    'update public.tasks set conversation_id = %L where id = %L', pg_temp.id('b', 'conversation'), t));
  perform pg_temp.refused('giving a task another workspace''s customer', format(
    'update public.tasks set contact_id = %L where id = %L', pg_temp.id('b', 'contact'), t));
  perform pg_temp.refused('another workspace''s greeting', format(
    'update public.companies set voicemail_greeting_id = %L where id = %L', pg_temp.id('b', 'greeting'), pg_temp.id('a', 'company')));
  perform pg_temp.refused('another workspace''s greeting after hours', format(
    'update public.companies set after_hours_greeting_id = %L where id = %L', pg_temp.id('b', 'greeting'), pg_temp.id('a', 'company')));
  perform pg_temp.refused('a conversation that changes workspace', format(
    'update public.conversations set company_id = %L where id = %L', pg_temp.id('b', 'company'), pg_temp.id('a', 'conversation')));
  perform pg_temp.refused('a label on a conversation that is swapped for another workspace''s', format(
    'update public.conversation_tags set tag_id = %L where conversation_id = %L', pg_temp.id('b', 'tag'), pg_temp.id('a', 'conversation')));
  -- A label points at nothing itself, so only the rule for what is pointed at can refuse this.
  perform pg_temp.refused('a label that changes workspace', format(
    'update public.tags set company_id = %L, name = ''Moved'' where id = %L', pg_temp.id('b', 'company'), pg_temp.id('a', 'tag')));
  perform pg_temp.refused('a row nothing points at that changes workspace', format(
    'update public.task_counters set company_id = %L where company_id = %L', pg_temp.id('b', 'company'), pg_temp.id('a', 'company')));
  -- Where it may be empty it can be filled in, and emptied with the workspace.
  insert into public.number_port_outs (portout_id, status, phone_e164) values ('links-port-out', 'pending', '+14165550188');
  update public.number_port_outs set company_id = pg_temp.id('a', 'company') where portout_id = 'links-port-out';
  perform pg_temp.refused('a number leaving that changes workspace', format(
    'update public.number_port_outs set company_id = %L where portout_id = ''links-port-out''', pg_temp.id('b', 'company')));
  update public.number_port_outs set company_id = null where portout_id = 'links-port-out';
  perform pg_temp.refused('a comment that changes workspace', format(
    'update public.task_comments set company_id = %L where id = %L', pg_temp.id('b', 'company'), pg_temp.id('a', 'comment')));
  perform pg_temp.refused('a label on a customer that changes workspace', format(
    'update public.contact_tags set company_id = %L where contact_id = %L', pg_temp.id('b', 'company'), pg_temp.id('a', 'contact')));

  update public.companies set voicemail_greeting_id = pg_temp.id('a', 'greeting') where id = pg_temp.id('a', 'company');
  update public.tasks set contact_id = pg_temp.id('a', 'contact') where id = t;
  update public.tasks set contact_id = null where id = t;
  raise notice 'LW-4 PASSED: a change points only at its own workspace';
end $$;

-- ===========================================================================
-- LW-5. Files and customers' links name what they belong to with a word and an
--       id, which no foreign key holds.
-- ===========================================================================
do $$
declare
  v record;
begin
  for v in select * from (values ('note', 'note', 'task'), ('task', 'task', 'task_comment'), ('task_comment', 'comment', 'note')) k(owner, kind, next) loop
    perform pg_temp.refused(format('a file on another workspace''s %s', v.owner), format(
      'insert into public.attachments (company_id, owner_type, owner_id, storage_path) values (%L, %L, %L, ''links/x'')',
      pg_temp.id('a', 'company'), v.owner, pg_temp.id('b', v.kind)));
    insert into public.attachments (company_id, owner_type, owner_id, storage_path)
    values (pg_temp.id('a', 'company'), v.owner, pg_temp.id('a', v.kind), 'links/' || v.kind);
    perform pg_temp.refused(format('a file moved to another workspace''s %s', v.owner), format(
      'update public.attachments set owner_id = %L where storage_path = %L', pg_temp.id('b', v.kind), 'links/' || v.kind));
    perform pg_temp.refused(format('a file on a %s that changes workspace', v.owner), format(
      'update public.attachments set company_id = %L where storage_path = %L', pg_temp.id('b', 'company'), 'links/' || v.kind));
    perform pg_temp.refused(format('a file on a %s that turns into another kind, with nothing there', v.owner), format(
      'update public.attachments set owner_type = %L where storage_path = %L', v.next, 'links/' || v.kind));
    perform pg_temp.refused(format('a file on a %s that isn''t there', v.owner), format(
      'insert into public.attachments (company_id, owner_type, owner_id, storage_path) values (%L, %L, gen_random_uuid(), ''links/nothing'')',
      pg_temp.id('a', 'company'), v.owner));
  end loop;
  for v in select * from (values ('quote', 'quote', 'payment_request'), ('payment_request', 'payment', 'task_photos'),
                             ('task_photos', 'task', 'quote')) k(subject, kind, next) loop
    perform pg_temp.refused(format('a customer''s link to another workspace''s %s', v.subject), format(
      'insert into public.public_links (token_hash, company_id, purpose, subject_type, subject_id, expires_at)
       values (%L, %L, ''photo_set'', %L, %L, now() + interval ''1 day'')',
      encode(sha256(v.kind::bytea), 'hex'), pg_temp.id('a', 'company'), v.subject, pg_temp.id('b', v.kind)));
    insert into public.public_links (token_hash, company_id, purpose, subject_type, subject_id, expires_at)
    values (encode(sha256(v.kind::bytea), 'hex'), pg_temp.id('a', 'company'), 'photo_set', v.subject,
            pg_temp.id('a', v.kind), now() + interval '1 day');
    perform pg_temp.refused(format('a customer''s link moved to another workspace''s %s', v.subject), format(
      'update public.public_links set subject_id = %L where subject_id = %L', pg_temp.id('b', v.kind), pg_temp.id('a', v.kind)));
    perform pg_temp.refused(format('a customer''s link to a %s that changes workspace', v.subject), format(
      'update public.public_links set company_id = %L where subject_id = %L', pg_temp.id('b', 'company'), pg_temp.id('a', v.kind)));
    perform pg_temp.refused(format('a customer''s link to a %s that turns into another kind, with nothing there', v.subject), format(
      'update public.public_links set subject_type = %L where subject_id = %L', v.next, pg_temp.id('a', v.kind)));
    perform pg_temp.refused(format('a customer''s link to a %s that isn''t there', v.subject), format(
      'insert into public.public_links (token_hash, company_id, purpose, subject_type, subject_id, expires_at)
       values (repeat(''0'', 64), %L, ''photo_set'', %L, gen_random_uuid(), now() + interval ''1 day'')',
      pg_temp.id('a', 'company'), v.subject));
  end loop;
  -- Every kind of file has its rule, so a new kind is not forgotten.
  if (select pg_get_constraintdef(oid) from pg_constraint where conname = 'attachments_owner_type_check')
     is distinct from 'CHECK ((owner_type = ANY (ARRAY[''note''::text, ''task''::text, ''task_comment''::text])))' then
    raise exception 'LW-5 FAILED: files hang on something new. Call public.keep_link_in_company with its word, as the migration for D320 does.';
  end if;
  raise notice 'LW-5 PASSED: a file and a customer''s link stay in their workspace';
end $$;

-- ===========================================================================
-- LW-6. The rule looks when a link is written, and at that link only. A row from
--       before it goes on working, whatever else about it changes. Putting the
--       rule on a table stops at such a row, and only the detail says where.
-- ===========================================================================
set constraints all immediate;
insert into public.tasks (company_id, title, created_by_user_id, contact_id)
select pg_temp.id('a', 'company'), 'One that passes', pg_temp.id('a', 'person'), pg_temp.id('a', 'contact') from generate_series(1, 2);
alter table public.tasks disable trigger same_company_changed_contact_id;
update public.tasks set contact_id = pg_temp.id('b', 'contact') where id = pg_temp.id('a', 'task');
alter table public.tasks enable trigger same_company_changed_contact_id;

do $$
declare
  v_said   text;
  v_detail text;
begin
  begin
    perform public.keep_in_company('public.tasks');
  exception when check_violation then
    get stacked diagnostics v_said = message_text, v_detail = pg_exception_detail;
  end;
  if v_said is distinct from 'What is there already does not pass (D320)' or v_detail is distinct from 'public.tasks.contact_id (1)' then
    raise exception 'LW-6 FAILED: the rule went on over a row that breaks it, or said where aloud: % (%)', v_said, v_detail;
  end if;
end $$;
set constraints all deferred;

do $$
declare
  t uuid := pg_temp.id('a', 'task');
begin
  update public.tasks set title = 'Mend the gate', priority = 'high' where id = t;
  update public.tasks set contact_id = contact_id where id = t;
  update public.tasks set conversation_id = null where id = t;
  update public.tasks set conversation_id = pg_temp.id('a', 'conversation') where id = t;
  update public.tasks set contact_id = null where id = t;
  raise notice 'LW-6 PASSED: only the link that is written is looked at, and the rule never goes on over a row that breaks it';
end $$;

-- ===========================================================================
-- LW-7. Deleting still does what each foreign key says.
-- ===========================================================================
do $$
begin
  delete from public.voicemail_greetings where id = pg_temp.id('a', 'greeting');
  if (select voicemail_greeting_id from public.companies where id = pg_temp.id('a', 'company')) is not null then
    raise exception 'LW-7 FAILED: a deleted greeting is still the workspace''s';
  end if;
  delete from public.tags where id = pg_temp.id('a', 'tag');
  if exists (select 1 from public.contact_tags where tag_id = pg_temp.id('a', 'tag'))
     or exists (select 1 from public.conversation_tags where tag_id = pg_temp.id('a', 'tag')) then
    raise exception 'LW-7 FAILED: a deleted label is still on something';
  end if;
  raise notice 'LW-7 PASSED: deleting works as before';
end $$;

rollback;
