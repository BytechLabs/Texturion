-- A record stays in its workspace, and points only at records there (D320).
--
-- The server asks for both by workspace. The database holds the same rule for
-- itself, for every way in, a script's as well.
--
-- One rule for all tables, and it is a trigger. The foreign keys keep their
-- names, columns and actions, which the server's embeds are written with, and
-- the largest tables get no further index.
--
-- It looks at a link when that link is written, and at a row's workspace when
-- that changes. A change to anything else in the row never asks.

-- It needs nearly every table for a moment. It takes them all at once or none, so
-- it never holds one while it waits for another, and whoever is writing goes first.
do $$
declare
  v_tables text;
begin
  select string_agg(c.oid::regclass::text, ', ') into v_tables
    from pg_catalog.pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
     and (c.relname in ('companies', 'conversation_tags')
          or exists (select 1 from pg_catalog.pg_attribute a
                      where a.attrelid = c.oid and a.attname = 'company_id' and not a.attisdropped));
  for v_try in 1..3000 loop
    begin
      execute format('lock table %s in share row exclusive mode nowait', v_tables);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.02);
    end;
  end loop;
  raise exception 'The database was busy for a whole minute. Nothing changed, so start the release again.';
end $$;

-- ---------------------------------------------------------------------------
-- 1. The rule.
-- ---------------------------------------------------------------------------

-- What the trigger is given: the link's column, the table it points at, and the
-- column that says whose row this is.
--
-- It runs after the write, and by its name after the foreign keys, so it reads
-- what is kept, and a key has already said whether the row is there at all. A
-- file and a customer's link have no key, so for them this says that too.
create function public.same_company()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ours boolean;
begin
  execute format('select exists (select 1 from public.%I p where p.id = ($1).%I and p.company_id = ($1).%I)',
                 tg_argv[1], tg_argv[0], tg_argv[2])
     into v_ours using new;
  if not v_ours then
    raise exception 'A record points only at records of its own workspace'
      using errcode = 'foreign_key_violation',
            schema = tg_table_schema, table = tg_table_name, column = tg_argv[0],
            constraint = 'same_company';
  end if;
  return null;
end $$;

-- A row stays in the workspace it was made in, so what points at it stays right.
create function public.company_never_changes()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'A record stays in the workspace it was made in'
    using errcode = 'foreign_key_violation',
          schema = tg_table_schema, table = tg_table_name, column = 'company_id',
          constraint = 'company_never_changes';
end $$;

-- ---------------------------------------------------------------------------
-- 2. Putting it on a table.
-- ---------------------------------------------------------------------------

-- One link: asked when it is written with the row, and when it is changed. What
-- was written before is compared here and now, and one row that doesn't pass stops
-- the migration. Where it is stands in the error's detail, which the log leaves out.
--
-- A link that a word and an id name together gives the word's column and the
-- word as well: a file's owner_type is 'note', and its owner_id is the note.
create function public.keep_link_in_company(
  p_table regclass, p_column text, p_target text, p_own text default 'company_id',
  p_kind_column text default null, p_kind text default null)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_name    text := concat_ws('_', p_column, p_kind);
  v_asked   text := format('new.%I is not null', p_column);
  v_changed text := format('new.%1$I is distinct from old.%1$I or new.%2$I is distinct from old.%2$I', p_column, p_own);
  v_there   text := format('p.company_id is distinct from c.%I', p_own);
  v_count   bigint;
begin
  if p_kind is not null then
    v_asked := v_asked || format(' and new.%I = %L', p_kind_column, p_kind);
    v_changed := v_changed || format(' or new.%1$I is distinct from old.%1$I', p_kind_column);
    v_there := v_there || format(' and c.%I = %L', p_kind_column, p_kind);
  end if;
  execute format(
    'create or replace trigger %I after insert on %s for each row when (%s)
       execute function public.same_company(%L, %L, %L)',
    'same_company_new_' || v_name, p_table, v_asked, p_column, p_target, p_own);
  execute format(
    'create or replace trigger %I after update on %s for each row when (%s and (%s))
       execute function public.same_company(%L, %L, %L)',
    'same_company_changed_' || v_name, p_table, v_asked, v_changed, p_column, p_target, p_own);
  execute format('select count(*) from %s c join public.%I p on p.id = c.%I where %s',
                 p_table, p_target, p_column, v_there) into v_count;
  if v_count > 0 then
    raise exception 'What is there already does not pass (D320)'
      using errcode = 'check_violation', detail = format('%s.%s (%s)', p_table, v_name, v_count);
  end if;
