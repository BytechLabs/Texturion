-- Loonext /for-you (D23) + notifications read-model (D24) assertion suite
-- (migration 20260702070000_appv2_for_you_notifications.sql). psql-runnable:
-- every test is a DO block that RAISEs EXCEPTION on failure. Run with:
--   docker exec -i supabase_db_Loonext psql -U postgres -d postgres \
--     -v ON_ERROR_STOP=1 -f - < supabase/tests/for_you_notifications.test.sql
-- The whole suite runs in one transaction and ROLLS BACK: it never pollutes
-- the local database. now() is transaction-fixed, which these tests rely on
-- for deterministic "overdue" (due_at < now()) and unread-watermark checks.
--
-- ID scheme (all valid hex): companies c…01; users a…01 (lead/owner),
-- a…02 (member); number d…01; contacts e…01/e…02; conversations f…0a (W,
-- waiting+assigned+overdue-task), f…0b (U, open+assigned+unread), f…0c (T,
-- unassigned new → triage), f…0d (X, closed → never shown); source messages
-- 1…0a/0b/0c; tasks 2…0a (member, overdue) / 2…0c (unassigned); events 3…01/02/03.

\set ON_ERROR_STOP on

begin;

-- ===========================================================================
-- Fixtures (rolled back at the end).
-- ===========================================================================
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000000001', 'lead@fy.test',   '{"display_name":"Lead"}'::jsonb),
  ('a0000000-0000-4000-8000-000000000002', 'member@fy.test', '{"display_name":"Member"}'::jsonb);

insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at,
   subscription_status, plan, current_period_start, current_period_end)
values
  ('c0000000-0000-4000-8000-000000000001', 'FY Co',
   'a0000000-0000-4000-8000-000000000001', 'US', '613', now(),
   'active', 'starter', now() - interval '1 day', now() + interval '29 days');

