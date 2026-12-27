-- Lou's database role (20261231100000_lou_reads_through_its_own_role.sql).
--
-- lou_reader is the role Lou's lookups run as. These tests are the fence: they
-- fail when a later migration gives the role more than it was meant to have.
--
--   LR-1  the role cannot skip row security, owns nothing, belongs to nothing
--   LR-2  any one query is ended after two seconds
--   LR-3  it can change nothing, on any table
--   LR-4  every table it reads is fenced to one workspace by the same policy
--   LR-5  it reads no column that looks like a key or a provider's reference
--   LR-6  the one function it can run with somebody else's rights is the
--         one that checks its pass, and nobody else can reach the keys
--   LR-7  with a pass for workspace A it sees A's rows and none of B's
--   LR-8  with no workspace on the pass it sees nothing
--   LR-9  it cannot read a table it was not given
--   LR-10 a number hidden from the person asking is hidden from Lou, with
--         its conversations and what hangs off them
--   LR-11 a pass that does not say which numbers are hidden reads nothing
--   LR-12 what is in the Trash is not read
--   LR-13 a pass is believed only when one of our keys signed it and its
--         time is not up: a workspace cannot be named by hand
--   LR-14 it reads the names of its own workspace's crew and nobody else's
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

-- A key for this run, and a way to sign a pass with it the way the server does.
insert into lou_private.pass_keys (key) values (decode(repeat('5a', 32), 'hex'));

create function pg_temp.lou_b64(b bytea) returns text language sql immutable as $$
  select translate(rtrim(replace(encode(b, 'base64'), E'\n', ''), '='), '+/', '-_')
$$;

create function pg_temp.lou_sign(claims text, key bytea default decode(repeat('5a', 32), 'hex'))
returns text language sql as $$
  select b.body || '.' || pg_temp.lou_b64(extensions.hmac(convert_to(b.body, 'utf8'), key, 'sha256'))
  from (select 'v1.' || pg_temp.lou_b64(convert_to(claims, 'utf8')) as body) b
$$;

-- A pass the server would make: a workspace, the hidden numbers, a minute to live.
create function pg_temp.lou_pass_for(company text, hidden text default '[]', seconds int default 60)
returns text language sql as $$
  select pg_temp.lou_sign(format(
    '{"c":%s,"h":%s,"exp":%s}',
    to_json(company), hidden, extract(epoch from now())::bigint + seconds
  ))
$$;

-- ===========================================================================
-- LR-1. The role itself. Whether it can sign in is each environment's to say:
--       the migration gives it no login, and a database Lou is switched on for
--       gives it one with a password of its own.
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
  if r.rolsuper or r.rolbypassrls or r.rolcreaterole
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
  -- Nobody turns into Lou's role from a sign-in of their own. Lou signs in as it.
  select string_agg(m.rolname, ', ') into parents
  from pg_auth_members a
  join pg_roles m on m.oid = a.member
  where a.roleid = r.oid and (a.set_option or a.inherit_option);
  if parents is not null then
    raise exception 'LR-1: % can become lou_reader', parents;
  end if;
end $$;

-- For the rest of this file only, and rolled back with it: the tests below run
-- as the role to see what it sees.
do $$
begin
  execute format('grant lou_reader to %I with inherit false, set true', current_user);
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
      -- The one table with no workspace of its own: people's names, shown only
      -- for the crew list this role can see (LR-14).
      n.nspname = 'public'
      and c.relname = 'profiles'
      and c.relrowsecurity
      and (
        select count(*) = 1
           and bool_and(p.polcmd = 'r' and p.polpermissive and p.polname = 'lou_reads_its_crew')
           and bool_and(
             regexp_replace(pg_get_expr(p.polqual, p.polrelid), '\s+', ' ', 'g')
               = '(EXISTS ( SELECT 1 FROM company_members crew WHERE (crew.user_id = profiles.user_id)))'
           )
        from pg_policy p
        where p.polrelid = c.oid
          and (select oid from pg_roles where rolname = 'lou_reader') = any(p.polroles)
      )
      and (
        select array_agg(a.attname::text order by a.attname) = array['display_name', 'user_id']
        from pg_attribute a
        where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
          and has_column_privilege('lou_reader', c.oid, a.attnum, 'SELECT')
      )
    )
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
-- LR-6. One function that runs with its owner's rights, and only that one:
--       the check of the pass, which has to read the keys. It takes nothing
--       and looks nowhere but where it says. The keys themselves are out of
--       reach of every role that can sign in to the API or as Lou.
-- ===========================================================================
do $$
declare
  bad text;
  r text;
