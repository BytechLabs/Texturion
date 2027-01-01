-- [#297] Notification batching — assertion suite for
-- supabase/migrations/20260803180000_notification_delivery.sql.
--
-- The rule worth guarding is ND-2: the claim is BY MEMBER, not by row. A
-- per-row claim still "works" — every notification eventually goes out — while
-- producing four pushes that each say "1 new message", which is the volume
-- problem this feature exists to solve, wearing the feature's name. Nothing
-- errors, nobody files a bug, and the member turns notifications off anyway.
--
-- psql-runnable: every test is a DO block that RAISEs EXCEPTION on failure.
-- Run with:
--   docker exec -i supabase_db_Loonext psql -U postgres -d postgres \
--     -v ON_ERROR_STOP=1 -f - < supabase/tests/notification_delivery.test.sql
--
-- One transaction, rolled back. Fixtures use a '7b' id prefix so the file runs
-- standalone OR after the other suites in one psql session.

\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email) values
  ('7b000000-0000-4000-8000-00000000000a'::uuid, 'batch-a@test.local'),
  ('7b000000-0000-4000-8000-00000000000b'::uuid, 'batch-b@test.local');

insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at)
values
  ('7b000000-0000-4000-8000-0000000000c1'::uuid, 'Batch Plumbing',
   '7b000000-0000-4000-8000-00000000000a'::uuid, 'US', '415', now());

insert into public.company_members (company_id, user_id, role) values
  ('7b000000-0000-4000-8000-0000000000c1'::uuid,
   '7b000000-0000-4000-8000-00000000000a'::uuid, 'owner'),
  ('7b000000-0000-4000-8000-0000000000c1'::uuid,
   '7b000000-0000-4000-8000-00000000000b'::uuid, 'member');

insert into public.phone_numbers
  (id, company_id, provisioning_key, country, number_e164, status)
values ('7b000000-0000-4000-8000-0000000000f1'::uuid,
        '7b000000-0000-4000-8000-0000000000c1'::uuid,
        'batch-1', 'US', '+12125557401', 'active');

-- TWO contacts, because the schema allows one open conversation per
-- (company, number, contact) — and because the digest's whole point is
-- "across 3 conversations", which needs more than one customer.
insert into public.contacts (id, company_id, phone_e164, name)
values ('7b000000-0000-4000-8000-0000000000d1'::uuid,
        '7b000000-0000-4000-8000-0000000000c1'::uuid,
        '+12125559701', 'Busy Tuesday'),
       ('7b000000-0000-4000-8000-0000000000d2'::uuid,
        '7b000000-0000-4000-8000-0000000000c1'::uuid,
        '+12125559702', 'Also Texting');

insert into public.conversations
  (id, company_id, contact_id, phone_number_id, status, last_message_at)
values ('7b000000-0000-4000-8000-0000000000e1'::uuid,
        '7b000000-0000-4000-8000-0000000000c1'::uuid,
        '7b000000-0000-4000-8000-0000000000d1'::uuid,
        '7b000000-0000-4000-8000-0000000000f1'::uuid, 'open', now()),
       ('7b000000-0000-4000-8000-0000000000e2'::uuid,
        '7b000000-0000-4000-8000-0000000000c1'::uuid,
        '7b000000-0000-4000-8000-0000000000d2'::uuid,
        '7b000000-0000-4000-8000-0000000000f1'::uuid, 'open', now());

-- ---------------------------------------------------------------------------
-- ND-1: nothing due claims nothing.
--
-- This runs every minute forever, and on almost every tick the answer is
-- nothing. A claim that returned rows early would flush a batch before its
-- window closed, which is the setting not working.
-- ---------------------------------------------------------------------------
insert into public.pending_notifications
  (company_id, user_id, category, conversation_id, deliver_at)
values
  ('7b000000-0000-4000-8000-0000000000c1'::uuid,
   '7b000000-0000-4000-8000-00000000000a'::uuid,
   'messages_all', '7b000000-0000-4000-8000-0000000000e1'::uuid,
   now() + interval '10 minutes');

do $$
declare claimed int;
begin
  select count(*) into claimed
    from public.api_claim_due_notifications(now(), 20);
  if claimed is distinct from 0 then
    raise exception 'ND-1: claimed % row(s) before the window closed', claimed;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- ND-2: a due batch is claimed WHOLE, per member.
--
-- THE ONE THAT MATTERS. A per-row claim sends four notifications that each say
-- "1 new message" — the volume problem with extra steps. Nothing errors and
-- nobody reports it; the member simply turns notifications off, which is the
-- outcome this feature was built to prevent.
-- ---------------------------------------------------------------------------
insert into public.pending_notifications
  (company_id, user_id, category, conversation_id, deliver_at)
