-- Texting on a number that stays with another carrier: who holds the number
-- while the order is open, how many a workspace may ask for, when an order
-- ends, and how confirmation codes are counted.
-- One transaction, rolled back. Fixtures use the '7a' id prefix.

\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email) values
  ('7a000000-0000-4000-8000-00000000000a', 'te-a@test.local'),
  ('7a000000-0000-4000-8000-00000000000b', 'te-b@test.local');

insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at,
   subscription_status, plan)
values
  ('7a000000-0000-4000-8000-0000000000c1', 'TE One',
   '7a000000-0000-4000-8000-00000000000a', 'CA', '416', now(), 'active', 'pro'),
  ('7a000000-0000-4000-8000-0000000000c2', 'TE Two',
   '7a000000-0000-4000-8000-00000000000b', 'CA', '416', now(), 'active', 'pro');

-- TE-1: two workspaces can ask for one number; the first to go live has it.
do $$
declare
  a jsonb; b jsonb; refused boolean := false;
begin
  a := public.claim_text_enablement_slot(
    '7a000000-0000-4000-8000-0000000000c1', 'te-7a-1', '+14165557001', 'CA', 50);
  b := public.claim_text_enablement_slot(
    '7a000000-0000-4000-8000-0000000000c2', 'te-7a-2', '+14165557001', 'CA', 50);
  if a->>'outcome' is distinct from 'created' or b->>'outcome' is distinct from 'created' then
    raise exception 'TE-1 FAILED: an open order held the number: % / %', a, b;
  end if;
  if a->'number'->>'number_e164' is not null then
    raise exception 'TE-1 FAILED: the number was written before it was live';
  end if;

  update public.phone_numbers set status = 'active'
   where id = (b->'number'->>'id')::uuid;
  perform 1 from public.phone_numbers
   where id = (b->'number'->>'id')::uuid and number_e164 = '+14165557001';
  if not found then
    raise exception 'TE-1 FAILED: going live did not write the number';
  end if;

  begin
    update public.phone_numbers set status = 'active'
     where id = (a->'number'->>'id')::uuid;
  exception when unique_violation then
    refused := true;
  end;
  if refused is distinct from true then
    raise exception 'TE-1 FAILED: one number went live twice';
  end if;

  a := public.claim_text_enablement_slot(
    '7a000000-0000-4000-8000-0000000000c1', 'te-7a-3', '+14165557001', 'CA', 50);
  if a->>'outcome' is distinct from 'number_taken' then
    raise exception 'TE-1 FAILED: a live number was offered again: %', a;
  end if;
  -- The activity log names the row by the number asked for until it is live.
  if public.audit_target_name('7a000000-0000-4000-8000-0000000000c1', 'phone_number',
       (select phone_number_id::text from public.text_enablement_orders
         where provisioning_key = 'te-7a-1'), '{}') is distinct from '+14165557001' then
    raise exception 'TE-1 FAILED: a waiting number has no name';
  end if;
  raise notice 'TE-1 PASSED: a number belongs to the workspace it is live for';
end $$;

-- TE-2: five different numbers a day, then no more until tomorrow.
do $$
declare
  r jsonb; i int;
begin
  for i in 2..5 loop
    r := public.claim_text_enablement_slot(
      '7a000000-0000-4000-8000-0000000000c1', 'te-7a-d' || i,
      '+1416555710' || i, 'CA', 50);
    if r->>'outcome' is distinct from 'created' then
      raise exception 'TE-2 FAILED: number % refused: %', i, r;
    end if;
  end loop;
  r := public.claim_text_enablement_slot(
    '7a000000-0000-4000-8000-0000000000c1', 'te-7a-d6', '+14165557106', 'CA', 50);
  if r->>'outcome' is distinct from 'daily_limit' then
    raise exception 'TE-2 FAILED: a sixth number in a day gave %', r;
  end if;

  -- Cancelling does not give the day back.
  update public.text_enablement_orders set status = 'cancelled'
   where company_id = '7a000000-0000-4000-8000-0000000000c1';
  r := public.claim_text_enablement_slot(
    '7a000000-0000-4000-8000-0000000000c1', 'te-7a-d7', '+14165557107', 'CA', 50);
  if r->>'outcome' is distinct from 'daily_limit' then
    raise exception 'TE-2 FAILED: cancelling reset the day: %', r;
  end if;
  raise notice 'TE-2 PASSED: a workspace asks for five numbers a day';
end $$;