begin
  select string_agg(p.proname, ', ' order by p.proname) into bad
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where p.prosecdef
    and n.nspname not in ('pg_catalog', 'information_schema')
    and has_schema_privilege('lou_reader', n.oid, 'USAGE')
    and has_function_privilege('lou_reader', p.oid, 'EXECUTE')
    and not (n.nspname = 'public' and p.proname = 'lou_pass');
  if bad is not null then
    raise exception 'LR-6: lou_reader can run %', bad;
  end if;

  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'lou_pass'
      and p.pronargs = 0 and p.prosecdef
      and p.proconfig = array['search_path=""']
  ) then
    raise exception 'LR-6: lou_pass() is not the narrow function it was written as';
  end if;

  foreach r in array array['lou_reader', 'anon', 'authenticated', 'service_role', 'authenticator'] loop
    if exists (select 1 from pg_roles where rolname = r) and (
      has_schema_privilege(r, 'lou_private', 'USAGE')
      or has_table_privilege(r, 'lou_private.pass_keys', 'SELECT, INSERT, UPDATE, DELETE')
    ) then
      raise exception 'LR-6: % can reach the keys a pass is signed with', r;
    end if;
    if r not in ('lou_reader') and exists (select 1 from pg_roles where rolname = r) and (
      has_function_privilege(r, 'public.lou_pass()', 'EXECUTE')
      or has_function_privilege(r, 'public.lou_company_id()', 'EXECUTE')
      or has_function_privilege(r, 'public.lou_hidden_numbers()', 'EXECUTE')
    ) then
      raise exception 'LR-6: % can run a function that is only lou_reader''s', r;
    end if;
  end loop;

  if has_schema_privilege('public', 'lou_private', 'USAGE') is true then
    raise exception 'LR-6: every role can enter lou_private';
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

select set_config('lou.pass', pg_temp.lou_pass_for('10000000-0000-4000-8000-0000000000a1'), true);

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
    -- People's names have no workspace column: LR-14 is their test.
    and c.relname <> 'profiles'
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
  p record;
  t record;
  n bigint;
  tables text[];
  later constant bigint := extract(epoch from now())::bigint + 60;
  good constant text := pg_temp.lou_pass_for('10000000-0000-4000-8000-0000000000a1');
  theirs constant text := pg_temp.lou_pass_for('10000000-0000-4000-8000-0000000000b1');
begin
  select array_agg(c.relname order by c.relname) into tables
  from pg_class c
  join pg_namespace n2 on n2.oid = c.relnamespace
  where n2.nspname = 'public'
    and c.relkind = 'r'
    and has_any_column_privilege('lou_reader', c.oid, 'SELECT');

  for p in
    select * from (values
      ('no pass', ''),
      ('no workspace', pg_temp.lou_sign(format('{"h":[],"exp":%s}', later))),
      ('an empty workspace', pg_temp.lou_sign(format('{"c":"","h":[],"exp":%s}', later))),
      -- LR-11. The workspace is named and what is hidden is not, or is not a list.
      ('nothing about hidden numbers', pg_temp.lou_sign(format('{"c":"10000000-0000-4000-8000-0000000000a1","exp":%s}', later))),
      ('hidden: null', pg_temp.lou_sign(format('{"c":"10000000-0000-4000-8000-0000000000a1","h":null,"exp":%s}', later))),
      ('hidden: a word', pg_temp.lou_sign(format('{"c":"10000000-0000-4000-8000-0000000000a1","h":"none","exp":%s}', later))),
      ('hidden: an object', pg_temp.lou_sign(format('{"c":"10000000-0000-4000-8000-0000000000a1","h":{},"exp":%s}', later))),
      -- LR-13. Everything about the pass is right except who signed it or when.
      ('another key', pg_temp.lou_sign(format('{"c":"10000000-0000-4000-8000-0000000000a1","h":[],"exp":%s}', later),
                                      decode(repeat('a5', 32), 'hex'))),
      ('time up', pg_temp.lou_sign(format('{"c":"10000000-0000-4000-8000-0000000000a1","h":[],"exp":%s}', later - 61))),
      ('good for an hour', pg_temp.lou_sign(format('{"c":"10000000-0000-4000-8000-0000000000a1","h":[],"exp":%s}', later + 3600))),
      ('no end', pg_temp.lou_sign('{"c":"10000000-0000-4000-8000-0000000000a1","h":[]}')),
      ('an end in words', pg_temp.lou_sign(format('{"c":"10000000-0000-4000-8000-0000000000a1","h":[],"exp":"%s"}', later))),
      ('claims written by hand', format('{"c":"10000000-0000-4000-8000-0000000000a1","h":[],"exp":%s}', later)),
      ('no signature', split_part(good, '.', 1) || '.' || split_part(good, '.', 2) || '.'),
      ('a made-up signature',
       split_part(good, '.', 1) || '.' || split_part(good, '.', 2) || '.' || repeat('A', 43)),
      ('another pass''s signature',
       split_part(good, '.', 1) || '.' || split_part(good, '.', 2) || '.' || split_part(theirs, '.', 3)),
      ('another version', 'v2.' || split_part(good, '.', 2) || '.' || split_part(good, '.', 3))
    ) as v(what, pass)
  loop
    perform set_config('lou.pass', p.pass, true);
    set local role lou_reader;
    for t in select unnest(tables) as relname loop
      execute format('select count(*) from public.%I', t.relname) into n;
      if n is distinct from 0 then
        reset role;
        raise exception 'LR-8: with % lou_reader read % row(s) of %', p.what, n, t.relname;
      end if;
    end loop;
    reset role;
  end loop;

  -- The way in that a gateway used to offer is not one any more.
  perform set_config('lou.pass', '', true);
  perform set_config(
    'request.jwt.claims',
    '{"role":"lou_reader","lou_company":"10000000-0000-4000-8000-0000000000a1","lou_hidden":[],"c":"10000000-0000-4000-8000-0000000000a1","h":[]}',
    true
  );
  set local role lou_reader;
  select count(*) into n from public.tasks;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  if n is distinct from 0 then
    raise exception 'LR-13: claims with no signed pass read % task(s)', n;
  end if;

  -- And the good pass does read, or the loop above proves nothing.
  perform set_config('lou.pass', good, true);
  set local role lou_reader;
  select count(*) into n from public.tasks;
  reset role;
  if n is distinct from 4 then
    raise exception 'LR-13: a good pass should read four tasks, read %', n;
  end if;
