-- The server's own sign-in (20261231200000): exactly service_role, no more.
-- psql-runnable: every test is a DO block that RAISEs EXCEPTION on failure.

\set ON_ERROR_STOP on

begin;

-- AS-1. On its own the role can do nothing: no superuser, no row-security
--       bypass, no making roles or databases, and no rights by inheritance.
do $$
declare
  r pg_roles;
begin
  select * into strict r from pg_roles where rolname = 'api_server';
  if r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication or r.rolinherit then
    raise exception 'AS-1 FAILED: api_server has rights of its own';
  end if;
  raise notice 'AS-1 PASSED: api_server has no rights of its own';
end $$;

-- AS-2. service_role is the only role it can become.
do $$
declare
  v_roles text;
begin
  select string_agg(r.rolname, ', ' order by r.rolname) into v_roles
    from pg_auth_members m join pg_roles r on r.oid = m.roleid
   where m.member = 'api_server'::regrole;
  if v_roles is distinct from 'service_role' then
    raise exception 'AS-2 FAILED: api_server can become %', v_roles;
  end if;
  raise notice 'AS-2 PASSED: api_server can become service_role and nothing else';
end $$;

-- AS-3. A session starts as service_role, in UTC, and gives up before the server does.
do $$
declare
  v_settings text[];
begin
  select s.setconfig into v_settings from pg_db_role_setting s
   where s.setrole = 'api_server'::regrole and s.setdatabase = 0;
  if not v_settings @> array['role=service_role', 'search_path=public, extensions', 'statement_timeout=8s']
     or not exists (select 1 from unnest(v_settings) x where lower(x) = 'timezone=utc') then
    raise exception 'AS-3 FAILED: api_server signs in with %', v_settings;
  end if;
  raise notice 'AS-3 PASSED: api_server signs in as service_role with its own settings';
end $$;

-- AS-4. Neither of the server's sign-ins can hold a transaction open.
do $$
declare
  v_role text;
begin
  foreach v_role in array array['api_server', 'auth_server'] loop
    if not exists (
      select 1 from pg_db_role_setting s
       where s.setrole = v_role::regrole and s.setdatabase = 0
         and s.setconfig @> array['idle_in_transaction_session_timeout=10s', 'transaction_timeout=15s']
    ) then
      raise exception 'AS-4 FAILED: % can hold a transaction open', v_role;
    end if;
  end loop;
  raise notice 'AS-4 PASSED: a forgotten transaction ends by itself';
end $$;

rollback;
