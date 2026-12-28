-- D275: a sweep of connected apps takes one bite however the database runs it.
--
-- Both sweeps chose their rows with "where id in (select ... limit 5000 for
-- update skip locked)". The database may run such a choice once, or once more
-- for every row it looks at, and which of the two depends on how full it
-- thinks the table is. Run once more for every row, each go skips what the
-- statement already removed and chooses the next 5,000, so one run could take
-- everything that was due, which is what the bite is there to prevent.
--
-- The rows are now chosen first, once, and then removed. Nothing else about
-- either sweep changes: what is due, what is left for a later run, and who may
-- call it, which a function made again keeps.

create or replace function public.app_tokens_sweep()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now   timestamptz := clock_timestamp();
  v_keep  interval := public.app_lifetime('kept_after_it_ended');
  v_bite  constant integer := 5000;
  v_gone  integer := 0;
  v_count integer;
begin
  -- The tokens of a connection that ended, once the press can no longer be
  -- taken back.
  with bite as materialized (
    select t.id
      from public.app_tokens t
      join public.app_connections c on c.id = t.connection_id
     where c.disconnected_at is not null
       and c.disconnected_at < v_now - interval '15 seconds'
     limit v_bite
       for update of t skip locked)
  delete from public.app_tokens gone using bite where gone.id = bite.id;
  get diagnostics v_count = row_count;
  v_gone := v_gone + v_count;

  -- Tokens long past their end. A refresh token that was used stays until it
  -- would have expired, so a second use is still seen for what it is.
  with bite as materialized (
    select t.id
      from public.app_tokens t
     where t.expires_at is not null and t.expires_at < v_now - v_keep
     limit v_bite
       for update skip locked)
  delete from public.app_tokens gone using bite where gone.id = bite.id;
  get diagnostics v_count = row_count;
  v_gone := v_gone + v_count;

  with bite as materialized (
    select t.id
      from public.app_tokens t
     where t.ended_at is not null and t.ended_at < v_now - v_keep and t.used_at is null
     limit v_bite
       for update skip locked)
  delete from public.app_tokens gone using bite where gone.id = bite.id;
  get diagnostics v_count = row_count;
  v_gone := v_gone + v_count;

  with bite as materialized (
    select r.id
      from public.app_allow_requests r
     where r.created_at < v_now - v_keep
     limit v_bite
       for update skip locked)
  delete from public.app_allow_requests gone using bite where gone.id = bite.id;
  get diagnostics v_count = row_count;
  return v_gone + v_count;
end $$;

-- Counts that are over go two days after their end: until then the last row
-- says where the next day carries on from.
create or replace function public.app_counts_sweep()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  with bite as materialized (
    select n.company_id, n.limit_id, n.counted_for, n.period_start
      from public.app_counts n
     where n.period_end < clock_timestamp() - interval '2 days'
     limit 5000
       for update skip locked)
  delete from public.app_counts gone
   using bite
   where gone.company_id = bite.company_id
     and gone.limit_id = bite.limit_id
     and gone.counted_for = bite.counted_for
     and gone.period_start = bite.period_start;
  get diagnostics v_count = row_count;
  return v_count;
end $$;
