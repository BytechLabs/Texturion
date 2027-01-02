-- Lou's database role (20270101100000_lou_reads_through_its_own_role.sql).
--
-- lou_reader is the role Lou's lookups run as. These tests are the fence: they
-- fail when a later migration gives the role more than it was meant to have.
--
--   LR-1  the role cannot skip row security, owns nothing, belongs to nothing
--   LR-2  the role's own limits: two seconds a query, five for a transaction
--         left open, ten connections
--   LR-3  it can change nothing, on any table
--   LR-4  every table it reads is fenced to one workspace by the same policy
--   LR-5  it reads no column that looks like a key or a provider's reference,
--         and none that the app keeps from a plain member
--   LR-6  the one function it can run with somebody else's rights is the
--         one that checks its pass, and nobody else can reach the keys
--   LR-7  with a pass for workspace A it sees A's rows and none of B's
--   LR-8  with no workspace on the pass it sees nothing
--   LR-9  it cannot read a table it was not given
--   LR-10 a number hidden from the person asking is hidden from Lou, with
--         its conversations and what hangs off them
--   LR-11 a pass that does not say which numbers are hidden reads nothing
--   LR-12 what is in the Trash is not read, and neither is what hangs off it.
--         lou_private.proposals_leave_with_record() counts on exactly this: it
--         keeps a proposal written after a record went to the Trash, because
--         nothing read since then can hold that record's words. Loosen one of
--         these rules and that count has to change with it.
--   LR-13 a pass is believed only when one of our keys signed it and its
--         time is not up: a workspace cannot be named by hand
--   LR-14 it reads the names of its own workspace's crew and nobody else's
--   LR-15 every row that hangs off another asks whether that one can be seen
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

-- Who is on call. In workspace A: a shift that is running, one still to come, one
-- for the closed line only, and one that is over. In workspace B: one running.
insert into public.on_call_shifts (id, company_id, user_id, phone_number_id, starts_at, ends_at)
values ('10000000-0000-4000-8000-0000000000c1', '10000000-0000-4000-8000-0000000000a1',
        '10000000-0000-4000-8000-000000000001', null, now() - interval '1 hour', now() + interval '8 hours'),
       ('10000000-0000-4000-8000-0000000000c2', '10000000-0000-4000-8000-0000000000a1',
        '10000000-0000-4000-8000-000000000001', null, now() + interval '1 day', now() + interval '2 days'),
       ('10000000-0000-4000-8000-0000000000c3', '10000000-0000-4000-8000-0000000000a1',
        '10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-0000000000f2',
        now() + interval '3 days', now() + interval '4 days'),
       ('10000000-0000-4000-8000-0000000000c4', '10000000-0000-4000-8000-0000000000a1',
        '10000000-0000-4000-8000-000000000001', null, now() - interval '2 days', now() - interval '1 hour'),
       ('10000000-0000-4000-8000-0000000000c5', '10000000-0000-4000-8000-0000000000b1',
        '10000000-0000-4000-8000-000000000001', null, now() - interval '1 hour', now() + interval '8 hours');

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
-- LR-2. The role's own limits, set on the role so no caller has to remember
--       them.
-- ===========================================================================
do $$
declare
  setting text;
begin
  foreach setting in array array[
    'statement_timeout=2s', 'idle_in_transaction_session_timeout=5s'
  ] loop
    if not exists (
      select 1
      from pg_db_role_setting s
      join pg_roles r on r.oid = s.setrole
      where r.rolname = 'lou_reader'
        and setting = any(s.setconfig)
    ) then
      raise exception 'LR-2: lou_reader is missing the setting %', setting;
    end if;
  end loop;
  if (select rolconnlimit from pg_roles where rolname = 'lou_reader') is distinct from 10 then
    raise exception 'LR-2: lou_reader should hold at most ten connections';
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
  -- public is the schema it reads rows in. lou_search holds the search index and
  -- the kind of number it is made of, and has a suite of its own.
  select string_agg(nspname, ', ') into bad
  from pg_namespace
  where nspname not in ('pg_catalog', 'information_schema', 'public', 'lou_search')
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
    -- The search index: its two rules are pinned in lou_search.test.sql (LS-6).
    and not (n.nspname = 'lou_search' and c.relname = 'entries' and c.relkind = 'r' and c.relrowsecurity)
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

