-- [#237] Appointment reminders — assertion suite for
-- supabase/migrations/20260803100000_appointment_reminders.sql.
--
-- What is pinned here is the set of rules that fail SILENTLY, and for this
-- feature every one of them is a customer receiving something they should not:
-- a reminder for a job that was cancelled yesterday, two copies of the same
-- reminder, or a reminder that survived somebody switching reminders off.
--
-- The issue names the first of those as worse than no reminder at all, and it
-- is right: an automated text about a job that is not happening costs more
-- trust than the no-show it was trying to prevent.
--
-- The design claim these tests exist to defend is that A REMINDER IS A
-- SCHEDULED MESSAGE (see the migration header). That buys exactly-once firing,
-- the pre-send gates and the disclosure rules for free — but it also means the
-- regeneration sweep runs over a table that holds texts a HUMAN wrote, and
-- AR-4 is the assertion that keeps it off them.
--
-- psql-runnable: every test is a DO block that RAISEs EXCEPTION on failure.
-- Run with:
--   docker exec -i supabase_db_Loonext psql -U postgres -d postgres \
--     -v ON_ERROR_STOP=1 -f - < supabase/tests/appointment_reminders.test.sql
--
-- One transaction, rolled back. Fixtures use a '5e' id prefix so the file runs
-- standalone OR after the other suites in one psql session.

\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email) values
  ('5e000000-0000-4000-8000-00000000000a'::uuid, 'remind-a@test.local');

insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at,
   subscription_status, plan)
values
  ('5e000000-0000-4000-8000-0000000000c1'::uuid, 'Remind Plumbing',
   '5e000000-0000-4000-8000-00000000000a'::uuid, 'US', '415', now(), 'active', 'starter');

insert into public.company_members (company_id, user_id, role) values
  ('5e000000-0000-4000-8000-0000000000c1'::uuid,
   '5e000000-0000-4000-8000-00000000000a'::uuid, 'owner');

insert into public.phone_numbers
  (id, company_id, provisioning_key, country, number_e164, status)
values ('5e000000-0000-4000-8000-0000000000f1'::uuid,
        '5e000000-0000-4000-8000-0000000000c1'::uuid,
        'remind-1', 'US', '+12125557101', 'active');

insert into public.contacts (id, company_id, phone_e164, name)
values ('5e000000-0000-4000-8000-0000000000d1'::uuid,
        '5e000000-0000-4000-8000-0000000000c1'::uuid,
        '+12125559801', 'Remind Customer');

insert into public.conversations
  (id, company_id, contact_id, phone_number_id, status, last_message_at)
values ('5e000000-0000-4000-8000-0000000000e1'::uuid,
        '5e000000-0000-4000-8000-0000000000c1'::uuid,
        '5e000000-0000-4000-8000-0000000000d1'::uuid,
        '5e000000-0000-4000-8000-0000000000f1'::uuid, 'open', now());

insert into public.messages
  (id, company_id, conversation_id, direction, body, status, segments)
values ('5e000000-0000-4000-8000-00000000ab01'::uuid,
        '5e000000-0000-4000-8000-0000000000c1'::uuid,
        '5e000000-0000-4000-8000-0000000000e1'::uuid,
        'inbound', 'can you come thursday?', 'received', 1);

insert into public.tasks
  (id, company_id, message_id, conversation_id, title, due_at, created_by_user_id)
values ('5e000000-0000-4000-8000-00000000ab02'::uuid,
        '5e000000-0000-4000-8000-0000000000c1'::uuid,
        '5e000000-0000-4000-8000-00000000ab01'::uuid,
        '5e000000-0000-4000-8000-0000000000e1'::uuid,
        'Boiler swap', now() + interval '3 days',
        '5e000000-0000-4000-8000-00000000000a'::uuid);

-- The two reminders the API would hand in, already resolved against the
-- customer's clock. Written as a helper so every test below asks for the same
-- pair and a difference in an assertion is a difference in BEHAVIOUR.
create or replace function pg_temp.two_reminders() returns jsonb
language sql as $$
  select jsonb_build_array(
    jsonb_build_object(
      'offset_minutes', 1440,
      'body', 'Reminder: we are booked for Thursday at 9am.',
      'send_at', (now() + interval '2 days')::text
    ),
    jsonb_build_object(
      'offset_minutes', 120,
      'body', 'On our way to you in about two hours.',
      'send_at', (now() + interval '2 days 22 hours')::text
    )
  );
$$;

create or replace function pg_temp.sync(p_reminders jsonb) returns jsonb
language sql as $$
  select public.api_sync_task_reminders(
    '5e000000-0000-4000-8000-0000000000c1'::uuid,
    '5e000000-0000-4000-8000-00000000ab02'::uuid,
    '5e000000-0000-4000-8000-00000000000a'::uuid,
    p_reminders,
    'America/New_York', 'area_code',
    now() + interval '4 days'
  );
$$;

-- ===========================================================================
-- AR-1. A sync queues one scheduled message per rule, marked as a reminder and
--       carrying the offset it came from.
--
-- The offset is stored rather than derived from send_at minus due_at, because
-- BOTH of those move. A reminder whose identity is computed from two moving
-- values cannot be matched to its rule once either changes, which is exactly
-- the moment regeneration needs to match it.
-- ===========================================================================
do $$
declare
  v_res jsonb;
  v_count integer;
  v_offsets integer[];
