-- The ceiling on every workspace's files together (20261231210000), and each one's share (20261231230000).
-- psql-runnable: every test is a DO block that RAISEs EXCEPTION on failure.

\set ON_ERROR_STOP on

begin;

-- SF-1. Only the server reads or moves the ceiling.
do $$
begin
  if has_table_privilege('anon', 'public.stored_files_total', 'select, insert, update, delete')
     or has_table_privilege('authenticated', 'public.stored_files_total', 'select, insert, update, delete')
     or has_table_privilege('service_role', 'public.stored_files_total', 'insert, delete, truncate')
     or has_table_privilege('authenticated', 'public.stored_files_month', 'select, insert, update, delete')
     or has_function_privilege('authenticated', 'public.settle_stored_files_total()', 'execute') then
    raise exception 'SF-1 FAILED: the ceiling can be reached by somebody else, or taken away';
  end if;
  raise notice 'SF-1 PASSED: only the server reaches the ceiling';
end $$;

-- SF-2. The daily count corrects the total, and answers the fuller ceiling.
do $$
declare
  v_listed bigint;
  v_full   numeric;
begin
  insert into storage.objects (bucket_id, name, metadata)
  values ('attachments', 'sf-2/a.txt', '{"size": 700}');
  select sum((metadata ->> 'size')::bigint) into v_listed from storage.objects;

  update public.stored_files_total
     set stored_bytes = 0, most_bytes = v_listed * 2, uploads = 9, most_uploads = 10;
  v_full := public.settle_stored_files_total();
  if v_full <> 0.9 or (select stored_bytes from public.stored_files_total) <> v_listed then
    raise exception 'SF-2 FAILED: % full with % bytes', v_full,
      (select stored_bytes from public.stored_files_total);
  end if;

  update public.stored_files_total set month = month - 40;
  v_full := public.settle_stored_files_total();
  if v_full <> 0.5 then
    raise exception 'SF-2 FAILED: last month''s uploads still count, % full', v_full;
  end if;
  insert into public.stored_files_month (folder, month, uploads)
  select 'sf-2', date_trunc('month', now())::date, most_uploads_each * 0.95 from public.stored_files_total;
  insert into public.stored_files_month (folder, month) values ('sf-2-old', current_date - 200);
  v_full := public.settle_stored_files_total();
  if v_full is distinct from 0.95
     or exists (select 1 from public.stored_files_month where folder = 'sf-2-old') then
    raise exception 'SF-2 FAILED: one workspace is nearly at its share, but it says %', v_full;
  end if;
  raise notice 'SF-2 PASSED: the total is counted again, and says how full it is';
end $$;

rollback;