values
  ('7b000000-0000-4000-8000-0000000000c1'::uuid,
   '7b000000-0000-4000-8000-00000000000a'::uuid,
   'messages_all', '7b000000-0000-4000-8000-0000000000e1'::uuid,
   now() - interval '1 minute'),
  ('7b000000-0000-4000-8000-0000000000c1'::uuid,
   '7b000000-0000-4000-8000-00000000000a'::uuid,
   'messages_all', '7b000000-0000-4000-8000-0000000000e1'::uuid,
   now() - interval '1 minute'),
  ('7b000000-0000-4000-8000-0000000000c1'::uuid,
   '7b000000-0000-4000-8000-00000000000a'::uuid,
   'messages_all', '7b000000-0000-4000-8000-0000000000e2'::uuid,
   now() - interval '1 minute');

do $$
declare claimed int; conversations int;
begin
  create temporary table claimed_batch on commit drop as
    select * from public.api_claim_due_notifications(now(), 20);

  select count(*), count(distinct conversation_id)
    into claimed, conversations
    from claimed_batch;

  -- All FOUR: the three just queued plus the one from ND-1, which is now due
  -- for the same member and belongs in the same digest.
  if claimed is distinct from 4 then
    raise exception 'ND-2: expected the member''s whole batch, claimed %', claimed;
  end if;
  if conversations is distinct from 2 then
    raise exception 'ND-2: expected 2 conversations in the batch, got %', conversations;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- ND-3: claiming REMOVES them, so a second sweep cannot send the batch twice.
-- ---------------------------------------------------------------------------
do $$
declare left_over int;
begin
  select count(*) into left_over from public.pending_notifications;
  if left_over is distinct from 0 then
    raise exception 'ND-3: % row(s) survived the claim', left_over;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- ND-4: one member's due batch does not drag another member's early.
--
-- Two members with different windows are two different promises about two
-- different phones. A claim that grouped by company would flush somebody's
-- 30-minute batch because a colleague's 5-minute one came due.
-- ---------------------------------------------------------------------------
insert into public.pending_notifications
  (company_id, user_id, category, conversation_id, deliver_at)
values
  ('7b000000-0000-4000-8000-0000000000c1'::uuid,
   '7b000000-0000-4000-8000-00000000000a'::uuid,
   'messages_all', '7b000000-0000-4000-8000-0000000000e1'::uuid,
   now() - interval '1 minute'),
  ('7b000000-0000-4000-8000-0000000000c1'::uuid,
   '7b000000-0000-4000-8000-00000000000b'::uuid,
   'messages_all', '7b000000-0000-4000-8000-0000000000e1'::uuid,
   now() + interval '25 minutes');

do $$
declare rows_for_b int;
begin
  perform public.api_claim_due_notifications(now(), 20);

  select count(*) into rows_for_b
    from public.pending_notifications
   where user_id = '7b000000-0000-4000-8000-00000000000b'::uuid;
  if rows_for_b is distinct from 1 then
    raise exception
      'ND-4: the other member''s batch was flushed early (% left)', rows_for_b;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- ND-5: the batch window is bounded.
--
-- A window of a day is not batching, it is a summary with the wrong name — and
-- a window of zero is immediate delivery pretending to be something else.
-- ---------------------------------------------------------------------------
do $$
begin
  begin
    insert into public.notification_prefs
      (user_id, company_id, batch_window_minutes)
    values ('7b000000-0000-4000-8000-00000000000a'::uuid,
            '7b000000-0000-4000-8000-0000000000c1'::uuid,
            1440);
    raise exception 'ND-5: a 24-hour "batch" window was accepted';
  exception
    when check_violation then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- ND-6: an absent delivery preference is an EMPTY OBJECT, not null.
--
-- Every existing member has one of these after this migration, and the code
-- reading it treats a missing category as "immediate". A null column would
-- make every reader handle two shapes for the same fact.
-- ---------------------------------------------------------------------------
do $$
declare shape jsonb;
begin
  insert into public.notification_prefs (user_id, company_id)
  values ('7b000000-0000-4000-8000-00000000000b'::uuid,
          '7b000000-0000-4000-8000-0000000000c1'::uuid);

  select delivery into shape
    from public.notification_prefs
   where user_id = '7b000000-0000-4000-8000-00000000000b'::uuid;

  if shape is distinct from '{}'::jsonb then
    raise exception 'ND-6: a fresh prefs row has delivery = %', shape;
  end if;
end $$;

