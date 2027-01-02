-- [#244] On-call routing and escalation — assertion suite for
-- supabase/migrations/20260803140000_on_call.sql.
--
-- What is pinned here is the set of rules whose failure mode is a person
-- ASLEEP. None of these produce an error anybody sees: the wrong phone rings,
-- or no phone rings, and the first anyone knows is a customer who called a
-- competitor. That is why the overlap rule (OC-3) and the acknowledgement race
-- (OC-8) get tests rather than comments — both are silent, and both are the
-- kind of thing that looks obviously correct while being backwards.
--
-- OC-9 is the one worth reading twice: an acknowledged alert must never widen
-- afterwards. Getting that wrong wakes an entire crew about a job somebody is
-- already driving to, which is precisely the alert fatigue this feature exists
-- to stop — the feature would then be causing its own disease.
--
-- psql-runnable: every test is a DO block that RAISEs EXCEPTION on failure.
-- Run with:
--   docker exec -i supabase_db_Loonext psql -U postgres -d postgres \
--     -v ON_ERROR_STOP=1 -f - < supabase/tests/on_call.test.sql
--
-- One transaction, rolled back. Fixtures use a '6a' id prefix so the file runs
-- standalone OR after the other suites in one psql session.

\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email) values
  ('6a000000-0000-4000-8000-00000000000a'::uuid, 'oncall-a@test.local'),
  ('6a000000-0000-4000-8000-00000000000b'::uuid, 'oncall-b@test.local'),
  ('6a000000-0000-4000-8000-00000000000c'::uuid, 'oncall-c@test.local');

insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at)
values
  ('6a000000-0000-4000-8000-0000000000c1'::uuid, 'Night Plumbing',
   '6a000000-0000-4000-8000-00000000000a'::uuid, 'US', '415', now());

-- A second workspace, so OC-5 tests the tenant boundary rather than the FK.
insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at)
values
  ('6a000000-0000-4000-8000-0000000000c2'::uuid, 'Other Plumbing',
   '6a000000-0000-4000-8000-00000000000a'::uuid, 'US', '415', now());

insert into public.company_members (company_id, user_id, role) values
  ('6a000000-0000-4000-8000-0000000000c1'::uuid,
   '6a000000-0000-4000-8000-00000000000a'::uuid, 'owner'),
  ('6a000000-0000-4000-8000-0000000000c1'::uuid,
   '6a000000-0000-4000-8000-00000000000b'::uuid, 'member'),
  ('6a000000-0000-4000-8000-0000000000c1'::uuid,
   '6a000000-0000-4000-8000-00000000000c'::uuid, 'member');

-- TWO numbers, because the whole overlap rule is about a crew that runs an
-- emergency line and an everything-else line.
insert into public.phone_numbers
  (id, company_id, provisioning_key, country, number_e164, status)
values ('6a000000-0000-4000-8000-0000000000f1'::uuid,
        '6a000000-0000-4000-8000-0000000000c1'::uuid,
        'oncall-1', 'US', '+12125557301', 'active'),
       ('6a000000-0000-4000-8000-0000000000f2'::uuid,
        '6a000000-0000-4000-8000-0000000000c1'::uuid,
        'oncall-2', 'US', '+12125557302', 'active');

insert into public.contacts (id, company_id, phone_e164, name)
values ('6a000000-0000-4000-8000-0000000000d1'::uuid,
        '6a000000-0000-4000-8000-0000000000c1'::uuid,
        '+12125559801', 'Burst Pipe');

insert into public.conversations
  (id, company_id, contact_id, phone_number_id, status, last_message_at)
values ('6a000000-0000-4000-8000-0000000000e1'::uuid,
        '6a000000-0000-4000-8000-0000000000c1'::uuid,
        '6a000000-0000-4000-8000-0000000000d1'::uuid,
        '6a000000-0000-4000-8000-0000000000f1'::uuid, 'open', now());