begin
  v_res := pg_temp.sync(pg_temp.two_reminders());

  if v_res->>'outcome' is distinct from 'synced' then
    raise exception 'AR-1 FAILED: sync returned %, expected synced', v_res;
  end if;
  if (v_res->>'added')::integer is distinct from 2 then
    raise exception 'AR-1 FAILED: added % reminder(s), expected 2', v_res->>'added';
  end if;

  select count(*), array_agg(reminder_offset_minutes order by reminder_offset_minutes)
    into v_count, v_offsets
    from public.scheduled_messages
   where task_id = '5e000000-0000-4000-8000-00000000ab02'::uuid;

  if v_count is distinct from 2 then
    raise exception 'AR-1 FAILED: % queued row(s), expected 2', v_count;
  end if;
  if v_offsets is distinct from array[120, 1440] then
    raise exception 'AR-1 FAILED: offsets are %, expected {120,1440}', v_offsets;
  end if;

  if exists (
    select 1 from public.scheduled_messages
     where task_id = '5e000000-0000-4000-8000-00000000ab02'::uuid
       and origin <> 'reminder'
  ) then
    raise exception 'AR-1 FAILED: a queued reminder is not marked origin=reminder';
  end if;

  raise notice 'AR-1 PASSED: a sync queues one message per rule, with its offset';
end $$;

-- ===========================================================================
-- AR-2. Syncing again does not queue the same reminder twice.
--
-- The failure this prevents is the one a customer notices: the same reminder
-- arriving twice because a task was saved twice, or because two clients each
-- triggered a sync. Every write path in the product can call this, so the
-- idempotence has to live here rather than in whoever remembers.
-- ===========================================================================
do $$
declare
  v_res jsonb;
  v_count integer;
begin
  v_res := pg_temp.sync(pg_temp.two_reminders());

  select count(*) into v_count
    from public.scheduled_messages
   where task_id = '5e000000-0000-4000-8000-00000000ab02'::uuid;

  if v_count is distinct from 2 then
    raise exception
      'AR-2 FAILED: a second sync left % row(s), expected 2. The customer '
      'receives every one of these.', v_count;
  end if;

  raise notice 'AR-2 PASSED: re-syncing is idempotent';
end $$;

-- ===========================================================================
-- AR-3. The job moving moves the reminders; the job losing its date cancels
--       them.
--
-- #237's acceptance criterion, and the one that makes the difference between a
-- reminder system and a liability: "an automated reminder for a job that was
-- cancelled yesterday is worse than no reminder".
-- ===========================================================================
do $$
declare
  v_res   jsonb;
  v_send  timestamptz;
  v_count integer;
begin
  -- Moved a day later: same offsets, new instants.
  v_res := pg_temp.sync(jsonb_build_array(
    jsonb_build_object(
      'offset_minutes', 1440,
      'body', 'Reminder: we are booked for Friday at 9am.',
      'send_at', (now() + interval '3 days')::text
    ),
    jsonb_build_object(
      'offset_minutes', 120,
      'body', 'On our way to you in about two hours.',
      'send_at', (now() + interval '3 days 22 hours')::text
    )
  ));

  if (v_res->>'removed')::integer is distinct from 2 or (v_res->>'added')::integer is distinct from 2 then
    raise exception
      'AR-3 FAILED: a reschedule removed % and added %, expected 2 and 2',
      v_res->>'removed', v_res->>'added';
  end if;

  select send_at, count(*) over () into v_send, v_count
    from public.scheduled_messages
   where task_id = '5e000000-0000-4000-8000-00000000ab02'::uuid
     and reminder_offset_minutes = 1440;

  if v_send < now() + interval '2 days 12 hours' then
    raise exception
      'AR-3 FAILED: the 24h reminder still points at the OLD appointment (%). '
      'The customer is told to expect us on the wrong day.', v_send;
  end if;

  -- And the date going away entirely: the caller passes an empty array, which
  -- is the ONE cancellation path — done, deleted, suppressed, moved into the
  -- past and rules-switched-off all arrive here identically.
  v_res := pg_temp.sync('[]'::jsonb);

  select count(*) into v_count
    from public.scheduled_messages
   where task_id = '5e000000-0000-4000-8000-00000000ab02'::uuid;

  if v_count is distinct from 0 then
    raise exception
      'AR-3 FAILED: % reminder(s) survived the job losing its date. Every one '
      'of them tells a customer to expect somebody who is not coming.', v_count;
  end if;

  raise notice 'AR-3 PASSED: reminders follow the job, and die with it';
end $$;

-- ===========================================================================
-- AR-4. The regeneration sweep never touches a text a human wrote.
--
-- THE MOST IMPORTANT TEST IN THIS FILE. Reminders live in the same table as
-- hand-scheduled sends, which is what makes the whole design cheap — and it
-- means a sweep with a wrong WHERE clause deletes somebody's own words with no
-- error and no trace. `origin` exists solely to prevent this, so this test is
-- what says `origin` is doing its job rather than merely present.
-- ===========================================================================
do $$
declare
  v_res  jsonb;
  v_body text;
