-- Lou's database role (20261231100000_lou_reads_through_its_own_role.sql).
--
-- lou_reader is the role Lou's lookups run as. These tests are the fence: they
-- fail when a later migration gives the role more than it was meant to have.
--
--   LR-1  the role cannot sign in, cannot skip row security, belongs to nothing
--   LR-2  any one query is ended after two seconds
--   LR-3  it can change nothing, on any table
--   LR-4  every table it reads is fenced to one workspace by the same policy
--   LR-5  it reads no column that looks like a key or a provider's reference
--   LR-6  it can run no function that acts with somebody else's rights
--   LR-7  with a pass for workspace A it sees A's rows and none of B's
--   LR-8  with no workspace on the pass it sees nothing
--   LR-9  it cannot read a table it was not given
--   LR-10 a number hidden from the person asking is hidden from Lou, with
--         its conversations and what hangs off them
--   LR-11 a pass that does not say which numbers are hidden reads nothing
--   LR-12 what is in the Trash is not read
--
-- psql-runnable: every test is a DO block that RAISEs EXCEPTION on failure.
-- Run with: pnpm run db:test:lou-reader
-- One transaction, rolled back. Fixtures use a '10' id prefix.

\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email, encrypted_password, email_confirmed_at,
                        created_at, updated_at, aud, role)
values ('10000000-0000-4000-8000-000000000001', 'lou-reader@test.local', '', now(),
        now(), now(), 'authenticated', 'authenticated')
on conflict (id) do nothing;

insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at,
   subscription_status, plan)
values ('10000000-0000-4000-8000-0000000000a1', 'Sample Plumbing',
        '10000000-0000-4000-8000-000000000001', 'US', '212', now(), 'active', 'pro'),
       ('10000000-0000-4000-8000-0000000000b1', 'Sample Roofing',
        '10000000-0000-4000-8000-000000000001', 'US', '213', now(), 'active', 'pro');

insert into public.tasks (company_id, title, created_by_user_id)
values ('10000000-0000-4000-8000-0000000000a1', 'Fix the tap',
        '10000000-0000-4000-8000-000000000001'),
       ('10000000-0000-4000-8000-0000000000a1', 'Quote the bathroom',
        '10000000-0000-4000-8000-000000000001'),
       ('10000000-0000-4000-8000-0000000000b1', 'Replace the flashing',
        '10000000-0000-4000-8000-000000000001');

insert into public.contacts (id, company_id, phone_e164)
values ('10000000-0000-4000-8000-0000000000d1', '10000000-0000-4000-8000-0000000000a1', '+15555550101'),
       ('10000000-0000-4000-8000-0000000000d2', '10000000-0000-4000-8000-0000000000a1', '+15555550102');

insert into public.phone_numbers (id, company_id, number_e164, status, country, provisioning_key)
values ('10000000-0000-4000-8000-0000000000f1', '10000000-0000-4000-8000-0000000000a1', '+14155550311', 'active', 'US', 'lou-reader-1'),
       ('10000000-0000-4000-8000-0000000000f2', '10000000-0000-4000-8000-0000000000a1', '+14155550312', 'active', 'US', 'lou-reader-2');

-- e1 is on the open line f1, e2 on the line f2 that LR-10 hides.
insert into public.conversations (id, company_id, contact_id, phone_number_id)
values ('10000000-0000-4000-8000-0000000000e1', '10000000-0000-4000-8000-0000000000a1',
        '10000000-0000-4000-8000-0000000000d1', '10000000-0000-4000-8000-0000000000f1'),
       ('10000000-0000-4000-8000-0000000000e2', '10000000-0000-4000-8000-0000000000a1',
        '10000000-0000-4000-8000-0000000000d2', '10000000-0000-4000-8000-0000000000f2');

insert into public.messages (company_id, conversation_id, direction, body)
values ('10000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000e1', 'note', 'a note on the open line'),
       ('10000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000e2', 'note', 'a note on the closed line');