-- ---------------------------------------------------------------------------
-- OC-1: nobody on call is a real answer, not an error.
--
-- The commonest state by far — most crews will never set a shift — and the
-- routing code has to be able to tell it apart from a lookup failure, because
-- it is the case where the alert must go WIDE rather than nowhere.
-- ---------------------------------------------------------------------------
do $$
begin
  if public.api_on_call_now(
       '6a000000-0000-4000-8000-0000000000c1'::uuid,
       '6a000000-0000-4000-8000-0000000000f1'::uuid,
       now()
     ) is not null then
    raise exception 'OC-1: somebody is on call for a workspace with no shifts';
  end if;
end $$;

-- A workspace-wide shift covering "tonight", and a number-specific one that
-- overlaps it. This is the exact configuration the overlap rule exists for.
insert into public.on_call_shifts
  (id, company_id, user_id, phone_number_id, starts_at, ends_at)
values
  -- A: the whole workspace, all week.
  ('6a000000-0000-4000-8000-00000000a001'::uuid,
   '6a000000-0000-4000-8000-0000000000c1'::uuid,
   '6a000000-0000-4000-8000-00000000000a'::uuid,
   null, now() - interval '1 day', now() + interval '6 days'),
  -- B: the emergency line only, tonight.
  ('6a000000-0000-4000-8000-00000000a002'::uuid,
   '6a000000-0000-4000-8000-0000000000c1'::uuid,
   '6a000000-0000-4000-8000-00000000000b'::uuid,
   '6a000000-0000-4000-8000-0000000000f1'::uuid,
   now() - interval '1 hour', now() + interval '8 hours');

-- ---------------------------------------------------------------------------
-- OC-2: the workspace-wide shift answers for a number nobody was assigned.
-- ---------------------------------------------------------------------------
do $$
declare v uuid;
begin
  v := public.api_on_call_now(
    '6a000000-0000-4000-8000-0000000000c1'::uuid,
    '6a000000-0000-4000-8000-0000000000f2'::uuid,
    now()
  );
  if v is distinct from '6a000000-0000-4000-8000-00000000000a'::uuid then
    raise exception 'OC-2: expected the workspace-wide holder, got %', v;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- OC-3: the SPECIFIC shift beats the workspace-wide one.
--
-- The silent one. A crew that puts one person on the emergency line and another
-- on everything else means exactly that, and a query that took the wrong row
-- would page the wrong person at 2am while looking entirely reasonable in a
-- code review — both rows are true, both cover the instant.
-- ---------------------------------------------------------------------------
do $$
declare v uuid;
begin
  v := public.api_on_call_now(
    '6a000000-0000-4000-8000-0000000000c1'::uuid,
    '6a000000-0000-4000-8000-0000000000f1'::uuid,
    now()
  );
  if v is distinct from '6a000000-0000-4000-8000-00000000000b'::uuid then
    raise exception 'OC-3: the number-specific shift did not win, got %', v;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- OC-4: a shift that has ended does not still hold the phone.
--
-- The reason shifts are intervals rather than a flag. A flag nobody remembers
-- to clear leaves one person permanently on call, they stop answering, and the
-- workspace is silently back to waking everybody.
-- ---------------------------------------------------------------------------
do $$
declare v uuid;
begin
  v := public.api_on_call_now(
    '6a000000-0000-4000-8000-0000000000c1'::uuid,
    '6a000000-0000-4000-8000-0000000000f1'::uuid,
    now() + interval '30 days'
  );
  if v is not null then
    raise exception 'OC-4: an expired shift is still on call (%)', v;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- OC-5: one workspace's rota never answers for another's.
--
-- Against a REAL second workspace, so this tests the tenant filter rather than
-- the foreign key — a made-up company_id is refused before any logic runs and
-- proves nothing.
-- ---------------------------------------------------------------------------
do $$
declare v uuid;
begin
  v := public.api_on_call_now(
    '6a000000-0000-4000-8000-0000000000c2'::uuid,
    '6a000000-0000-4000-8000-0000000000f1'::uuid,
    now()
  );
  if v is not null then
    raise exception 'OC-5: another workspace''s shift answered (%)', v;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- OC-6: the window is half-open — a shift's end instant is not still it.
