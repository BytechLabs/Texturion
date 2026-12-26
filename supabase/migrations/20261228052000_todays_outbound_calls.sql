-- What today's outbound calls add up to, for one workspace and for everybody.
-- The carrier's daily spending limit covers every workspace and resets at
-- midnight UTC, so both sums are over the same day.
create index calls_outbound_started_idx
  on public.calls (started_at)
  include (company_id, forward_seconds)
  where direction = 'outbound';

create or replace function public.api_outbound_calls_since(
  p_since      timestamptz,
  p_company_id uuid default null
) returns table (
  company_calls   bigint,
  company_seconds bigint,
  all_calls       bigint,
  all_seconds     bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) filter (where company_id = p_company_id),
         coalesce(sum(forward_seconds) filter (where company_id = p_company_id), 0)::bigint,
         count(*),
         coalesce(sum(forward_seconds), 0)::bigint
    from public.calls
   where direction = 'outbound'
     and started_at >= p_since;
$$;

revoke execute on function public.api_outbound_calls_since(timestamptz, uuid)
  from public, anon, authenticated;
grant execute on function public.api_outbound_calls_since(timestamptz, uuid)
  to service_role;