insert into public.tasks (id, company_id, title, created_by_user_id, conversation_id, deleted_at)
values ('10000000-0000-4000-8000-000000000071', '10000000-0000-4000-8000-0000000000a1', 'Task on the open line',
        '10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-0000000000e1', null),
       ('10000000-0000-4000-8000-000000000072', '10000000-0000-4000-8000-0000000000a1', 'Task on the closed line',
        '10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-0000000000e2', null),
       ('10000000-0000-4000-8000-000000000073', '10000000-0000-4000-8000-0000000000a1', 'Task in the Trash',
        '10000000-0000-4000-8000-000000000001', null, now());

insert into public.task_comments (company_id, task_id, author_user_id, body)
values ('10000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-000000000072',
        '10000000-0000-4000-8000-000000000001', 'a comment on the closed line''s task');

-- ===========================================================================
-- LR-1. The role itself.
-- ===========================================================================
do $$
declare
  r pg_roles%rowtype;
  parents text;
begin
  select * into r from pg_roles where rolname = 'lou_reader';
  if not found then
    raise exception 'LR-1: the role lou_reader does not exist';
  end if;
  if r.rolcanlogin or r.rolsuper or r.rolbypassrls or r.rolcreaterole
     or r.rolcreatedb or r.rolreplication or r.rolinherit then
    raise exception 'LR-1: lou_reader has an attribute it must not have';
  end if;
  select string_agg(p.rolname, ', ') into parents
  from pg_auth_members m
  join pg_roles p on p.oid = m.roleid
  where m.member = r.oid;
  if parents is not null then
    raise exception 'LR-1: lou_reader was made a member of %', parents;
  end if;
end $$;

-- ===========================================================================
-- LR-2. Two seconds, set on the role so no caller can forget it.
-- ===========================================================================
do $$
begin
  if not exists (
    select 1
    from pg_db_role_setting s
    join pg_roles r on r.oid = s.setrole
    where r.rolname = 'lou_reader'
      and 'statement_timeout=2s' = any(s.setconfig)
  ) then
    raise exception 'LR-2: lou_reader has no two-second limit on a query';
  end if;
end $$;

-- ===========================================================================
-- LR-3. Read only. Checked per table and per column, in every schema it can
--       reach.
-- ===========================================================================
do $$
declare
  bad text;
begin
  select string_agg(distinct n.nspname || '.' || c.relname, ', ') into bad
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p', 'v', 'm', 'f')
    and n.nspname not in ('pg_catalog', 'information_schema')
    and (
      has_table_privilege('lou_reader', c.oid, 'INSERT')
      or has_table_privilege('lou_reader', c.oid, 'UPDATE')
      or has_table_privilege('lou_reader', c.oid, 'DELETE')
      or has_table_privilege('lou_reader', c.oid, 'TRUNCATE')
      or has_table_privilege('lou_reader', c.oid, 'REFERENCES')
      or has_table_privilege('lou_reader', c.oid, 'TRIGGER')
      or has_any_column_privilege('lou_reader', c.oid, 'INSERT')
      or has_any_column_privilege('lou_reader', c.oid, 'UPDATE')
    );
  if bad is not null then
    raise exception 'LR-3: lou_reader can change %', bad;
  end if;
end $$;

-- ===========================================================================
-- LR-4. Everything it reads is fenced. A table with a readable column must be
--       in public, have row security on, carry company_id, and have exactly
--       the one policy this role reads through.
-- ===========================================================================
do $$
declare
  bad text;
  readable int;
