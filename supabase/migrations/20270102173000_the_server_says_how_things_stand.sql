-- How much the files weigh and which calls are open, as plain numbers.
--
-- PostHog used to sign in to the database and read them from views. That needs a database
-- that a stranger's computer can reach, so the server sends the numbers each hour instead,
-- and the sign-in and its views go.
create function public.api_ops_snapshot()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'files', f.files,
    'file_bytes', f.bytes,
    'calls_open', c.open,
    'calls_stuck', c.stuck)
  from (
    select count(*) as files, coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint as bytes
      from storage.objects o
  ) f,
  (
    select
      count(*) filter (where not x.ended) as open,
      -- The server hangs up after two hours, and the hourly sweep writes a missing outcome.
      count(*) filter (where case when x.ended then x.started_at < now() - interval '75 minutes'
                                  else x.since < now() - interval '135 minutes' end) as stuck
      from (
        select coalesce(k.state like 'ended\_%', false) as ended, k.started_at,
               coalesce(k.answered_at, k.created_at) as since
          from public.calls k
         where k.outcome is null
      ) x
  ) c;
$$;

comment on function public.api_ops_snapshot() is
  'Totals only, for the hourly ops_snapshot event (docs/MONITORING.md): no id, name or number.';
revoke all on function public.api_ops_snapshot() from public, anon, authenticated;
grant execute on function public.api_ops_snapshot() to service_role;

drop schema ops_metrics cascade;
drop role if exists posthog_reader;
