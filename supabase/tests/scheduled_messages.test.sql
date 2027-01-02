-- [#233] Send later — assertion suite for
-- supabase/migrations/20260803090000_scheduled_messages.sql.
--
-- What is pinned here is the set of rules that would fail SILENTLY, which for
-- this feature means one of three things happening without anybody noticing:
-- a customer gets the same text twice, a customer gets a text somebody
-- cancelled, or a message the owner scheduled quietly never goes at all.
--
-- The last is the one this repo has already ruled on. docs/DECISIONS.md fixed
-- the policy for queued work before the feature existed: held not dropped,
-- every hold and cancellation disclosed, and time-sensitive work expiring
-- rather than arriving late. Several tests below exist only because of that
-- rule — in particular SM-8, which asserts the expiry sweep RETURNS the rows it
-- expired, because a caller cannot disclose what it cannot see.
--
-- psql-runnable: every test is a DO block that RAISEs EXCEPTION on failure.
-- Run with:
--   docker exec -i supabase_db_Loonext psql -U postgres -d postgres \
--     -v ON_ERROR_STOP=1 -f - < supabase/tests/scheduled_messages.test.sql
--
-- One transaction, rolled back. Fixtures use a '5d' id prefix so the file runs
-- standalone OR after the other suites in one psql session.

\set ON_ERROR_STOP on

begin;


insert into auth.users (id, email) values
  ('5d000000-0000-4000-8000-00000000000a'::uuid, 'later-a@test.local');

insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at,
   subscription_status, plan)
values
  ('5d000000-0000-4000-8000-0000000000c1'::uuid, 'Later Plumbing',
   '5d000000-0000-4000-8000-00000000000a'::uuid, 'US', '415', now(), 'active', 'starter'),
  ('5d000000-0000-4000-8000-0000000000c2'::uuid, 'Other Plumbing',
   '5d000000-0000-4000-8000-00000000000a'::uuid, 'US', '415', now(), 'active', 'starter');

insert into public.company_members (company_id, user_id, role) values
  ('5d000000-0000-4000-8000-0000000000c1'::uuid,
   '5d000000-0000-4000-8000-00000000000a'::uuid, 'owner');

insert into public.phone_numbers
  (id, company_id, provisioning_key, country, number_e164, status)
values ('5d000000-0000-4000-8000-0000000000f1'::uuid,
        '5d000000-0000-4000-8000-0000000000c1'::uuid,
        'later-1', 'US', '+12125557001', 'active'),
       ('5d000000-0000-4000-8000-0000000000f2'::uuid,
        '5d000000-0000-4000-8000-0000000000c2'::uuid,
        'later-2', 'US', '+12125557002', 'active');

insert into public.contacts (id, company_id, phone_e164, name)
values ('5d000000-0000-4000-8000-0000000000d1'::uuid,
        '5d000000-0000-4000-8000-0000000000c1'::uuid,
        '+12125559701', 'Later Customer'),
       ('5d000000-0000-4000-8000-0000000000d2'::uuid,
        '5d000000-0000-4000-8000-0000000000c2'::uuid,
        '+12125559702', 'Other Customer');

insert into public.conversations
  (id, company_id, contact_id, phone_number_id, status, last_message_at)
values ('5d000000-0000-4000-8000-0000000000e1'::uuid,
        '5d000000-0000-4000-8000-0000000000c1'::uuid,
        '5d000000-0000-4000-8000-0000000000d1'::uuid,
        '5d000000-0000-4000-8000-0000000000f1'::uuid, 'open', now()),
       ('5d000000-0000-4000-8000-0000000000e2'::uuid,
        '5d000000-0000-4000-8000-0000000000c2'::uuid,
        '5d000000-0000-4000-8000-0000000000d2'::uuid,
        '5d000000-0000-4000-8000-0000000000f2'::uuid, 'open', now());

-- ===========================================================================
-- SM-1. Scheduling stores the wall clock, WHOSE clock it was, and where the
--       conversation stood at the time.
--
-- The provenance is not decoration. On the weakest rung "Monday 8am" is the
-- shop's 8am, not the customer's, and a UI that cannot tell the difference
-- implies a precision this product does not have.
-- ===========================================================================
do $$
declare
  v_res jsonb;
  v_row public.scheduled_messages;