begin
  -- public is the only schema it can enter, so the only one to fence.
  select string_agg(nspname, ', ') into bad
  from pg_namespace
  where nspname not in ('pg_catalog', 'information_schema', 'public')
    and nspname !~ '^pg_'
    and has_schema_privilege('lou_reader', oid, 'USAGE');
  if bad is not null then
    raise exception 'LR-4: lou_reader can enter the schema(s) %', bad;
  end if;

  select string_agg(n.nspname || '.' || c.relname, ', ' order by c.relname) into bad
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p', 'v', 'm', 'f')
    and n.nspname not in ('pg_catalog', 'information_schema')
    and has_schema_privilege('lou_reader', n.oid, 'USAGE')
    and has_any_column_privilege('lou_reader', c.oid, 'SELECT')
    and not (
      n.nspname = 'public'
      and c.relkind = 'r'
      and c.relrowsecurity
      and exists (
        select 1 from pg_attribute a
        where a.attrelid = c.oid and a.attname = 'company_id' and not a.attisdropped
      )
      and (
        -- Exactly two: the one rule that lets rows through, and the one that
        -- narrows them to what the person asking may see. A second permissive
        -- rule would widen the first, so there is never one.
        select count(*) = 2
           and bool_and(p.polcmd = 'r')
           and count(*) filter (
             where p.polname = 'lou_reads_one_workspace'
               and p.polpermissive
               and pg_get_expr(p.polqual, p.polrelid)
                   = '(company_id = ( SELECT lou_company_id() AS lou_company_id))'
           ) = 1
           and count(*) filter (
             where p.polname = 'lou_reads_as_one_person'
               and not p.polpermissive
               and pg_get_expr(p.polqual, p.polrelid)
                   like '((( SELECT lou_hidden_numbers() AS lou_hidden_numbers) IS NOT NULL) AND %'
           ) = 1
        from pg_policy p
        where p.polrelid = c.oid
          and (select oid from pg_roles where rolname = 'lou_reader') = any(p.polroles)
      )
    );
  if bad is not null then
    raise exception 'LR-4: lou_reader reads % without its two rules', bad;
  end if;

  -- A policy written for everyone would apply to this role too.
  select string_agg(c.relname || ':' || p.polname, ', ') into bad
  from pg_policy p
  join pg_class c on c.oid = p.polrelid
  where has_any_column_privilege('lou_reader', c.oid, 'SELECT')
    and 0 = any(p.polroles);
  if bad is not null then
    raise exception 'LR-4: a policy for every role widens what lou_reader reads: %', bad;
  end if;

  select count(*) into readable
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and has_any_column_privilege('lou_reader', c.oid, 'SELECT');
  if readable = 0 then
    raise exception 'LR-4: lou_reader reads nothing, so these tests prove nothing';
  end if;
end $$;

-- ===========================================================================
-- LR-5. No column that looks like a key, a file's location or a provider's
--       reference.
-- ===========================================================================
do $$
declare
  bad text;
begin
  select string_agg(c.relname || '.' || a.attname, ', ' order by c.relname, a.attname)
    into bad
  from pg_attribute a
  join pg_class c on c.oid = a.attrelid
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind = 'r'
    and a.attnum > 0
    and not a.attisdropped
    and has_column_privilege('lou_reader', c.oid, a.attnum, 'SELECT')
    and a.attname ~ '(token|secret|password|credential|signature|idempotency|call_control|call_session|call_leg|_hash$|_key$|_path$|_url$|^stripe_|^telnyx_|^provider_)';
  if bad is not null then
    raise exception 'LR-5: lou_reader can read %', bad;
  end if;
end $$;

-- ===========================================================================
-- LR-6. No function that runs with its owner's rights, in any schema the API
--       serves. One of those would be a way around every test above.
-- ===========================================================================
do $$
declare
  bad text;
begin
  select string_agg(p.proname, ', ' order by p.proname) into bad
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'graphql_public')
    and p.prosecdef
    and has_function_privilege('lou_reader', p.oid, 'EXECUTE');
  if bad is not null then
    raise exception 'LR-6: lou_reader can run %', bad;
  end if;
end $$;

