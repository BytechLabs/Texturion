-- Who a referral counts for, and when each side's free month is due.

\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
  ('dd110000-0000-4000-8000-000000000001', 'jo.painter@gmail.com'),
  ('dd110000-0000-4000-8000-000000000002', 'new.owner@example.test'),
  ('dd110000-0000-4000-8000-000000000003', 'jopainter+two@gmail.com'),
  ('dd110000-0000-4000-8000-000000000004', 'crew@example.test'),
  ('dd110000-0000-4000-8000-000000000005', 'came.back@example.test'),
  ('dd110000-0000-4000-8000-000000000006', 'came.back+2@example.test');

insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at,
   referral_code, stripe_customer_id, stripe_subscription_id, subscription_status, deleted_at)
values
  ('dd220000-0000-4000-8000-000000000001', 'Jo Painting',
   'dd110000-0000-4000-8000-000000000001', 'US', '212', now(),
   'HJKMNPQR', 'cus_dd1', 'sub_dd1', 'active', null),
  ('dd220000-0000-4000-8000-000000000002', 'New Business',
   'dd110000-0000-4000-8000-000000000002', 'US', '212', now(),
   null, 'cus_dd2', 'sub_dd2', 'active', null),
  ('dd220000-0000-4000-8000-000000000003', 'Jo Again',
   'dd110000-0000-4000-8000-000000000003', 'US', '212', now(),
   null, null, null, 'incomplete', null),
  ('dd220000-0000-4000-8000-000000000004', 'Crew Side Business',
   'dd110000-0000-4000-8000-000000000004', 'US', '212', now(),
   null, null, null, 'incomplete', null),
  ('dd220000-0000-4000-8000-000000000005', 'Closed Last Month',
   'dd110000-0000-4000-8000-000000000005', 'US', '212', now(),
   null, 'cus_dd5', 'sub_dd5', 'canceled', now()),
  ('dd220000-0000-4000-8000-000000000006', 'Came Back',
   'dd110000-0000-4000-8000-000000000006', 'US', '212', now(),
   null, null, null, 'incomplete', null);

insert into public.company_members (company_id, user_id, role) values
  ('dd220000-0000-4000-8000-000000000001',
   'dd110000-0000-4000-8000-000000000004', 'member');

create function pg_temp.fact(p_company text, p_key text) returns boolean
language sql as $$
  select (public.referral_claim_facts(
    'HJKMNPQR', ('dd220000-0000-4000-8000-00000000000' || p_company)::uuid) ->> p_key)::boolean
$$;

-- 1. Who counts as new.
do $$
begin
  if pg_temp.fact('2', 'referee_is_referrer') is distinct from false
     or pg_temp.fact('2', 'referee_was_customer') is distinct from false then
    raise exception 'a new business was not accepted as new';
  end if;
  if pg_temp.fact('3', 'referee_is_referrer') is distinct from true then
    raise exception 'the same inbox under another spelling counted as somebody else';
  end if;
  if pg_temp.fact('4', 'referee_is_referrer') is distinct from true then
    raise exception 'somebody on the referrer''s own crew counted as somebody else';
  end if;
  if pg_temp.fact('6', 'referee_was_customer') is distinct from true then
    raise exception 'an owner who closed a workspace counted as new';
  end if;
end $$;

update public.company_members set deactivated_at = now()
 where company_id = 'dd220000-0000-4000-8000-000000000001'
   and user_id = 'dd110000-0000-4000-8000-000000000004';
do $$
begin
  if pg_temp.fact('4', 'referee_is_referrer') is distinct from false then
    raise exception 'somebody who left the crew can never be referred by it';
  end if;
end $$;

-- 2. When each month is due.
insert into public.referrals (id, company_id, referee_company_id, code, created_at) values
  ('dd330000-0000-4000-8000-000000000001',
   'dd220000-0000-4000-8000-000000000001',
   'dd220000-0000-4000-8000-000000000002', 'HJKMNPQR', now());

create function pg_temp.due(p_days int) returns jsonb
language sql as $$
  select public.referral_months_due(
    now() + make_interval(days => p_days), 'dd330000-0000-4000-8000-000000000001')
$$;