begin
  -- A person schedules their own text ABOUT THIS JOB.
  --
  -- `task_id` is set on purpose, and it is what makes this test mean anything.
  -- An unlinked human row is protected by the sweep's `task_id = p_task_id`
  -- predicate whatever `origin` says — so a fixture without it passes with the
  -- origin filter deleted, which is what the first version of this test did.
  -- Linking a scheduled text to the job it is about is an obvious next feature
  -- ("text them about Thursday"), and on the day it lands `origin` is the only
  -- thing standing between that text and this sweep.
  insert into public.scheduled_messages
    (company_id, conversation_id, task_id, body, send_at, clock_timezone,
     clock_source, expires_at, created_by)
  values ('5e000000-0000-4000-8000-0000000000c1'::uuid,
          '5e000000-0000-4000-8000-0000000000e1'::uuid,
          '5e000000-0000-4000-8000-00000000ab02'::uuid,
          'Quote attached — any questions before Thursday?',
          now() + interval '1 day', 'America/New_York', 'area_code',
          now() + interval '2 days',
          '5e000000-0000-4000-8000-00000000000a'::uuid);

  -- ...and the job is then rescheduled twice over.
  v_res := pg_temp.sync(pg_temp.two_reminders());
  v_res := pg_temp.sync('[]'::jsonb);

  select body into v_body
    from public.scheduled_messages
   where conversation_id = '5e000000-0000-4000-8000-0000000000e1'::uuid
     and origin = 'human';

  if v_body is null then
    raise exception
      'AR-4 FAILED: the reminder sweep deleted a text a PERSON wrote and '
      'scheduled. It shares a table with reminders; only `origin` keeps them '
      'apart, and it just failed to.';
  end if;

  raise notice 'AR-4 PASSED: a human''s scheduled text survives the sweep';
end $$;

-- ===========================================================================
-- AR-5. Suppressing reminders on one job cancels its queue and keeps it empty.
--
-- #237 asks for per-job suppression, and the reason is the job nobody should
-- be texted about: a callback on a complaint, a visit arranged face to face.
-- Clearing the queue is not enough — a later sync must not quietly refill it.
-- ===========================================================================
do $$
declare
  v_res   jsonb;
  v_count integer;
begin
  v_res := pg_temp.sync(pg_temp.two_reminders());

  update public.tasks set reminders_off = true
   where id = '5e000000-0000-4000-8000-00000000ab02'::uuid;

  v_res := pg_temp.sync(pg_temp.two_reminders());

  if v_res->>'reason' is distinct from 'reminders_off' then
    raise exception 'AR-5 FAILED: sync gave reason %, expected reminders_off', v_res;
  end if;

  -- `origin = 'reminder'` on purpose: AR-4 left a human-written text linked to
  -- this same job, and that row SHOULD survive. Counting everything on the
  -- task would fail this assertion for the one behaviour the test above exists
  -- to protect.
  select count(*) into v_count
    from public.scheduled_messages
   where task_id = '5e000000-0000-4000-8000-00000000ab02'::uuid
     and origin = 'reminder';

  if v_count is distinct from 0 then
    raise exception
      'AR-5 FAILED: % reminder(s) queued for a job with reminders switched '
      'off. The setting did nothing.', v_count;
  end if;

  update public.tasks set reminders_off = false
   where id = '5e000000-0000-4000-8000-00000000ab02'::uuid;

  raise notice 'AR-5 PASSED: per-job suppression empties the queue and holds it';
end $$;

-- ===========================================================================
-- AR-6. A HELD reminder is not silently replaced by a regeneration.
--
-- A held row is one the firing job stopped and told the owner about, in the
-- API's own words. docs/DECISIONS.md makes that disclosure binding — "silent
-- disappearance is the one unacceptable option" — so rebuilding over it would
-- erase the only record that anything went wrong.
-- ===========================================================================
do $$
declare
  v_res    jsonb;
  v_status text;
  v_reason text;
begin
  v_res := pg_temp.sync(pg_temp.two_reminders());

  update public.scheduled_messages
     set status = 'held',
         held_reason = 'They replied STOP after you scheduled this, so it was not sent. Only they can undo that.',
         held_at = now()
   where task_id = '5e000000-0000-4000-8000-00000000ab02'::uuid
     and reminder_offset_minutes = 1440;

  v_res := pg_temp.sync(pg_temp.two_reminders());

  select status, held_reason into v_status, v_reason
    from public.scheduled_messages
   where task_id = '5e000000-0000-4000-8000-00000000ab02'::uuid
     and reminder_offset_minutes = 1440;

  if v_status is distinct from 'held' or v_reason is null then
    raise exception
      'AR-6 FAILED: the held reminder came back as % with reason %. The reason '
      'it was held is the only thing telling the owner a customer was not '
      'reached.', v_status, v_reason;
  end if;

  raise notice 'AR-6 PASSED: a held reminder keeps its disclosure';
end $$;

-- ===========================================================================
-- AR-7. The shape constraint: a reminder always knows its job and its offset,
--       and a human's text never carries one.
--
-- Both halves are load-bearing. A 'reminder' with no offset cannot be matched
-- by regeneration and becomes immortal; a 'human' row carrying one is a row
-- some future sweep deletes by mistake, which is AR-4's failure arriving by a
-- different door.
-- ===========================================================================
do $$
declare
  v_ok boolean;