-- ===========================================================================
-- LR-7. The behaviour, on every table it reads. As lou_reader with a pass for
--       workspace A: no row of any other workspace, on any table, and A's own
--       tasks are all there.
-- ===========================================================================
create temporary table lou_reader_seen (
  relname text primary key,
  foreign_rows bigint not null,
  own_rows bigint not null
) on commit drop;
grant all on lou_reader_seen to lou_reader;

select set_config(
  'request.jwt.claims',
  '{"role":"lou_reader","lou_company":"10000000-0000-4000-8000-0000000000a1","lou_hidden":[]}',
  true
);

do $$
declare
  t record;
  foreign_rows bigint;
  own_rows bigint;
  tables text[];
begin
  select array_agg(c.relname order by c.relname) into tables
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind = 'r'
    and has_any_column_privilege('lou_reader', c.oid, 'SELECT');

  set local role lou_reader;
  for t in select unnest(tables) as relname loop
    execute format(
      'select count(*) filter (where company_id <> %L), count(*) from public.%I',
      '10000000-0000-4000-8000-0000000000a1', t.relname
    ) into foreign_rows, own_rows;
    insert into lou_reader_seen values (t.relname, foreign_rows, own_rows);
  end loop;
  reset role;
end $$;

do $$
declare
  bad text;
begin
  select string_agg(relname, ', ') into bad from lou_reader_seen where foreign_rows > 0;
  if bad is not null then
    raise exception 'LR-7: lou_reader saw another workspace''s rows in %', bad;
  end if;
  -- Four: two with no conversation and one on each line. Not the one in the Trash.
  if (select own_rows from lou_reader_seen where relname = 'tasks') is distinct from 4 then
    raise exception 'LR-7: lou_reader should see its workspace''s four tasks, saw %',
      (select own_rows from lou_reader_seen where relname = 'tasks');
  end if;
end $$;

-- Asking for the other workspace by name changes nothing.
do $$
declare
  n bigint;
begin
  set local role lou_reader;
  select count(*) into n from public.tasks
  where company_id = '10000000-0000-4000-8000-0000000000b1';
  reset role;
  if n is distinct from 0 then
    raise exception 'LR-7: lou_reader read % task(s) of a workspace it has no pass for', n;
  end if;
end $$;

-- ===========================================================================
-- LR-8. No workspace on the pass, or no pass at all: nothing, on every table.
-- ===========================================================================
truncate lou_reader_seen;

do $$
declare
  claims text;
  t record;
  n bigint;
  tables text[];
begin
  select array_agg(c.relname order by c.relname) into tables
  from pg_class c
  join pg_namespace n2 on n2.oid = c.relnamespace
  where n2.nspname = 'public'
    and c.relkind = 'r'
    and has_any_column_privilege('lou_reader', c.oid, 'SELECT');

  foreach claims in array array[
    '{"role":"lou_reader"}',
    '{"role":"lou_reader","lou_company":""}',
    '{"role":"lou_reader","lou_hidden":[]}',
    -- LR-11. The workspace is named and what is hidden is not, or is not a list.
    '{"role":"lou_reader","lou_company":"10000000-0000-4000-8000-0000000000a1"}',
    '{"role":"lou_reader","lou_company":"10000000-0000-4000-8000-0000000000a1","lou_hidden":null}',
    '{"role":"lou_reader","lou_company":"10000000-0000-4000-8000-0000000000a1","lou_hidden":"none"}',
    '{"role":"lou_reader","lou_company":"10000000-0000-4000-8000-0000000000a1","lou_hidden":{}}',
    ''
  ] loop
    perform set_config('request.jwt.claims', claims, true);
    set local role lou_reader;
    for t in select unnest(tables) as relname loop
      execute format('select count(*) from public.%I', t.relname) into n;
      if n is distinct from 0 then
        reset role;
        raise exception 'LR-8: with the pass % lou_reader read % row(s) of %', claims, n, t.relname;
      end if;
    end loop;
    reset role;
  end loop;
end $$;