-- What the app keeps from a plain member is not Lou's either: who is kept off
-- which line, a teammate's private note and sign-in state, what a provider
-- answered, and what a line the person may not see was last used for. For the
-- crew list, the numbers, the ratings and the payments the whole of what Lou
-- reads is written down here.
do $$
declare
  bad text;
  got text;
  pinned record;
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
    and (
      c.relname in ('number_access', 'call_records')
      or a.attname ~ '(^deleted_|^purged_|^erasure_|^merged_|_deleted_|^trashed_|^last_activity_at$|^joining_note$|^signed_out_before$|^mfa_|provision|connection_id|^payload$|^error_code$|^error_detail$)'
    );
  if bad is not null then
    raise exception 'LR-5: lou_reader can read %', bad;
  end if;

  for pinned in
    select * from (values
      ('company_members', 'company_id, created_at, deactivated_at, id, role, user_id'),
      ('job_ratings', 'answered_at, asked_at, company_id, contact_id, conversation_id, created_at, id, score, task_id'),
      ('on_call_shifts', 'company_id, ends_at, id, phone_number_id, starts_at, user_id'),
      ('payment_requests', 'amount_cents, amount_received_cents, amount_refunded_cents, cancelled_at, cancelled_by, company_id, contact_id, conversation_id, created_at, created_by, currency, description, dispute_answer_by, dispute_outcome, disputed_at, expires_at, id, message_id, paid_at, paid_by, quote_id, refunded_at, reminded_at, status, updated_at'),
      ('phone_numbers', 'company_id, country, created_at, id, label, number_e164, status, timezone')
    ) as l(relname, cols)
  loop
    select string_agg(a.attname, ', ' order by a.attname) into got
    from pg_attribute a
    where a.attrelid = ('public.' || pinned.relname)::regclass
      and a.attnum > 0
      and not a.attisdropped
      and has_column_privilege('lou_reader', a.attrelid, a.attnum, 'SELECT');
    if got is distinct from pinned.cols then
      raise exception 'LR-5: of public.% lou_reader reads (%), and the list here says (%)',
        pinned.relname, got, pinned.cols;
    end if;
  end loop;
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
    + (select count(*) from public.tasks where id = '10000000-0000-4000-8000-000000000073')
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

-- ===========================================================================
-- LR-12. The Trash, for somebody no number is closed to. What was thrown away
--        is not read, and neither is what hangs off it: the texts and the task
--        of a deleted conversation, the file on a deleted text, the comment on
--        a deleted task, the phones, addresses and tags of a deleted contact, a
--        call whose voicemail was deleted. Every thrown-away row has a twin
--        that was kept, so a rule that hides everything fails here too.
-- ===========================================================================
insert into public.contacts (id, company_id, phone_e164, deleted_at)
values ('10000000-0000-4000-8000-0000000000d3', '10000000-0000-4000-8000-0000000000a1', '+15555550103', null),
       ('10000000-0000-4000-8000-0000000000d4', '10000000-0000-4000-8000-0000000000a1', '+15555550104', now());

-- d5 was merged into d1: it has no deleted_at, and it is not a customer any more.
insert into public.contacts (id, company_id, phone_e164, merged_into, merged_at)
values ('10000000-0000-4000-8000-0000000000d5', '10000000-0000-4000-8000-0000000000a1', '+15555550105',
        '10000000-0000-4000-8000-0000000000d1', now());

insert into public.contact_phones (id, company_id, contact_id, phone_e164)
values ('10000000-0000-4000-8000-0000000000c1', '10000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000d1', '+15555550111'),
       ('10000000-0000-4000-8000-0000000000c2', '10000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000d4', '+15555550112'),
       ('10000000-0000-4000-8000-0000000000c5', '10000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000d5', '+15555550115');

insert into public.contact_addresses (id, company_id, contact_id, address)
values ('10000000-0000-4000-8000-0000000000c3', '10000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000d1', '1 Sample Street'),
       ('10000000-0000-4000-8000-0000000000c4', '10000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000d4', '2 Sample Street');

insert into public.tags (id, company_id, name)
values ('10000000-0000-4000-8000-000000000091', '10000000-0000-4000-8000-0000000000a1', 'Sample tag');

insert into public.contact_tags (company_id, contact_id, tag_id)
values ('10000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000d1', '10000000-0000-4000-8000-000000000091'),
       ('10000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000d4', '10000000-0000-4000-8000-000000000091');