begin
  -- An inbound already in the thread, so the watermark has something to record.
  insert into public.messages
    (company_id, conversation_id, direction, body, status, segments)
  values ('5d000000-0000-4000-8000-0000000000c1'::uuid,
          '5d000000-0000-4000-8000-0000000000e1'::uuid,
          'inbound', 'how much for the boiler?', 'received', 1);

  v_res := public.api_schedule_message(
    '5d000000-0000-4000-8000-0000000000c1'::uuid,
    '5d000000-0000-4000-8000-0000000000e1'::uuid,
    '5d000000-0000-4000-8000-00000000000a'::uuid,
    '  Still thinking about that quote?  ',
    now() + interval '2 hours',
    'America/New_York', 'area_code',
    now() + interval '26 hours');

  if v_res->>'outcome' is distinct from 'scheduled' then
    raise exception 'SM-1 FAILED: expected scheduled, got %', v_res->>'outcome';
  end if;

  select * into v_row from public.scheduled_messages
   where id = (v_res->'scheduled_message'->>'id')::uuid;

  if v_row.body is distinct from 'Still thinking about that quote?' then
    raise exception 'SM-1 FAILED: body not trimmed, got %', v_row.body;
  end if;
  if v_row.clock_source is distinct from 'area_code'
     or v_row.clock_timezone is distinct from 'America/New_York' then
    raise exception 'SM-1 FAILED: clock provenance not stored (% / %)',
      v_row.clock_source, v_row.clock_timezone;
  end if;
  if v_row.inbound_watermark is null then
    raise exception 'SM-1 FAILED: inbound watermark not captured, so a reply '
      'arriving before fire time could never be noticed';
  end if;
  if v_row.status is distinct from 'pending' then
    raise exception 'SM-1 FAILED: expected pending, got %', v_row.status;
  end if;

  raise notice 'SM-1 PASSED: the wall clock, whose clock it is, and where the thread stood';
end $$;

-- ===========================================================================
-- SM-2. A time in the past, and a time past the horizon, are answers rather
--       than exceptions.
--
-- Both are things to tell somebody. A raise would make the route translate an
-- exception string into a message, which is how error copy drifts.
-- ===========================================================================
do $$
declare
  v_past jsonb;
  v_far  jsonb;
begin
  v_past := public.api_schedule_message(
    '5d000000-0000-4000-8000-0000000000c1'::uuid,
    '5d000000-0000-4000-8000-0000000000e1'::uuid,
    '5d000000-0000-4000-8000-00000000000a'::uuid,
    'yesterday', now() - interval '1 minute',
    'America/New_York', 'contact', now() + interval '1 day');

  if v_past->>'outcome' is distinct from 'in_the_past' then
    raise exception 'SM-2 FAILED: a past send_at was accepted (%)', v_past;
  end if;

  v_far := public.api_schedule_message(
    '5d000000-0000-4000-8000-0000000000c1'::uuid,
    '5d000000-0000-4000-8000-0000000000e1'::uuid,
    '5d000000-0000-4000-8000-00000000000a'::uuid,
    'in two years', now() + interval '2 years',
    'America/New_York', 'contact', now() + interval '2 years');

  if v_far->>'outcome' is distinct from 'too_far_out' then
    raise exception 'SM-2 FAILED: a send two years out was accepted (%)', v_far;
  end if;
  if (v_far->>'limit_days')::int is distinct from 90 then
    raise exception 'SM-2 FAILED: the horizon was not reported to the caller';
  end if;

  raise notice 'SM-2 PASSED: the past and the far future are answers, not exceptions';
end $$;

-- ===========================================================================
-- SM-3. Scheduling into another workspace's conversation is not found.
--
-- These functions are SECURITY DEFINER, so a bug in one route must not be able
-- to reach another tenant's thread. Checked in the function, not only above it.
-- ===========================================================================
do $$
declare
  v_res jsonb;
begin
  v_res := public.api_schedule_message(
    '5d000000-0000-4000-8000-0000000000c1'::uuid,
    '5d000000-0000-4000-8000-0000000000e2'::uuid,   -- the OTHER company's
    '5d000000-0000-4000-8000-00000000000a'::uuid,
    'wrong tenant', now() + interval '1 hour',
    'America/New_York', 'company', now() + interval '2 days');

  if v_res->>'outcome' is distinct from 'not_found' then
    raise exception 'SM-3 FAILED: scheduled into another tenant''s thread (%)',
      v_res;
  end if;

  raise notice 'SM-3 PASSED: SECURITY DEFINER cannot be steered across tenants';
end $$;

-- ===========================================================================
-- SM-4. The claim is a LEASE, and it is exclusive.
--
-- Two workers in the same minute must not both take the same row — that is one
-- customer receiving one message twice. But a worker that dies must not strand
-- the row either, so the lease ages out and the row becomes due again.
-- ===========================================================================
do $$
declare
  v_id     uuid;
  v_first  jsonb;
  v_second jsonb;
  v_later  jsonb;
