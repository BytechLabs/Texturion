-- Lou's purse: one count of cost for a workspace, and ceilings that hold.
--
--   LP-1  nobody but the server reaches the count or its two functions
--   LP-2  a request is taken while the day and the month have room, and counted
--   LP-3  a request that would pass the day's ceiling is refused and not counted
--   LP-4  the month's ceiling counts every day of this month and none of last
--   LP-5  a ceiling or an amount that is missing, zero, negative or not a number
--         takes nothing
--   LP-6  settling puts back what was not used, and never takes today under zero
--   LP-7  one workspace's spending is not another's

\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email, encrypted_password, email_confirmed_at,
                        created_at, updated_at, aud, role)
values ('21000000-0000-4000-8000-000000000001', 'lou-spend@test.local', '', now(),
        now(), now(), 'authenticated', 'authenticated')
on conflict (id) do nothing;

insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at,
   subscription_status, plan)
values ('21000000-0000-4000-8000-0000000000a1', 'Sample Plumbing',
        '21000000-0000-4000-8000-000000000001', 'US', '212', now(), 'active', 'pro'),
       ('21000000-0000-4000-8000-0000000000b1', 'Sample Roofing',
        '21000000-0000-4000-8000-000000000001', 'US', '213', now(), 'active', 'pro'),
       ('21000000-0000-4000-8000-0000000000c1', 'Sample Painting',
        '21000000-0000-4000-8000-000000000001', 'US', '214', now(), 'active', 'pro');

-- LP-1
do $$
declare
  r text;
  f text;
begin
  foreach r in array array['anon', 'authenticated', 'lou_reader'] loop
    if has_schema_privilege(r, 'lou_private', 'USAGE') then
      raise exception 'LP-1: % can enter lou_private', r;
    end if;
    if has_table_privilege(r, 'lou_private.spend', 'SELECT, INSERT, UPDATE, DELETE') then
      raise exception 'LP-1: % can reach lou_private.spend', r;
    end if;
    foreach f in array array[
      'public.api_lou_spend_take(uuid, numeric, numeric, numeric)',
      'public.api_lou_spend_settle(uuid, numeric, date)'
    ] loop
      if has_function_privilege(r, f, 'EXECUTE') then
        raise exception 'LP-1: % can run %', r, f;
      end if;
    end loop;
  end loop;
  if has_function_privilege('service_role', 'public.api_lou_spend_take(uuid, numeric, numeric, numeric)', 'EXECUTE') is distinct from true
     or has_function_privilege('service_role', 'public.api_lou_spend_settle(uuid, numeric, date)', 'EXECUTE') is distinct from true then
    raise exception 'LP-1: the server cannot run the purse';
  end if;
  if (select relrowsecurity from pg_class where oid = 'lou_private.spend'::regclass) is distinct from true then
    raise exception 'LP-1: lou_private.spend has no row security';
  end if;
  if (select prosecdef from pg_proc where oid = 'public.api_lou_spend_take(uuid, numeric, numeric, numeric)'::regprocedure) is distinct from true
     or (select proconfig from pg_proc where oid = 'public.api_lou_spend_take(uuid, numeric, numeric, numeric)'::regprocedure)
        is distinct from array['search_path=""'] then
    raise exception 'LP-1: api_lou_spend_take is not fenced to its own search path';
  end if;
end $$;

-- LP-2
do $$
declare
  t record;
begin
  select * into t from public.api_lou_spend_take('21000000-0000-4000-8000-0000000000a1', 3, 10, 100);
  if t.allowed is distinct from true or t.day_cents is distinct from 3::numeric or t.month_cents is distinct from 3::numeric then
    raise exception 'LP-2: the first request was not taken: %', t;
  end if;
  select * into t from public.api_lou_spend_take('21000000-0000-4000-8000-0000000000a1', 3, 10, 100);
  select * into t from public.api_lou_spend_take('21000000-0000-4000-8000-0000000000a1', 4, 10, 100);
  if t.allowed is distinct from true or t.day_cents is distinct from 10::numeric then
    raise exception 'LP-2: a request that exactly fills the day was not taken: %', t;
  end if;
  if (select cents from lou_private.spend where company_id = '21000000-0000-4000-8000-0000000000a1') is distinct from 10::numeric
     or (select requests from lou_private.spend where company_id = '21000000-0000-4000-8000-0000000000a1') is distinct from 3 then
    raise exception 'LP-2: three requests for ten cents were not counted so';
  end if;
end $$;

-- LP-3
do $$
declare
  t record;