end $$;

-- ===========================================================================
-- LR-9. A table it was not given is refused outright, whatever the pass says.
-- ===========================================================================
select set_config('lou.pass', pg_temp.lou_pass_for('10000000-0000-4000-8000-0000000000a1'), true);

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
    perform set_config('lou.pass', pg_temp.lou_pass_for('10000000-0000-4000-8000-0000000000a1', pass.hidden), true);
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
    'lou.pass',
    pg_temp.lou_pass_for('10000000-0000-4000-8000-0000000000a1', '["10000000-0000-4000-8000-0000000000f2"]'),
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

-- ===========================================================================
-- LR-14. The crew's names. One person on each crew, and one on neither. With a
--        pass for a workspace Lou reads the names of that crew and no others.
-- ===========================================================================
insert into auth.users (id, email, encrypted_password, email_confirmed_at,
                        created_at, updated_at, aud, role)
values ('10000000-0000-4000-8000-000000000002', 'lou-crew-a@test.local', '', now(),
        now(), now(), 'authenticated', 'authenticated'),
       ('10000000-0000-4000-8000-000000000003', 'lou-crew-b@test.local', '', now(),
        now(), now(), 'authenticated', 'authenticated'),
       ('10000000-0000-4000-8000-000000000004', 'lou-nobody@test.local', '', now(),
        now(), now(), 'authenticated', 'authenticated')
on conflict (id) do nothing;

insert into public.profiles (user_id, display_name)
values ('10000000-0000-4000-8000-000000000002', 'Sample Plumber'),
       ('10000000-0000-4000-8000-000000000003', 'Sample Roofer'),
       ('10000000-0000-4000-8000-000000000004', 'Sample Stranger')
on conflict (user_id) do update set display_name = excluded.display_name;

insert into public.company_members (company_id, user_id, role)
values ('10000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-000000000002', 'member'),
       ('10000000-0000-4000-8000-0000000000b1', '10000000-0000-4000-8000-000000000003', 'member')
on conflict do nothing;

do $$
declare
  p record;
  got text;
begin
  for p in
    select * from (values
      ('10000000-0000-4000-8000-0000000000a1', 'Sample Plumber'),
      ('10000000-0000-4000-8000-0000000000b1', 'Sample Roofer')
    ) as v(company, want)
  loop
    perform set_config('lou.pass', pg_temp.lou_pass_for(p.company), true);
    set local role lou_reader;
    select string_agg(display_name, ', ' order by display_name) into got
    from public.profiles
    where display_name like 'Sample %' and display_name <> 'Sample Owner';
    reset role;
    if got is distinct from p.want then
      raise exception 'LR-14: with a pass for % lou_reader read the names [%], not [%]', p.company, got, p.want;
    end if;
  end loop;

  -- Asked for by id, somebody on another crew or on none is still not there.
  perform set_config('lou.pass', pg_temp.lou_pass_for('10000000-0000-4000-8000-0000000000a1'), true);
  set local role lou_reader;
  select string_agg(display_name, ', ') into got
  from public.profiles
  where user_id in ('10000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000004');
  reset role;
  if got is not null then
    raise exception 'LR-14: lou_reader read the name of somebody outside its crew: %', got;
  end if;
end $$;

rollback;
