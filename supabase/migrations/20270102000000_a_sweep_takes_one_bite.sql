-- D275: the hourly sweep of connected apps' tokens takes one bite at a time.
--
-- It removed everything that was due in one statement. The server's sign-in
-- may run a statement for eight seconds, so after a long stop, or after a
-- great many connections ended at once, one run could be too much, be undone
-- whole, and leave more for the next. Each of its three deletes now takes at
-- most 5,000 rows, the same as the sweep of counts, and the server asks again
-- while a run still removed something.
--
-- An Allow request somebody is answering is left for the next run too, like a
-- token somebody is using, so the sweep stands in nobody's way.

-- The second delete reads tokens by when they were ended.
create index app_tokens_ended_idx on public.app_tokens (ended_at)
  where ended_at is not null and used_at is null;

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
  delete from public.app_tokens gone
   where gone.id in (
     select t.id
       from public.app_tokens t
       join public.app_connections c on c.id = t.connection_id
      where c.disconnected_at is not null
        and c.disconnected_at < v_now - interval '15 seconds'
      limit v_bite
        for update of t skip locked);
  get diagnostics v_count = row_count;
  v_gone := v_gone + v_count;

  -- Tokens long past their end. A refresh token that was used stays until it
  -- would have expired, so a second use is still seen for what it is.
  delete from public.app_tokens gone
   where gone.id in (
     select t.id
       from public.app_tokens t
      where t.expires_at is not null and t.expires_at < v_now - v_keep
      limit v_bite
        for update skip locked);
  get diagnostics v_count = row_count;
  v_gone := v_gone + v_count;

  delete from public.app_tokens gone
   where gone.id in (
     select t.id
       from public.app_tokens t
      where t.ended_at is not null and t.ended_at < v_now - v_keep and t.used_at is null
      limit v_bite
        for update skip locked);
  get diagnostics v_count = row_count;
  v_gone := v_gone + v_count;

  delete from public.app_allow_requests gone
   where gone.id in (
     select r.id
       from public.app_allow_requests r
      where r.created_at < v_now - v_keep
      limit v_bite
        for update skip locked);
  get diagnostics v_count = row_count;
  return v_gone + v_count;
end $$;

revoke execute on function public.app_tokens_sweep() from public, anon, authenticated;
grant execute on function public.app_tokens_sweep() to service_role;