--
-- Back-to-back shifts are the normal way a rotation is expressed. If both
-- endpoints were inclusive, the handover minute would page two people, and the
-- outgoing one would be woken for a night they had finished.
-- ---------------------------------------------------------------------------
do $$
declare v uuid;
begin
  insert into public.on_call_shifts
    (id, company_id, user_id, phone_number_id, starts_at, ends_at)
  values
    ('6a000000-0000-4000-8000-00000000a003'::uuid,
     '6a000000-0000-4000-8000-0000000000c1'::uuid,
     '6a000000-0000-4000-8000-00000000000c'::uuid,
     '6a000000-0000-4000-8000-0000000000f2'::uuid,
     '2026-09-01T00:00:00Z', '2026-09-02T00:00:00Z');

  v := public.api_on_call_now(
    '6a000000-0000-4000-8000-0000000000c1'::uuid,
    '6a000000-0000-4000-8000-0000000000f2'::uuid,
    '2026-09-02T00:00:00Z'
  );
  if v = '6a000000-0000-4000-8000-00000000000c'::uuid then
    raise exception 'OC-6: a finished shift still held the phone at its end instant';
  end if;

  v := public.api_on_call_now(
    '6a000000-0000-4000-8000-0000000000c1'::uuid,
    '6a000000-0000-4000-8000-0000000000f2'::uuid,
    '2026-09-01T00:00:00Z'
  );
  if v is distinct from '6a000000-0000-4000-8000-00000000000c'::uuid then
    raise exception 'OC-6: a shift did not hold the phone at its start instant (%)', v;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- OC-7: an alert with a deadline is claimed exactly once.
-- ---------------------------------------------------------------------------
insert into public.alert_escalations
  (id, company_id, conversation_id, kind, on_call_user_id, escalate_at)
values
  ('6a000000-0000-4000-8000-00000000b001'::uuid,
   '6a000000-0000-4000-8000-0000000000c1'::uuid,
   '6a000000-0000-4000-8000-0000000000e1'::uuid,
   'missed_call',
   '6a000000-0000-4000-8000-00000000000b'::uuid,
   now() - interval '1 minute');

do $$
declare first_batch int; second_batch int;
begin
  select count(*) into first_batch
    from public.api_claim_due_alerts(now(), 50);
  if first_batch is distinct from 1 then
    raise exception 'OC-7: expected one due alert, claimed %', first_batch;
  end if;

  -- The second sweep, one second later, must find nothing: the claim cleared
  -- the deadline. Without that, a slow widen and the next tick both page the
  -- crew about one unanswered call.
  select count(*) into second_batch
    from public.api_claim_due_alerts(now(), 50);
  if second_batch is distinct from 0 then
    raise exception 'OC-7: a claimed alert was claimed again (%)', second_batch;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- OC-8: two people tapping at once — one claims it, the other is told whose.
--
-- The fix for diffusion of responsibility only works if the second tapper
-- learns a NAME. Telling them "acknowledged" as well leaves two people each
-- believing they own it, which is the original failure with extra steps.
-- ---------------------------------------------------------------------------
insert into public.alert_escalations
  (id, company_id, conversation_id, kind, on_call_user_id, escalate_at)
values
  ('6a000000-0000-4000-8000-00000000b002'::uuid,
   '6a000000-0000-4000-8000-0000000000c1'::uuid,
   '6a000000-0000-4000-8000-0000000000e1'::uuid,
   'missed_call',
   '6a000000-0000-4000-8000-00000000000b'::uuid,
   now() + interval '10 minutes');