begin
  v_id := (public.api_schedule_message(
    '5d000000-0000-4000-8000-0000000000c1'::uuid,
    '5d000000-0000-4000-8000-0000000000e1'::uuid,
    '5d000000-0000-4000-8000-00000000000a'::uuid,
    'lease me', now() + interval '1 hour',
    'America/New_York', 'contact', now() + interval '2 days'
  )->'scheduled_message'->>'id')::uuid;

  -- Due, from the firing job's point of view.
  v_first := public.api_claim_due_scheduled_messages(
    now() + interval '90 minutes', 10, 300);
  if jsonb_array_length(v_first) < 1 then
    raise exception 'SM-4 FAILED: a due message was not claimed';
  end if;

  -- A second worker in the same window gets nothing.
  v_second := public.api_claim_due_scheduled_messages(
    now() + interval '90 minutes', 10, 300);
  if jsonb_array_length(v_second) is distinct from 0 then
    raise exception 'SM-4 FAILED: a second worker claimed a leased row — that '
      'is the same text sent to the customer twice';
  end if;

  -- ...but a worker that died leaves a row that comes back, rather than one
  -- that is stuck forever in a state nothing scans.
  v_later := public.api_claim_due_scheduled_messages(
    now() + interval '100 minutes', 10, 300);
  if jsonb_array_length(v_later) < 1 then
    raise exception 'SM-4 FAILED: an expired lease did not release the row, so '
      'a crashed worker would strand a customer''s message permanently';
  end if;

  raise notice 'SM-4 PASSED: exclusive while held, released when the worker dies';
end $$;

-- ===========================================================================
-- SM-5. Firing makes the outbound row and closes the intent in one statement,
--       and cannot happen twice.
-- ===========================================================================
do $$
declare
  v_id      uuid;
  v_fired   jsonb;
  v_again   jsonb;
  v_row     public.scheduled_messages;
  v_message public.messages;
begin
  v_id := (public.api_schedule_message(
    '5d000000-0000-4000-8000-0000000000c1'::uuid,
    '5d000000-0000-4000-8000-0000000000e1'::uuid,
    '5d000000-0000-4000-8000-00000000000a'::uuid,
    'the quote is 400', now() + interval '1 hour',
    'America/New_York', 'contact', now() + interval '2 days'
  )->'scheduled_message'->>'id')::uuid;

  v_fired := public.api_fire_scheduled_message(v_id, 1);
  if v_fired->>'outcome' is distinct from 'fired' then
    raise exception 'SM-5 FAILED: expected fired, got %', v_fired->>'outcome';
  end if;

  select * into v_message from public.messages
   where id = (v_fired->'message'->>'id')::uuid;

  if v_message.direction is distinct from 'outbound' or v_message.status is distinct from 'queued' then
    raise exception 'SM-5 FAILED: the message must land queued+outbound so the '
      '#411 interrupted-send retry owns the crash window (got % / %)',
      v_message.direction, v_message.status;
  end if;
  if v_message.body is distinct from 'the quote is 400' then
    raise exception 'SM-5 FAILED: the body did not survive to the message';
  end if;

  select * into v_row from public.scheduled_messages where id = v_id;
  if v_row.status is distinct from 'sent' or v_row.sent_message_id is distinct from v_message.id then
    raise exception 'SM-5 FAILED: the intent was not closed against the message';
  end if;

  -- A replayed job tick must not send it again.
  v_again := public.api_fire_scheduled_message(v_id, 1);
  if v_again->>'outcome' is distinct from 'gone' then
    raise exception 'SM-5 FAILED: fired twice — the customer gets it twice';
  end if;

  -- The names and the visit fill in when it goes, and the message keeps those words.
  v_id := (public.api_schedule_message(
    '5d000000-0000-4000-8000-0000000000c1'::uuid,
    '5d000000-0000-4000-8000-0000000000e1'::uuid,
    '5d000000-0000-4000-8000-00000000000a'::uuid,
    'Hi {first_name}', now() + interval '1 hour',
    'America/New_York', 'contact', now() + interval '2 days'
  )->'scheduled_message'->>'id')::uuid;
  v_fired := public.api_fire_scheduled_message(p_id => v_id, p_segments_estimate => 1, p_body => 'Hi Dana');
  if v_fired->'message'->>'body' is distinct from 'Hi Dana' then
    raise exception 'SM-5 FAILED: the customer would read %', v_fired->'message'->>'body';
  end if;

  raise notice 'SM-5 PASSED: one statement, one message, exactly once';
end $$;

-- ===========================================================================
-- SM-6. A cancel that lands while the gates are running WINS.
--
-- The real sequence is: claim, then run the pre-send gates (which take network
-- time), then fire. Somebody hitting cancel during that window must not receive
-- the message anyway — that is the most visible way this feature can betray
-- somebody, because they watched themselves cancel it.
-- ===========================================================================
do $$
declare
  v_id     uuid;
  v_before bigint;
  v_after  bigint;
  v_cancel jsonb;
  v_fired  jsonb;
