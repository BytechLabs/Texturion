-- Loonext service_role grant assertion suite (SPEC §6 — Worker data access).
-- The Worker's sb_secret_ key executes as service_role over PostgREST; direct
-- table operations require explicit DML grants because the no-auto-grant
-- default is kept (20260701030000_service_role_grants.sql provides them).
-- psql-runnable: every test is a DO block that RAISEs EXCEPTION on failure.
-- Run with: pnpm run db:test:service-role-grants
-- The whole suite runs in one transaction and ROLLS BACK.

\set ON_ERROR_STOP on

begin;

-- ===========================================================================
-- G1. service_role holds SELECT, INSERT, UPDATE and DELETE on every public
--     table (Worker .from() paths: webhook ledgers, membership lookups,
--     crons, routes).
-- ===========================================================================
do $$
declare
  bad text;
begin
  select string_agg(c.relname, ', ' order by c.relname) into bad
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind in ('r', 'p')
    -- contact_messages is intentionally append-only (SELECT + INSERT only, no
    -- UPDATE/DELETE grant): a public contact-form store the Worker writes and
    -- reads but never mutates (20260707200000_contact_messages.sql). Exempt it
    -- from the blanket full-DML invariant rather than weakening its posture.
    and c.relname <> 'contact_messages'
    -- audit_log is append-only for a stronger reason (#231): it is the record
    -- of who did what, and a record the actor can edit is not one. UPDATE and
    -- DELETE are revoked from service_role AND blocked by a trigger, so the
    -- Worker cannot rewrite history even by mistake. Retention goes through
    -- api_prune_audit_log, which is security definer for exactly this reason.
    and c.relname <> 'audit_log'
    -- stored_files_total is one row for good: the Worker reads and changes it, and never
    -- adds or removes one (20261231234000_room_that_nobody_can_use_up.sql).
    and c.relname <> 'stored_files_total'
    -- What another app may do (D275) is kept as rows that stay: an app that was removed, a
    -- connection that ended and a limit row that was replaced are never deleted, and a
    -- connection's number is added or taken away, never changed
    -- (20261231235700_what_another_app_may_do_is_a_row.sql; connected_apps.test.sql holds
    -- exactly which of the four the Worker lacks on each).
    and c.relname not in ('company_apps', 'app_connections', 'app_connection_numbers', 'app_limit_rows')
    -- What an app carries (D275): the Worker holds nothing on these two and asks through
    -- functions, so a token's hash never leaves the database
    -- (20261231235800_what_an_app_carries_is_a_row.sql; connected_app_grants.test.sql CG-1).
    and c.relname not in ('app_allow_requests', 'app_tokens')
    -- What an app used (D275): counted by a function, so whose count it is and what the
    -- limit is are never the Worker's to say
    -- (20261231235960_what_an_app_used_is_counted.sql; connected_app_counts.test.sql CN-1).
    and c.relname <> 'app_counts'
    -- What we switch off (D275): the Worker presses off through a function and never
    -- puts a switch back on, so it holds nothing on the table
    -- (20261231235970_what_we_switch_off_is_a_row.sql; connected_app_switches.test.sql SW-1).
    and c.relname <> 'app_switches'
    -- Who is told about a press on Allow (D275): written by the press and handed over by
    -- a function, so the Worker never says who is told, and cannot read the addresses
    -- (20270102170000_who_is_told_is_written_with_the_press.sql; connected_app_grants.test.sql CG-14).
    and c.relname <> 'app_connection_notices'
    -- When somebody last spent a proof on turning an app back on (D275): written and read by
    -- that step alone, so the Worker can never make a used proof count again
    -- (20270102184500_a_connected_app_is_paused_and_turned_back_on.sql; connected_app_changes.test.sql CC-1).
    and c.relname <> 'app_proofs_spent'
    and not (
      has_table_privilege('service_role', c.oid, 'SELECT')
      and has_table_privilege('service_role', c.oid, 'INSERT')
      and has_table_privilege('service_role', c.oid, 'UPDATE')
      and has_table_privilege('service_role', c.oid, 'DELETE'));
  if bad is not null then
    raise exception 'G1 FAILED: service_role missing DML privilege on: %', bad;
  end if;
  raise notice 'G1 PASSED: service_role has SELECT/INSERT/UPDATE/DELETE on every public table (contact_messages and audit_log are append-only and stored_files_total is one row, exempt)';
end $$;

-- ===========================================================================
-- G2. service_role holds USAGE and SELECT on every public sequence.
-- ===========================================================================
do $$
declare
  bad text;
begin
  select string_agg(c.relname, ', ' order by c.relname) into bad
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind = 'S'
    and not (
      has_sequence_privilege('service_role', c.oid, 'USAGE')
      and has_sequence_privilege('service_role', c.oid, 'SELECT'));
  if bad is not null then
    raise exception 'G2 FAILED: service_role missing sequence privilege on: %', bad;
  end if;
  raise notice 'G2 PASSED: service_role has USAGE/SELECT on every public sequence';
end $$;

-- ===========================================================================
-- G3. Default privileges: tables/sequences created by postgres in FUTURE
--     migrations are auto-granted to service_role (no silent regressions).
-- ===========================================================================
do $$
declare
  tbl_ok bool;
  seq_ok bool;
begin
  select coalesce(bool_or(
      d.defaclacl::text like '%service_role=arwd%'
      or d.defaclacl::text like '%service_role=arwdDxtm%'), false)
    into tbl_ok
  from pg_default_acl d
  join pg_roles r on r.oid = d.defaclrole
  join pg_namespace n on n.oid = d.defaclnamespace
  where r.rolname = 'postgres' and n.nspname = 'public' and d.defaclobjtype = 'r';

  select coalesce(bool_or(d.defaclacl::text like '%service_role=rw%'), false)
    into seq_ok
  from pg_default_acl d
  join pg_roles r on r.oid = d.defaclrole
  join pg_namespace n on n.oid = d.defaclnamespace
  where r.rolname = 'postgres' and n.nspname = 'public' and d.defaclobjtype = 'S';

  if not tbl_ok then
    raise exception 'G3 FAILED: no default table DML privilege for service_role on postgres-created public tables';
  end if;
  if not seq_ok then
    raise exception 'G3 FAILED: no default sequence privilege for service_role on postgres-created public sequences';
  end if;
  raise notice 'G3 PASSED: default privileges cover future postgres-created tables and sequences';
end $$;

-- ===========================================================================
-- G4. Functional check as service_role: a real INSERT + SELECT + UPDATE +
--     DELETE round-trip on webhook_events (the webhook ledger the Worker
--     writes on every Telnyx/Stripe delivery) succeeds. Rolled back below.
-- ===========================================================================
do $$
declare
  n int;
begin
  execute 'set local role service_role';

  insert into public.webhook_events (provider, event_id, event_type, payload)
  values ('telnyx', 'grant-test-evt-1', 'message.received', '{}'::jsonb);

  select count(*) into n from public.webhook_events
  where provider = 'telnyx' and event_id = 'grant-test-evt-1';
  if n is distinct from 1 then
    raise exception 'G4 FAILED: service_role SELECT did not see its own insert';
  end if;

  update public.webhook_events set event_type = 'message.finalized'
  where provider = 'telnyx' and event_id = 'grant-test-evt-1';

  delete from public.webhook_events
  where provider = 'telnyx' and event_id = 'grant-test-evt-1';

  execute 'reset role';
  raise notice 'G4 PASSED: service_role can INSERT/SELECT/UPDATE/DELETE webhook_events';
end $$;

-- ===========================================================================
-- G5. Posture regression guard: the service_role grants did NOT leak any
--     privilege to anon / authenticated (deny-by-default stays intact).
-- ===========================================================================
do $$
declare
  bad text;
begin
  select string_agg(c.relname, ', ' order by c.relname) into bad
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind in ('r', 'p')
    and (
      has_table_privilege('anon', c.oid,
        'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      or has_table_privilege('authenticated', c.oid,
        'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'));
  if bad is not null then
    raise exception 'G5 FAILED: anon/authenticated gained privileges on: %', bad;
  end if;
  raise notice 'G5 PASSED: anon/authenticated still have no table grants in public';
end $$;

rollback;