end $$;

-- A whole table: its rows stay where they are, and so does every link it has,
-- which is each foreign key that is one column and points at a table with a
-- company_id. A key that holds company_id itself needs nothing. A migration that
-- makes a table with a company_id, or adds such a key, calls this for the table:
--
--   select public.keep_in_company('public.tasks');
--
-- A company_id that may be empty can still be filled in, and emptied when the
-- workspace is deleted.
create function public.keep_in_company(p_table regclass)
returns void
language plpgsql
set search_path = ''
as $$
begin
  execute format(
    'create or replace trigger company_never_changes before update on %s for each row
       when (new.company_id <> old.company_id) execute function public.company_never_changes()', p_table);
  perform public.keep_link_in_company(p_table, a.attname::text, t.relname::text)
     from pg_catalog.pg_constraint k
     join pg_catalog.pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
     join pg_catalog.pg_class t on t.oid = k.confrelid
    where k.conrelid = p_table and k.contype = 'f' and cardinality(k.conkey) = 1
      and exists (select 1 from pg_catalog.pg_attribute c
                   where c.attrelid = k.confrelid and c.attname = 'company_id' and not c.attisdropped);
end $$;

revoke execute on function
  public.same_company(), public.company_never_changes(),
  public.keep_link_in_company(regclass, text, text, text, text, text), public.keep_in_company(regclass)
  from public, anon, authenticated, service_role;

-- A label on a conversation names no workspace itself, so the two it joins are compared.
create function public.conversation_tag_same_company()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select v.company_id from public.conversations v where v.id = new.conversation_id)
     is distinct from (select t.company_id from public.tags t where t.id = new.tag_id) then
    raise exception 'A record points only at records of its own workspace'
      using errcode = 'foreign_key_violation',
            schema = tg_table_schema, table = tg_table_name, column = 'tag_id',
            constraint = 'same_company';
  end if;
  return null;
end $$;
revoke execute on function public.conversation_tag_same_company() from public, anon, authenticated, service_role;
create trigger same_company after insert or update on public.conversation_tags
  for each row execute function public.conversation_tag_same_company();

-- ---------------------------------------------------------------------------
-- 3. Every table there is.
-- ---------------------------------------------------------------------------

-- One statement, because the log says on which line a statement failed.
do $$
declare
  v_table regclass;
  v_where text;
begin
  -- What a call cost us is kept by the call. A second notice about the same one
  -- may correct whose it was, and nothing points at it.
  for v_table in
    select c.oid::regclass
      from pg_catalog.pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
       and c.oid <> 'public.provider_costs'::regclass
       and exists (select 1 from pg_catalog.pg_attribute a
                    where a.attrelid = c.oid and a.attname = 'company_id' and not a.attisdropped)
     order by c.relname
  loop
    perform public.keep_in_company(v_table);
  end loop;

  -- A workspace's own two greetings: whose row it is stands in id there.
  perform public.keep_link_in_company('public.companies', 'voicemail_greeting_id', 'voicemail_greetings', 'id');
  perform public.keep_link_in_company('public.companies', 'after_hours_greeting_id', 'voicemail_greetings', 'id');

  -- What a file hangs on and what a customer's link opens are named by a word and
  -- an id, which no foreign key can hold.
  perform public.keep_link_in_company('public.attachments', 'owner_id', t.target, 'company_id', 'owner_type', t.word)
     from (values ('note', 'messages'), ('task', 'tasks'), ('task_comment', 'task_comments')) t(word, target);
  perform public.keep_link_in_company('public.public_links', 'subject_id', t.target, 'company_id', 'subject_type', t.word)
     from (values ('quote', 'quotes'), ('payment_request', 'payment_requests'), ('task_photos', 'tasks')) t(word, target);

  if exists (select 1 from public.conversation_tags x
               join public.conversations v on v.id = x.conversation_id
               join public.tags t on t.id = x.tag_id
              where v.company_id is distinct from t.company_id) then
    raise check_violation using detail = 'conversation_tags.tag_id';
  end if;
exception when check_violation then
  get stacked diagnostics v_where = pg_exception_detail;
  raise exception 'What is there already does not pass (D320)' using detail = v_where;
end $$;
