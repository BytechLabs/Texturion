-- How many questions Lou answers at once, for a person and for a workspace.
--
--   LA-1  nobody but the server reaches the count or its functions
--   LA-2  a person is let in up to their limit, and no further
--   LA-3  a workspace is let in up to its limit, whoever asks
--   LA-4  a question that ended makes room again
--   LA-5  a question that never said it ended stops counting after two minutes
--   LA-6  a limit that is missing, zero, negative or absurd lets nothing in
--   LA-7  one workspace's questions are not another's
--   LA-8  a question that ends is settled with the purse once, by its row
--   LA-9  a question that never ended gives back what it cannot have spent
--   LA-10 with nothing known of it, or an amount that is none, all of it stays counted

\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email, encrypted_password, email_confirmed_at,
                        created_at, updated_at, aud, role)
values ('22000000-0000-4000-8000-000000000001', 'lou-asking@test.local', '', now(),
        now(), now(), 'authenticated', 'authenticated')
on conflict (id) do nothing;

insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at,
   subscription_status, plan)
values ('22000000-0000-4000-8000-0000000000a1', 'Sample Plumbing',
        '22000000-0000-4000-8000-000000000001', 'US', '212', now(), 'active', 'pro'),
       ('22000000-0000-4000-8000-0000000000b1', 'Sample Roofing',
        '22000000-0000-4000-8000-000000000001', 'US', '213', now(), 'active', 'pro');

-- LA-1
do $$
declare
  r text;
  f text;
begin
  foreach r in array array['anon', 'authenticated', 'lou_reader'] loop
    if has_table_privilege(r, 'lou_private.asking', 'SELECT, INSERT, UPDATE, DELETE') then
      raise exception 'LA-1: % can reach lou_private.asking', r;
    end if;
    foreach f in array array[
      'public.api_lou_asking_begin(uuid, uuid, integer, integer)',
      'public.api_lou_asking_holds(uuid, numeric, date, numeric)',
      'public.api_lou_asking_end(uuid, numeric, date)'
    ] loop
      if has_function_privilege(r, f, 'EXECUTE') then
        raise exception 'LA-1: % can run %', r, f;
      end if;
    end loop;
  end loop;
  if has_function_privilege('service_role', 'public.api_lou_asking_begin(uuid, uuid, integer, integer)', 'EXECUTE') is distinct from true
     or has_function_privilege('service_role', 'public.api_lou_asking_holds(uuid, numeric, date, numeric)', 'EXECUTE') is distinct from true
     or has_function_privilege('service_role', 'public.api_lou_asking_end(uuid, numeric, date)', 'EXECUTE') is distinct from true then
    raise exception 'LA-1: the server cannot count questions';
  end if;
  if (select relrowsecurity from pg_class where oid = 'lou_private.asking'::regclass) is distinct from true then
    raise exception 'LA-1: lou_private.asking has no row security';
  end if;
  foreach f in array array[
    'public.api_lou_asking_begin(uuid, uuid, integer, integer)',
    'public.api_lou_asking_holds(uuid, numeric, date, numeric)',
    'public.api_lou_asking_end(uuid, numeric, date)'
  ] loop
    if (select prosecdef from pg_proc where oid = f::regprocedure) is distinct from true
       or (select proconfig from pg_proc where oid = f::regprocedure) is distinct from array['search_path=""'] then
      raise exception 'LA-1: % is not fenced to its own search path', f;
    end if;
  end loop;
end $$;

-- LA-2, LA-3 and LA-4
do $$
declare
  a constant uuid := '22000000-0000-4000-8000-0000000000a1';
  sam constant uuid := '22000000-0000-4000-8000-000000000011';
  alex constant uuid := '22000000-0000-4000-8000-000000000012';
  priya constant uuid := '22000000-0000-4000-8000-000000000013';
  first uuid;
  second uuid;
  third uuid;
