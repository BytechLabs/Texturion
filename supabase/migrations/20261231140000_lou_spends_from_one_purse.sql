-- What Lou has cost a workspace, by day, and the ceiling on it (D267).
--
-- A workspace has one purse for Lou, shared by everybody in it. Nobody sees
-- credits. Before a request runs, the server takes the most that request could
-- cost out of the purse, and afterwards puts back what it did not use. So two
-- requests at once cannot both spend the last of it, and a request that dies
-- half way has still been paid for.
--
-- The ceilings themselves are the server's (they follow the plan). The database
-- holds the count and refuses when a ceiling would be passed: a ceiling that is
-- missing, zero or not a number refuses everything.

create table lou_private.spend (
  company_id uuid not null references public.companies (id) on delete cascade,
  -- The day in UTC.
  day date not null,
  cents numeric(14, 6) not null default 0 check (cents >= 0),
  requests integer not null default 0 check (requests >= 0),
  primary key (company_id, day)
);

alter table lou_private.spend enable row level security;
revoke all on table lou_private.spend from public;

-- Take `p_cents` for one request, if the day and the month both have room.
-- Returns whether it was taken, what the day and the month stand at, and the
-- day it was counted on, which is the day to settle it on.
create function public.api_lou_spend_take(
  p_company_id uuid, p_cents numeric, p_day_limit numeric, p_month_limit numeric
) returns table (allowed boolean, day_cents numeric, month_cents numeric, taken_on date)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'utc')::date;
  v_today numeric;
  v_month numeric;
  v_fits boolean;
begin
  if p_company_id is null then
    raise exception 'api_lou_spend_take: no workspace';
  end if;
  -- One at a time for a workspace.
  perform pg_advisory_xact_lock(hashtextextended('lou_spend:' || p_company_id::text, 0));
  select coalesce(sum(s.cents) filter (where s.day = v_day), 0), coalesce(sum(s.cents), 0)
    into v_today, v_month
    from lou_private.spend s
   where s.company_id = p_company_id and s.day >= date_trunc('month', v_day)::date;

  -- Each has to be a real amount above zero. Anything else fits nothing.
  v_fits := coalesce(
        p_cents > 0 and p_cents < 1000000
    and p_day_limit > 0 and p_day_limit < 1000000
    and p_month_limit > 0 and p_month_limit < 1000000
    and v_today + p_cents <= p_day_limit
    and v_month + p_cents <= p_month_limit, false);
  if not v_fits then
    return query select false, v_today, v_month, v_day;
    return;
  end if;

  insert into lou_private.spend as s (company_id, day, cents, requests)
  values (p_company_id, v_day, p_cents, 1)
  on conflict (company_id, day)
    do update set cents = s.cents + excluded.cents, requests = s.requests + 1;
  return query select true, v_today + p_cents, v_month + p_cents, v_day;
end;
$$;

-- After a request: `p_cents` is what it cost less what was taken for it, so it
-- is nearly always below zero. It goes on the day the request was taken on,
-- so a request that runs over midnight does not give the new day, or the new
-- month, room that the old one paid for. A request lasts under a minute, so
-- that day is today or yesterday and nothing else is believed. A day's count
-- never goes under zero.
create function public.api_lou_spend_settle(p_company_id uuid, p_cents numeric, p_day date) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'utc')::date;
begin
  if p_company_id is null or coalesce(p_cents > -1000000 and p_cents < 1000000, false) is not true then
    raise exception 'api_lou_spend_settle: not an amount';
  end if;
  if coalesce(p_day = v_day or p_day = v_day - 1, false) is not true then
    raise exception 'api_lou_spend_settle: not a day a request can still be running from';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('lou_spend:' || p_company_id::text, 0));
  insert into lou_private.spend as s (company_id, day, cents, requests)
  values (p_company_id, p_day, greatest(p_cents, 0), 0)
  on conflict (company_id, day)
    do update set cents = greatest(s.cents + p_cents, 0);
end;
$$;

do $$
declare
  f text;
  r text;
begin
  foreach f in array array[
    'public.api_lou_spend_take(uuid, numeric, numeric, numeric)',
    'public.api_lou_spend_settle(uuid, numeric, date)'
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