begin
  v_id := (public.api_schedule_message(
    '5d000000-0000-4000-8000-0000000000c1'::uuid,
    '5d000000-0000-4000-8000-0000000000e1'::uuid,
    '5d000000-0000-4000-8000-00000000000a'::uuid,
    'ignore this', now() + interval '1 hour',
    'America/New_York', 'contact', now() + interval '2 days'
  )->'scheduled_message'->>'id')::uuid;

  select count(*) into v_before from public.messages
   where conversation_id = '5d000000-0000-4000-8000-0000000000e1'::uuid;

  v_cancel := public.api_cancel_scheduled_message(
    v_id,
    '5d000000-0000-4000-8000-0000000000c1'::uuid,
    '5d000000-0000-4000-8000-00000000000a'::uuid);
  if v_cancel->>'outcome' is distinct from 'canceled' then
    raise exception 'SM-6 FAILED: cancel did not take';
  end if;

  v_fired := public.api_fire_scheduled_message(v_id, 1);
  if v_fired->>'outcome' is distinct from 'gone' then
    raise exception 'SM-6 FAILED: a cancelled message fired anyway (%)', v_fired;
  end if;

  select count(*) into v_after from public.messages
   where conversation_id = '5d000000-0000-4000-8000-0000000000e1'::uuid;
  if v_after is distinct from v_before then
    raise exception 'SM-6 FAILED: a message row was written for a cancelled send';
  end if;

  raise notice 'SM-6 PASSED: cancel beats a fire already in flight';
end $$;

-- ===========================================================================
-- SM-7. A hold keeps a readable reason and puts the row back in the scan.
--
-- "Held, not dropped, and resumes on reinstatement" is the binding rule. The
-- resume is not a separate hook — the row simply becomes claimable again, and
-- the reason is re-evaluated at the next attempt.
-- ===========================================================================
do $$
declare
  v_id    uuid;
  v_held  jsonb;
  v_row   public.scheduled_messages;
  v_claim jsonb;
begin
  v_id := (public.api_schedule_message(
    '5d000000-0000-4000-8000-0000000000c1'::uuid,
    '5d000000-0000-4000-8000-0000000000e1'::uuid,
    '5d000000-0000-4000-8000-00000000000a'::uuid,
    'hold me', now() + interval '1 hour',
    'America/New_York', 'contact', now() + interval '5 days'
  )->'scheduled_message'->>'id')::uuid;

  v_held := public.api_hold_scheduled_message(
    v_id, 'your subscription is paused, so we did not send this yet',
    'domain.scheduledHoldSubscriptionInactive');
  if v_held->>'outcome' is distinct from 'held' then
    raise exception 'SM-7 FAILED: hold did not take';
  end if;

  select * into v_row from public.scheduled_messages where id = v_id;
  if v_row.held_reason is null or v_row.held_at is null then
    raise exception 'SM-7 FAILED: a hold with no stated reason is the silent '
      'disappearance docs/DECISIONS.md rules out';
  end if;
  -- #228: the reason has to survive in a form a French reader can read. The
  -- English sentence beside it is the fallback for builds that predate the key,
  -- so BOTH are asserted — dropping either one silently un-translates or blanks
  -- the one screen where the product volunteers bad news.
  if v_row.held_reason_key is distinct from
     'domain.scheduledHoldSubscriptionInactive' then
    raise exception 'SM-7 FAILED: the hold reason was stored without its '
      'catalogue key, so it can only ever be read in English';
  end if;
  if v_row.claimed_at is not null then
    raise exception 'SM-7 FAILED: the lease was not released, so the held row '
      'would wait a full lease before anyone looked at it again';
  end if;

  -- Resumes: it is claimable again on a later tick.
  v_claim := public.api_claim_due_scheduled_messages(
    now() + interval '2 hours', 10, 300);
  if not exists (
    select 1 from jsonb_array_elements(v_claim) e
     where (e->>'id')::uuid = v_id) then
    raise exception 'SM-7 FAILED: a held message never comes back, so it was '
      'dropped rather than held';
  end if;

  raise notice 'SM-7 PASSED: held with a reason, and it comes back';
end $$;

-- ===========================================================================
-- SM-8. Expiry sweeps the horizon AND HANDS BACK WHAT IT EXPIRED.
--
-- Rule 3 is "expires rather than arriving late"; rule 2 is "anything held or
-- cancelled is disclosed". A sweep returning a COUNT would satisfy the first
-- and quietly make the second impossible, because the caller cannot tell an
-- owner about rows it never saw. This is the assertion that keeps the two
-- rules from being implemented one at a time.
-- ===========================================================================
do $$
declare
  v_id      uuid;
  v_expired jsonb;
  v_row     public.scheduled_messages;
begin
  v_id := (public.api_schedule_message(
    '5d000000-0000-4000-8000-0000000000c1'::uuid,
    '5d000000-0000-4000-8000-0000000000e1'::uuid,
    '5d000000-0000-4000-8000-00000000000a'::uuid,
    'too late to matter', now() + interval '1 hour',
    'America/New_York', 'contact', now() + interval '3 hours'
  )->'scheduled_message'->>'id')::uuid;

  v_expired := public.api_expire_scheduled_messages(now() + interval '4 hours', 50);

  -- Checked before the membership test below, so that a sweep reporting a
  -- COUNT fails with the reason rather than with "cannot extract elements from
  -- an object" eight frames down. A count satisfies rule 3 and makes rule 2
  -- impossible, which is exactly the plausible half-implementation.
  if jsonb_typeof(v_expired) is distinct from 'array' then
    raise exception 'SM-8 FAILED: the sweep returned % rather than the rows. '
      'A count expires the work and leaves nobody able to say WHICH message is '
      'not going, which is the silent disappearance docs/DECISIONS.md rules out',
      jsonb_typeof(v_expired);
  end if;

  if not exists (
    select 1 from jsonb_array_elements(v_expired) e
     where (e->>'id')::uuid = v_id) then
    raise exception 'SM-8 FAILED: the sweep did not hand back the row it '
      'expired, so nobody can be told it is not going';
  end if;

  select * into v_row from public.scheduled_messages where id = v_id;
  if v_row.status is distinct from 'expired' then
    raise exception 'SM-8 FAILED: expected expired, got %', v_row.status;
  end if;
  if v_row.held_reason is null then
    raise exception 'SM-8 FAILED: an expiry with no stated reason is silent';
  end if;

  raise notice 'SM-8 PASSED: expired past the horizon, and returned to be disclosed';
