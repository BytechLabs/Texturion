-- Every function in the public schema fixes its search_path, so what it reads never
-- depends on who calls it. Functions that belong to an extension are not ours to change.
\set ON_ERROR_STOP on

begin;

do $$
declare
  v_open text;
begin
  select string_agg(p.oid::regprocedure::text, ', ' order by p.proname) into v_open
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.prokind in ('f', 'p')
     and not exists (
       select 1 from unnest(p.proconfig) setting where setting like 'search_path=%'
     )
     and not exists (
       select 1 from pg_depend d
        where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e'
     );
  if v_open is not null then
    raise exception 'FSP-1 FAILED: add set search_path = '''' to: %', v_open;
  end if;
  raise notice 'FSP-1 PASSED: every public function fixes its search_path';
end $$;

rollback;