do $$
declare first_result jsonb; second_result jsonb;
begin
  first_result := public.api_acknowledge_alert(
    '6a000000-0000-4000-8000-0000000000c1'::uuid,
    '6a000000-0000-4000-8000-00000000b002'::uuid,
    '6a000000-0000-4000-8000-00000000000b'::uuid
  );
  if first_result->>'outcome' is distinct from 'acknowledged' then
    raise exception 'OC-8: the first acknowledgement failed (%)', first_result;
  end if;

  second_result := public.api_acknowledge_alert(
    '6a000000-0000-4000-8000-0000000000c1'::uuid,
    '6a000000-0000-4000-8000-00000000b002'::uuid,
    '6a000000-0000-4000-8000-00000000000c'::uuid
  );
  if second_result->>'outcome' is distinct from 'already_acknowledged' then
    raise exception 'OC-8: a second tap also claimed it (%)', second_result;
  end if;
  if (second_result->>'acknowledged_by')::uuid
     is distinct from '6a000000-0000-4000-8000-00000000000b'::uuid then
    raise exception 'OC-8: the second tapper was not told who holds it (%)',
      second_result;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- OC-9: an acknowledged alert never widens — by BOTH of the two mechanisms.
--
-- THE ONE THAT MATTERS MOST. If an acknowledged alert still widens, the sweep
-- wakes a whole crew about a job somebody is already driving to: the feature
-- causing the exact alert fatigue it was built to prevent.
--
-- Two independent protections stop it — acknowledging clears `escalate_at`,
-- AND the sweep skips anything acknowledged — and that redundancy is
-- deliberate. It also means the end-to-end assertion alone proves nothing about
-- either one: remove the clearing and the sweep still returns nothing, so a
-- test that only counted the sweep would stay green while half the protection
-- was gone. Found by breaking it. So both are asserted separately.
-- ---------------------------------------------------------------------------
do $$
declare due int; deadline timestamptz;
begin
  -- (a) the clearing itself.
  select escalate_at into deadline
    from public.alert_escalations
   where id = '6a000000-0000-4000-8000-00000000b002'::uuid;
  if deadline is not null then
    raise exception
      'OC-9a: acknowledging left the widen deadline set (%)', deadline;
  end if;

  -- (b) and the sweep's own refusal, which must hold independently.
  select count(*) into due
    from public.api_claim_due_alerts(now() + interval '1 hour', 50);
  if due is distinct from 0 then
    raise exception 'OC-9b: an acknowledged alert was still due to widen (%)', due;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- OC-10: acknowledging something from another workspace is not found.
-- ---------------------------------------------------------------------------
do $$
declare result jsonb;
begin
  result := public.api_acknowledge_alert(
    '6a000000-0000-4000-8000-0000000000c2'::uuid,
    '6a000000-0000-4000-8000-00000000b001'::uuid,
    '6a000000-0000-4000-8000-00000000000a'::uuid
  );
  if result->>'outcome' is distinct from 'not_found' then
    raise exception 'OC-10: acknowledged across a tenant boundary (%)', result;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- OC-11: the sweep's own refusal, proven against a row the RPC would never
-- write.
--
-- This is the SECOND of OC-9's two protections, and it is unprovable through
-- the front door: acknowledging clears the deadline, so a properly acknowledged
-- row never reaches the filter at all. Removing the filter entirely changes
-- nothing anybody can observe — which is how a redundant guard rots without a
-- single test going red.
--
-- So the fixture builds the inconsistent state directly: acknowledged AND still
-- carrying a deadline. That is precisely what this filter defends against — a
-- future path that marks an alert handled without going through
-- api_acknowledge_alert, or a partial write. If the filter is doing nothing,
-- this widens an alert somebody already claimed.
-- ---------------------------------------------------------------------------
insert into public.alert_escalations
  (id, company_id, conversation_id, kind, on_call_user_id,
   escalate_at, acknowledged_at, acknowledged_by)
values
  ('6a000000-0000-4000-8000-00000000b003'::uuid,
   '6a000000-0000-4000-8000-0000000000c1'::uuid,
   '6a000000-0000-4000-8000-0000000000e1'::uuid,
   'missed_call',
   '6a000000-0000-4000-8000-00000000000b'::uuid,
   now() - interval '5 minutes',
   now() - interval '4 minutes',
   '6a000000-0000-4000-8000-00000000000b'::uuid);