begin
  select * into t from public.api_lou_spend_take('21000000-0000-4000-8000-0000000000a1', 0.000001, 10, 100);
  if t.allowed is distinct from false or t.day_cents is distinct from 10::numeric then
    raise exception 'LP-3: a request past the day''s ceiling was taken: %', t;
  end if;
  if (select cents from lou_private.spend where company_id = '21000000-0000-4000-8000-0000000000a1') is distinct from 10::numeric
     or (select requests from lou_private.spend where company_id = '21000000-0000-4000-8000-0000000000a1') is distinct from 3 then
    raise exception 'LP-3: a refused request was counted';
  end if;
end $$;

-- LP-4
do $$
declare
  t record;
  v_today date := (now() at time zone 'utc')::date;
  v_first date := date_trunc('month', (now() at time zone 'utc')::date)::date;
begin
  delete from lou_private.spend where company_id = '21000000-0000-4000-8000-0000000000a1';
  -- Last month does not count. A day this month does, unless today is the first.
  insert into lou_private.spend (company_id, day, cents, requests)
  values ('21000000-0000-4000-8000-0000000000a1', v_first - 1, 99, 40);
  select * into t from public.api_lou_spend_take('21000000-0000-4000-8000-0000000000a1', 5, 50, 100);
  if t.allowed is distinct from true or t.month_cents is distinct from 5::numeric then
    raise exception 'LP-4: last month counted against this one: %', t;
  end if;
  if v_today > v_first then
    insert into lou_private.spend (company_id, day, cents, requests)
    values ('21000000-0000-4000-8000-0000000000a1', v_first, 94, 30);
    select * into t from public.api_lou_spend_take('21000000-0000-4000-8000-0000000000a1', 2, 50, 100);
    if t.allowed is distinct from false or t.month_cents is distinct from 99::numeric or t.day_cents is distinct from 5::numeric then
      raise exception 'LP-4: the month''s ceiling was passed: %', t;
    end if;
    select * into t from public.api_lou_spend_take('21000000-0000-4000-8000-0000000000a1', 1, 50, 100);
    if t.allowed is distinct from true or t.month_cents is distinct from 100::numeric then
      raise exception 'LP-4: a request that exactly fills the month was not taken: %', t;
    end if;
  end if;
end $$;

-- LP-5
do $$
declare
  t record;
  c numeric[];
  v_before numeric;
  v_raised boolean;
  bad numeric[][] := array[
    -- cents, day ceiling, month ceiling
    array[1, 0, 100], array[1, 100, 0], array[1, -5, 100], array[1, 100, -5],
    array[1, 'NaN', 100], array[1, 100, 'NaN'], array[1, 'Infinity', 100], array[1, 100, 'Infinity'],
    array[0, 100, 100], array[-1, 100, 100], array['NaN', 100, 100], array['Infinity', 100, 100],
    array[1, null, 100], array[1, 100, null], array[null, 100, 100]
  ]::numeric[][];
begin
  delete from lou_private.spend where company_id = '21000000-0000-4000-8000-0000000000a1';
  foreach c slice 1 in array bad loop
    select * into t from public.api_lou_spend_take('21000000-0000-4000-8000-0000000000a1', c[1], c[2], c[3]);
    if t.allowed is distinct from false then
      raise exception 'LP-5: taken with cents %, day ceiling %, month ceiling %', c[1], c[2], c[3];
    end if;
  end loop;
  if exists (select 1 from lou_private.spend where company_id = '21000000-0000-4000-8000-0000000000a1') then
    raise exception 'LP-5: a refused request left a count behind';
  end if;

  v_raised := false;
  begin
    perform public.api_lou_spend_take(null, 1, 100, 100);
  exception when others then
    v_raised := true;
  end;
  if v_raised is distinct from true then
    raise exception 'LP-5: a request for no workspace was not refused';
  end if;

  foreach v_before in array array['NaN', 'Infinity', '-Infinity', null]::numeric[] loop
    v_raised := false;
    begin
      perform public.api_lou_spend_settle('21000000-0000-4000-8000-0000000000a1', v_before, (now() at time zone 'utc')::date);
    exception when others then
      v_raised := true;
    end;
    if v_raised is distinct from true then
      raise exception 'LP-5: settling with % was not refused', v_before;
    end if;
  end loop;
end $$;

-- LP-6
do $$
declare
  t record;
