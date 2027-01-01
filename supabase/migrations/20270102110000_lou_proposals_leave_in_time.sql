-- What Lou proposed does not outstay its use (D267, D324).
--
-- A proposal can hold words that are a customer's: a text to them, a title
-- with their name, what a record held before the change. Three things remove
-- it, and none of them waits for somebody to ask Lou again.
--
-- 1. Age. A month on nobody needs a proposal. Until now the old ones of a
--    workspace went only when that workspace proposed again. A job asks every
--    day now, for every workspace.
-- 2. A customer is erased. Nothing says which proposals hold that customer's
--    words, so all of the workspace's go: when the erasure starts, when it
--    ends, and when a customer is purged from the Trash or removed outright.
-- 3. The workspace closes or is erased.
--
-- A proposal that is gone cannot be pressed or put back. The person asks Lou
-- again, which reads the records as they are now.

create index lou_proposals_age on lou_private.proposals (created_at);

-- At most five thousand an ask, so that no ask is too long to finish. Whoever
-- calls it asks again while it still removed something.
create function public.api_lou_sweep_proposals() returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gone integer;
begin
  delete from lou_private.proposals p
   where p.id in (
     select o.id from lou_private.proposals o
      where o.created_at < now() - interval '30 days'
      order by o.created_at
      limit 5000
   );
  get diagnostics v_gone = row_count;
  return v_gone;
end;
$$;

create function lou_private.proposals_leave_with_customer() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from lou_private.proposals p
   where p.company_id = (case when tg_op = 'DELETE' then old.company_id else new.company_id end);
  return null;
end;
$$;

create trigger lou_proposals_leave_erased
  after update of erasure_started_at, erasure_completed_at, purged_at on public.contacts
  for each row when (
    (new.erasure_started_at is not null and new.erasure_started_at is distinct from old.erasure_started_at)
    or (new.erasure_completed_at is not null and new.erasure_completed_at is distinct from old.erasure_completed_at)
    or (new.purged_at is not null and new.purged_at is distinct from old.purged_at)
  )
  execute function lou_private.proposals_leave_with_customer();

create trigger lou_proposals_leave_removed
  after delete on public.contacts
  for each row execute function lou_private.proposals_leave_with_customer();

create function lou_private.proposals_leave_with_workspace() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from lou_private.proposals p where p.company_id = new.id;
  return null;
end;
$$;

create trigger lou_proposals_leave_closed
  after update of deleted_at, purged_at on public.companies
  for each row when (
    (new.deleted_at is not null and old.deleted_at is null)
    or (new.purged_at is not null and old.purged_at is null)
  )
  execute function lou_private.proposals_leave_with_workspace();

-- The server alone asks for the sweep, and nobody calls the trigger functions.
do $$
declare
  f text;
  r text;
begin
  foreach f in array array[
    'public.api_lou_sweep_proposals()',
    'lou_private.proposals_leave_with_customer()',
    'lou_private.proposals_leave_with_workspace()'
  ] loop
    execute format('revoke all on function %s from public', f);
    foreach r in array array['anon', 'authenticated', 'lou_reader', 'service_role'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on function %s from %I', f, r);
      end if;
    end loop;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.api_lou_sweep_proposals() to service_role;
  end if;
end $$;