begin
  begin
    insert into public.scheduled_messages
      (company_id, conversation_id, body, send_at, clock_timezone, clock_source,
       expires_at, created_by, origin, task_id)
    values ('5e000000-0000-4000-8000-0000000000c1'::uuid,
            '5e000000-0000-4000-8000-0000000000e1'::uuid, 'x',
            now() + interval '1 day', 'UTC', 'company', now() + interval '2 days',
            '5e000000-0000-4000-8000-00000000000a'::uuid,
            'reminder', '5e000000-0000-4000-8000-00000000ab02'::uuid);
    v_ok := false;
  exception when check_violation then
    v_ok := true;
  end;
  if v_ok is distinct from true then
    raise exception
      'AR-7 FAILED: a reminder with no offset was accepted. Regeneration '
      'matches on that offset, so this row can never be replaced or removed.';
  end if;

  begin
    insert into public.scheduled_messages
      (company_id, conversation_id, body, send_at, clock_timezone, clock_source,
       expires_at, created_by, origin, reminder_offset_minutes)
    values ('5e000000-0000-4000-8000-0000000000c1'::uuid,
            '5e000000-0000-4000-8000-0000000000e1'::uuid, 'x',
            now() + interval '1 day', 'UTC', 'company', now() + interval '2 days',
            '5e000000-0000-4000-8000-00000000000a'::uuid,
            'human', 1440);
    v_ok := false;
  exception when check_violation then
    v_ok := true;
  end;
  if v_ok is distinct from true then
    raise exception
      'AR-7 FAILED: a human-written text was accepted carrying a reminder '
      'offset. That is exactly the row AR-4''s sweep would delete.';
  end if;

  raise notice 'AR-7 PASSED: the reminder shape constraint holds both ways';
end $$;

-- ===========================================================================
-- AR-8. Confirmation is recorded once, and says who confirmed.
--
-- A customer replying "C" twice, or replying to both reminders, has confirmed
-- once. The caller needs to tell "this reply confirmed it" from "it was already
-- confirmed", because only the first is worth posting to the thread.
-- ===========================================================================
do $$
declare
  v_first  jsonb;
  v_second jsonb;
  v_by     text;
begin
  v_first  := public.api_confirm_task(
    '5e000000-0000-4000-8000-0000000000c1'::uuid,
    '5e000000-0000-4000-8000-00000000ab02'::uuid, 'customer');
  v_second := public.api_confirm_task(
    '5e000000-0000-4000-8000-0000000000c1'::uuid,
    '5e000000-0000-4000-8000-00000000ab02'::uuid, 'customer');

  if v_first->>'outcome' is distinct from 'confirmed' then
    raise exception 'AR-8 FAILED: first confirm returned %', v_first;
  end if;
  if v_second->>'outcome' is distinct from 'already' then
    raise exception
      'AR-8 FAILED: the second confirm returned %, expected already. A '
      'customer who replies twice would be thanked twice.', v_second;
  end if;

  select confirmed_by into v_by from public.tasks
   where id = '5e000000-0000-4000-8000-00000000ab02'::uuid;
  if v_by is distinct from 'customer' then
    raise exception
      'AR-8 FAILED: confirmed_by is %, expected customer. A crew confirmation '
      'is a note to ourselves; a customer one is a promise.', v_by;
  end if;

  raise notice 'AR-8 PASSED: confirmation is once, and attributed';
end $$;

-- ===========================================================================
-- AR-9. One workspace cannot sync another's job.
--
-- The tenant boundary on the one function in this feature that WRITES sends.
-- ===========================================================================
do $$
declare
  v_res jsonb;
begin
  v_res := public.api_sync_task_reminders(
    '5e000000-0000-4000-8000-0000000000c1'::uuid,
    '5e000000-0000-4000-8000-00000000ab02'::uuid,
    '5e000000-0000-4000-8000-00000000000a'::uuid,
    pg_temp.two_reminders(),
    'America/New_York', 'area_code', now() + interval '4 days'
  );
  if v_res->>'outcome' is distinct from 'synced' then
    raise exception 'AR-9 FAILED: the owning company could not sync its own task';
  end if;

  v_res := public.api_sync_task_reminders(
    gen_random_uuid(),
    '5e000000-0000-4000-8000-00000000ab02'::uuid,
    '5e000000-0000-4000-8000-00000000000a'::uuid,
    pg_temp.two_reminders(),
    'America/New_York', 'area_code', now() + interval '4 days'
  );
  if v_res->>'outcome' is distinct from 'not_found' then
    raise exception
      'AR-9 FAILED: another workspace synced this job (%). That queues texts '
      'from one company''s number about another company''s appointment.', v_res;
  end if;

  raise notice 'AR-9 PASSED: syncing is company-scoped';
end $$;

-- ===========================================================================
-- AR-10. Two rules cannot share an offset in one workspace.
--
-- Two rules both firing 24h before is the same reminder arriving twice, which
-- is the failure a customer notices and blames the business for.
-- ===========================================================================
do $$
declare
  v_ok boolean;
begin
  insert into public.appointment_reminder_rules
    (company_id, offset_minutes, body, created_by)
  values ('5e000000-0000-4000-8000-0000000000c1'::uuid, 1440,
          'See you tomorrow.', '5e000000-0000-4000-8000-00000000000a'::uuid);

  begin
    insert into public.appointment_reminder_rules
      (company_id, offset_minutes, body, created_by)
    values ('5e000000-0000-4000-8000-0000000000c1'::uuid, 1440,
            'Also see you tomorrow.', '5e000000-0000-4000-8000-00000000000a'::uuid);
    v_ok := false;
  exception when unique_violation then
    v_ok := true;
  end;

  if v_ok is distinct from true then
    raise exception
      'AR-10 FAILED: a second rule at the same offset was accepted. The '
      'customer receives the same reminder twice.';
  end if;

  raise notice 'AR-10 PASSED: one rule per offset per workspace';
end $$;

-- AR-11. Regeneration refreshes held copy when the schedule is unchanged. A
-- due move terminalizes EVERY held reason before any best-effort replan, so a
-- failed replan/fire attempt cannot send the old literal; the corrected plan
-- can reuse the offset while retaining the old disclosure as history.
do $$
declare
  v_id uuid;
  v_old_reason text := 'Sending is temporarily unavailable.';
  v_new_send timestamptz := now() + interval '2 days 3 hours';
  v_res jsonb;
  v_fire jsonb;
  v_new_id uuid;