create function pg_temp.expect_due(p_days int, p_referee boolean, p_referrer boolean, p_when text)
returns void language plpgsql as $$
declare v_due jsonb := pg_temp.due(p_days); begin
  if coalesce((v_due -> 0 ->> 'referee_due')::boolean, false) is distinct from p_referee
     or coalesce((v_due -> 0 ->> 'referrer_due')::boolean, false) is distinct from p_referrer then
    raise exception '%: %', p_when, v_due;
  end if;
end $$;

select pg_temp.expect_due(40, false, false, 'a month was due before the referral was earned');

update public.referrals set qualified_at = now()
 where id = 'dd330000-0000-4000-8000-000000000001';
select pg_temp.expect_due(1, true, false, 'only the new business is due a month at first');
select pg_temp.expect_due(29, true, false, 'the referrer was due before 30 days');
select pg_temp.expect_due(30, true, true, 'both are due once 30 days have passed');

do $$
declare v_row jsonb := pg_temp.due(30) -> 0; begin
  if v_row ->> 'referee_customer_id' is distinct from 'cus_dd2'
     or v_row ->> 'referrer_subscription_id' is distinct from 'sub_dd1'
     or v_row ->> 'referee_subscription_id' is distinct from 'sub_dd2'
     or v_row ->> 'referee_status' is distinct from 'active' then
    raise exception 'the wrong Stripe ids came back: %', v_row;
  end if;
end $$;

select public.stamp_referral_reward(
  'dd330000-0000-4000-8000-000000000001', 'referee', 'loonext_referral_month');
select pg_temp.expect_due(30, false, true, 'a month already given was due again');

update public.companies set paused_at = now()
 where id = 'dd220000-0000-4000-8000-000000000001';
select pg_temp.expect_due(30, false, false, 'a month was due on a paused plan');
update public.companies set paused_at = null
 where id = 'dd220000-0000-4000-8000-000000000001';

-- A referee that left still comes back, so the job can end the referral.
update public.companies set deleted_at = now()
 where id = 'dd220000-0000-4000-8000-000000000002';
do $$
begin
  if pg_temp.due(30) -> 0 ->> 'referee_status' is distinct from 'canceled' then
    raise exception 'a closed workspace still reads as a customer';
  end if;
end $$;
update public.companies set deleted_at = null
 where id = 'dd220000-0000-4000-8000-000000000002';

-- 3. Twelve months a year, counted when they were paid.
do $$
declare v_company uuid; begin
  for i in 1..12 loop
    insert into public.companies
      (name, owner_user_id, country, requested_area_code, aup_accepted_at)
    values ('Paid ' || i, 'dd110000-0000-4000-8000-000000000002', 'US', '212', now())
    returning id into v_company;
    insert into public.referrals
      (company_id, referee_company_id, code, qualified_at, referrer_rewarded_at)
    values ('dd220000-0000-4000-8000-000000000001', v_company, 'HJKMNPQR', now(), now());
  end loop;
end $$;
select pg_temp.expect_due(30, false, false, 'a thirteenth month was due within a year');
select pg_temp.expect_due(366, false, true, 'the month was lost instead of waiting for next year');

-- 4. A referral that doesn't count is never due, and one already paid is left alone.
select public.void_referral('dd330000-0000-4000-8000-000000000001', 'refunded');
select pg_temp.expect_due(366, false, false, 'a referral that does not count was still due');
do $$
declare v_paid uuid; begin
  select id into v_paid from public.referrals
   where company_id = 'dd220000-0000-4000-8000-000000000001'
     and referrer_rewarded_at is not null limit 1;
  perform public.void_referral(v_paid, 'refunded');
  if exists (select 1 from public.referrals where id = v_paid and voided_at is not null) then
    raise exception 'a referral that was already paid was voided';
  end if;
end $$;

-- 5. Only the API may ask.
do $$
begin
  if has_function_privilege('authenticated', 'public.referral_months_due(timestamptz, uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.void_referral(uuid, text)', 'execute')
     or has_function_privilege('anon', 'public.mailbox_of(text)', 'execute') then
    raise exception 'signed-in people can call the referral payout functions';
  end if;
  raise notice 'RM OK: a referral pays for a new business that stays';
end $$;

rollback;