-- e3 is on the open line and in the Trash. Nothing in it was stamped.
insert into public.conversations (id, company_id, contact_id, phone_number_id, deleted_at)
values ('10000000-0000-4000-8000-0000000000e3', '10000000-0000-4000-8000-0000000000a1',
        '10000000-0000-4000-8000-0000000000d3', '10000000-0000-4000-8000-0000000000f1', now());

insert into public.messages (id, company_id, conversation_id, direction, body, deleted_at)
values ('10000000-0000-4000-8000-000000000033', '10000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000e3', 'note', 'a note in a deleted conversation', null),
       ('10000000-0000-4000-8000-000000000034', '10000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000e1', 'note', 'a deleted note', now()),
       ('10000000-0000-4000-8000-000000000035', '10000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000e1', 'note', 'a kept note with a file', null);

insert into public.message_attachments (id, message_id, company_id, storage_path, content_type)
values ('10000000-0000-4000-8000-000000000041', '10000000-0000-4000-8000-000000000034', '10000000-0000-4000-8000-0000000000a1', 'sample/lou-reader-41', 'image/jpeg'),
       ('10000000-0000-4000-8000-000000000042', '10000000-0000-4000-8000-000000000035', '10000000-0000-4000-8000-0000000000a1', 'sample/lou-reader-42', 'image/jpeg');

insert into public.tasks (id, company_id, title, created_by_user_id, conversation_id)
values ('10000000-0000-4000-8000-000000000074', '10000000-0000-4000-8000-0000000000a1', 'Task in a deleted conversation',
        '10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-0000000000e3');

insert into public.task_comments (id, company_id, task_id, author_user_id, body)
values ('10000000-0000-4000-8000-000000000051', '10000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-000000000073', '10000000-0000-4000-8000-000000000001', 'a comment on a deleted task'),
       ('10000000-0000-4000-8000-000000000052', '10000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-000000000071', '10000000-0000-4000-8000-000000000001', 'a comment on a kept task');

insert into public.calls
  (id, company_id, call_session_id, phone_number_id, conversation_id, voicemail_transcript,
   voicemail_deleted_at, deleted_at)
values ('10000000-0000-4000-8000-000000000061', '10000000-0000-4000-8000-0000000000a1', 'lou-reader-call-1', '10000000-0000-4000-8000-0000000000f1', null, 'a kept voicemail', null, null),
       ('10000000-0000-4000-8000-000000000062', '10000000-0000-4000-8000-0000000000a1', 'lou-reader-call-2', '10000000-0000-4000-8000-0000000000f1', null, 'a deleted voicemail', now(), null),
       ('10000000-0000-4000-8000-000000000063', '10000000-0000-4000-8000-0000000000a1', 'lou-reader-call-3', '10000000-0000-4000-8000-0000000000f1', null, null, null, now()),
       ('10000000-0000-4000-8000-000000000064', '10000000-0000-4000-8000-0000000000a1', 'lou-reader-call-4', '10000000-0000-4000-8000-0000000000f1', '10000000-0000-4000-8000-0000000000e3', 'a voicemail in a deleted conversation', null, null);

insert into public.attachments (id, company_id, owner_type, owner_id, conversation_id, storage_path)
values ('10000000-0000-4000-8000-000000000081', '10000000-0000-4000-8000-0000000000a1', 'task', '10000000-0000-4000-8000-000000000071', null, 'sample/lou-reader-81'),
       ('10000000-0000-4000-8000-000000000082', '10000000-0000-4000-8000-0000000000a1', 'task', '10000000-0000-4000-8000-000000000073', null, 'sample/lou-reader-82'),
       ('10000000-0000-4000-8000-000000000083', '10000000-0000-4000-8000-0000000000a1', 'note', '10000000-0000-4000-8000-000000000034', '10000000-0000-4000-8000-0000000000e1', 'sample/lou-reader-83'),
       ('10000000-0000-4000-8000-000000000084', '10000000-0000-4000-8000-0000000000a1', 'task_comment', '10000000-0000-4000-8000-000000000051', null, 'sample/lou-reader-84'),
       ('10000000-0000-4000-8000-000000000085', '10000000-0000-4000-8000-0000000000a1', 'note', '10000000-0000-4000-8000-000000000035', '10000000-0000-4000-8000-0000000000e1', 'sample/lou-reader-85'),
       ('10000000-0000-4000-8000-000000000086', '10000000-0000-4000-8000-0000000000a1', 'task_comment', '10000000-0000-4000-8000-000000000052', null, 'sample/lou-reader-86');