-- TE-3: numbers never confirmed add up over a workspace's lifetime.
do $$
declare r jsonb;
begin
  update public.text_enablement_orders
     set created_at = now() - interval '40 days'
   where company_id = '7a000000-0000-4000-8000-0000000000c1';
  r := public.claim_text_enablement_slot(
    '7a000000-0000-4000-8000-0000000000c1', 'te-7a-l1', '+14165557201', 'CA', 50,
    5, 10, 5);
  if r->>'outcome' is distinct from 'lifetime_limit' then
    raise exception 'TE-3 FAILED: expected lifetime_limit, got %', r;
  end if;

  update public.text_enablement_orders set ownership_verified_at = now()
   where company_id = '7a000000-0000-4000-8000-0000000000c1'
     and phone_e164 = '+14165557102';
  r := public.claim_text_enablement_slot(
    '7a000000-0000-4000-8000-0000000000c1', 'te-7a-l2', '+14165557201', 'CA', 50,
    5, 10, 5);
  if r->>'outcome' is distinct from 'created' then
    raise exception 'TE-3 FAILED: a confirmed number still counted: %', r;
  end if;
  raise notice 'TE-3 PASSED: only unconfirmed numbers count for good';
end $$;

-- TE-4: which orders have run out.
do $$
declare
  v_order uuid;
  v_company constant uuid := '7a000000-0000-4000-8000-0000000000c1';
  v_other constant uuid := '7a000000-0000-4000-8000-0000000000c2';
begin
  select id into v_order from public.text_enablement_orders
   where provisioning_key = 'te-7a-l2';

  if v_order in (select public.lapsed_text_enablement_orders('+14165557201', v_other)) then
    raise exception 'TE-4 FAILED: an order from today gave way';
  end if;

  update public.text_enablement_orders
     set created_at = now() - interval '2 days', expires_at = now() + interval '5 days'
   where id = v_order;
  if v_order in (select public.lapsed_text_enablement_orders()) then
    raise exception 'TE-4 FAILED: an order ended before its date';
  end if;
  if v_order in (select public.lapsed_text_enablement_orders('+14165557201', v_company)) then
    raise exception 'TE-4 FAILED: a workspace ended its own order';
  end if;
  if v_order not in (select public.lapsed_text_enablement_orders('+14165557201', v_other)) then
    raise exception 'TE-4 FAILED: an idle order did not give way';
  end if;

  -- Papers on file move the date past the first week.
  update public.text_enablement_orders set expires_at = now() + interval '28 days'
   where id = v_order;
  if v_order in (select public.lapsed_text_enablement_orders('+14165557201', v_other)) then
    raise exception 'TE-4 FAILED: an order with papers gave way';
  end if;

  update public.text_enablement_orders set expires_at = now() - interval '1 hour'
   where id = v_order;
  if v_order not in (select public.lapsed_text_enablement_orders()) then
    raise exception 'TE-4 FAILED: an overdue order was kept';
  end if;
  update public.text_enablement_orders set ownership_verified_at = now()
   where id = v_order;
  if v_order in (select public.lapsed_text_enablement_orders()) then
    raise exception 'TE-4 FAILED: a confirmed order ran out';
  end if;
  update public.text_enablement_orders
     set ownership_verified_at = null, status = 'in-progress'
   where id = v_order;
  if v_order in (select public.lapsed_text_enablement_orders()) then
    raise exception 'TE-4 FAILED: an order the carrier is working on ran out';
  end if;
  raise notice 'TE-4 PASSED: only unconfirmed, idle orders end';
end $$;

-- TE-5: code sends count per order, per number and per workspace per day.
do $$
declare
  v_company constant uuid := '7a000000-0000-4000-8000-0000000000c1';
  v_order uuid;
  v_first uuid;