do $$
declare due int;
begin
  select count(*) into due
    from public.api_claim_due_alerts(now(), 50);
  if due is distinct from 0 then
    raise exception
      'OC-11: the sweep widened an alert that was already acknowledged (%)', due;
  end if;
end $$;

do $$
declare
  v_company uuid := '6a000000-0000-4000-8000-0000000000c1';
  v_thread uuid := '6a000000-0000-4000-8000-0000000000e1';
  v_line uuid := '6a000000-0000-4000-8000-0000000000f1';
  v_other_line uuid := '6a000000-0000-4000-8000-0000000000f2';
  v_customer text := '+12125559801';
  v_member uuid := '6a000000-0000-4000-8000-00000000000b';
  v_opened timestamptz := now() - interval '8 minutes';
  v_reply timestamptz := now() - interval '7 minutes';
  v_alert uuid;
  v_call uuid;
begin
  update public.conversations set contact_phone_e164 = v_customer where id = v_thread;
  insert into public.alert_escalations (company_id, conversation_id, kind, created_at, escalate_at)
  values (v_company, v_thread, 'missed_call', v_opened, now() + interval '2 minutes')
  returning id into v_alert;

  insert into public.messages
    (company_id, conversation_id, direction, body, status, sent_by_user_id, automated, created_at)
  values
    (v_company, v_thread, 'outbound', 'Missed-call text back', 'sent', v_member, true, v_reply),
    (v_company, v_thread, 'outbound', 'Earlier human reply', 'sent', v_member, false, v_opened - interval '1 second'),
    (v_company, v_thread, 'note', 'Internal note', null, v_member, false, v_reply);
  if not exists (select 1 from public.alert_escalations
                 where id = v_alert and acknowledged_at is null and escalate_at is not null) then
    raise exception 'Automation, internal notes and earlier replies must leave an alert open';
  end if;

  insert into public.messages
    (company_id, conversation_id, direction, body, status, sent_by_user_id, created_at)
  values (v_company, v_thread, 'outbound', 'On my way', 'queued', v_member, v_reply);
  if not exists (select 1 from public.alert_escalations
                 where id = v_alert and acknowledged_at = v_reply
                   and acknowledged_by = v_member and escalate_at is null) then
    raise exception 'A human reply must acknowledge and clear the alert';
  end if;

  insert into public.alert_escalations (company_id, conversation_id, kind, created_at, escalate_at)
  values (v_company, v_thread, 'missed_call', v_opened, now())
  returning id into v_alert;
  if exists (select 1 from public.api_claim_due_alerts(now(), 50) where id = v_alert) then
    raise exception 'The sweep must skip a reply already persisted for an open alert';
  end if;
  if not exists (select 1 from public.alert_escalations
                 where id = v_alert and acknowledged_at = v_reply
                   and acknowledged_by = v_member and escalate_at is null) then
    raise exception 'The sweep must attribute the persisted reply and clear the deadline';
  end if;

  insert into public.alert_escalations (company_id, conversation_id, kind, created_at, escalate_at)
  values (v_company, v_thread, 'emergency', now() - interval '2 minutes', now() + interval '2 minutes')
  returning id into v_alert;
  insert into public.calls
    (company_id, phone_number_id, caller_e164, call_session_id, started_at, direction, state, answered_by_user_id)
  values (v_company, v_other_line, v_customer, 'oncall-other-line', now(), 'outbound', 'dialing', v_member);
  if not exists (select 1 from public.alert_escalations where id = v_alert and acknowledged_at is null) then
    raise exception 'A callback on a different business number must leave the alert open';
  end if;
  insert into public.calls
    (company_id, phone_number_id, caller_e164, call_session_id, started_at, direction, state, answered_by_user_id)
  values (v_company, v_line, v_customer, 'oncall-callback', now() - interval '1 minute', 'outbound', 'dialing', v_member);
  if not exists (select 1 from public.alert_escalations
                 where id = v_alert and acknowledged_by = v_member and escalate_at is null) then
    raise exception 'Placing a callback must acknowledge the open alert';
  end if;

  insert into public.alert_escalations (company_id, conversation_id, kind, created_at, escalate_at)
  values (v_company, v_thread, 'missed_call', now() - interval '30 seconds', now() + interval '2 minutes')
  returning id into v_alert;
  insert into public.calls (company_id, conversation_id, call_session_id, direction, state)
  values (v_company, v_thread, 'oncall-inbound', 'inbound', 'ringing')
  returning id into v_call;
  if not exists (select 1 from public.alert_escalations where id = v_alert and acknowledged_at is null) then
    raise exception 'An unanswered inbound ring must leave the alert open';
  end if;
  update public.calls set state = 'answered', answered_at = now(), answered_by_user_id = v_member
   where id = v_call;
  if not exists (select 1 from public.alert_escalations
                 where id = v_alert and acknowledged_by = v_member and escalate_at is null) then
    raise exception 'Answering an inbound call must acknowledge the open alert';
  end if;