end $$;

-- ===========================================================================
-- SM-9. Closing a workspace cancels what it had queued, with a reason.
--
-- The degradation matrix says "cancelled with notice". A row that outlived its
-- workspace would fire into a number that has been released.
-- ===========================================================================
do $$
declare
  v_id       uuid;
  v_canceled jsonb;
  v_row      public.scheduled_messages;
begin
  v_id := (public.api_schedule_message(
    '5d000000-0000-4000-8000-0000000000c1'::uuid,
    '5d000000-0000-4000-8000-0000000000e1'::uuid,
    '5d000000-0000-4000-8000-00000000000a'::uuid,
    'after closure', now() + interval '3 hours',
    'America/New_York', 'contact', now() + interval '5 days'
  )->'scheduled_message'->>'id')::uuid;

  v_canceled := public.api_cancel_scheduled_for_company(
    '5d000000-0000-4000-8000-0000000000c1'::uuid,
    'the workspace was closed before this was due to send');

  if not exists (
    select 1 from jsonb_array_elements(v_canceled) e
     where (e->>'id')::uuid = v_id) then
    raise exception 'SM-9 FAILED: closure did not hand back the cancelled rows';
  end if;

  select * into v_row from public.scheduled_messages where id = v_id;
  if v_row.status is distinct from 'canceled' or v_row.held_reason is null then
    raise exception 'SM-9 FAILED: cancelled without notice (% / %)',
      v_row.status, v_row.held_reason;
  end if;

  raise notice 'SM-9 PASSED: closure cancels queued work, with notice';
end $$;

-- ===========================================================================
-- SM-10. The table is service_role only, RLS on.
-- ===========================================================================
do $$
declare
  v_rls  boolean;
  v_leak text;
begin
  select c.relrowsecurity into v_rls
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname = 'scheduled_messages';

  if not coalesce(v_rls, false) then
    raise exception 'SM-10 FAILED: RLS is not enabled on scheduled_messages';
  end if;

  select string_agg(grantee, ', ') into v_leak
    from information_schema.role_table_grants
   where table_schema = 'public'
     and table_name = 'scheduled_messages'
     and grantee in ('anon', 'authenticated', 'public');

  if v_leak is not null then
    raise exception 'SM-10 FAILED: scheduled_messages is reachable by %', v_leak;
  end if;

  raise notice 'SM-10 PASSED: service_role only, RLS on';
end $$;

-- ===========================================================================
-- SM-11. The caps hold, and they are counted inside the function.
--
-- Per-thread, because one conversation quietly becoming a drip campaign is the
-- shape this feature makes easy. The count includes held rows: a workspace
-- whose sends are all held is exactly the one that should not keep queueing.
-- ===========================================================================
do $$
declare
  v_res jsonb;
  i     integer;
begin
  for i in 1..20 loop
    v_res := public.api_schedule_message(
      '5d000000-0000-4000-8000-0000000000c1'::uuid,
      '5d000000-0000-4000-8000-0000000000e1'::uuid,
      '5d000000-0000-4000-8000-00000000000a'::uuid,
      'drip ' || i, now() + interval '1 hour',
      'America/New_York', 'contact', now() + interval '5 days');
    if v_res->>'outcome' = 'thread_cap' then
      exit;
    end if;
  end loop;

  v_res := public.api_schedule_message(
    '5d000000-0000-4000-8000-0000000000c1'::uuid,
    '5d000000-0000-4000-8000-0000000000e1'::uuid,
    '5d000000-0000-4000-8000-00000000000a'::uuid,
    'one too many', now() + interval '1 hour',
    'America/New_York', 'contact', now() + interval '5 days');

  if v_res->>'outcome' is distinct from 'thread_cap' then
    raise exception 'SM-11 FAILED: the per-thread cap did not hold (%)', v_res;
  end if;
  if (v_res->>'limit')::int is distinct from 20 then
    raise exception 'SM-11 FAILED: the cap was not reported to the caller';
  end if;

  raise notice 'SM-11 PASSED: one thread cannot become a drip campaign';
end $$;