do $$
declare
  row record;
  n bigint;
  wrong text := '';
begin
  perform set_config('lou.pass', pg_temp.lou_pass_for('10000000-0000-4000-8000-0000000000a1'), true);
  set local role lou_reader;
  for row in
    select * from (values
      ('the deleted conversation', 'conversations', 'id', '10000000-0000-4000-8000-0000000000e3', 0),
      ('a note in the deleted conversation', 'messages', 'id', '10000000-0000-4000-8000-000000000033', 0),
      ('every text of the deleted conversation', 'messages', 'conversation_id', '10000000-0000-4000-8000-0000000000e3', 0),
      ('the task in the deleted conversation', 'tasks', 'id', '10000000-0000-4000-8000-000000000074', 0),
      ('the voicemail in the deleted conversation', 'calls', 'id', '10000000-0000-4000-8000-000000000064', 0),
      ('a deleted note', 'messages', 'id', '10000000-0000-4000-8000-000000000034', 0),
      ('the file on a deleted note', 'message_attachments', 'id', '10000000-0000-4000-8000-000000000041', 0),
      ('the upload on a deleted note', 'attachments', 'id', '10000000-0000-4000-8000-000000000083', 0),
      ('the deleted task', 'tasks', 'id', '10000000-0000-4000-8000-000000000073', 0),
      ('a comment on the deleted task', 'task_comments', 'id', '10000000-0000-4000-8000-000000000051', 0),
      ('the upload on the deleted task', 'attachments', 'id', '10000000-0000-4000-8000-000000000082', 0),
      ('the upload on a comment of the deleted task', 'attachments', 'id', '10000000-0000-4000-8000-000000000084', 0),
      ('a call whose voicemail was deleted', 'calls', 'id', '10000000-0000-4000-8000-000000000062', 0),
      ('a deleted call', 'calls', 'id', '10000000-0000-4000-8000-000000000063', 0),
      ('the deleted contact', 'contacts', 'id', '10000000-0000-4000-8000-0000000000d4', 0),
      ('a phone of the deleted contact', 'contact_phones', 'contact_id', '10000000-0000-4000-8000-0000000000d4', 0),
      ('an address of the deleted contact', 'contact_addresses', 'contact_id', '10000000-0000-4000-8000-0000000000d4', 0),
      ('a tag of the deleted contact', 'contact_tags', 'contact_id', '10000000-0000-4000-8000-0000000000d4', 0),
      ('a customer that was merged into another', 'contacts', 'id', '10000000-0000-4000-8000-0000000000d5', 0),
      ('a phone of the merged customer', 'contact_phones', 'contact_id', '10000000-0000-4000-8000-0000000000d5', 0),
      -- The twins that were kept.
      ('a kept note', 'messages', 'id', '10000000-0000-4000-8000-000000000035', 1),
      ('the file on a kept note', 'message_attachments', 'id', '10000000-0000-4000-8000-000000000042', 1),
      ('the upload on a kept note', 'attachments', 'id', '10000000-0000-4000-8000-000000000085', 1),
      ('the upload on a kept task', 'attachments', 'id', '10000000-0000-4000-8000-000000000081', 1),
      ('the upload on a comment of a kept task', 'attachments', 'id', '10000000-0000-4000-8000-000000000086', 1),
      ('a comment on a kept task', 'task_comments', 'id', '10000000-0000-4000-8000-000000000052', 1),
      ('a kept voicemail', 'calls', 'id', '10000000-0000-4000-8000-000000000061', 1),
      ('a phone of a kept contact', 'contact_phones', 'id', '10000000-0000-4000-8000-0000000000c1', 1),
      ('an address of a kept contact', 'contact_addresses', 'id', '10000000-0000-4000-8000-0000000000c3', 1),
      ('a tag of a kept contact', 'contact_tags', 'contact_id', '10000000-0000-4000-8000-0000000000d1', 1),
      ('the contact whose conversation was deleted', 'contacts', 'id', '10000000-0000-4000-8000-0000000000d3', 1)
    ) as l(what, relname, col, val, want)
  loop
    execute format('select count(*) from public.%I where %I = %L', row.relname, row.col, row.val) into n;
    if n is distinct from row.want::bigint then
      wrong := wrong || format(E'\n  %s: read %s, should read %s', row.what, n, row.want);
    end if;
  end loop;
  reset role;
  if wrong is distinct from '' then
    raise exception 'LR-12: with nothing hidden lou_reader got the Trash wrong:%', wrong;
  end if;
