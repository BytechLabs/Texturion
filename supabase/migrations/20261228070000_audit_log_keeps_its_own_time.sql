-- The audit log keeps its last 365 days and stamps its own time, whatever a caller
-- passes. The number matches AUDIT_RETENTION_DAYS in apps/api/src/audit/retention.ts.

create function public.audit_log_stamp_time()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.occurred_at := now();
  return new;
end $$;

revoke execute on function public.audit_log_stamp_time() from public, anon, authenticated;

create trigger audit_log_stamp_time
  before insert on public.audit_log
  for each row execute function public.audit_log_stamp_time();

create or replace function public.api_prune_audit_log(
  p_before timestamptz,
  p_limit  int
) returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before  timestamptz := least(p_before, now() - interval '365 days');
  v_deleted int;
begin
  if p_before is null then
    raise exception 'api_prune_audit_log: p_before is required';
  end if;
  if p_limit is null or p_limit <= 0 then
    raise exception 'api_prune_audit_log: p_limit must be > 0';
  end if;

  -- Transaction-local, so the append-only trigger relaxes for this statement only.
  perform set_config('loonext.audit_retention', 'on', true);

  with doomed as (
    select id from public.audit_log
     where occurred_at < v_before
     order by occurred_at
     limit p_limit
  )
  delete from public.audit_log a using doomed d where a.id = d.id;
  get diagnostics v_deleted = row_count;

  perform set_config('loonext.audit_retention', 'off', true);
  return v_deleted;
end $$;

revoke execute on function public.api_prune_audit_log(timestamptz, int)
  from public, anon, authenticated;
grant execute on function public.api_prune_audit_log(timestamptz, int)
  to service_role;