begin
  delete from public.scheduled_messages
   where company_id = '5e000000-0000-4000-8000-0000000000c1'::uuid
     and task_id = '5e000000-0000-4000-8000-00000000ab02'::uuid
     and origin = 'reminder';
  perform pg_temp.sync(jsonb_build_array(jsonb_build_object(
    'offset_minutes', 90,
    'body', 'Old literal appointment time.',
    'send_at', (now() + interval '1 day')::text
  )));
  update public.scheduled_messages
     set status = 'held', held_reason = v_old_reason,
         held_reason_key = 'service_unavailable', held_at = now()
   where task_id = '5e000000-0000-4000-8000-00000000ab02'::uuid
     and reminder_offset_minutes = 90 and status = 'pending'
  returning id into v_id;

  v_res := pg_temp.sync(jsonb_build_array(jsonb_build_object(
    'offset_minutes', 90,
    'body', 'Corrected literal appointment time.',
    'send_at', v_new_send::text
  )));
  if (v_res->>'updated_held')::integer is distinct from 1
     or not exists (
       select 1 from public.scheduled_messages
        where id = v_id and status = 'held'
          and held_reason = v_old_reason
          and held_reason_key = 'service_unavailable'
          and body = 'Corrected literal appointment time.'
          and send_at = v_new_send
     ) then
    raise exception 'AR-11 FAILED: held reminder kept stale literal or lost disclosure %', v_res;
  end if;

  update public.tasks set due_at = due_at + interval '1 hour'
   where id = '5e000000-0000-4000-8000-00000000ab02'::uuid;
  v_fire := public.api_fire_scheduled_message(v_id, 1);
  if v_fire->>'outcome' is distinct from 'gone'
     or not exists (
       select 1 from public.scheduled_messages
        where id = v_id and status = 'canceled'
          and canceled_at is not null
          and held_reason = v_old_reason
          and held_reason_key = 'service_unavailable'
     ) then
    raise exception 'AR-11 FAILED: due move left stale held copy fireable %', v_fire;
  end if;

  v_res := pg_temp.sync(jsonb_build_array(jsonb_build_object(
    'offset_minutes', 90,
    'body', 'Replanned appointment after due move.',
    'send_at', (v_new_send + interval '1 hour')::text
  )));
  select id into v_new_id from public.scheduled_messages
   where task_id = '5e000000-0000-4000-8000-00000000ab02'::uuid
     and reminder_offset_minutes = 90 and status = 'pending';
  if v_new_id is null or v_new_id = v_id
     or (v_res->>'added')::integer is distinct from 1 then
    raise exception 'AR-11 FAILED: corrected plan could not replace stale hold %', v_res;
  end if;
  raise notice 'AR-11 PASSED: held reminders refresh safely and every due move terminalizes stale copy';
end $$;

-- AR-N: the timeline has a word for a confirmed appointment.
--
-- #554, the same shape as the rating bug beside it: `appointment_confirmed` was
-- inserted by apps/api/src/messaging/appointment-reminders.ts and had never been
-- added to conversation_event_type, so api_confirm_task committed confirmed_at
-- while the line saying so was lost. Less reachable than the rating path — it
-- needs an owner to have saved a reminder rule — but the same defect.
--
-- The cast IS the assertion: an absent label raises 22P02 right here.
do $$
declare v_label public.conversation_event_type;
begin
  v_label := 'appointment_confirmed'::public.conversation_event_type;
  if v_label::text is distinct from 'appointment_confirmed' then
    raise exception 'AR-N FAILED: the enum round-tripped it as %', v_label;
  end if;
  raise notice 'AR-N PASSED: the timeline can say the customer confirmed';
end $$;

-- ===========================================================================
-- AR-12. A reminder records the newest inbound it was written against.
--
-- Without it every inbound the thread ever had looked newer than the reminder,
-- so a customer who had texted once had every reminder held as "replied".
-- ===========================================================================
do $$
declare
  v_expected timestamptz;
  v_missing  integer;
begin
  perform pg_temp.sync(pg_temp.two_reminders());

  select max(m.created_at) into v_expected
    from public.messages m
   where m.conversation_id = '5e000000-0000-4000-8000-0000000000e1'::uuid
     and m.direction = 'inbound';

  select count(*) into v_missing
    from public.scheduled_messages s
   where s.task_id = '5e000000-0000-4000-8000-00000000ab02'::uuid
     and s.origin = 'reminder'
     and s.status = 'pending'
     and s.inbound_watermark is distinct from v_expected;

  if v_expected is null or v_missing > 0 then
    raise exception 'AR-12 FAILED: % reminder(s) did not record the thread''s newest inbound', v_missing;
  end if;
  raise notice 'AR-12 PASSED: a reminder knows which inbound it was written against';
end $$;

do $$
declare
  v_company uuid := '5e000000-0000-4000-8000-0000000000c1';
  v_owner uuid := '5e000000-0000-4000-8000-00000000000a';
  v_task uuid := '5e000000-0000-4000-8000-00000000ab02';
  v_result jsonb;
  v_reminder uuid;