-- ===========================================================================
-- LR-9. A table it was not given is refused outright, whatever the pass says.
-- ===========================================================================
select set_config(
  'request.jwt.claims',
  '{"role":"lou_reader","lou_company":"10000000-0000-4000-8000-0000000000a1","lou_hidden":[]}',
  true
);

do $$
declare
  t text;
  refused boolean;
begin
  foreach t in array array['api_keys', 'audit_log', 'companies', 'user_sessions',
                           'member_telephony_credentials', 'webhook_endpoints'] loop
    refused := false;
    begin
      set local role lou_reader;
      execute format('select count(*) from public.%I', t);
    exception when insufficient_privilege then
      refused := true;
    end;
    reset role;
    if refused is distinct from true then
      raise exception 'LR-9: lou_reader could read public.%', t;
    end if;
  end loop;
end $$;

-- ===========================================================================
-- LR-10. A number hidden from the person asking. The line f2 is on the pass
--        as hidden: it is not listed, and neither is its conversation, the
--        note in it, the task on it or the comment on that task. The open
--        line and everything with no line are still there.
-- LR-12. The task in the Trash is in none of these counts.
-- ===========================================================================
create temporary table lou_reader_counts (
  hidden text not null,
  relname text not null,
  n bigint not null,
  primary key (hidden, relname)
) on commit drop;
grant all on lou_reader_counts to lou_reader;

do $$
declare
  pass record;
  t text;
  n bigint;
begin
  for pass in
    select * from (values
      ('none', '[]'),
      ('f2', '["10000000-0000-4000-8000-0000000000f2"]'),
      ('both', '["10000000-0000-4000-8000-0000000000f1","10000000-0000-4000-8000-0000000000f2"]')
    ) as p(label, hidden)
  loop
    perform set_config(
      'request.jwt.claims',
      format('{"role":"lou_reader","lou_company":"10000000-0000-4000-8000-0000000000a1","lou_hidden":%s}', pass.hidden),
      true
    );
    set local role lou_reader;
    foreach t in array array[
      'phone_numbers', 'conversations', 'messages', 'tasks', 'task_comments', 'contacts'
    ] loop
      execute format('select count(*) from public.%I', t) into n;
      insert into lou_reader_counts values (pass.label, t, n);
    end loop;
    reset role;
  end loop;
end $$;

do $$
declare
  got text;
  want constant text :=
    'both:contacts=2,conversations=0,messages=0,phone_numbers=0,task_comments=0,tasks=2;'
    'f2:contacts=2,conversations=1,messages=1,phone_numbers=1,task_comments=0,tasks=3;'
    'none:contacts=2,conversations=2,messages=2,phone_numbers=2,task_comments=1,tasks=4';
begin
  select string_agg(line, ';' order by hidden) into got
  from (
    select hidden, hidden || ':' || string_agg(relname || '=' || n, ',' order by relname) as line
    from lou_reader_counts
    group by hidden
  ) lines;
  if got is distinct from want then
    raise exception E'LR-10: with numbers hidden lou_reader read\n  %\nand should have read\n  %', got, want;
  end if;
end $$;

-- Asking for the hidden line's rows by id changes nothing.
do $$
declare
  n bigint;
begin
  perform set_config(
    'request.jwt.claims',
    '{"role":"lou_reader","lou_company":"10000000-0000-4000-8000-0000000000a1","lou_hidden":["10000000-0000-4000-8000-0000000000f2"]}',
    true
  );
  set local role lou_reader;
  select
    (select count(*) from public.conversations where id = '10000000-0000-4000-8000-0000000000e2')
    + (select count(*) from public.tasks where id = '10000000-0000-4000-8000-000000000072')
    + (select count(*) from public.messages
       where conversation_id = '10000000-0000-4000-8000-0000000000e2')
    + (select count(*) from public.tasks where deleted_at is not null)
  into n;
  reset role;
  if n is distinct from 0 then
    raise exception 'LR-10/LR-12: lou_reader read % hidden or deleted row(s) it asked for by id', n;
  end if;
end $$;

rollback;