begin
  first := public.api_lou_asking_begin(a, sam, 2, 3);
  second := public.api_lou_asking_begin(a, sam, 2, 3);
  if first is null or second is null or first is not distinct from second then
    raise exception 'LA-2: a person''s first two questions were not let in';
  end if;
  if public.api_lou_asking_begin(a, sam, 2, 3) is not null then
    raise exception 'LA-2: a person''s third question at once was let in';
  end if;
  if (select count(*) from lou_private.asking where company_id = a) is distinct from 2 then
    raise exception 'LA-2: a question that was not let in was counted';
  end if;

  third := public.api_lou_asking_begin(a, alex, 2, 3);
  if third is null then
    raise exception 'LA-3: another person was kept out while the workspace had room';
  end if;
  if public.api_lou_asking_begin(a, priya, 2, 3) is not null then
    raise exception 'LA-3: a fourth question at once was let in to a workspace of three';
  end if;

  perform public.api_lou_asking_end(first, null, null);
  if public.api_lou_asking_begin(a, priya, 2, 3) is null then
    raise exception 'LA-4: a question that ended made no room';
  end if;
  -- Ending twice, or ending nothing, changes nothing.
  perform public.api_lou_asking_end(first, null, null);
  perform public.api_lou_asking_end(null, null, null);
  if (select count(*) from lou_private.asking where company_id = a) is distinct from 3 then
    raise exception 'LA-4: ending a question twice took another one out';
  end if;
end $$;

-- LA-5
do $$
declare
  a constant uuid := '22000000-0000-4000-8000-0000000000a1';
  sam constant uuid := '22000000-0000-4000-8000-000000000011';
begin
  update lou_private.asking set started_at = now() - interval '119 seconds' where company_id = a;
  if public.api_lou_asking_begin(a, sam, 2, 3) is not null then
    raise exception 'LA-5: a question was forgotten before two minutes';
  end if;
  update lou_private.asking set started_at = now() - interval '121 seconds' where company_id = a;
  if public.api_lou_asking_begin(a, sam, 2, 3) is null then
    raise exception 'LA-5: questions that never ended still count after two minutes';
  end if;
  if (select count(*) from lou_private.asking where company_id = a) is distinct from 1 then
    raise exception 'LA-5: the old questions were not cleared away';
  end if;
  delete from lou_private.asking where company_id = a;
end $$;

-- LA-6
do $$
declare
  a constant uuid := '22000000-0000-4000-8000-0000000000a1';
  sam constant uuid := '22000000-0000-4000-8000-000000000011';
  l record;
  failed boolean;
begin
  for l in
    select * from (values (null::integer, 3), (2, null::integer), (0, 3), (2, 0), (-1, 3), (2, -1), (101, 3), (2, 101)) as v(person, workspace)
  loop
    if public.api_lou_asking_begin(a, sam, l.person, l.workspace) is not null then
      raise exception 'LA-6: limits of % and % let a question in', l.person, l.workspace;
    end if;
  end loop;
  if (select count(*) from lou_private.asking where company_id = a) is distinct from 0 then
    raise exception 'LA-6: a question that was not let in was counted';
  end if;
  failed := false;
  begin
    perform public.api_lou_asking_begin(null, sam, 2, 3);
  exception when others then failed := true;
  end;
  if failed is distinct from true then raise exception 'LA-6: a question with no workspace was not refused'; end if;
  failed := false;
  begin
    perform public.api_lou_asking_begin(a, null, 2, 3);
  exception when others then failed := true;
  end;
  if failed is distinct from true then raise exception 'LA-6: a question with no person was not refused'; end if;
end $$;

-- LA-7
do $$
declare
  a constant uuid := '22000000-0000-4000-8000-0000000000a1';
  b constant uuid := '22000000-0000-4000-8000-0000000000b1';
  sam constant uuid := '22000000-0000-4000-8000-000000000011';
begin
  if public.api_lou_asking_begin(a, sam, 1, 1) is null then
    raise exception 'LA-7: the first workspace was not let in';
  end if;
  -- The same person, in another workspace they belong to.
  if public.api_lou_asking_begin(b, sam, 1, 1) is null then
    raise exception 'LA-7: one workspace''s question kept another workspace out';
  end if;
  if public.api_lou_asking_begin(a, sam, 1, 1) is not null or public.api_lou_asking_begin(b, sam, 1, 1) is not null then
    raise exception 'LA-7: a full workspace was let in';
  end if;
end $$;

-- LA-8, LA-9 and LA-10
do $$
declare
  a constant uuid := '22000000-0000-4000-8000-0000000000a1';
  sam constant uuid := '22000000-0000-4000-8000-000000000011';
  today constant date := (now() at time zone 'utc')::date;
  q uuid;
  failed boolean;
  l record;