begin
  update public.tasks set reminders_off = false, due_at = now() + interval '3 days' where id = v_task;
  perform pg_temp.sync(pg_temp.two_reminders());
  update public.scheduled_messages
     set status = 'held', held_reason = 'Customer replied.', held_reason_key = 'customer_replied'
   where company_id = v_company and task_id = v_task and reminder_offset_minutes = 120 and status = 'pending'
  returning id into v_reminder;

  v_result := public.api_replace_reminder_rules(v_company, v_owner, '[{"offset_minutes":1440,"body":"See you tomorrow."}]');
  if (v_result->>'replanned_jobs')::int is distinct from 1
     or not exists (select 1 from public.scheduled_messages where id = v_reminder and status = 'canceled')
     or not exists (
       select 1 from public.api_claim_calendar_reminder_replans('rule-test', 10, 120)
        where company_id = v_company and task_id = v_task
     ) then
    raise exception 'AR-13 FAILED: replacing a rule must cancel removed reminders and replan booked jobs: %', v_result;
  end if;

  v_result := public.api_replace_reminder_rules(v_company, v_owner, '[]');
  if v_result->'rules' is distinct from '[]'::jsonb or exists (
    select 1 from public.scheduled_messages where company_id = v_company
      and origin = 'reminder' and status in ('pending', 'held')
  ) then
    raise exception 'AR-13 FAILED: clearing rules left live reminders: %', v_result;
  end if;

  perform pg_temp.sync(pg_temp.two_reminders());
  select id into v_reminder from public.scheduled_messages where task_id = v_task
    and reminder_offset_minutes = 120 and status = 'pending';
  v_result := public.api_fire_scheduled_message(v_reminder, 1);
  if v_result->>'outcome' is distinct from 'gone'
     or not exists (select 1 from public.scheduled_messages where id = v_reminder and status = 'canceled') then
    raise exception 'AR-13 FAILED: a reminder for a removed rule could still fire: %', v_result;
  end if;
end $$;

do $$
declare
  v_company uuid := '5e000000-0000-4000-8000-0000000000c1';
  v_owner uuid := '5e000000-0000-4000-8000-00000000000a';
  v_task uuid := '5e000000-0000-4000-8000-00000000ab02';
  v_due timestamptz := now() + interval '3 days';
  v_conversation uuid;
  v_standalone uuid;
  v_message uuid;
  v_reminder uuid;
  v_state jsonb;
begin
  insert into public.tasks (company_id, title, created_by_user_id)
  values (v_company, 'Internal work', v_owner)
  returning id into v_standalone;
  if (select public.task_reminder_state(t)->>'state' from public.tasks t where id = v_standalone)
       is distinct from 'no_customer_thread'
     or public.set_task_reminders_off(v_company, v_standalone, false, v_owner)->>'outcome'
       is distinct from 'no_conversation' then
    raise exception 'A job with no customer conversation could enable reminders';
  end if;

  update public.tasks set due_at = v_due, confirmed_at = null, confirmed_by = null, reminders_off = false
   where id = v_task
  returning conversation_id, message_id into v_conversation, v_message;
  update public.messages set done_at = null where id = v_message;
  delete from public.scheduled_messages where task_id = v_task;
  delete from public.appointment_reminder_rules where company_id = v_company;
  if (select public.task_reminder_state(t)->>'state' from public.tasks t where id = v_task)
       is distinct from 'none_configured' then
    raise exception 'A job without enabled rules says it can send reminders';
  end if;

  insert into public.appointment_reminder_rules (company_id, offset_minutes, body, created_by)
  values (v_company, 120, 'Reminder before the visit', v_owner);
  if (select public.task_reminder_state(t)->>'state' from public.tasks t where id = v_task)
       is distinct from 'none_queued' then
    raise exception 'An empty queue is not disclosed';
  end if;

  insert into public.scheduled_messages (
    company_id, conversation_id, task_id, origin, reminder_offset_minutes,
    body, send_at, clock_timezone, clock_source, expires_at, created_by
  ) values (
    v_company, v_conversation, v_task, 'reminder', 120, 'Reminder before the visit',
    v_due - interval '3 hours', 'America/Edmonton', 'contact', v_due, v_owner
  ) returning id into v_reminder;
  select public.task_reminder_state(t) into v_state from public.tasks t where id = v_task;
  if v_state->>'state' is distinct from 'queued'
     or (v_state->>'next_send_at')::timestamptz is distinct from v_due - interval '3 hours' then
    raise exception 'The quiet-hours-adjusted reminder is missing: %', v_state;
  end if;

  update public.scheduled_messages set status = 'held' where id = v_reminder;
  if (select public.task_reminder_state(t)->>'state' from public.tasks t where id = v_task)
       is distinct from 'held' then
    raise exception 'A held reminder is described as queued';
  end if;
  update public.scheduled_messages set status = 'sent' where id = v_reminder;
  if (select public.task_reminder_state(t)->>'state' from public.tasks t where id = v_task)
       is distinct from 'sent' then
    raise exception 'A sent reminder is missing';
  end if;

  update public.scheduled_messages set created_at = now() - interval '1 minute' where id = v_reminder;
  update public.tasks set due_at = v_due + interval '1 day' where id = v_task;
  if (select public.task_reminder_state(t)->>'state' from public.tasks t where id = v_task)
       is distinct from 'none_queued' then
    raise exception 'A reminder sent before a booking change still appears as sent';
  end if;

  perform public.set_task_reminders_off(v_company, v_task, true, v_owner);
  if (select public.task_reminder_state(t)->>'state' from public.tasks t where id = v_task)
       is distinct from 'off' then
    raise exception 'A reminder switch set to off is missing';
  end if;
  update public.tasks set confirmed_at = now(), confirmed_by = 'customer' where id = v_task;
  if (select public.task_reminder_state(t)->>'state' from public.tasks t where id = v_task)
       is distinct from 'confirmed' then
    raise exception 'A confirmed visit is missing';
  end if;