end $$;

do $$
declare
  v_company uuid := '6a000000-0000-4000-8000-0000000000c1';
  v_thread uuid := '6a000000-0000-4000-8000-0000000000e1';
  v_member uuid := '6a000000-0000-4000-8000-00000000000b';
  v_claimed_at timestamptz := now() + interval '1 minute';
  v_alert uuid;
begin
  insert into public.alert_escalations (company_id, conversation_id, kind, created_at, escalate_at)
  values (v_company, v_thread, 'missed_call', v_claimed_at, v_claimed_at)
  returning id into v_alert;

  for attempt in 1..3 loop
    perform * from public.api_claim_due_alerts(v_claimed_at, 50) where id = v_alert;
    if not public.api_rearm_alert(v_company, v_alert, v_claimed_at) then
      raise exception 'Unsent alert could not rearm on attempt %', attempt;
    end if;
    if public.api_rearm_alert(v_company, v_alert, v_claimed_at) then
      raise exception 'The same claim was rearmed twice';
    end if;
    v_claimed_at := v_claimed_at + interval '1 minute';
  end loop;
  perform * from public.api_claim_due_alerts(v_claimed_at, 50) where id = v_alert;
  if public.api_rearm_alert(v_company, v_alert, v_claimed_at) then
    raise exception 'A fourth retry exceeded the rearm limit';
  end if;

  insert into public.alert_escalations (company_id, conversation_id, kind, created_at, escalate_at)
  values (v_company, v_thread, 'missed_call', v_claimed_at, v_claimed_at)
  returning id into v_alert;
  perform * from public.api_claim_due_alerts(v_claimed_at, 50) where id = v_alert;
  perform public.api_acknowledge_alert(v_company, v_alert, v_member);
  if public.api_rearm_alert(v_company, v_alert, v_claimed_at) then
    raise exception 'An acknowledged alert was rearmed';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- OC-10: two people put down for the same evening. The one put down last is rung, and the
-- list names that person alone.
-- OC-11: somebody covered for one evening is listed from when they are rung again.
-- ---------------------------------------------------------------------------
do $$
declare
  v_company uuid := '6a000000-0000-4000-8000-0000000000c2';
  v_number uuid := '6a000000-0000-4000-8000-0000000000f3';
  v_sam uuid := '6a000000-0000-4000-8000-00000000000a';
  v_dana uuid := '6a000000-0000-4000-8000-00000000000b';
  v_lee uuid := '6a000000-0000-4000-8000-00000000000c';
  v_six timestamptz := '2026-10-07T22:00:00Z';
  v_eight timestamptz := '2026-10-08T12:00:00Z';
  v_rota text;
  v_role text;