end $$;

-- ===========================================================================
-- LR-15. Every row that hangs off a conversation, a task, a text or a contact
--        asks whether that one can be seen. Read from the catalog, so a table
--        added later without the question fails here.
-- ===========================================================================
do $$
declare
  missing text;
begin
  with readable as (
    select c.oid, c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
      and has_any_column_privilege('lou_reader', c.oid, 'SELECT')
  ),
  links as (
    -- A link that has to be there for the row to exist.
    select r.oid, r.relname, a.attname
    from pg_constraint k
    join readable r on r.oid = k.conrelid
    join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
    where k.contype = 'f' and array_length(k.conkey, 1) = 1 and a.attnotnull
      and (
        k.confrelid in ('public.conversations'::regclass, 'public.tasks'::regclass, 'public.messages'::regclass)
        or (k.confrelid = 'public.contacts'::regclass and r.relname like 'contact\_%')
      )
      -- The summary is kept by its conversation. Its last text is only a marker.
      and (r.relname, a.attname) <> ('conversation_summaries', 'last_message_id')
    union
    -- And every conversation a row names, required or not.
    select r.oid, r.relname, a.attname
    from readable r
    join pg_attribute a on a.attrelid = r.oid and a.attname = 'conversation_id' and not a.attisdropped
  )
  select string_agg(l.relname || '.' || l.attname, ', ' order by l.relname, l.attname)
    into missing
  from links l
  where not exists (
    select 1 from pg_policy p
    where p.polrelid = l.oid
      and p.polname = 'lou_reads_as_one_person'
      and not p.polpermissive
      and pg_get_expr(p.polqual, p.polrelid) like '%seen.id = ' || l.relname || '.' || l.attname || ')%'
  );
  if missing is not null then
    raise exception 'LR-15: nothing asks whether the row behind % can be seen', missing;
  end if;
end $$;

-- ===========================================================================
-- LR-16. Who is on call. The crew is sent every shift that is running or still
--        to come, so those are read, whichever numbers are closed to the
--        person asking. A shift that is over is sent to nobody, and is not
--        read, also when it is asked for by its id. No other workspace's.
-- ===========================================================================
do $$
declare
  pass record;
  got text;
  n bigint;
begin
  for pass in
    select * from (values
      ('none', '[]'),
      ('f2', '["10000000-0000-4000-8000-0000000000f2"]')
    ) as p(label, hidden)
  loop
    perform set_config('lou.pass', pg_temp.lou_pass_for('10000000-0000-4000-8000-0000000000a1', pass.hidden), true);
    set local role lou_reader;
    select string_agg(right(id::text, 2), ',' order by id) into got from public.on_call_shifts;
    select count(*) into n from public.on_call_shifts
    where id in ('10000000-0000-4000-8000-0000000000c4', '10000000-0000-4000-8000-0000000000c5');
    reset role;
    if got is distinct from 'c1,c2,c3' then
      raise exception 'LR-16: with % hidden lou_reader read the shifts (%), and should read c1, c2 and c3', pass.label, got;
    end if;
    if n is distinct from 0 then
      raise exception 'LR-16: lou_reader read % shift(s) that are over or another workspace''s, asked for by id', n;
    end if;
  end loop;

  -- The number a shift is for is read through the numbers table, so a closed one has no name to give.
  perform set_config(
    'lou.pass',
    pg_temp.lou_pass_for('10000000-0000-4000-8000-0000000000a1', '["10000000-0000-4000-8000-0000000000f2"]'),
    true
  );
  set local role lou_reader;
  select count(*) into n
  from public.on_call_shifts s
  join public.phone_numbers p on p.id = s.phone_number_id;
  reset role;
  if n is distinct from 0 then
    raise exception 'LR-16: lou_reader read the closed number of % shift(s)', n;
  end if;

  -- Who wrote a shift down is not Lou's to read.
  if has_column_privilege('lou_reader', 'public.on_call_shifts', 'created_by', 'SELECT')
     or has_column_privilege('lou_reader', 'public.on_call_shifts', 'created_at', 'SELECT') then
    raise exception 'LR-16: lou_reader reads who wrote a shift down, or when';
  end if;
end $$;

rollback;