begin
  select id into v_order from public.text_enablement_orders
   where provisioning_key = 'te-7a-l2';
  select id into v_first from public.text_enablement_orders
   where provisioning_key = 'te-7a-d3';

  if not public.claim_text_enablement_code_send(v_order, v_company, 1, 5, 5) then
    raise exception 'TE-5 FAILED: the first code was refused';
  end if;
  if public.claim_text_enablement_code_send(v_order, v_company, 1, 5, 5) then
    raise exception 'TE-5 FAILED: the order cap did not hold';
  end if;
  if public.claim_text_enablement_code_send(v_order, v_company, 5, 1, 5) then
    raise exception 'TE-5 FAILED: the number cap did not hold';
  end if;
  if public.claim_text_enablement_code_send(v_first, v_company, 5, 5, 1) then
    raise exception 'TE-5 FAILED: the daily cap did not cover another number';
  end if;
  update public.text_enablement_orders set code_sends_on = code_sends_on - 1
   where id = v_order;
  if not public.claim_text_enablement_code_send(v_first, v_company, 5, 5, 1) then
    raise exception 'TE-5 FAILED: yesterday counted against today';
  end if;
  if public.claim_text_enablement_code_send(
       v_order, '7a000000-0000-4000-8000-0000000000c2', 5, 5, 5) then
    raise exception 'TE-5 FAILED: another workspace used the order';
  end if;

  if not public.claim_text_enablement_code_check(v_order, v_company, 1, 5)
     or public.claim_text_enablement_code_check(v_order, v_company, 1, 5)
     or public.claim_text_enablement_code_check(v_order, v_company, 5, 1) then
    raise exception 'TE-5 FAILED: code checks are not capped';
  end if;
  raise notice 'TE-5 PASSED: codes are counted';
end $$;

-- TE-6: a number that moved away can be transferred back in.
do $$
begin
  insert into public.phone_numbers
    (company_id, status, provisioning_key, country, number_e164)
  values
    ('7a000000-0000-4000-8000-0000000000c1', 'ported_out', 'te-7a-out', 'CA', '+14165557301'),
    ('7a000000-0000-4000-8000-0000000000c2', 'active', 'te-7a-back', 'CA', '+14165557301');
  raise notice 'TE-6 PASSED: an old row does not hold a number that left';
end $$;

-- TE-9: a waiting row the server saw first with its number still goes live.
do $$
declare v_id uuid;
begin
  insert into public.phone_numbers
    (company_id, status, source, provisioning_key, country, number_e164)
  values
    ('7a000000-0000-4000-8000-0000000000c2', 'provisioning', 'hosted', 'te-7a-old', 'CA',
     '+14165557401')
  returning id into v_id;
  -- What the migration does to rows that were waiting when it ran.
  update public.phone_numbers
     set requested_number_e164 = number_e164, number_e164 = null where id = v_id;
  update public.phone_numbers set status = 'active' where id = v_id;
  perform 1 from public.phone_numbers where id = v_id and number_e164 = '+14165557401';
  if not found then raise exception 'TE-9 FAILED: the number was lost'; end if;
  raise notice 'TE-9 PASSED: a row waiting at migration time goes live';
end $$;

-- TE-7: the service role alone runs these.
do $$
declare fn text; leaked text;
begin
  foreach fn in array array[
    'lapsed_text_enablement_orders', 'claim_text_enablement_code_send',
    'claim_text_enablement_code_check', 'claim_text_enablement_slot',
    'api_outbound_calls_since'
  ] loop
    select string_agg(distinct r.rolname, ',') into leaked
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    cross join lateral aclexplode(p.proacl) a
    join pg_roles r on r.oid = a.grantee
    where n.nspname = 'public' and p.proname = fn and a.privilege_type = 'EXECUTE'
      and r.rolname in ('anon', 'authenticated');
    if leaked is not null then
      raise exception 'TE-7 FAILED: % can be run by %', fn, leaked;
    end if;
  end loop;
  raise notice 'TE-7 PASSED: service role only';
end $$;

-- TE-8: outbound calls add up for one workspace and for everybody.
do $$
declare r record;
begin
  insert into public.calls
    (company_id, call_session_id, direction, outcome, started_at, forward_seconds)
  values
    ('7a000000-0000-4000-8000-0000000000c1', 'te-7a-c1', 'outbound', 'answered', now(), 90),
    ('7a000000-0000-4000-8000-0000000000c2', 'te-7a-c2', 'outbound', 'answered', now(), 30),
    ('7a000000-0000-4000-8000-0000000000c1', 'te-7a-c3', 'inbound', 'answered', now(), 500),
    ('7a000000-0000-4000-8000-0000000000c1', 'te-7a-c4', 'outbound', 'answered',
     now() - interval '2 days', 700);
  select * into r from public.api_outbound_calls_since(
    now() - interval '1 hour', '7a000000-0000-4000-8000-0000000000c1');
  if r.company_calls is distinct from 1 or r.company_seconds is distinct from 90 then
    raise exception 'TE-8 FAILED: workspace total was %', r;
  end if;
  if r.all_calls < 2 or r.all_seconds < 120 then
    raise exception 'TE-8 FAILED: overall total was %', r;
  end if;
  raise notice 'TE-8 PASSED: the day''s outbound calls are summed';
end $$;

rollback;