insert into auth.users (id, email)
select ('7b000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
       'summary-' || n || '@test.local'
  from generate_series(1001, 1124) n;

update public.companies
   set timezone = 'America/Toronto'
 where id = '7b000000-0000-4000-8000-0000000000c1';

insert into public.notification_prefs
  (company_id, user_id, summary_at, quiet_timezone, push_enabled, summary_sent_on)
select '7b000000-0000-4000-8000-0000000000c1',
       ('7b000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
       case when n = 1121 then time '18:00' else time '07:30' end,
       case when n = 1122 then 'Mars/Olympus' end,
       n <> 1123,
       case when n = 1124 then date '2026-08-05' end
  from generate_series(1001, 1124) n;

do $$
declare
  v_now constant timestamptz := '2026-08-05T11:45:00Z';
  v_expected integer;
  v_claimed integer;
begin
  foreach v_expected in array array[50, 50, 20, 0] loop
    with due as (
      select * from public.api_due_daily_summaries(v_now, 50)
    ), claimed as (
      update public.notification_prefs p
         set summary_sent_on = due.summary_date
        from due
       where p.user_id = due.user_id and p.company_id = due.company_id
       returning p.user_id
    )
    select count(*) into v_claimed from claimed;
    if v_claimed is distinct from v_expected then
      raise exception 'Daily summaries claimed %, expected %', v_claimed, v_expected;
    end if;
  end loop;

  if has_function_privilege('authenticated',
       'public.api_due_daily_summaries(timestamptz,integer)', 'execute') then
    raise exception 'Daily summary candidates must be visible only to the worker';
  end if;
end $$;

do $$
declare
  v_company constant uuid := '7b000000-0000-4000-8000-0000000000c1';
  v_member constant uuid := '7b000000-0000-4000-8000-00000000000a';
  v_created constant timestamptz := '2026-08-05T17:05:00Z';
  v_first uuid;
  v_later uuid;
begin
  insert into public.notification_prefs (user_id, company_id, summary_at, quiet_timezone)
  values (v_member, v_company, time '17:00', 'America/Toronto')
  on conflict (user_id, company_id) do update
    set summary_at = excluded.summary_at, quiet_timezone = excluded.quiet_timezone, summary_sent_on = null;

  insert into public.pending_notifications (company_id, user_id, category, delivery_kind, created_at, deliver_at)
  values (v_company, v_member, 'voicemails', 'summary', v_created, v_created)
  returning id into v_first;

  if not exists (select 1 from public.pending_notifications where id = v_first and deliver_at = '2026-08-05T21:00:00Z') then
    raise exception 'Summary alert was not scheduled at the member''s preferred local time';
  end if;

  update public.notification_prefs set summary_sent_on = date '2026-08-05'
   where company_id = v_company and user_id = v_member;
  insert into public.pending_notifications (company_id, user_id, category, delivery_kind, created_at, deliver_at)
  values (v_company, v_member, 'voicemails', 'summary', v_created, v_created)
  returning id into v_later;

  if not exists (select 1 from public.pending_notifications where id = v_later and deliver_at = '2026-08-06T21:00:00Z') then
    raise exception 'Summary alert arrived after the day was claimed and was not scheduled tomorrow';
  end if;

  perform public.api_claim_due_notifications('2026-08-07T00:00:00Z', 20);
  if (select count(*) from public.pending_notifications where id in (v_first, v_later)) <> 2 then
    raise exception 'Batch flush consumed an alert held for a daily summary';
  end if;

  update public.notification_prefs set summary_at = null where company_id = v_company and user_id = v_member;
  if exists (select 1 from public.pending_notifications where id in (v_first, v_later) and delivery_kind <> 'batch') then
    raise exception 'Alerts stayed held after their summary was turned off';
  end if;

  update public.notification_prefs
     set summary_at = time '23:00', quiet_from = time '22:00', quiet_to = time '07:00',
         summary_sent_on = date '2026-08-04'
   where company_id = v_company and user_id = v_member;

  insert into public.pending_notifications (company_id, user_id, category, delivery_kind, created_at, deliver_at)
  values (v_company, v_member, 'voicemails', 'summary', v_created, v_created)
  returning id into v_later;

  if not exists (select 1 from public.pending_notifications where id = v_later and deliver_at = '2026-08-06T11:00:00Z') then
    raise exception 'Summary alert was not deferred until overnight quiet hours ended';
  end if;

  if exists (
    select 1 from public.api_due_daily_summaries('2026-08-06T10:30:00Z', 50) where user_id = v_member
  ) or not exists (
    select 1 from public.api_due_daily_summaries('2026-08-06T11:00:00Z', 50)
     where user_id = v_member and summary_date = date '2026-08-05'
  ) then
    raise exception 'The original summary date did not become due when overnight quiet hours ended';
  end if;
end $$;

do $$
declare
  v_company constant uuid := '7b000000-0000-4000-8000-0000000000c1';
  v_member constant uuid := '7b000000-0000-4000-8000-00000000000b';
  v_thread constant uuid := '7b000000-0000-4000-8000-0000000000e1';
  v_other_thread constant uuid := '7b000000-0000-4000-8000-0000000000e2';
  v_created constant timestamptz := '2026-08-05T02:15:00Z';
  v_quiet_id uuid;
  v_first constant uuid := gen_random_uuid();
  v_second constant uuid := gen_random_uuid();
  v_batch record;
begin
  delete from public.pending_notifications where company_id = v_company and user_id = v_member;
  insert into public.notification_prefs (company_id, user_id, quiet_from, quiet_to, quiet_timezone)
  values (v_company, v_member, time '22:00', time '07:00', 'America/Toronto')
  on conflict (user_id, company_id) do update set quiet_from = excluded.quiet_from,
    quiet_to = excluded.quiet_to, quiet_timezone = excluded.quiet_timezone;

  insert into public.pending_notifications
    (company_id, user_id, category, conversation_id, delivery_kind, created_at, deliver_at)
  values (v_company, v_member, 'missed_calls', v_other_thread, 'quiet', v_created, v_created)
  returning id into v_quiet_id;

  if not exists (select 1 from public.pending_notifications where id = v_quiet_id and deliver_at = '2026-08-05T11:00:00Z')
     or exists (select 1 from public.api_lease_notification_batches('2026-08-05T10:59:59Z', v_first) where user_id = v_member) then
    raise exception 'The catch-up alert became due before quiet hours ended';
  end if;

  update public.notification_prefs set quiet_from = null, quiet_to = null
   where company_id = v_company and user_id = v_member;
  insert into public.pending_notifications (company_id, user_id, category, conversation_id, deliver_at)
  values (v_company, v_member, 'messages_mine', v_thread, now()),
         (v_company, v_member, 'messages_all', v_thread, now() + interval '5 minutes');

  select * into v_batch from public.api_lease_notification_batches(now(), v_first) where user_id = v_member;
  if v_batch.notifications is distinct from 3 or v_batch.conversations is distinct from 1
     or v_batch.counts is distinct from '{"missed_calls":1,"messages_mine":1,"messages_all":1}'::jsonb then
    raise exception 'The leased digest did not count all three alerts as one batch';
  end if;

  if exists (select 1 from public.api_lease_notification_batches(now() + interval '1 minute', v_second) where user_id = v_member) then
    raise exception 'A second run took an active lease';
  end if;

  if not exists (select 1 from public.api_lease_notification_batches(now() + interval '4 minutes', v_second) where user_id = v_member) then
    raise exception 'A new run could not take an expired lease';
  end if;
  if public.api_consume_notification_batch(v_company, v_member, v_first) then
    raise exception 'An expired lease still had permission to send';
  end if;

  if not public.api_consume_notification_batch(v_company, v_member, v_second) then
    raise exception 'The active lease could not consume its batch';
  end if;
  if public.api_consume_notification_batch(v_company, v_member, v_second) then
    raise exception 'A consumed digest could be sent twice';
  end if;
end $$;

do $$
declare
  v_company constant uuid := '7b000000-0000-4000-8000-0000000000c1';
  v_thread constant uuid := '7b000000-0000-4000-8000-0000000000e1';
  v_session constant text := 'test-saved-voicemail';
begin
  if not public.api_insert_voicemail_event(v_company, v_thread, v_session, '+12125559701', 15, 'Hello.') then
    raise exception 'The first saved recording did not create a voicemail event';
  end if;
  if public.api_insert_voicemail_event(v_company, v_thread, v_session, '+12125559701', 15, 'Hello.') then
    raise exception 'A replay could notify members about the same saved recording';
  end if;
  if not exists (
    select 1 from public.conversation_events where conversation_id = v_thread
      and payload->>'call_session_id' = v_session and payload->>'transcript' = 'Hello.'
  ) then
    raise exception 'The saved recording did not preserve the transcript in the timeline';
  end if;
end $$;

do $$
begin
  if public.real_time_zone('America/Toronto') is distinct from 'America/Toronto' then
    raise exception 'A real time zone was refused';
  end if;
  if coalesce(public.real_time_zone('Mars/Base'), public.real_time_zone(''), public.real_time_zone(null)) is not null then
    raise exception 'A time zone that does not exist was taken for a real one';
  end if;
  if exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and prosrc ~ 'pg_timezone_names') then
    raise exception 'A function reads every time zone file: use real_time_zone';
  end if;
end $$;

rollback;