-- ===========================================================================
-- SM-12. A row inserted without a watermark gets the thread's newest inbound.
--
-- The rating ask and reminders are inserted straight into the table. A NULL watermark reads as
-- "the thread had no inbound", so any inbound ever received looked like a reply
-- after the ask and held it.
-- ===========================================================================
do $$
declare
  v_row   public.scheduled_messages;
  v_empty public.scheduled_messages;
  v_newest timestamptz;
begin
  select max(m.created_at) into v_newest
    from public.messages m
   where m.conversation_id = '5d000000-0000-4000-8000-0000000000e1'::uuid
     and m.direction = 'inbound';

  insert into public.scheduled_messages
    (company_id, conversation_id, body, send_at, clock_timezone, clock_source,
     expires_at, created_by)
  values ('5d000000-0000-4000-8000-0000000000c1'::uuid,
          '5d000000-0000-4000-8000-0000000000e1'::uuid,
          'How did it go?', now() + interval '1 hour',
          'America/New_York', 'contact', now() + interval '25 hours',
          '5d000000-0000-4000-8000-00000000000a'::uuid)
  returning * into v_row;

  if v_newest is null or v_row.inbound_watermark is distinct from v_newest then
    raise exception 'SM-12 FAILED: an insert without a watermark got % instead of %',
      v_row.inbound_watermark, v_newest;
  end if;

  -- A thread with no inbound keeps NULL: that is the one honest meaning left.
  insert into public.scheduled_messages
    (company_id, conversation_id, body, send_at, clock_timezone, clock_source,
     expires_at, created_by)
  values ('5d000000-0000-4000-8000-0000000000c2'::uuid,
          '5d000000-0000-4000-8000-0000000000e2'::uuid,
          'Quiet thread', now() + interval '1 hour',
          'America/New_York', 'contact', now() + interval '25 hours',
          '5d000000-0000-4000-8000-00000000000a'::uuid)
  returning * into v_empty;

  if v_empty.inbound_watermark is not null then
    raise exception 'SM-12 FAILED: a thread with no inbound got a watermark';
  end if;

  raise notice 'SM-12 PASSED: a missing watermark is filled from the thread';
end $$;

-- ===========================================================================
-- SM-13. The automatic-text settings start as D158 and D316 say and refuse
-- values that would make a text unsendable or unending.
-- ===========================================================================
do $$
declare
  v public.companies;
begin
  select * into v from public.companies
   where id = '5d000000-0000-4000-8000-0000000000c1'::uuid;
  if not (v.hold_scheduled_on_reply and v.hold_reminders_on_reply
          and v.hold_rating_ask_on_reply and v.hold_reminders_unverified_calendar
          and not v.rating_ask_enabled)
     or v.rating_ask_delay_hours is distinct from 4
     or v.rating_ask_expiry_hours is distinct from 24
     or v.rating_ask_cooldown_days is distinct from 30
     or v.scheduled_text_expiry_hours is distinct from 24
     or v.reminder_expiry_hours is distinct from 2
     or v.auto_reply_cooldown_minutes is distinct from 180 then
    raise exception 'SM-13 FAILED: a setting starts with another value: %', to_jsonb(v);
  end if;

  begin
    update public.companies set scheduled_text_expiry_hours = 0
     where id = v.id;
    raise exception 'SM-13 FAILED: a zero-hour expiry was accepted';
  exception when check_violation then
    null;
  end;

  raise notice 'SM-13 PASSED: defaults are today''s behaviour and bounded';
end $$;

do $$
declare
  v_company uuid := '5d000000-0000-4000-8000-0000000000c1';
  v_conversation uuid := '5d000000-0000-4000-8000-0000000000e1';
  v_actor uuid := '5d000000-0000-4000-8000-00000000000a';
  v_id uuid;
  v_answer jsonb;
begin
  insert into public.scheduled_messages
    (company_id, conversation_id, created_by, body, send_at, expires_at,
     clock_timezone, clock_source, claimed_at)
  values (v_company, v_conversation, v_actor, 'Old body', now() - interval '1 minute',
    now() + interval '1 hour', 'America/New_York', 'contact', now())
  returning id into v_id;

  update public.scheduled_messages set body = 'Edited body', claimed_at = null
    where id = v_id;
  v_answer := public.api_fire_scheduled_message(v_id, 1, now());
  if v_answer->>'outcome' is distinct from 'gone' then
    raise exception 'The stale claim was allowed to fire: %', v_answer;
  end if;

  update public.scheduled_messages set claimed_at = now() where id = v_id;
  v_answer := public.api_fire_scheduled_message(v_id, 1, now());
  if v_answer->'message'->>'body' is distinct from 'Edited body' then
    raise exception 'The new claim did not fire the edited body: %', v_answer;
  end if;

  insert into public.scheduled_messages
    (company_id, conversation_id, created_by, body, send_at, expires_at,
     clock_timezone, clock_source, claimed_at)
  values (v_company, v_conversation, v_actor, 'Follow up', now() - interval '1 minute',
    now() + interval '1 hour', 'America/New_York', 'contact', now())
  returning id into v_id;

  update public.conversations set opt_out_hint_at = now() where id = v_conversation;
  v_answer := public.api_fire_scheduled_message(v_id, 1, now());
  if v_answer->>'reason_key' is distinct from 'opt_out_unresolved' then
    raise exception 'An unresolved request did not hold the text: %', v_answer;
  end if;

  if public.api_resolve_opt_out_hint(v_company, v_conversation, v_actor,
       now(), 'not_an_opt_out') is distinct from 'resolved' then
    raise exception 'Dismissing the opt-out request failed';
  end if;
  if exists (select 1 from public.conversations
      where id = v_conversation and opt_out_hint_at is not null)
    or exists (select 1 from public.scheduled_messages
      where id = v_id and next_attempt_at is not null) then
    raise exception 'The dismissed request still delays the text';
  end if;
