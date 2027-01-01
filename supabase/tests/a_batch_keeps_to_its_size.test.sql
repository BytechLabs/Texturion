-- A batch keeps to its size however the database runs it — assertion suite for
-- supabase/migrations/20270102130000_a_batch_keeps_to_its_size.sql.
--
--   BT-0  a careless batch takes everything when a quiet table fills up
--   BT-1  emails that wait for their next try
--   BT-2  live updates handed out again
--   BT-3  live updates handed out for the first time
--   BT-4  emails about a new second factor
--   BT-5  calendar visits that need a look
--
-- A table that held one row when the database last looked is thought to hold one still. That is
-- when it makes the choice again for every row it finds, so each test lets it look first and
-- then adds forty.
--
-- psql-runnable: every test is a DO block that RAISEs EXCEPTION on failure.
-- One transaction, rolled back.

\set ON_ERROR_STOP on

begin;

create function pg_temp.takes_ten(p_test text, p_batch text, p_left text) returns void
language plpgsql as $$
declare
  v_before bigint;
  v_after bigint;
begin
  execute p_left into v_before;
  execute p_batch;
  execute p_left into v_after;
  if v_before is distinct from 41 or v_after is distinct from 31 then
    raise exception '% FAILED: a batch of 10 left % of %', p_test, v_after, v_before;
  end if;
  raise notice '% PASSED: a batch of 10 takes 10', p_test;
end $$;

-- If a later database stops choosing again for every row, this says that the tests below hold nothing.
create temp table careless (id integer) on commit drop;
insert into careless values (0);
analyze careless;
insert into careless select generate_series(1, 40);
do $$
declare
  v_left bigint;
begin
  delete from careless gone where gone.id in
    (select c.id from careless c order by c.id limit 10 for update skip locked);
  select count(*) into v_left from careless;
  if v_left is null or v_left >= 31 then
    raise exception 'BT-0 FAILED: a careless batch of 10 left % of 41', v_left;
  end if;
  raise notice 'BT-0 PASSED: a careless batch of 10 left % of 41', v_left;
end $$;

delete from public.waiting_emails;
insert into public.waiting_emails (message, next_try_at) values ('{}', now() - interval '1 hour');
analyze public.waiting_emails;
insert into public.waiting_emails (message, next_try_at)
select '{}', now() - (41 - n) * interval '1 second' from generate_series(1, 40) n;
select pg_temp.takes_ten('BT-1', 'select public.api_claim_waiting_emails(10)',
  'select count(*) from public.waiting_emails where next_try_at <= now()');

delete from realtime.messages;
delete from public.live_updates_taken;
insert into public.live_updates_taken (topic, event, noticed_at, taken_at)
values ('company:batch', 'test', now() - interval '1 hour', now() - interval '5 minutes');
analyze public.live_updates_taken;
insert into public.live_updates_taken (topic, event, noticed_at, taken_at)
select 'company:batch', 'test', now() - (41 - n) * interval '1 second', now() - interval '5 minutes' from generate_series(1, 40) n;
select pg_temp.takes_ten('BT-2', 'select public.take_live_updates(10)',
  'select count(*) from public.live_updates_taken where taken_at < now()');

delete from public.live_updates_taken;
select realtime.send('{}'::jsonb, 'test', 'company:batch', true);
analyze realtime.messages;
select count(realtime.send('{}'::jsonb, 'test', 'company:batch', true)) from generate_series(1, 40);
select pg_temp.takes_ten('BT-3', 'select public.take_live_updates(10)', 'select count(*) from realtime.messages');

delete from public.second_factor_notices;
insert into public.second_factor_notices (factor_id, claimed_at) select id, now() from auth.mfa_factors;
insert into auth.users (id, email) values ('ba7c0000-0000-4000-8000-00000000000a', 'batch@loonext.test');
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
select gen_random_uuid(), 'ba7c0000-0000-4000-8000-00000000000a', 'batch ' || n, 'totp', 'verified', now(), now()
  from generate_series(1, 41) n;
insert into public.second_factor_notices (factor_id, seen_at)
select id, now() - interval '1 hour' from auth.mfa_factors where friendly_name = 'batch 1';
analyze public.second_factor_notices;
insert into public.second_factor_notices (factor_id, seen_at)
select id, now() from auth.mfa_factors where friendly_name like 'batch %' and friendly_name <> 'batch 1';
select pg_temp.takes_ten('BT-4', 'select public.claim_second_factor_notices(10)',
  'select count(*) from public.second_factor_notices where claimed_at is null');

-- Which visit each one is about doesn't matter here, so they need none.
alter table public.calendar_attention_notices
  drop constraint calendar_attention_notices_company_id_fkey,
  drop constraint calendar_attention_notices_company_id_link_id_fkey;
delete from public.calendar_attention_notices;
insert into public.calendar_attention_notices (company_id, link_id, created_at)
values (gen_random_uuid(), gen_random_uuid(), now() - interval '1 hour');
analyze public.calendar_attention_notices;
insert into public.calendar_attention_notices (company_id, link_id, created_at)
select gen_random_uuid(), gen_random_uuid(), now() - (41 - n) * interval '1 second' from generate_series(1, 40) n;
select pg_temp.takes_ten('BT-5', 'select public.api_claim_calendar_attention_notices(10)',
  'select count(*) from public.calendar_attention_notices');

rollback;
