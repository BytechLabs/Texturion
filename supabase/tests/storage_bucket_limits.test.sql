-- Every storage bucket is private and names the size and the file types it takes.
\set ON_ERROR_STOP on

begin;

do $$
declare
  v_open text;
begin
  select string_agg(id, ', ' order by id) into v_open
    from storage.buckets
   where public
      or file_size_limit is null
      or coalesce(cardinality(allowed_mime_types), 0) = 0;
  if v_open is not null then
    raise exception 'SBL-1 FAILED: buckets without a limit: %', v_open;
  end if;

  -- What the code writes: apps/api/src/messaging/inbound-ring.ts, workspace/export.ts
  -- and workspace/usage-export.ts.
  if not exists (
    select 1 from storage.buckets
     where id = 'voicemails' and 'audio/mpeg' = any (allowed_mime_types)
  ) or not exists (
    select 1 from storage.buckets
     where id = 'exports' and allowed_mime_types @> array['text/csv', 'text/html']
  ) then
    raise exception 'SBL-2 FAILED: a bucket refuses the files the product writes';
  end if;
  raise notice 'SBL PASSED: every bucket is private and limited';
end $$;

rollback;