end $$;

set local role service_role;

do $$
declare
  v_company constant uuid := '5d000000-0000-4000-8000-0000000000c2';
  v_conversation constant uuid := '5d000000-0000-4000-8000-0000000000e2';
  v_user constant uuid := '5d000000-0000-4000-8000-00000000000a';
  v_send_at constant timestamptz := now() + interval '3 hours';
  v_expires_at constant timestamptz := v_send_at + interval '1 day';
  v_first jsonb;
  v_replay jsonb;
begin
  v_first := public.api_schedule_message(v_company, v_conversation, v_user,
    ' Check in ', v_send_at, 'America/New_York', 'area_code', v_expires_at, 'schedule-1', true);
  if v_first->>'outcome' is distinct from 'quiet_confirmation' then
    raise exception 'SM-idempotency: a new text still needs quiet-hours confirmation: %', v_first;
  end if;

  v_first := public.api_schedule_message(v_company, v_conversation, v_user,
    ' Check in ', v_send_at, 'America/New_York', 'area_code', v_expires_at, 'schedule-1', false);
  if v_first->>'outcome' is distinct from 'scheduled' then
    raise exception 'SM-idempotency: expected newly scheduled text: %', v_first;
  end if;

  update public.scheduled_messages set body = 'Edited after scheduling', status = 'canceled'
   where id = (v_first #>> '{scheduled_message,id}')::uuid;

  v_replay := public.api_schedule_message(v_company, v_conversation, v_user,
    'Check in', v_send_at, 'America/New_York', 'area_code', v_expires_at, 'schedule-1', true);
  if v_replay->>'outcome' is distinct from 'replayed'
     or v_replay #>> '{scheduled_message,id}' is distinct from v_first #>> '{scheduled_message,id}'
     or v_replay #>> '{scheduled_message,status}' is distinct from 'canceled'
     or (v_replay->'scheduled_message') ? 'create_key_hash' then
    raise exception 'SM-idempotency: expected the existing canceled text: %', v_replay;
  end if;

  v_replay := public.api_schedule_message(v_company, v_conversation, v_user,
    'Different text', v_send_at, 'America/New_York', 'area_code', v_expires_at, 'schedule-1', false);
  if v_replay->>'outcome' is distinct from 'key_conflict' then
    raise exception 'SM-idempotency: changed request should conflict: %', v_replay;
  end if;
end $$;

reset role;

do $$
declare
  v_company constant uuid := '5d000000-0000-4000-8000-0000000000c2';
  v_conversation constant uuid := '5d000000-0000-4000-8000-0000000000e2';
  v_user constant uuid := '5d000000-0000-4000-8000-00000000000a';
  v_id uuid;
  v_receipt timestamptz;
begin
  v_id := (public.api_schedule_message(v_company, v_conversation, v_user, 'Undo cancellation',
    now() + interval '3 hours', 'America/New_York', 'area_code', now() + interval '1 day')
      #>> '{scheduled_message,id}')::uuid;
  v_receipt := (public.api_cancel_scheduled_message(v_id, v_company, v_user)
    #>> '{scheduled_message,canceled_at}')::timestamptz;

  if public.api_restore_scheduled_message(v_id, v_company, v_user, v_receipt - interval '1 second')
     or public.api_restore_scheduled_message(v_id, v_company, gen_random_uuid(), v_receipt) then
    raise exception 'SM-undo: stale receipts and other members must not restore a canceled text';
  end if;
  if not public.api_restore_scheduled_message(v_id, v_company, v_user, v_receipt) then
    raise exception 'SM-undo: the matching receipt was refused';
  end if;
  if not exists (select 1 from public.scheduled_messages
                  where id = v_id and status = 'pending' and canceled_at is null) then
    raise exception 'SM-undo: the matching receipt must restore the original text';
  end if;
  if public.api_restore_scheduled_message(v_id, v_company, v_user, v_receipt) then
    raise exception 'SM-undo: restoring the same cancellation twice must have no effect';
  end if;
end $$;

-- Files wait with the text, and become the message's own when it goes.
do $$
declare
  v_company constant uuid := '5d000000-0000-4000-8000-0000000000c1';
  v_conversation constant uuid := '5d000000-0000-4000-8000-0000000000e1';
  v_user constant uuid := '5d000000-0000-4000-8000-00000000000a';
  v_path constant text := '5d000000-0000-4000-8000-0000000000c1/later-files/0';
  v_other constant text := '5d000000-0000-4000-8000-0000000000c1/later-files/9';
  v_media constant jsonb := jsonb_build_array(jsonb_build_object(
    'storage_path', v_path, 'content_type', 'image/jpeg', 'size_bytes', 9, 'sha256', 'aa'));
  v_first jsonb;
  v_result jsonb;
  v_id uuid;
begin
  delete from public.scheduled_messages where company_id = v_company;
  insert into storage.objects (bucket_id, name, created_at) values
    ('mms-media', v_path, now() - interval '3 days'), ('mms-media', v_other, now() - interval '3 days');

  v_first := public.api_schedule_message(v_company, v_conversation, v_user, '', now() + interval '2 hours',
    'America/New_York', 'area_code', now() + interval '1 day', 'photo-1', false, v_media);
  v_id := (v_first #>> '{scheduled_message,id}')::uuid;
  if v_first ->> 'outcome' is distinct from 'scheduled' then
    raise exception 'SM-files: a photo with no words was refused: %', v_first;
  end if;

  v_result := public.api_schedule_message(v_company, v_conversation, v_user, '',
    (v_first #>> '{scheduled_message,send_at}')::timestamptz,
    'America/New_York', 'area_code', now() + interval '1 day', 'photo-1', false, v_media);
  if v_result ->> 'outcome' is distinct from 'replayed' then
    raise exception 'SM-files: the same photo again is the same text: %', v_result;
  end if;
  v_result := public.api_schedule_message(v_company, v_conversation, v_user, '',
    (v_first #>> '{scheduled_message,send_at}')::timestamptz,
    'America/New_York', 'area_code', now() + interval '1 day', 'photo-1', false,
    jsonb_set(v_media, '{0,sha256}', '"bb"'));
  if v_result ->> 'outcome' is distinct from 'key_conflict' then
    raise exception 'SM-files: a different photo is a different text: %', v_result;
  end if;

  if array(select public.api_orphan_mms_media_objects(now(), 100)) is distinct from array[v_other] then
    raise exception 'SM-files: a waiting file must be kept and a lost one collected';
  end if;
  update public.scheduled_messages set status = 'canceled', canceled_at = now() - interval '2 days' where id = v_id;
  if not (v_path = any (array(select public.api_orphan_mms_media_objects(now(), 100)))) then
    raise exception 'SM-files: files of a long canceled text must be collected';
  end if;

  v_id := (public.api_schedule_message(v_company, v_conversation, v_user, 'The finished wall',
    now() + interval '2 hours', 'America/New_York', 'area_code', now() + interval '1 day', v_media)
      #>> '{scheduled_message,id}')::uuid;
  v_result := public.api_fire_scheduled_message(v_id, 3);
  if v_result ->> 'outcome' is distinct from 'fired'
     or (v_result #>> '{message,media_count}')::integer is distinct from 1
     or not exists (select 1 from public.message_attachments a
                     where a.message_id = (v_result #>> '{message,id}')::uuid
                       and a.storage_path = v_path and a.size_bytes = 9) then
    raise exception 'SM-files: the message must carry the file: %', v_result;
  end if;
end $$;

-- The inbox says when a conversation's first text goes.
do $$
declare
  v_company constant uuid := '5d000000-0000-4000-8000-0000000000c1';
  v_user constant uuid := '5d000000-0000-4000-8000-00000000000a';
  v_contact uuid;
  v_conversation uuid;
  v_send_at constant timestamptz := date_trunc('hour', now()) + interval '5 hours';
  v_row jsonb;
begin
  insert into public.contacts (company_id, phone_e164) values (v_company, '+12125559777') returning id into v_contact;
  insert into public.conversations (company_id, contact_id, phone_number_id, status)
  values (v_company, v_contact, '5d000000-0000-4000-8000-0000000000f1', 'open') returning id into v_conversation;
  perform public.api_schedule_message(v_company, v_conversation, v_user, 'Hello', v_send_at,
    'America/New_York', 'area_code', v_send_at + interval '1 day');

  select r into v_row from public.api_list_conversations(v_company, v_user, 50) r where r ->> 'id' = v_conversation::text;
  if (v_row ->> 'first_text_at')::timestamptz is distinct from v_send_at then
    raise exception 'SM-first: the row must say when the first text goes: %', v_row;
  end if;
  select r into v_row from public.api_list_conversations(v_company, v_user, 50) r
   where r ->> 'id' = '5d000000-0000-4000-8000-0000000000e1';
  if v_row ->> 'first_text_at' is not null then
    raise exception 'SM-first: a conversation with messages has nothing to announce: %', v_row;
  end if;
end $$;

rollback;