end $$;

do $$
declare
  v_company uuid := '5e000000-0000-4000-8000-0000000000c1';
  v_owner uuid := '5e000000-0000-4000-8000-00000000000a';
  v_task uuid := '5e000000-0000-4000-8000-00000000ab02';
  v_conversation uuid;
  v_text uuid;
  v_result jsonb;
begin
  update public.tasks set reminders_off = false, due_at = now() + interval '3 days' where id = v_task
  returning conversation_id into v_conversation;
  insert into public.scheduled_messages (company_id, conversation_id, task_id, body, send_at,
    clock_timezone, clock_source, expires_at, created_by)
  values (v_company, v_conversation, v_task, 'A separate update', now() + interval '1 day',
    'America/New_York', 'area_code', now() + interval '2 days', v_owner)
  returning id into v_text;
  delete from public.calendar_reminder_replans where company_id = v_company and task_id = v_task;
  v_result := pg_temp.sync(pg_temp.two_reminders());
  if (v_result->>'added')::integer is distinct from 2 then
    raise exception 'The bulk completion fixture needs two queued reminders: %', v_result;
  end if;
  update public.scheduled_messages set status = 'held', held_reason_key = 'customer_replied'
   where company_id = v_company and task_id = v_task and origin = 'reminder'
     and reminder_offset_minutes = 120 and status = 'pending';

  v_result := public.api_bulk_tasks(v_company, v_owner, 'mark_done', array[v_task]);
  if jsonb_array_length(v_result->'applied') is distinct from 1
     or (v_result->'completed_tasks'->0->>'askForRating')::boolean is distinct from true
     or exists (select 1 from public.scheduled_messages where company_id = v_company
       and task_id = v_task and origin = 'reminder' and status in ('pending', 'held'))
     or not exists (select 1 from public.scheduled_messages where id = v_text and status = 'pending') then
    raise exception 'Bulk completion must cancel both reminders and retain scheduled texts: %', v_result;
  end if;

  v_result := pg_temp.sync(pg_temp.two_reminders());
  if (v_result->>'added')::integer is distinct from 0 then
    raise exception 'A planner reading before completion could queue reminders after it: %', v_result;
  end if;

  v_result := public.api_bulk_tasks(v_company, v_owner, 'mark_undone', array[v_task]);
  if jsonb_array_length(v_result->'applied') is distinct from 1 or not exists (
    select 1 from public.calendar_reminder_replans where company_id = v_company
      and task_id = v_task and requester_user_id = v_owner and state = 'queued'
  ) then
    raise exception 'Bulk reopening must replan reminders: %', v_result;
  end if;

  v_result := pg_temp.sync(pg_temp.two_reminders());
  if (v_result->>'added')::integer is distinct from 2 then
    raise exception 'The bulk deletion fixture needs two queued reminders: %', v_result;
  end if;
  v_result := public.api_bulk_tasks(v_company, v_owner, 'delete', array[v_task]);
  if jsonb_array_length(v_result->'applied') is distinct from 1 or exists (
    select 1 from public.scheduled_messages where company_id = v_company and task_id = v_task
      and origin = 'reminder' and status in ('pending', 'held')
  ) then
    raise exception 'Bulk deletion must cancel live reminders: %', v_result;
  end if;
end $$;

-- ===========================================================================
-- AR-13. A reminder somebody cancelled stays cancelled when the task changes.
--
-- Every write to a task plans its reminders again. A reminder a person had
-- cancelled used to be written again by the next one, so a new title was
-- enough to text the customer what somebody had decided not to send.
-- ===========================================================================
do $$
declare
  v_company constant uuid := '5e000000-0000-4000-8000-0000000000c1';
  v_task    constant uuid := '5e000000-0000-4000-8000-00000000ab02';
  v_owner   constant uuid := '5e000000-0000-4000-8000-00000000000a';
  v_id uuid;
  v_res jsonb;
  v_cancel jsonb;
  v_live integer;