begin
  delete from lou_private.asking where company_id = a;
  delete from lou_private.spend where company_id = a;

  -- A question takes 3 cents, costs 0.4 and says so as it ends.
  q := public.api_lou_asking_begin(a, sam, 2, 4);
  perform public.api_lou_spend_take(a, 3, 250, 1500);
  perform public.api_lou_asking_holds(q, 3, today, 0.9);
  perform public.api_lou_asking_end(q, 0.4 - 3, today);
  if (select cents from lou_private.spend where company_id = a and day = today) is distinct from 0.4::numeric then
    raise exception 'LA-8: a question that ended was not settled with what it cost';
  end if;
  -- Said twice, it is settled once.
  perform public.api_lou_asking_end(q, 0.4 - 3, today);
  if (select cents from lou_private.spend where company_id = a and day = today) is distinct from 0.4::numeric then
    raise exception 'LA-8: a question was settled twice';
  end if;

  -- One that never ended had 3 cents taken and can have cost 0.9 at most. The next question clears it away.
  q := public.api_lou_asking_begin(a, sam, 2, 4);
  perform public.api_lou_spend_take(a, 3, 250, 1500);
  perform public.api_lou_asking_holds(q, 3, today, 0.9);
  update lou_private.asking set started_at = now() - interval '119 seconds' where id = q;
  perform public.api_lou_asking_begin(a, sam, 2, 4);
  if (select cents from lou_private.spend where company_id = a and day = today) is distinct from 3.4::numeric then
    raise exception 'LA-9: a question still running was settled';
  end if;
  update lou_private.asking set started_at = now() - interval '121 seconds' where id = q;
  perform public.api_lou_asking_begin(a, sam, 2, 4);
  if (select cents from lou_private.spend where company_id = a and day = today) is distinct from 1.3::numeric then
    raise exception 'LA-9: a question that never ended did not give back what it cannot have spent';
  end if;
  -- Its server turns up after all and says how it ended. It was settled already.
  perform public.api_lou_asking_end(q, 0.2 - 3, today);
  if (select cents from lou_private.spend where company_id = a and day = today) is distinct from 1.3::numeric then
    raise exception 'LA-9: a question cleared away as never ended was settled again';
  end if;
  -- What it can have cost is never more than was taken for it.
  delete from lou_private.asking where company_id = a;
  q := public.api_lou_asking_begin(a, sam, 2, 4);
  perform public.api_lou_asking_holds(q, 3, today, 50);
  if (select held_cents from lou_private.asking where id = q) is distinct from 3::numeric then
    raise exception 'LA-9: a question holds more than was taken for it';
  end if;

  -- LA-10. Nothing known of it, an amount that is none, or a day the purse no longer settles: all of it stays counted.
  delete from lou_private.asking where company_id = a;
  delete from lou_private.spend where company_id = a;
  for l in
    select * from (values
      (null::numeric, null::date, null::numeric),
      (3, today, null::numeric),
      (3, null::date, 0.5),
      (0, today, 0),
      (-3, today, 0.5),
      (3, today, -1),
      (1000000, today, 0.5),
      (3, today - 2, 0.5),
      (3, today + 1, 0.5)
    ) as v(taken, day, held)
  loop
    q := public.api_lou_asking_begin(a, sam, 2, 4);
    perform public.api_lou_spend_take(a, 3, 250, 1500);
    perform public.api_lou_asking_holds(q, l.taken, l.day, l.held);
    if (select taken_cents from lou_private.asking where id = q) is not null and l.day is distinct from today - 2 and l.day is distinct from today + 1 then
      raise exception 'LA-10: % % % was written down as taken', l.taken, l.day, l.held;
    end if;
    -- And as if a server had written it without that care.
    update lou_private.asking set taken_cents = l.taken, taken_on = l.day, held_cents = l.held where id = q;
    update lou_private.asking set started_at = now() - interval '121 seconds' where id = q;
    perform public.api_lou_asking_end(public.api_lou_asking_begin(a, sam, 2, 4), null, null);
    if (select cents from lou_private.spend where company_id = a and day = today) is distinct from 3::numeric then
      raise exception 'LA-10: a question of which % % % is known gave something back', l.taken, l.day, l.held;
    end if;
    if (select count(*) from lou_private.asking where company_id = a) is distinct from 0 then
      raise exception 'LA-10: an old question was not cleared away';
    end if;
    delete from lou_private.spend where company_id = a;
  end loop;

  -- A question that ends on a day the purse does not settle keeps its row, to be cleared away later.
  q := public.api_lou_asking_begin(a, sam, 2, 4);
  failed := false;
  begin
    perform public.api_lou_asking_end(q, -2, today - 5);
  exception when others then failed := true;
  end;
  if failed is distinct from true or (select count(*) from lou_private.asking where id = q) is distinct from 1 then
    raise exception 'LA-10: a question settled on a day long gone was ended';
  end if;
end $$;

rollback;

\echo 'lou_asking: all checks passed'