begin
  insert into public.phone_numbers (id, company_id, provisioning_key, country, number_e164, status)
  values (v_number, v_company, 'oncall-3', 'US', '+12125557303', 'active');

  insert into public.company_members (company_id, user_id, role)
  select v_company, who, 'member' from unnest(array[v_sam, v_dana, v_lee]) who
  on conflict do nothing;

  -- The older shift has the higher id, so the id alone would pick the wrong one.
  insert into public.on_call_shifts (id, company_id, user_id, starts_at, ends_at, created_at) values
    ('6a000000-0000-4000-8000-00000000d00f'::uuid, v_company, v_sam, v_six, v_eight, v_six - interval '3 hours'),
    ('6a000000-0000-4000-8000-00000000d001'::uuid, v_company, v_dana, v_six, v_eight, v_six - interval '2 hours');

  if public.api_on_call_now(v_company, v_number, v_six + interval '1 hour') is distinct from v_dana then
    raise exception 'OC-10: the person put on call last is not the one who is rung';
  end if;
  select string_agg(r.user_id::text, ',') into v_rota
    from public.api_on_call_rota(v_company, v_six - interval '1 hour') r;
  if v_rota is distinct from v_dana::text then
    raise exception 'OC-10: the list names somebody who is never rung: %', v_rota;
  end if;

  -- Written down at the same moment too: still one answer, and the list gives the same.
  update public.on_call_shifts set created_at = v_six - interval '2 hours' where company_id = v_company;
  select string_agg(r.user_id::text, ',') into v_rota
    from public.api_on_call_rota(v_company, v_six) r;
  if v_rota is distinct from public.api_on_call_now(v_company, v_number, v_six)::text then
    raise exception 'OC-10: the list and the phone name two different people: %', v_rota;
  end if;

  -- Somebody who left the team covers nobody.
  update public.on_call_shifts set created_at = v_six - interval '1 hour'
   where company_id = v_company and user_id = v_dana;
  update public.company_members set deactivated_at = now() where company_id = v_company and user_id = v_dana;
  select string_agg(r.user_id::text, ',') into v_rota from public.api_on_call_rota(v_company, v_six) r;
  if v_rota is distinct from v_sam::text
     or public.api_on_call_now(v_company, v_number, v_six) is distinct from v_sam then
    raise exception 'OC-10: somebody who left the team still holds the phone: %', v_rota;
  end if;
  update public.company_members set deactivated_at = null where company_id = v_company and user_id = v_dana;

  -- OC-12: nor does somebody who may not answer customers.
  foreach v_role in array array['read_only', 'bookkeeper'] loop
    update public.company_members set role = v_role::public.member_role
     where company_id = v_company and user_id = v_dana;
    select string_agg(r.user_id::text, ',') into v_rota from public.api_on_call_rota(v_company, v_six) r;
    if v_rota is distinct from v_sam::text
       or public.api_on_call_now(v_company, v_number, v_six) is distinct from v_sam then
      raise exception 'OC-12: a % still holds the phone: %', v_role, v_rota;
    end if;
  end loop;
  update public.company_members set role = 'member' where company_id = v_company and user_id = v_dana;

  delete from public.on_call_shifts where company_id = v_company and user_id = v_dana;
  if public.api_on_call_now(v_company, v_number, v_six) is distinct from v_sam then
    raise exception 'OC-10: ending the newer shift did not bring the older one back';
  end if;

  -- Lee has the week, Sam tonight.
  insert into public.on_call_shifts (company_id, user_id, starts_at, ends_at)
  values (v_company, v_lee, v_six - interval '2 days', v_six + interval '5 days');
  select string_agg(r.user_id::text || ' ' || extract(epoch from r.starts_at - v_six)::int / 3600, ',' order by r.starts_at)
    into v_rota from public.api_on_call_rota(v_company, v_six + interval '1 hour') r;
  if v_rota is distinct from v_sam::text || ' 0,' || v_lee::text || ' 14' then
    raise exception 'OC-11: covered tonight, back in the morning was expected: %', v_rota;
  end if;
  -- Before the evening Lee is on call, and has been for two days.
  select string_agg(r.user_id::text || ' ' || extract(epoch from r.starts_at - v_six)::int / 3600, ',' order by r.starts_at)
    into v_rota from public.api_on_call_rota(v_company, v_six - interval '1 hour') r;
  if v_rota is distinct from v_lee::text || ' -48,' || v_sam::text || ' 0' then
    raise exception 'OC-11: the week and tonight were expected: %', v_rota;
  end if;

  -- A shift for one number says nothing about the others, so both are listed.
  insert into public.on_call_shifts (company_id, user_id, phone_number_id, starts_at, ends_at)
  values (v_company, v_dana, v_number, v_six, v_eight);
  if (select count(*) from public.api_on_call_rota(v_company, v_six + interval '1 hour')) is distinct from 3 then
    raise exception 'OC-11: a shift for one number took another shift off the list';
  end if;
  if exists (select 1 from public.api_on_call_rota('6a000000-0000-4000-8000-0000000000c1'::uuid, v_six) r
              join public.on_call_shifts s on s.id = r.id where s.company_id = v_company) then
    raise exception 'OC-11: another workspace''s shift is on the list';
  end if;