begin
  update public.tasks set deleted_at = null, done_at = null, reminders_off = false
   where id = v_task and company_id = v_company;
  delete from public.scheduled_messages where task_id = v_task and origin = 'reminder';

  v_res := pg_temp.sync(pg_temp.two_reminders());
  if (v_res->>'added')::integer is distinct from 2 then
    raise exception 'AR-13 FAILED: the fixture needs two waiting reminders: %', v_res;
  end if;
  select id into v_id from public.scheduled_messages
   where task_id = v_task and origin = 'reminder' and status = 'pending' and reminder_offset_minutes = 1440;
  v_cancel := public.api_cancel_scheduled_message(v_id, v_company, v_owner);
  if v_cancel->>'outcome' is distinct from 'canceled' then
    raise exception 'AR-13 FAILED: the reminder could not be cancelled by hand: %', v_cancel;
  end if;

  -- The same plan again, as after a new title.
  v_res := pg_temp.sync(pg_temp.two_reminders());
  select count(*) into v_live from public.scheduled_messages
   where task_id = v_task and origin = 'reminder' and status in ('pending', 'held');
  if v_live is distinct from 1 or (v_res->>'added')::integer is distinct from 1 then
    raise exception 'AR-13 FAILED: a reminder cancelled by hand came back with the next change (% waiting, %)', v_live, v_res;
  end if;
  if not exists (select 1 from public.scheduled_messages where id = v_id and status = 'canceled' and canceled_by = v_owner) then
    raise exception 'AR-13 FAILED: the cancelled reminder is no longer the cancelled one';
  end if;
  if not exists (select 1 from public.scheduled_messages
                  where task_id = v_task and origin = 'reminder' and status = 'pending' and reminder_offset_minutes = 120) then
    raise exception 'AR-13 FAILED: the reminder nobody cancelled is gone';
  end if;

  -- The visit moves: its reminder is a new one.
  v_res := pg_temp.sync(jsonb_build_array(
    jsonb_build_object('offset_minutes', 1440, 'body', 'Reminder: we are booked for Friday at 9am.',
                       'send_at', (now() + interval '3 days')::text),
    jsonb_build_object('offset_minutes', 120, 'body', 'On our way to you in about two hours.',
                       'send_at', (now() + interval '3 days 22 hours')::text)));
  select count(*) into v_live from public.scheduled_messages
   where task_id = v_task and origin = 'reminder' and status = 'pending';
  if v_live is distinct from 2 then
    raise exception 'AR-13 FAILED: a visit that moved must get both reminders (% waiting, %)', v_live, v_res;
  end if;

  -- Back at the first time, what was cancelled for that time is still cancelled.
  v_res := pg_temp.sync(pg_temp.two_reminders());
  select count(*) into v_live from public.scheduled_messages
   where task_id = v_task and origin = 'reminder' and status = 'pending';
  if v_live is distinct from 1 then
    raise exception 'AR-13 FAILED: back at its first time the cancelled reminder came back (% waiting)', v_live;
  end if;

  -- Another reminder of the task that would go out at that very time is its own.
  v_res := pg_temp.sync(jsonb_build_array(
    jsonb_build_object('offset_minutes', 120, 'body', 'On our way to you in about two hours.',
                       'send_at', (now() + interval '2 days')::text)));
  if (v_res->>'added')::integer is distinct from 1 then
    raise exception 'AR-13 FAILED: cancelling one reminder kept another of the task back: %', v_res;
  end if;

  raise notice 'AR-13 PASSED: a reminder cancelled by hand stays cancelled until the visit moves';
end $$;

-- ===========================================================================
-- AR-14. Only a person's cancelling keeps a reminder back.
--
-- The plan cancels a held reminder itself when its rule goes. Nobody decided
-- against that text, so when the rule is back the reminder is planned again.
-- And a reminder cancelled for one task says nothing about another task's.
-- ===========================================================================
do $$
declare
  v_company constant uuid := '5e000000-0000-4000-8000-0000000000c1';
  v_task    constant uuid := '5e000000-0000-4000-8000-00000000ab02';
  v_other   constant uuid := '5e000000-0000-4000-8000-00000000ab03';
  v_owner   constant uuid := '5e000000-0000-4000-8000-00000000000a';
  v_id uuid;
  v_res jsonb;
  v_live integer;
begin
  delete from public.scheduled_messages where task_id = v_task and origin = 'reminder';
  v_res := pg_temp.sync(pg_temp.two_reminders());
  update public.scheduled_messages
     set status = 'held', held_at = now(), held_reason = 'Customer replied.', held_reason_key = 'customer_replied'
   where task_id = v_task and origin = 'reminder' and reminder_offset_minutes = 1440;

  -- The day-before rule goes, and the plan cancels its held reminder.
  v_res := pg_temp.sync(jsonb_build_array(pg_temp.two_reminders()->1));
  if not exists (select 1 from public.scheduled_messages
                  where task_id = v_task and origin = 'reminder' and reminder_offset_minutes = 1440
                    and status = 'canceled' and canceled_by is null) then
    raise exception 'AR-14 FAILED: the fixture needs a reminder the plan itself cancelled: %', v_res;
  end if;

  -- The rule is back.
  v_res := pg_temp.sync(pg_temp.two_reminders());
  select count(*) into v_live from public.scheduled_messages
   where task_id = v_task and origin = 'reminder' and status = 'pending';
  if v_live is distinct from 2 then
    raise exception 'AR-14 FAILED: a reminder nobody cancelled was kept back (% waiting, %)', v_live, v_res;
  end if;

  -- A second task of the same customer, with the same plan, and its day-before reminder cancelled by hand.
  insert into public.tasks (id, company_id, conversation_id, title, due_at, created_by_user_id)
  values (v_other, v_company, '5e000000-0000-4000-8000-0000000000e1', 'Radiator check', now() + interval '3 days', v_owner);
  update public.tasks set reminders_off = false where id = v_other and company_id = v_company;
  v_res := public.api_sync_task_reminders(v_company, v_other, v_owner, pg_temp.two_reminders(),
                                          'America/New_York', 'area_code', now() + interval '4 days');
  select id into v_id from public.scheduled_messages
   where task_id = v_other and origin = 'reminder' and status = 'pending' and reminder_offset_minutes = 1440;
  if v_id is null or public.api_cancel_scheduled_message(v_id, v_company, v_owner)->>'outcome' is distinct from 'canceled' then
    raise exception 'AR-14 FAILED: the fixture needs the other task''s reminder cancelled by hand: %', v_res;
  end if;
  v_res := pg_temp.sync(pg_temp.two_reminders());
  if (v_res->>'added')::integer is distinct from 2 then
    raise exception 'AR-14 FAILED: a reminder cancelled on another task kept this task''s back: %', v_res;
  end if;

  raise notice 'AR-14 PASSED: only a person''s cancelling of that task''s reminder keeps it back';
end $$;

rollback;
