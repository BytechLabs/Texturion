-- How many questions Lou is answering right now, for one person and for one
-- workspace (D267).
--
-- Before a question runs, the most it could cost is taken from the workspace's
-- purse and held until it ends. With no limit, one person could hold a whole
-- day's purse with questions that are still running, and fill the few
-- connections Lou reads through. So the server asks here first, and a question
-- that is not let in is not run.
--
-- A question lasts under a minute. One that ended without saying so stops
-- counting after two.
--
-- A question can also be cut off: the person closes the screen, and the server
-- that ran it is stopped before it can put back what it did not spend. So the
-- question's row keeps what was taken for it, on which day, and the most it can
-- have cost so far, which the server writes before each turn of the model. When
-- such a row is cleared away, what the question cannot have spent goes back to
-- the purse. Whoever takes a row away settles it, so it is settled once.

create table lou_private.asking (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  user_id uuid not null,
  started_at timestamptz not null default now(),
  -- What was taken from the purse for it, the day it was counted on, and the most it can have cost so far.
  taken_cents numeric,
  taken_on date,
  held_cents numeric
);

create index asking_company_idx on lou_private.asking (company_id);

alter table lou_private.asking enable row level security;
revoke all on table lou_private.asking from public;

-- Let one question in, if this person and this workspace both have room.
-- Returns what to end it with, or null when it is not let in.
create function public.api_lou_asking_begin(
  p_company_id uuid, p_user_id uuid, p_person_limit integer, p_workspace_limit integer
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person integer;
  v_workspace integer;
  v_id uuid;
  v_stale record;
  v_day date := (now() at time zone 'utc')::date;
begin
  if p_company_id is null or p_user_id is null then
    raise exception 'api_lou_asking_begin: no workspace or no person';
  end if;
  -- One at a time for a workspace.
  perform pg_advisory_xact_lock(hashtextextended('lou_asking:' || p_company_id::text, 0));
  for v_stale in
    delete from lou_private.asking a
     where a.company_id = p_company_id and a.started_at < now() - interval '2 minutes'
    returning a.taken_cents, a.taken_on, a.held_cents
  loop
    -- It never said how it ended. What it cannot have spent goes back, on the day it was taken.
    -- With nothing known of it, or from a day the purse no longer settles, all of it stays counted.
    if coalesce(
          v_stale.taken_cents > 0 and v_stale.taken_cents < 1000000 and v_stale.held_cents >= 0
      and v_stale.held_cents < v_stale.taken_cents
      and v_stale.taken_on in (v_day, v_day - 1), false) then
      perform public.api_lou_spend_settle(p_company_id, v_stale.held_cents - v_stale.taken_cents, v_stale.taken_on);
    end if;
  end loop;
  select count(*) filter (where a.user_id = p_user_id), count(*)
    into v_person, v_workspace
    from lou_private.asking a
   where a.company_id = p_company_id;

  -- Each limit has to be a real number above zero. Anything else lets nothing in.
  if coalesce(
        p_person_limit > 0 and p_person_limit <= 100
    and p_workspace_limit > 0 and p_workspace_limit <= 100
    and v_person < p_person_limit
    and v_workspace < p_workspace_limit, false) is not true then
    return null;
  end if;

  insert into lou_private.asking (company_id, user_id)
  values (p_company_id, p_user_id)
  returning id into v_id;
  return v_id;
end;
$$;

-- Before each turn of the model: what was taken for the question, the day it
-- was counted on, and the most it can have cost if it is cut off from here on.
-- Never more than was taken. An amount that is no amount changes nothing.
create function public.api_lou_asking_holds(p_id uuid, p_taken numeric, p_day date, p_held numeric) returns void
language sql
security definer
set search_path = ''
as $$
  update lou_private.asking a
     set taken_cents = p_taken, taken_on = p_day, held_cents = least(p_held, p_taken)
   where a.id = p_id
     and coalesce(p_taken > 0 and p_taken < 1000000 and p_held >= 0 and p_day is not null, false);
$$;

-- The question ended, however it ended. `p_cents` is what it cost less what was
-- taken for it, as the purse is told after any request, and null when nothing
-- was taken. It is settled only if its row was still there: one that was cleared
-- away as never ended has been settled already.
create function public.api_lou_asking_end(p_id uuid, p_cents numeric, p_day date) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company uuid;
begin
  delete from lou_private.asking a where a.id = p_id returning a.company_id into v_company;
  if v_company is not null and p_cents is not null and p_cents <> 0 then
    perform public.api_lou_spend_settle(v_company, p_cents, p_day);
  end if;
end;
$$;

do $$
declare
  f text;
  r text;
begin
  foreach f in array array[
    'public.api_lou_asking_begin(uuid, uuid, integer, integer)',
    'public.api_lou_asking_holds(uuid, numeric, date, numeric)',
    'public.api_lou_asking_end(uuid, numeric, date)'
  ] loop
    execute format('revoke all on function %s from public', f);
    foreach r in array array['anon', 'authenticated', 'lou_reader'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on function %s from %I', f, r);
      end if;
    end loop;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
end $$;