end $$;

-- OC-13 (D373): whoever the phone passes to is handed out once, whatever passed it on.
do $$
declare
  v_company constant uuid := '6a000000-0000-4000-8000-0000000000c2';
  v_dana uuid;
  v_sam uuid;
  v_six constant timestamptz := '2031-03-04T18:00:00Z';
  v_week uuid;
  v_night uuid;
  v_told text;
begin
  select min(m.user_id::text)::uuid, max(m.user_id::text)::uuid into v_dana, v_sam
    from public.company_members m
   where m.company_id = v_company and m.deactivated_at is null and m.role in ('owner', 'admin', 'member');
  if v_dana is not distinct from v_sam then raise exception 'OC-13: two people were expected'; end if;
  delete from public.on_call_shifts where company_id = v_company;
  insert into public.on_call_shifts (company_id, user_id, starts_at, ends_at)
  values (v_company, v_sam, v_six - interval '2 days', v_six + interval '5 days') returning id into v_week;
  insert into public.on_call_shifts (company_id, user_id, starts_at, ends_at)
  values (v_company, v_dana, v_six, v_six + interval '14 hours') returning id into v_night;

  select string_agg(t.user_id::text, ',') into v_told from public.claim_on_call_starts(v_six - interval '1 hour', v_company) t;
  if v_told is distinct from v_sam::text then raise exception 'OC-13: Sam has the week: %', v_told; end if;
  select string_agg(t.user_id::text, ',') into v_told from public.claim_on_call_starts(v_six - interval '1 minute', v_company) t;
  if v_told is not null then raise exception 'OC-13: told twice: %', v_told; end if;
  select string_agg(t.user_id::text, ',') into v_told from public.claim_on_call_starts(v_six, v_company) t;
  if v_told is distinct from v_dana::text then raise exception 'OC-13: Dana has tonight: %', v_told; end if;
  select string_agg(t.user_id::text, ',') into v_told from public.claim_on_call_starts(v_six + interval '14 hours', v_company) t;
  if v_told is distinct from v_sam::text then raise exception 'OC-13: it is Sam''s again in the morning: %', v_told; end if;

  -- Taken off in the evening: it is Sam's again at once.
  update public.on_call_shifts set is_rung = (id = v_night) where company_id = v_company;
  delete from public.on_call_shifts where id = v_night;
  select string_agg(t.user_id::text, ',') into v_told from public.claim_on_call_starts(v_six + interval '1 hour', v_company) t;
  if v_told is distinct from v_sam::text then raise exception 'OC-13: nobody was told it is theirs again: %', v_told; end if;

  -- A night of their own within their own week changes nothing for them.
  insert into public.on_call_shifts (company_id, user_id, starts_at, ends_at)
  values (v_company, v_sam, v_six + interval '1 day', v_six + interval '38 hours');
  if exists (select 1 from public.claim_on_call_starts(v_six + interval '1 day', v_company))
     or exists (select 1 from public.claim_on_call_starts(v_six + interval '38 hours', v_company)) then
    raise exception 'OC-13: somebody who was on call all along was told';
  end if;
  if exists (select 1 from public.claim_on_call_starts(v_six + interval '9 days', v_company)) then
    raise exception 'OC-13: a shift that is over was handed out';
  end if;
end $$;

rollback;