begin
  delete from lou_private.spend where company_id = '21000000-0000-4000-8000-0000000000a1';
  select * into t from public.api_lou_spend_take('21000000-0000-4000-8000-0000000000a1', 3, 10, 100);
  perform public.api_lou_spend_settle('21000000-0000-4000-8000-0000000000a1', -2.75, (now() at time zone 'utc')::date);
  if (select cents from lou_private.spend where company_id = '21000000-0000-4000-8000-0000000000a1') is distinct from 0.25::numeric then
    raise exception 'LP-6: what was not used was not put back';
  end if;
  if (select requests from lou_private.spend where company_id = '21000000-0000-4000-8000-0000000000a1') is distinct from 1 then
    raise exception 'LP-6: settling counted as a request';
  end if;
  -- More than was taken comes back as nothing owed, never as credit.
  perform public.api_lou_spend_settle('21000000-0000-4000-8000-0000000000a1', -50, (now() at time zone 'utc')::date);
  if (select cents from lou_private.spend where company_id = '21000000-0000-4000-8000-0000000000a1') is distinct from 0::numeric then
    raise exception 'LP-6: today went under zero';
  end if;
  select * into t from public.api_lou_spend_take('21000000-0000-4000-8000-0000000000a1', 10, 10, 100);
  select * into t from public.api_lou_spend_take('21000000-0000-4000-8000-0000000000a1', 1, 10, 100);
  if t.allowed is distinct from false then
    raise exception 'LP-6: putting back too much bought room past the ceiling';
  end if;
  -- A request that cost more than was taken for it is counted in full.
  perform public.api_lou_spend_settle('21000000-0000-4000-8000-0000000000a1', 0.5, (now() at time zone 'utc')::date);
  if (select cents from lou_private.spend where company_id = '21000000-0000-4000-8000-0000000000a1') is distinct from 10.5::numeric then
    raise exception 'LP-6: a request that cost more was not counted in full';
  end if;
  -- Settling on a day with no count yet starts it at zero or above.
  perform public.api_lou_spend_settle('21000000-0000-4000-8000-0000000000b1', -1, (now() at time zone 'utc')::date);
  if (select cents from lou_private.spend where company_id = '21000000-0000-4000-8000-0000000000b1') is distinct from 0::numeric then
    raise exception 'LP-6: a day began under zero';
  end if;
end $$;

-- LP-8 (before LP-7, which needs the counts as LP-6 left them)
do $$
declare
  t record;
  v_today date := (now() at time zone 'utc')::date;
  v_day date;
  v_raised boolean;
begin
  -- Taken yesterday, a moment before midnight, and settled today.
  insert into lou_private.spend (company_id, day, cents, requests)
  values ('21000000-0000-4000-8000-0000000000c1', v_today - 1, 3, 1);
  perform public.api_lou_spend_settle('21000000-0000-4000-8000-0000000000c1', -2.5, v_today - 1);
  if (select cents from lou_private.spend
       where company_id = '21000000-0000-4000-8000-0000000000c1' and day = v_today - 1) is distinct from 0.5::numeric then
    raise exception 'LP-8: what was not used did not go back on the day it was taken';
  end if;
  if exists (select 1 from lou_private.spend
              where company_id = '21000000-0000-4000-8000-0000000000c1' and day = v_today) then
    raise exception 'LP-8: settling yesterday''s request touched today';
  end if;

  -- The day a request is taken on is the day it is told.
  select * into t from public.api_lou_spend_take('21000000-0000-4000-8000-0000000000c1', 3, 10, 100);
  if t.allowed is distinct from true or t.taken_on is distinct from v_today then
    raise exception 'LP-8: taking did not say today: %', t;
  end if;
  select * into t from public.api_lou_spend_take('21000000-0000-4000-8000-0000000000c1', 30, 10, 100);
  if t.allowed is distinct from false or t.taken_on is distinct from v_today then
    raise exception 'LP-8: a refusal did not say today: %', t;
  end if;

  -- No other day is believed: not tomorrow, not last week, not none.
  foreach v_day in array array[v_today + 1, v_today - 2, v_today - 40, null]::date[] loop
    v_raised := false;
    begin
      perform public.api_lou_spend_settle('21000000-0000-4000-8000-0000000000c1', -1, v_day);
    exception when others then
      v_raised := true;
    end;
    if v_raised is distinct from true then
      raise exception 'LP-8: settling on % was not refused', v_day;
    end if;
  end loop;
  if (select count(*) from lou_private.spend where company_id = '21000000-0000-4000-8000-0000000000c1') is distinct from 2::bigint then
    raise exception 'LP-8: a refused day left a count behind';
  end if;
end $$;

-- LP-7
do $$
declare
  t record;
begin
  -- Plumbing is over its day. Roofing has spent nothing.
  select * into t from public.api_lou_spend_take('21000000-0000-4000-8000-0000000000b1', 3, 10, 100);
  if t.allowed is distinct from true or t.day_cents is distinct from 3::numeric or t.month_cents is distinct from 3::numeric then
    raise exception 'LP-7: one workspace''s spending counted against another: %', t;
  end if;
  select * into t from public.api_lou_spend_take('21000000-0000-4000-8000-0000000000a1', 1, 10, 100);
  if t.allowed is distinct from false then
    raise exception 'LP-7: another workspace''s request made room';
  end if;
end $$;

rollback;