insert into public.company_members (company_id, user_id, role) values
  ('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'owner'),
  ('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'member');

insert into public.phone_numbers (id, company_id, status, provisioning_key, country, number_e164)
values ('d0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001',
        'active', 'cs_fy_1', 'US', '+16135550001');

-- One contact per OPEN conversation: the partial unique index
-- conversations_open_uq forbids two open threads for the same (number, contact).
insert into public.contacts (id, company_id, phone_e164, name) values
  ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', '+16135551001', 'Jane'),
  ('e0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', '+16135551002', 'Bob'),
  ('e0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', '+16135551003', 'Cara');

-- W: assigned to MEMBER, 'waiting', unread, + the member's own OVERDUE task.
-- U: assigned to MEMBER, 'open', unread.
-- T: UNASSIGNED, 'new', unread (triage; owner/admin only).
-- X: CLOSED, assigned to member (must never appear anywhere).
insert into public.conversations
  (id, company_id, contact_id, phone_number_id, status, assigned_user_id,
   last_message_at, closed_at, is_spam)
values
  ('f0000000-0000-4000-8000-00000000000a', 'c0000000-0000-4000-8000-000000000001',
   'e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001',
   'waiting', 'a0000000-0000-4000-8000-000000000002', now() - interval '2 hours', null, false),
  ('f0000000-0000-4000-8000-00000000000b', 'c0000000-0000-4000-8000-000000000001',
   'e0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001',
   'open', 'a0000000-0000-4000-8000-000000000002', now() - interval '1 hour', null, false),
  ('f0000000-0000-4000-8000-00000000000c', 'c0000000-0000-4000-8000-000000000001',
   'e0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000001',
   'new', null, now() - interval '30 minutes', null, false),
  ('f0000000-0000-4000-8000-00000000000d', 'c0000000-0000-4000-8000-000000000001',
   'e0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001',
   'closed', 'a0000000-0000-4000-8000-000000000002', now() - interval '3 hours',
   now() - interval '3 hours', false);

insert into public.messages
  (id, company_id, conversation_id, direction, body, status, created_at)
values
  ('10000000-0000-4000-8000-00000000000a', 'c0000000-0000-4000-8000-000000000001',
   'f0000000-0000-4000-8000-00000000000a', 'inbound', 'Need a quote', 'received',
   now() - interval '2 hours'),
  ('10000000-0000-4000-8000-00000000000b', 'c0000000-0000-4000-8000-000000000001',
   'f0000000-0000-4000-8000-00000000000b', 'inbound', 'Are you free?', 'received',
   now() - interval '1 hour'),
  ('10000000-0000-4000-8000-00000000000c', 'c0000000-0000-4000-8000-000000000001',
   'f0000000-0000-4000-8000-00000000000c', 'inbound', 'New lead here', 'received',
   now() - interval '30 minutes');

-- Task OVERDUE, assigned to MEMBER, on W (promotes msg a).
-- Task UNASSIGNED, not overdue, on T (promotes msg c) → triage tasks.
insert into public.tasks
  (id, company_id, message_id, conversation_id, title, assigned_user_id,
   due_at, created_by_user_id)
values
  ('20000000-0000-4000-8000-00000000000a', 'c0000000-0000-4000-8000-000000000001',
   '10000000-0000-4000-8000-00000000000a', 'f0000000-0000-4000-8000-00000000000a',
   'Send the quote', 'a0000000-0000-4000-8000-000000000002',
   now() - interval '1 day', 'a0000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-00000000000c', 'c0000000-0000-4000-8000-000000000001',
   '10000000-0000-4000-8000-00000000000c', 'f0000000-0000-4000-8000-00000000000c',
   'Call the new lead', null, null, 'a0000000-0000-4000-8000-000000000001');

savepoint phone_line_filter;

do $test$
declare
  company constant uuid := 'c0000000-0000-4000-8000-000000000001';
  member constant uuid := 'a0000000-0000-4000-8000-000000000002';
  first_line constant uuid := 'd0000000-0000-4000-8000-000000000001';
  second_line constant uuid := 'd0000000-0000-4000-8000-000000000108';
  second_conversation constant uuid := 'f0000000-0000-4000-8000-00000000000a';
  result jsonb;
begin
  insert into public.phone_numbers (id, company_id, status, provisioning_key, country, number_e164)
  values (second_line, company, 'active', 'cs_fy_1084', 'US', '+16135550108');
  update public.conversations set phone_number_id = second_line where id = second_conversation;
  update public.tasks set source_line_id = second_line where conversation_id = second_conversation;
  insert into public.tasks (company_id, title, assigned_user_id, created_by_user_id)
  values (company, 'Standalone work', member, member);

  result := public.api_for_you(company, member, now(), 1);
  if (result->'totals'->>'waiting_on_you')::int is distinct from 2
     or (result->'totals'->>'my_tasks')::int is distinct from 2 then
    raise exception 'Workspace queue should include both phone lines and standalone work';
  end if;

  result := public.api_for_you_by_line(company, member, now(), 1, null, first_line);
  if result->'waiting_on_you'->0->>'conversation_id' is distinct from 'f0000000-0000-4000-8000-00000000000b'
     or (result->'totals'->>'waiting_on_you')::int is distinct from 1
     or result->'my_tasks' is distinct from '[]'::jsonb then
    raise exception 'First-line queue should filter before limiting and computing totals: %', result;
  end if;

  result := public.api_for_you_by_line(company, member, now(), 1, null, second_line);
  if result->'waiting_on_you'->0->>'conversation_id' is distinct from second_conversation::text
     or (result->'totals'->>'my_tasks')::int is distinct from 1
     or result->'triage'->'conversations' is distinct from '[]'::jsonb then
    raise exception 'Second-line queue should include only its work: %', result;
  end if;

  result := public.api_for_you_by_line(company, member, now(), 1, array[second_line], second_line);
  if (result->'totals'->>'distinct_work')::int is distinct from 0 then
    raise exception 'Filtering on a hidden line should return an empty queue: %', result;
  end if;
end $test$;

rollback to phone_line_filter;
release savepoint phone_line_filter;

-- ===========================================================================
-- FY1. api_for_you (member): waiting_on_you = both assigned unread threads,
--      newest first, each listed once. W's late task is the member's own, so it
--      is in my_tasks and does not mark W as well. Closed X is absent everywhere.
-- ===========================================================================
do $$
declare r jsonb;
begin
  r := public.api_for_you('c0000000-0000-4000-8000-000000000001',
                          'a0000000-0000-4000-8000-000000000002', now(), 20);

  if (select jsonb_agg(w->'conversation_id') from jsonb_array_elements(r->'waiting_on_you') w)
       is distinct from '["f0000000-0000-4000-8000-00000000000b", "f0000000-0000-4000-8000-00000000000a"]'::jsonb
     or (r->'waiting_on_you'->1->>'has_overdue_task')::boolean
     or not (r->'waiting_on_you'->1->>'unread')::boolean
     or (r->'waiting_on_you'->1->>'urgency')::int is distinct from 1 then
    raise exception 'FY1 FAILED: waiting_on_you wrong: %', r->'waiting_on_you';
  end if;

  if jsonb_array_length(r->'my_tasks') is distinct from 1
     or (r->'my_tasks'->0->>'task_id') is distinct from '20000000-0000-4000-8000-00000000000a'
     or not (r->'my_tasks'->0->>'overdue')::boolean then
    raise exception 'FY1 FAILED: my_tasks wrong: %', r->'my_tasks';
  end if;

  -- Unread threads are in waiting_on_you, so nothing is listed a second time.
  if r->'unread' is distinct from '[]'::jsonb then
    raise exception 'FY1 FAILED: unread repeats the queue: %', r->'unread';
  end if;

  -- #416/D53: a member DOES get triage now. This assertion used to say the
  -- opposite, and it was encoding the split the product had with itself — the
  -- notification paged every member about an unassigned lead while this strip
  -- hid it from them. Self-serve is the decision; the queue follows the page.
  if r->'triage' = 'null'::jsonb or r->'triage' is null then
    raise exception 'FY1 FAILED: a member should now receive the triage section: %', r->'triage';
  end if;

  raise notice 'FY1 PASSED: member sections derived + urgency-sorted, triage included';
end $$;

-- ===========================================================================
-- FY2. api_for_you (lead): triage strip present — unassigned open conv T +
--      unassigned open task. The lead is NOT assigned W/U, so their own
--      waiting_on_you/my_tasks are empty (assignment is per-user).
-- ===========================================================================
do $$
declare r jsonb;
begin
  r := public.api_for_you('c0000000-0000-4000-8000-000000000001',
                          'a0000000-0000-4000-8000-000000000001', now(), 20);

  if r->'triage' = 'null'::jsonb then
    raise exception 'FY2 FAILED: lead did not receive a triage section';
  end if;
  if jsonb_array_length(r->'triage'->'conversations') is distinct from 1
     or (r->'triage'->'conversations'->0->>'conversation_id')
          is distinct from 'f0000000-0000-4000-8000-00000000000c' then
    raise exception 'FY2 FAILED: triage conversations wrong: %', r->'triage'->'conversations';
  end if;
  if jsonb_array_length(r->'triage'->'tasks') is distinct from 1
     or (r->'triage'->'tasks'->0->>'task_id') is distinct from '20000000-0000-4000-8000-00000000000c' then
    raise exception 'FY2 FAILED: triage tasks wrong: %', r->'triage'->'tasks';
  end if;
  if jsonb_array_length(r->'waiting_on_you') is distinct from 0
     or jsonb_array_length(r->'my_tasks') is distinct from 0 then
    raise exception 'FY2 FAILED: lead sees another user''s assigned work: %', r;
  end if;

  raise notice 'FY2 PASSED: lead triage strip present, per-user assignment respected';
end $$;

-- ===========================================================================
-- FY2b. [#306] `totals` reports what each section ACTUALLY holds, and
--       `distinct_work` counts a conversation once however many lenses it
--       shows up in.
--
--       The member fixture: W and U are both assigned+open and both unread, so
--       waiting_on_you=2. The `unread` total stays 0: installed phone apps draw
--       a section from it, and it would list the same two threads again.
--
--       Every assertion guards on the key existing first and compares with
--       `is distinct from`. Without that, a missing `totals` makes
--       `(r->'totals'->>'x')::int` NULL, `NULL <> 3` evaluates to NULL, and
--       the `if` never fires — a test that passes against the very function it
--       is supposed to reject.
-- ===========================================================================
do $$
declare r jsonb;
begin
  r := public.api_for_you('c0000000-0000-4000-8000-000000000001',
                          'a0000000-0000-4000-8000-000000000002', now(), 20);

  if not (r ? 'totals') then
    raise exception 'FY2b FAILED: no totals key at all: %', r;
  end if;

  if (r->'totals'->>'waiting_on_you')::int is distinct from 2 then
    raise exception 'FY2b FAILED: waiting_on_you total %, expected 2',
      r->'totals'->>'waiting_on_you';
  end if;
  if (r->'totals'->>'unread')::int is distinct from 0 then
    raise exception 'FY2b FAILED: unread total %, expected 0',
      r->'totals'->>'unread';
  end if;
  if (r->'totals'->>'my_tasks')::int is distinct from 1 then
    raise exception 'FY2b FAILED: my_tasks total %, expected 1',
      r->'totals'->>'my_tasks';
  end if;

  -- #416/D53 raised this from 3 to 5, and the two extra ones are real rather
  -- than a re-baseline: a member now sees the UNCLAIMED conversation T and the
  -- UNCLAIMED task in triage, and unclaimed work genuinely needs somebody.
  -- Before, they were paged about it and could not see it — the split D53
  -- closed: W, U, T, their own task, the unclaimed task = 5.
  if (r->'totals'->>'distinct_work')::int is distinct from 5 then
    raise exception 'FY2b FAILED: distinct_work %, expected 5 (3 conversations + 2 tasks)',
      r->'totals'->>'distinct_work';
  end if;

  -- A member gets no triage strip, so its totals must be zero rather than
  -- leaking a company-wide number to somebody who cannot see the rows.
  -- #416: a member's triage totals must now be the REAL counts. They were
  -- pinned to zero so a company-wide number could not leak to somebody who
  -- could not see the rows; now they can see the rows, and a zero here would
  -- be the lie instead.
  if (r->'totals'->>'triage_conversations')::int is distinct from 1
     or (r->'totals'->>'triage_tasks')::int is distinct from 1 then
    raise exception 'FY2b FAILED: member triage totals wrong: %', r->'totals';
  end if;

  raise notice 'FY2b PASSED: totals are honest and distinct_work counts each thread once';
end $$;

-- ===========================================================================
-- FY2c. [#306] THE BUG ITSELF: with more work than the section limit, the rows
--       are capped and the totals are not.
--
--       Called with p_limit = 1 rather than by seeding 21 conversations — the
--       cap is the same code path at any size, and a fixture that inserts
--       twenty rows to prove one property is a fixture nobody maintains.
-- ===========================================================================
do $$
declare r jsonb;
begin
  r := public.api_for_you('c0000000-0000-4000-8000-000000000001',
                          'a0000000-0000-4000-8000-000000000002', now(), 1);

  if jsonb_array_length(r->'waiting_on_you') is distinct from 1 then
    raise exception 'FY2c FAILED: the cap stopped working: %', r->'waiting_on_you';
  end if;
  if (r->'totals'->>'waiting_on_you')::int is distinct from 2 then
    raise exception 'FY2c FAILED: the total was capped too (%), which is the bug',
      r->'totals'->>'waiting_on_you';
  end if;
  -- 5 for the same reason as FY2b (#416/D53): the page size is 1 and the total
  -- must still be everything, triage included.
  if (r->'totals'->>'distinct_work')::int is distinct from 5 then
    raise exception 'FY2c FAILED: distinct_work followed the page size (%), expected 5',
      r->'totals'->>'distinct_work';
  end if;

  raise notice 'FY2c PASSED: rows are bounded, totals are not';
end $$;

-- ===========================================================================
-- FY2d. [#306] A lead's triage totals are real, and the narrowed `conv`
--       relation did not change which rows come back.
-- ===========================================================================
do $$
declare r jsonb;
begin
  r := public.api_for_you('c0000000-0000-4000-8000-000000000001',
                          'a0000000-0000-4000-8000-000000000001', now(), 20);

  if (r->'totals'->>'triage_conversations')::int is distinct from
     jsonb_array_length(r->'triage'->'conversations') then
    raise exception 'FY2d FAILED: triage total % disagrees with its rows %',
      r->'totals'->>'triage_conversations',
      jsonb_array_length(r->'triage'->'conversations');
  end if;
  if (r->'totals'->>'triage_tasks')::int is distinct from
     jsonb_array_length(r->'triage'->'tasks') then
    raise exception 'FY2d FAILED: triage task total % disagrees with its rows %',
      r->'totals'->>'triage_tasks',
      jsonb_array_length(r->'triage'->'tasks');
  end if;

  -- Under the page limit, every section total must equal its row count. If the
  -- narrowed `conv` had dropped a row this is where it shows up.
  if (r->'totals'->>'waiting_on_you')::int is distinct from
     jsonb_array_length(r->'waiting_on_you')
     or (r->'totals'->>'unread')::int is distinct from
        jsonb_array_length(r->'unread')
     or (r->'totals'->>'my_tasks')::int is distinct from
        jsonb_array_length(r->'my_tasks') then
    raise exception 'FY2d FAILED: a total disagrees with its own rows below the cap: %',
      r->'totals';
  end if;

  raise notice 'FY2d PASSED: lead totals agree with their rows, narrowing changed nothing';
end $$;

-- ===========================================================================
-- FY3. Completing the source message removes the derived-open task from
--      my_tasks (completion DERIVES from messages.done_at, D17) and drops W's
--      urgency below 0 (no overdue task remaining).
-- ===========================================================================
do $$
declare r jsonb;
begin
  update public.messages set done_at = now(),
         done_by_user_id = 'a0000000-0000-4000-8000-000000000002'
   where id = '10000000-0000-4000-8000-00000000000a';

  r := public.api_for_you('c0000000-0000-4000-8000-000000000001',
                          'a0000000-0000-4000-8000-000000000002', now(), 20);

  if jsonb_array_length(r->'my_tasks') is distinct from 0 then
    raise exception 'FY3 FAILED: a done task still appears in my_tasks: %', r->'my_tasks';
  end if;
  if (r->'waiting_on_you'->0->>'has_overdue_task')::boolean then
    raise exception 'FY3 FAILED: W still flagged overdue-task after completion';
  end if;

  -- undo so the notification tests below still see the inbound thread.
  update public.messages set done_at = null, done_by_user_id = null
   where id = '10000000-0000-4000-8000-00000000000a';

  raise notice 'FY3 PASSED: completion derives from messages.done_at (task drops out)';
end $$;

-- ===========================================================================
-- Notification-source fixtures: an 'assigned' event to the member (by the
-- lead) and a 'task_assigned' event to the member (by the lead). Plus a
-- SELF-assign that must NOT notify the actor.
-- ===========================================================================
insert into public.conversation_events
  (id, company_id, conversation_id, actor_user_id, type, payload, created_at)
values
  ('30000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001',
   'f0000000-0000-4000-8000-00000000000b', 'a0000000-0000-4000-8000-000000000001',
   'assigned', '{"from":null,"to":"a0000000-0000-4000-8000-000000000002"}'::jsonb,
   now() - interval '50 minutes'),
  ('30000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001',
   'f0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-000000000001',
   'task_assigned',
   '{"task_id":"20000000-0000-4000-8000-00000000000a","from_user_id":null,"to_user_id":"a0000000-0000-4000-8000-000000000002"}'::jsonb,
   now() - interval '40 minutes'),
  ('30000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001',
   'f0000000-0000-4000-8000-00000000000b', 'a0000000-0000-4000-8000-000000000002',
   'assigned', '{"from":null,"to":"a0000000-0000-4000-8000-000000000002"}'::jsonb,
   now() - interval '35 minutes');

-- ===========================================================================
-- N1. api_notifications (member): the derived union carries the two inbound
--     messages in the member's assigned threads (W, U) + the assigned event +
--     the task_assigned event = 4 items; the self-assign is excluded. With no
--     watermark yet, every item is unread.
-- ===========================================================================
do $$
declare cnt int; unread_cnt int;
begin
  select count(*) into cnt from public.api_notifications(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000002', 100, null, null) x;
  if cnt is distinct from 4 then
    raise exception 'N1 FAILED: expected 4 derived notifications, got %', cnt;
  end if;

  select count(*) into unread_cnt from public.api_notifications(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000002', 100, null, null) x
   where (x->>'unread')::boolean;
  if unread_cnt is distinct from 4 then
    raise exception 'N1 FAILED: expected 4 unread (no watermark), got %', unread_cnt;
  end if;

  if public.api_notifications_unread_count(
       'c0000000-0000-4000-8000-000000000001',
       'a0000000-0000-4000-8000-000000000002') is distinct from 4 then
    raise exception 'N1 FAILED: unread_count <> 4';
  end if;

  raise notice 'N1 PASSED: derived union (inbound + assigned + task_assigned), self-assign excluded, all unread';
end $$;

-- ===========================================================================
-- N2. Ordering is (created_at, id) DESC and the cursor pages it. Timeline of
--     the member's 4 items (self-assign at -35m excluded): task_assigned event
--     at -40m (newest), assigned event at -50m, U inbound at -60m, W inbound at
--     -120m. So the first page's newest is the task_assigned event; paging
--     p_before past it drops it, leaving 3.
-- ===========================================================================
do $$
declare first_ts timestamptz; first_id uuid; cnt_after int;
begin
  select (x->>'created_at')::timestamptz, (x->>'id')::uuid
    into first_ts, first_id
  from public.api_notifications(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000002', 1, null, null) x;

  if first_id is distinct from '30000000-0000-4000-8000-000000000002'::uuid then
    raise exception 'N2 FAILED: newest notification is % not the task_assigned event', first_id;
  end if;

  select count(*) into cnt_after from public.api_notifications(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000002', 100, first_ts, first_id) x;
  if cnt_after is distinct from 3 then
    raise exception 'N2 FAILED: cursor did not drop the first page item (got % after)', cnt_after;
  end if;

  raise notice 'N2 PASSED: DESC order + keyset cursor paginate the union';
end $$;

-- ===========================================================================
-- N3. Mark-all-read stamps the watermark to now(): every current item becomes
--     read and the bell count drops to 0. Then a NEW inbound (after the
--     watermark) is unread again.
-- ===========================================================================
do $$
declare seen timestamptz; unread_cnt int;
begin
  seen := public.api_mark_notifications_read(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000002', now());
  if seen is distinct from now() then
    raise exception 'N3 FAILED: watermark not stamped to now(): %', seen;
  end if;

  if public.api_notifications_unread_count(
       'c0000000-0000-4000-8000-000000000001',
       'a0000000-0000-4000-8000-000000000002') is distinct from 0 then
    raise exception 'N3 FAILED: unread_count not 0 after mark-all-read';
  end if;

  insert into public.messages (id, company_id, conversation_id, direction, body, status, created_at)
  values ('10000000-0000-4000-8000-00000000000e', 'c0000000-0000-4000-8000-000000000001',
          'f0000000-0000-4000-8000-00000000000a', 'inbound', 'Any update?', 'received',
          now() + interval '1 minute');

  select count(*) into unread_cnt from public.api_notifications(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000002', 100, null, null) x
   where (x->>'unread')::boolean;
  if unread_cnt is distinct from 1 then
    raise exception 'N3 FAILED: post-watermark inbound not unread (got % unread)', unread_cnt;
  end if;

  raise notice 'N3 PASSED: watermark marks all read; later items re-surface as unread';
end $$;

-- ===========================================================================
-- N4. mark-read never moves the watermark backwards (greatest() guard): a
--     stamp with an OLDER timestamp keeps the newer watermark.
-- ===========================================================================
do $$
declare seen timestamptz;
begin
  seen := public.api_mark_notifications_read(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000002', now() - interval '1 day');
  if seen < now() - interval '1 minute' then
    raise exception 'N4 FAILED: watermark moved backwards to %', seen;
  end if;
  raise notice 'N4 PASSED: watermark is monotonic (greatest guard)';
end $$;

-- ===========================================================================
-- Per-item read fixtures (#188): a THIRD user (a…03) with two PAST-stamped
-- targeted events, isolated from every other user's baseline (the assigned /
-- task_assigned arms are payload-targeted, so a…03's rows are invisible to
-- the member and the lead, and N5/N6/N7 keep their exact counts).
-- ===========================================================================
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-4000-8000-000000000003', 'third@fy.test', '{"display_name":"Third"}'::jsonb);
insert into public.company_members (company_id, user_id, role) values
  ('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000003', 'member');
insert into public.conversation_events
  (id, company_id, conversation_id, actor_user_id, type, payload, created_at)
values
  ('30000000-0000-4000-8000-000000000021', 'c0000000-0000-4000-8000-000000000001',
   'f0000000-0000-4000-8000-00000000000c', 'a0000000-0000-4000-8000-000000000001',
   'assigned', '{"from":null,"to":"a0000000-0000-4000-8000-000000000003"}'::jsonb,
   now() - interval '20 minutes'),
  ('30000000-0000-4000-8000-000000000022', 'c0000000-0000-4000-8000-000000000001',
   'f0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-000000000001',
   'task_assigned',
   '{"task_id":"20000000-0000-4000-8000-00000000000a","from_user_id":null,"to_user_id":"a0000000-0000-4000-8000-000000000003"}'::jsonb,
   now() - interval '10 minutes');

-- ===========================================================================
-- NR1 (#188). api_mark_notification_read is PER-ITEM: marking the NEWER of
--     two unread notifications decrements the badge by exactly one, flips
--     only that item's feed dot (the OLDER one stays unread — the legacy
--     watermark advance would have flipped both), never touches the
--     watermark, and is idempotent (second call reports false, count holds).
-- ===========================================================================
do $$
declare flipped boolean; cnt bigint; r jsonb;
begin
  if public.api_notifications_unread_count(
       'c0000000-0000-4000-8000-000000000001',
       'a0000000-0000-4000-8000-000000000003') is distinct from 2 then
    raise exception 'NR1 FAILED: baseline unread_count <> 2';
  end if;

  flipped := public.api_mark_notification_read(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000003',
    '30000000-0000-4000-8000-000000000022',
    now() - interval '10 minutes');
  if flipped is distinct from true then
    raise exception 'NR1 FAILED: first mark-one did not report newly read';
  end if;

  cnt := public.api_notifications_unread_count(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000003');
  if cnt is distinct from 1 then
    raise exception 'NR1 FAILED: mark-one must decrement by exactly 1 (got %)', cnt;
  end if;

  -- Feed twin agrees: the tapped item is read, the OLDER item is still unread.
  for r in select x from public.api_notifications(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000003', 100, null, null) x
  loop
    if (r->>'id') = '30000000-0000-4000-8000-000000000022'
       and (r->>'unread')::boolean then
      raise exception 'NR1 FAILED: tapped item still unread in the feed';
    end if;
    if (r->>'id') = '30000000-0000-4000-8000-000000000021'
       and not (r->>'unread')::boolean then
      raise exception 'NR1 FAILED: mark-one flipped an OLDER item (watermark leak)';
    end if;
  end loop;

  -- Per-item read never advances the watermark.
  if exists (select 1 from public.notification_reads
              where user_id = 'a0000000-0000-4000-8000-000000000003'
                and company_id = 'c0000000-0000-4000-8000-000000000001') then
    raise exception 'NR1 FAILED: mark-one moved the watermark';
  end if;

  -- Idempotent: same call again is a no-op and the count holds.
  flipped := public.api_mark_notification_read(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000003',
    '30000000-0000-4000-8000-000000000022',
    now() - interval '10 minutes');
  if flipped is distinct from false then
    raise exception 'NR1 FAILED: re-marking reported newly read';
  end if;
  if public.api_notifications_unread_count(
       'c0000000-0000-4000-8000-000000000001',
       'a0000000-0000-4000-8000-000000000003') is distinct from 1 then
    raise exception 'NR1 FAILED: idempotent re-mark changed the count';
  end if;
  if (select count(*) from public.notification_read_items
       where user_id = 'a0000000-0000-4000-8000-000000000003') is distinct from 1 then
    raise exception 'NR1 FAILED: re-mark duplicated the exception row';
  end if;

  raise notice 'NR1 PASSED: per-item mark-read decrements by one, leaves older unread, idempotent';
end $$;

-- ===========================================================================
-- NR2 (#188). Mark-all with p_now NULL stamps the DB clock (now()) — the same
--     clock that stamps created_at, so the count zeroes deterministically —
--     and prunes the exception rows the watermark now covers.
-- ===========================================================================
do $$
declare seen timestamptz;
begin
  seen := public.api_mark_notifications_read(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000003', null);
  if seen is distinct from now() then
    raise exception 'NR2 FAILED: null p_now must stamp the DB now(), got %', seen;
  end if;

  if public.api_notifications_unread_count(
       'c0000000-0000-4000-8000-000000000001',
       'a0000000-0000-4000-8000-000000000003') is distinct from 0 then
    raise exception 'NR2 FAILED: unread_count not 0 after mark-all-read';
  end if;

  if (select count(*) from public.notification_read_items
       where user_id = 'a0000000-0000-4000-8000-000000000003') is distinct from 0 then
    raise exception 'NR2 FAILED: covered exception rows were not pruned';
  end if;

  raise notice 'NR2 PASSED: DB-clock mark-all zeroes the count and prunes the exception set';
end $$;

-- ===========================================================================
-- NR3 (#188). Marking an item the watermark already covers is a clean no-op:
--     reports false and adds no exception row.
-- ===========================================================================
do $$
declare flipped boolean;
begin
  flipped := public.api_mark_notification_read(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000003',
    '30000000-0000-4000-8000-000000000021',
    now() - interval '20 minutes');
  if flipped is distinct from false then
    raise exception 'NR3 FAILED: covered item reported newly read';
  end if;
  if (select count(*) from public.notification_read_items
       where user_id = 'a0000000-0000-4000-8000-000000000003') is distinct from 0 then
    raise exception 'NR3 FAILED: covered mark-one inserted a dead row';
  end if;
  raise notice 'NR3 PASSED: watermark-covered mark-one is a row-free no-op';
end $$;

-- ===========================================================================
-- N5. Tenant isolation: another company sees NONE of FY Co's notifications,
--     and api_for_you returns empty sections for it.
-- ===========================================================================
do $$
declare cnt int; r jsonb;
begin
  select count(*) into cnt from public.api_notifications(
    'c0000000-0000-4000-8000-000000000099',
    'a0000000-0000-4000-8000-000000000002', 100, null, null) x;
  if cnt is distinct from 0 then
    raise exception 'N5 FAILED: cross-company notifications leaked (got %)', cnt;
  end if;

  r := public.api_for_you('c0000000-0000-4000-8000-000000000099',
                          'a0000000-0000-4000-8000-000000000002', now(), 20);
  if jsonb_array_length(r->'waiting_on_you') is distinct from 0
     or jsonb_array_length(r->'unread') is distinct from 0
     or jsonb_array_length(r->'triage'->'conversations') is distinct from 0 then
    raise exception 'N5 FAILED: cross-company for-you leaked: %', r;
  end if;
  raise notice 'N5 PASSED: read-models are company-scoped (tenant isolation)';
end $$;

-- ===========================================================================
-- N6 (#106/#107). p_hidden_number_ids is a DENY list on the CONVERSATION
--     sections (waiting_on_you / unread / triage — contact identity + snippets)
--     and the notification feed + badge. The TASK sections stay GLOBAL (#107:
--     an assigned task is visible on /for-you regardless of number access; its
--     card carries only a title + ids), so my_tasks is UNCHANGED by the filter.
-- ===========================================================================
do $$
declare
  hidden uuid[] := array['d0000000-0000-4000-8000-000000000001']::uuid[];
  r_open jsonb; r_hidden jsonb;
  feed_open int; feed_hidden int;
  badge_open bigint; badge_hidden bigint;
begin
  r_open := public.api_for_you('c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000002', now(), 20, null);
  r_hidden := public.api_for_you('c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000002', now(), 20, hidden);

  if jsonb_array_length(r_open->'waiting_on_you') = 0
     or jsonb_array_length(r_open->'my_tasks') = 0 then
    raise exception 'N6 FAILED: baseline (unrestricted) queue is unexpectedly empty: %', r_open;
  end if;
  -- Conversation sections are hidden…
  if jsonb_array_length(r_hidden->'waiting_on_you') is distinct from 0
     or jsonb_array_length(r_hidden->'unread') is distinct from 0 then
    raise exception 'N6 FAILED: hidden number still surfaces in conversation sections: %', r_hidden;
  end if;
  -- …but the assigned task stays (global, #107).
  if jsonb_array_length(r_hidden->'my_tasks')
     is distinct from jsonb_array_length(r_open->'my_tasks') then
    raise exception 'N6 FAILED: my_tasks must stay global under the deny filter: %', r_hidden;
  end if;

  select count(*) into feed_open from public.api_notifications(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000002', 100, null, null, null) x;
  select count(*) into feed_hidden from public.api_notifications(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000002', 100, null, null, hidden) x;
  if feed_open = 0 then
    raise exception 'N6 FAILED: baseline notification feed is unexpectedly empty';
  end if;
  if feed_hidden is distinct from 0 then
    raise exception 'N6 FAILED: hidden number still surfaces in notifications (got %)', feed_hidden;
  end if;

  badge_open := public.api_notifications_unread_count(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000002', null);
  badge_hidden := public.api_notifications_unread_count(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000002', hidden);
  if badge_open = 0 then
    raise exception 'N6 FAILED: baseline unread badge is unexpectedly zero';
  end if;
  if badge_hidden is distinct from 0 then
    raise exception 'N6 FAILED: hidden number still counted in the badge (got %)', badge_hidden;
  end if;

  raise notice 'N6 PASSED: p_hidden_number_ids denies read-model rows, count-consistently';
end $$;

-- ===========================================================================
-- N7 (#132). The missed_call bell arm: an INBOUND missed call surfaces to the
--     assignee (assigned thread) or to every member (unassigned thread);
--     outbound no-answers and answered calls never appear; a legacy D37 event
--     with no direction key defaults to inbound; the #106 deny-list drops the
--     rows and the badge in lockstep.
-- ===========================================================================
do $$
declare
  member_before bigint; lead_before bigint;
  member_after bigint; lead_after bigint;
  cnt int;
begin
  member_before := public.api_notifications_unread_count(
    'c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002');
  lead_before := public.api_notifications_unread_count(
    'c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001');

  -- created_at is FUTURE-stamped so every event lands past the watermarks the
  -- earlier tests advanced (now() is transaction-fixed).
  insert into public.conversation_events
    (id, company_id, conversation_id, actor_user_id, type, payload, created_at)
  values
    -- A: missed INBOUND on the UNASSIGNED thread T -> member AND lead.
    ('30000000-0000-4000-8000-000000000011', 'c0000000-0000-4000-8000-000000000001',
     'f0000000-0000-4000-8000-00000000000c', null, 'call_completed',
     '{"call_session_id":"n7-a","outcome":"missed","direction":"inbound"}'::jsonb,
     now() + interval '1 minute'),
    -- B: missed INBOUND on W (assigned to member) -> member only.
    ('30000000-0000-4000-8000-000000000012', 'c0000000-0000-4000-8000-000000000001',
     'f0000000-0000-4000-8000-00000000000a', null, 'call_completed',
     '{"call_session_id":"n7-b","outcome":"missed","direction":"inbound"}'::jsonb,
     now() + interval '2 minutes'),
    -- C: missed OUTBOUND on T -> nobody (the crew's own no-answer is not news).
    ('30000000-0000-4000-8000-000000000013', 'c0000000-0000-4000-8000-000000000001',
     'f0000000-0000-4000-8000-00000000000c', null, 'call_completed',
     '{"call_session_id":"n7-c","outcome":"missed","direction":"outbound"}'::jsonb,
     now() + interval '3 minutes'),
    -- D: ANSWERED inbound on T -> not a notification.
    ('30000000-0000-4000-8000-000000000014', 'c0000000-0000-4000-8000-000000000001',
     'f0000000-0000-4000-8000-00000000000c', null, 'call_completed',
     '{"call_session_id":"n7-d","outcome":"answered","forward_seconds":60,"direction":"inbound"}'::jsonb,
     now() + interval '4 minutes'),
    -- E: legacy D37 event (no direction key), missed, on U (assigned to
    --    member) -> defaults to inbound, member only.
    ('30000000-0000-4000-8000-000000000015', 'c0000000-0000-4000-8000-000000000001',
     'f0000000-0000-4000-8000-00000000000b', null, 'call_completed',
     '{"call_session_id":"n7-e","outcome":"missed"}'::jsonb,
     now() + interval '5 minutes');

  -- Member feed: A (unassigned) + B + E (assigned to them) = 3 missed_call rows.
  select count(*) into cnt from public.api_notifications(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000002', 100, null, null) x
   where x->>'type' = 'missed_call';
  if cnt is distinct from 3 then
    raise exception 'N7 FAILED: member expected 3 missed_call rows, got %', cnt;
  end if;

  -- Lead feed: A only (B and E belong to the assignee).
  select count(*) into cnt from public.api_notifications(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000001', 100, null, null) x
   where x->>'type' = 'missed_call';
  if cnt is distinct from 1 then
    raise exception 'N7 FAILED: lead expected 1 missed_call row, got %', cnt;
  end if;

  -- The badge twin moved by exactly the same amounts.
  member_after := public.api_notifications_unread_count(
    'c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002');
  lead_after := public.api_notifications_unread_count(
    'c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001');
  if member_after - member_before is distinct from 3 then
    raise exception 'N7 FAILED: member badge moved by % (want 3)',
      member_after - member_before;
  end if;
  if lead_after - lead_before is distinct from 1 then
    raise exception 'N7 FAILED: lead badge moved by % (want 1)',
      lead_after - lead_before;
  end if;

  -- #106: denying the number hides every missed_call row for the member.
  select count(*) into cnt from public.api_notifications(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000002', 100, null, null,
    array['d0000000-0000-4000-8000-000000000001']::uuid[]) x
   where x->>'type' = 'missed_call';
  if cnt is distinct from 0 then
    raise exception 'N7 FAILED: deny-list left % missed_call rows visible', cnt;
  end if;

  -- A blocked caller's calls leave the list and the badge together.
  update public.conversations set is_spam = true
   where id = 'f0000000-0000-4000-8000-00000000000c';
  select count(*) into cnt from public.api_notifications(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000001', 100, null, null) x
   where x->>'type' = 'missed_call';
  lead_after := public.api_notifications_unread_count(
    'c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001');
  update public.conversations set is_spam = false
   where id = 'f0000000-0000-4000-8000-00000000000c';
  if cnt is distinct from 0 or lead_after > lead_before then
    raise exception 'N7 FAILED: a blocked caller still shows (% rows, badge %)', cnt, lead_after;
  end if;

  raise notice 'N7 PASSED: missed_call bell arm (inbound-only, assignee-else-everyone, #106-filtered, badge in lockstep)';
end $$;

-- ===========================================================================
-- N8. @mention bell arm. A note that names the member reaches THEM and nobody
--     else, the badge moves with the list (the twins must never disagree), the
--     author is never told about their own mention, and denying the number
--     hides the row from both -- a note body quotes customer text.
-- ===========================================================================
do $$
declare cnt int; badge_before int; badge_after int; author_cnt int;
        hidden_before int; hidden_after int;
begin
  badge_before := public.api_notifications_unread_count(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000002');
  -- Denying the number also hides unrelated rows on it, so the deny-list
  -- baseline is taken here and compared with itself after the insert.
  hidden_before := public.api_notifications_unread_count(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000002',
    array['d0000000-0000-4000-8000-000000000001']::uuid[]);

  -- Lead writes an internal note naming Member.
  insert into public.messages (id, company_id, conversation_id, direction, body,
                               sent_by_user_id, created_at)
  values ('10000000-0000-4000-8000-00000000000f',
          'c0000000-0000-4000-8000-000000000001',
          'f0000000-0000-4000-8000-00000000000a', 'note',
          '@Member did we replace this valve last spring?',
          'a0000000-0000-4000-8000-000000000001', now() + interval '2 minutes');
  insert into public.message_mentions (message_id, user_id, company_id, conversation_id)
  values ('10000000-0000-4000-8000-00000000000f',
          'a0000000-0000-4000-8000-000000000002',
          'c0000000-0000-4000-8000-000000000001',
          'f0000000-0000-4000-8000-00000000000a');

  select count(*) into cnt from public.api_notifications(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000002', 100, null, null) x
   where x->>'type' = 'mention';
  if cnt is distinct from 1 then
    raise exception 'N8 FAILED: expected 1 mention row, got %', cnt;
  end if;

  badge_after := public.api_notifications_unread_count(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000002');
  if badge_after - badge_before is distinct from 1 then
    raise exception 'N8 FAILED: badge moved by % (want 1) -- the twins disagree',
      badge_after - badge_before;
  end if;

  -- The author is not notified about naming someone.
  select count(*) into author_cnt from public.api_notifications(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000001', 100, null, null) x
   where x->>'type' = 'mention';
  if author_cnt is distinct from 0 then
    raise exception 'N8 FAILED: author saw % mention rows', author_cnt;
  end if;

  -- #106: denying the number hides the mention from the list AND the badge.
  select count(*) into cnt from public.api_notifications(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000002', 100, null, null,
    array['d0000000-0000-4000-8000-000000000001']::uuid[]) x
   where x->>'type' = 'mention';
  if cnt is distinct from 0 then
    raise exception 'N8 FAILED: deny-list left % mention rows visible', cnt;
  end if;
  hidden_after := public.api_notifications_unread_count(
    'c0000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-000000000002',
    array['d0000000-0000-4000-8000-000000000001']::uuid[]);
  if hidden_after is distinct from hidden_before then
    raise exception 'N8 FAILED: deny-list badge moved by % -- the mention leaked into the count',
      hidden_after - hidden_before;
  end if;

  raise notice 'N8 PASSED: mention bell arm (mentioned-only, author excluded, #106-filtered, badge in lockstep)';
end $$;

-- ===========================================================================
-- FY-417. A member DENIED the number sees the task (it is theirs, #107 keeps
--         tasks global) but NOT its title, because the default title is up to
--         500 characters of the customer's own message.
-- ===========================================================================
do $$
declare
  r        jsonb;
  title    text;
  n_tasks  int;
begin
  -- Unrestricted first: the member's own task title is their own message.
  r := public.api_for_you('c0000000-0000-4000-8000-000000000001',
                          'a0000000-0000-4000-8000-000000000002', now(), 20,
                          null);
  n_tasks := jsonb_array_length(r->'my_tasks');
  if n_tasks < 1 then
    raise exception 'FY-417 SETUP FAILED: member has no tasks: %', r->'my_tasks';
  end if;
  title := r->'my_tasks'->0->>'title';
  if title = 'Task on a number you don''t have access to' then
    raise exception 'FY-417 FAILED: title redacted with NO deny list: %', title;
  end if;

  -- Now deny the number the task's conversation sits on.
  r := public.api_for_you('c0000000-0000-4000-8000-000000000001',
                          'a0000000-0000-4000-8000-000000000002', now(), 20,
                          array['d0000000-0000-4000-8000-000000000001']::uuid[]);

  -- #107 intact: the task is STILL listed. Hiding a task assigned TO someone
  -- would hide their own work from them.
  if jsonb_array_length(r->'my_tasks') is distinct from n_tasks then
    raise exception 'FY-417 FAILED: task disappeared for a denied member (#107 broken): %',
      r->'my_tasks';
  end if;

  -- ...but the customer's words are gone.
  if (r->'my_tasks'->0->>'title') is distinct from 'Task on a number you don''t have access to' then
    raise exception 'FY-417 FAILED: message snippet leaked in title to a denied member: %',
      r->'my_tasks'->0->>'title';
  end if;
  if (r->'my_tasks'->0->>'title') = title then
    raise exception 'FY-417 FAILED: title unchanged for a denied member: %', title;
  end if;

  -- The ids and due date survive, so the card is still usable.
  if (r->'my_tasks'->0->>'task_id') is null
     or (r->'my_tasks'->0->>'conversation_id') is null then
    raise exception 'FY-417 FAILED: redaction removed the ids too: %', r->'my_tasks'->0;
  end if;

  raise notice 'FY-417 PASSED: denied member keeps the task, loses the message snippet';
end $$;

-- ===========================================================================
-- FY-416. The queue and the notification agree about who owns an unclaimed
--         lead. `notifications/inbound.ts` pages ALL ACTIVE MEMBERS when a
--         conversation has no assignee; triage used to show that same work to
--         owners and admins only, so a member was woken for a lead they could
--         not then see. D53 settled it as self-serve, and this is the test
--         that stops the two drifting apart again (#412's D49 pattern).
-- ===========================================================================
do $$
declare
  r_member jsonb;
  r_lead   jsonb;
  r_denied jsonb;
begin
  -- A plain MEMBER now gets the triage strip.
  r_member := public.api_for_you('c0000000-0000-4000-8000-000000000001',
                                 'a0000000-0000-4000-8000-000000000002', now(), 20);
  if r_member->'triage' = 'null'::jsonb or r_member->'triage' is null then
    raise exception 'FY-416 FAILED: member still has no triage strip: %', r_member->'triage';
  end if;

  -- And sees the same unclaimed conversation a lead does. If these two ever
  -- differ, somebody has re-introduced the split this test exists to close.
  r_lead := public.api_for_you('c0000000-0000-4000-8000-000000000001',
                               'a0000000-0000-4000-8000-000000000001', now(), 20);
  if jsonb_array_length(r_member->'triage'->'conversations')
     is distinct from jsonb_array_length(r_lead->'triage'->'conversations') then
    raise exception 'FY-416 FAILED: member sees % unclaimed, lead sees % -- the audiences disagree',
      jsonb_array_length(r_member->'triage'->'conversations'),
      jsonb_array_length(r_lead->'triage'->'conversations');
  end if;
  if jsonb_array_length(r_member->'triage'->'conversations') < 1 then
    raise exception 'FY-416 SETUP FAILED: no unclaimed conversation in the fixtures';
  end if;

  -- #106 still holds, and this is the premise that DIED when the gate went:
  -- triage carried no number filter because "leads are always unrestricted",
  -- which was only true while triage was owner/admin-only.
  r_denied := public.api_for_you('c0000000-0000-4000-8000-000000000001',
                                 'a0000000-0000-4000-8000-000000000002', now(), 20,
                                 array['d0000000-0000-4000-8000-000000000001']::uuid[]);
  if jsonb_array_length(r_denied->'triage'->'conversations') is distinct from 0 then
    raise exception 'FY-416 FAILED: denied member sees unclaimed work on a hidden number: %',
      r_denied->'triage'->'conversations';
  end if;
  if jsonb_array_length(r_denied->'triage'->'tasks') is distinct from 0 then
    raise exception 'FY-416 FAILED: denied member sees unclaimed TASKS on a hidden number: %',
      r_denied->'triage'->'tasks';
  end if;

  raise notice 'FY-416 PASSED: members see unclaimed work, and #106 still hides it per number';
end $$;


-- ===========================================================================
-- FY-454. The six-argument signature is GONE.
--
-- This guard used to assert the opposite: that while both signatures existed
-- the deprecated 6-arg shim could not answer differently from the 5-arg. That
-- was the right assertion for the expand half, and the wrong one to keep — a
-- guard that pins a shim in place becomes the reason nobody removes it.
--
-- The Worker stopped sending `p_is_lead` and that change is deployed, so the
-- contract half is safe and has landed. What matters now is that the overload
-- does not come back: `create or replace function` with a different signature
-- creates a SECOND function rather than replacing anything, so a future edit
-- that restores the old parameter list would silently resurrect it, and a
-- boolean named `p_is_lead` on a security-definer RPC reads as though it still
-- scopes something it has not scoped since #416/D53.
-- ===========================================================================
do $$
declare
  v_five  jsonb;
  v_count int;
begin
  -- The surviving signature still answers.
  v_five := public.api_for_you(
    '11111111-1111-4111-8111-111111111111'::uuid,
    '22222222-2222-4222-8222-222222222222'::uuid,
    now());
  if v_five is null then
    raise exception 'FY-454 FAILED: the 5-arg api_for_you returned null';
  end if;

  -- And it is the ONLY one.
  select count(*) into v_count
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname = 'api_for_you';

  if v_count is distinct from 1 then
    raise exception
      'FY-454 FAILED: expected exactly one api_for_you, found %. The 6-arg '
      'overload carrying p_is_lead was dropped by #454 and must not come back — '
      'CREATE OR REPLACE with a different signature adds a function rather than '
      'replacing one, so an overload is easy to reintroduce by accident.',
      v_count;
  end if;

  raise notice 'FY-454 PASSED: one api_for_you, and it takes no p_is_lead';
end $$;

-- ===========================================================================
-- FY-689. my_tasks finds a task through every member of its crew, and only
--         through the crew rows of the workspace being read.
--
--         The lead joins the member on the overdue task: each of them then has
--         it, their my_tasks total and api_member_holdings agree, and the
--         member's own list is what it was. A crew row filed under another
--         workspace does not put the task on that person's list here. No
--         writer makes one (each copies the task's company), so it stands for
--         the company_id the lookup now ranges on.
-- ===========================================================================
do $$
declare
  co     uuid := 'c0000000-0000-4000-8000-000000000001';
  lead   uuid := 'a0000000-0000-4000-8000-000000000001';
  member uuid := 'a0000000-0000-4000-8000-000000000002';
  third  uuid := 'a0000000-0000-4000-8000-000000000003';
  task   uuid := '20000000-0000-4000-8000-00000000000a';
  before_member jsonb;
  r jsonb;
  u uuid;
begin
  before_member := public.api_for_you(co, member, now(), 20)->'my_tasks';
  if not exists (select 1 from jsonb_array_elements(before_member) x
                  where x->>'task_id' = task::text) then
    raise exception 'FY-689 SETUP FAILED: the member does not have the task: %', before_member;
  end if;

  r := public.set_task_assignees(co, task, array[member, lead], lead);
  if r->>'outcome' is distinct from 'updated' then
    raise exception 'FY-689 SETUP FAILED: the lead did not join the crew: %', r;
  end if;

  if public.api_for_you(co, member, now(), 20)->'my_tasks' is distinct from before_member then
    raise exception 'FY-689 FAILED: a second person on the crew changed the member''s my_tasks: % then %',
      before_member, public.api_for_you(co, member, now(), 20)->'my_tasks';
  end if;

  foreach u in array array[member, lead] loop
    r := public.api_for_you(co, u, now(), 20);
    if not exists (select 1 from jsonb_array_elements(r->'my_tasks') x
                    where x->>'task_id' = task::text) then
      raise exception 'FY-689 FAILED: % is on the crew and my_tasks lacks the task: %', u, r->'my_tasks';
    end if;
    if (r->'totals'->>'my_tasks')::int is distinct from jsonb_array_length(r->'my_tasks') then
      raise exception 'FY-689 FAILED: % my_tasks total % disagrees with its % rows',
        u, r->'totals'->>'my_tasks', jsonb_array_length(r->'my_tasks');
    end if;
    if (public.api_member_holdings(co, u)->>'tasks')::int
       is distinct from jsonb_array_length(r->'my_tasks') then
      raise exception 'FY-689 FAILED: % holds % open tasks, my_tasks shows %',
        u, public.api_member_holdings(co, u)->>'tasks', jsonb_array_length(r->'my_tasks');
    end if;
  end loop;

  insert into public.companies
    (id, name, owner_user_id, country, requested_area_code, aup_accepted_at,
     subscription_status, plan, current_period_start, current_period_end)
  values
    ('c0000000-0000-4000-8000-000000000002', 'FY Other Co', third, 'US', '613', now(),
     'active', 'starter', now() - interval '1 day', now() + interval '29 days');
  insert into public.company_members (company_id, user_id, role)
  values ('c0000000-0000-4000-8000-000000000002', third, 'owner');
  -- The database refuses such a row now (D320). What reads it still doesn't count on that.
  alter table public.task_assignees disable trigger same_company_new_task_id;
  alter table public.task_events disable trigger same_company_new_task_id;
  alter table public.task_subscribers disable trigger same_company_new_task_id;
  insert into public.task_assignees (company_id, task_id, user_id)
  values ('c0000000-0000-4000-8000-000000000002', task, third);
  alter table public.task_assignees enable trigger same_company_new_task_id;
  alter table public.task_events enable trigger same_company_new_task_id;
  alter table public.task_subscribers enable trigger same_company_new_task_id;

  r := public.api_for_you(co, third, now(), 20);
  if exists (select 1 from jsonb_array_elements(r->'my_tasks') x
              where x->>'task_id' = task::text) then
    raise exception 'FY-689 FAILED: a crew row filed under another workspace put the task in my_tasks: %',
      r->'my_tasks';
  end if;
  if (public.api_member_holdings(co, third)->>'tasks')::int is distinct from 0 then
    raise exception 'FY-689 FAILED: a crew row filed under another workspace counts as a held task: %',
      public.api_member_holdings(co, third);
  end if;

  raise notice 'FY-689 PASSED: every crew member has the task, and only through this workspace''s crew rows';
end $$;

do $$
declare
  co uuid := 'c0000000-0000-4000-8000-000000000001';
  author uuid := 'a0000000-0000-4000-8000-000000000002';
  owner_id uuid := 'a0000000-0000-4000-8000-000000000001';
  line uuid := 'd0000000-0000-4000-8000-000000000001';
  thread uuid := 'f0000000-0000-4000-8000-00000000000d';
  failed_text uuid;
  baseline int;
  result jsonb;
begin
  baseline := (public.api_for_you(co, author, now(), 20)->'totals'->>'distinct_work')::int;
  update public.conversations set opt_out_hint_at = now()
   where company_id = co and id = thread;
  insert into public.messages
    (company_id, conversation_id, direction, body, status, sent_by_user_id)
  values (co, thread, 'outbound', 'Delivery to confirm', 'queued', author)
  returning id into failed_text;
  update public.messages set status = 'failed', error_reason = 'unreachable'
   where company_id = co and id = failed_text;
  insert into public.conversation_reads (conversation_id, user_id, last_read_at)
  values (thread, author, now() - interval '1 min')
  on conflict (conversation_id, user_id) do update set last_read_at = excluded.last_read_at;

  result := public.api_for_you(co, author, now(), 20);
  if result->'text_alerts'->0->>'kind' is distinct from 'opt_out_hint'
     or result->'text_alerts'->1->>'kind' is distinct from 'text_failed'
     or (result->'totals'->>'distinct_work')::int is distinct from baseline + 1 then
    raise exception 'FY text alerts: the two alerts should count as one conversation: %', result->'text_alerts';
  end if;
  if public.api_for_you(co, owner_id, now(), 20)->'text_alerts' is distinct from '[]'::jsonb
     or public.api_for_you(co, author, now(), 20, array[line])->'text_alerts' is distinct from '[]'::jsonb then
    raise exception 'FY text alerts: the wrong member or a hidden line received an alert';
  end if;

  update public.conversation_reads set last_read_at = now()
   where conversation_id = thread and user_id = author;
  result := public.api_for_you(co, author, now(), 20)->'text_alerts';
  if jsonb_array_length(result) is distinct from 1 or result->0->>'kind' is distinct from 'opt_out_hint' then
    raise exception 'FY text alerts: opening the thread should clear only its failed-send alert';
  end if;

  update public.conversations set opt_out_hint_at = null where company_id = co and id = thread;
  if public.api_for_you(co, author, now(), 20)->'text_alerts' is distinct from '[]'::jsonb then
    raise exception 'FY text alerts: a resolved hint should leave the queue';
  end if;
end $$;

rollback;
