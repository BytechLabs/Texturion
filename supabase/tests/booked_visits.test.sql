\set ON_ERROR_STOP on
begin;

create function pg_temp.booking(p_id uuid, p_task uuid, p_person uuid, p_at timestamptz, p_remove boolean default false)
returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object(
    'id', p_id, 'task_id', p_task, 'updated_at', null, 'assignee_id', p_person,
    'starts_at', p_at, 'ends_at', p_at + interval '4 hours',
    'remove', p_remove, 'locked', false, 'visit', false, 'confirm_address', false, 'reschedule', true))
$$;

create function pg_temp.save(p_company uuid, p_owner uuid, p_blocks jsonb, p_reminders jsonb default '[]') returns jsonb
language plpgsql as $$
declare
  v_saved jsonb := public.api_planner_save(p_company, p_owner, p_blocks, '[]', p_reminders);
begin
  if v_saved ->> 'outcome' is distinct from 'ok' then raise exception 'Could not save the booking: %', v_saved; end if;
  return public.texts_just_offered(p_company, p_owner) -> 0;
end;
$$;

-- What the customer has been told, as a reminder that already went out.
create function pg_temp.told(p_task uuid) returns void language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.scheduled_messages (company_id, conversation_id, task_id, origin, reminder_offset_minutes,
    body, send_at, clock_timezone, clock_source, expires_at, created_by)
  select company_id, conversation_id, id, 'reminder', 1440, 'See you soon', now(), 'America/Toronto', 'company',
    now() + interval '1 day', created_by_user_id from public.tasks where id = p_task
  returning id into v_id;
  update public.scheduled_messages set status = 'sent' where id = v_id;
end;
$$;

create function pg_temp.news(p_task uuid) returns text language sql as $$
  select body from public.scheduled_messages where task_id = p_task and origin = 'correction' and status = 'held'
$$;

do $$
declare
  owner_id uuid := gen_random_uuid();
  sam uuid := gen_random_uuid();
  company uuid := gen_random_uuid();
  line uuid := gen_random_uuid();
  customer uuid := gen_random_uuid();
  thread uuid := gen_random_uuid();
  task uuid := gen_random_uuid();
  loose_task uuid := gen_random_uuid();
  first_day uuid := gen_random_uuid();
  second_day uuid := gen_random_uuid();
  later_day uuid := gen_random_uuid();
  -- 9:00 AM in Toronto on a Monday, two to three weeks from now.
  monday timestamptz := (date_trunc('week', now() at time zone 'America/Toronto') + interval '21 days 9 hours')
    at time zone 'America/Toronto';
  outcome jsonb;
  news_id uuid;
  feed record;
begin
  insert into auth.users(id, email) values (owner_id, 'visit-owner@example.test'), (sam, 'visit-sam@example.test');
  insert into public.companies(id, name, owner_user_id, country, requested_area_code, aup_accepted_at, timezone,
    subscription_status, plan)
  values (company, 'Visit test', owner_id, 'CA', '416', now(), 'America/Toronto', 'active', 'starter');
  insert into public.company_members(company_id, user_id, role) values
    (company, owner_id, 'owner'), (company, sam, 'member');
  insert into public.phone_numbers(id, company_id, provisioning_key, country, number_e164, status)
  values (line, company, 'visit-line', 'CA', '+14165557190', 'active');
  insert into public.contacts(id, company_id, phone_e164, name) values (customer, company, '+14165559190', 'Ana');
  insert into public.conversations(id, company_id, contact_id, phone_number_id, status, last_message_at)
  values (thread, company, customer, line, 'open', now());
  insert into public.appointment_reminder_rules(company_id, offset_minutes, body, created_by)
  values (company, 1440, 'See you {job_day}', owner_id);
  insert into public.tasks(id, company_id, conversation_id, created_by_user_id, title, due_on) values
    (task, company, thread, owner_id, 'Paint the hall', (monday + interval '30 days')::date),
    (loose_task, company, null, owner_id, 'Order paint', null);
  update public.tasks set reminders_off = false where id = task;

  -- A booking is the appointment, and its other days don't move it.
  perform pg_temp.save(company, owner_id, pg_temp.booking(second_day, task, sam, monday + interval '1 day'));
  if (select visit_at from public.tasks where id = task) is distinct from monday + interval '1 day'
  then raise exception 'Booking a visit did not make it the appointment'; end if;
  if not exists (select 1 from public.calendar_reminder_replans where task_id = task and state = 'queued')
  then raise exception 'Booking a visit did not plan its reminders'; end if;
  perform pg_temp.save(company, owner_id, pg_temp.booking(first_day, task, sam, monday));
  if (select visit_at from public.tasks where id = task) is distinct from monday
  then raise exception 'An earlier day did not become the start of the visit'; end if;
  perform pg_temp.save(company, owner_id, pg_temp.booking(later_day, task, owner_id, monday + interval '4 days'));
  if (select visit_at from public.tasks where id = task) is distinct from monday
  then raise exception 'A later day moved the start of the visit'; end if;
  if (select t.confirmed_at from public.tasks t where t.id = task) is not null
    or (public.api_set_task_confirmation(company, task, owner_id, true) ->> 'outcome') is distinct from 'updated'
  then raise exception 'A booked visit could not be marked confirmed'; end if;

  -- Moving a visit nobody was told about is not news, and it needs confirming again.
  perform pg_temp.save(company, owner_id, pg_temp.booking(first_day, task, sam, monday + interval '2 hours'));
  if pg_temp.news(task) is not null then raise exception 'A customer who was told nothing was sent news'; end if;
  if (select confirmed_at from public.tasks where id = task) is not null
  then raise exception 'A confirmation followed the visit to another time'; end if;

  -- Put straight back it is the visit that was confirmed, also after one more move.
  perform pg_temp.save(company, owner_id, pg_temp.booking(first_day, task, sam, monday + interval '3 hours'));
  perform pg_temp.save(company, owner_id, pg_temp.booking(first_day, task, sam, monday));
  if (select t.confirmed_by from public.tasks t where t.id = task and t.confirmed_at is not null) is distinct from 'crew'
  then raise exception 'Undo of a moved visit lost its confirmation'; end if;

  -- Later on, or once a text went out, the customer has to be asked again.
  perform pg_temp.save(company, owner_id, pg_temp.booking(first_day, task, sam, monday + interval '2 hours'));
  update public.tasks t set moved_confirmation = jsonb_set(t.moved_confirmation, '{moved_at}', to_jsonb(now() - interval '11 minutes'))
   where t.id = task;
  perform pg_temp.save(company, owner_id, pg_temp.booking(first_day, task, sam, monday));
  if (select confirmed_at from public.tasks where id = task) is not null
  then raise exception 'An old confirmation came back with the visit'; end if;
  perform public.api_set_task_confirmation(company, task, owner_id, true);
  perform pg_temp.save(company, owner_id, pg_temp.booking(first_day, task, sam, monday + interval '2 hours'));
  update public.tasks t set moved_confirmation = jsonb_set(t.moved_confirmation, '{moved_at}', to_jsonb(now() - interval '1 minute'))
   where t.id = task;
  perform pg_temp.told(task);
  perform pg_temp.save(company, owner_id, pg_temp.booking(first_day, task, sam, monday));
  if (select confirmed_at from public.tasks where id = task) is not null
  then raise exception 'A confirmation came back after the customer was texted'; end if;
  delete from public.scheduled_messages where task_id = task;

  -- A reminder is planned from the visit, and the task says so.
  outcome := public.api_sync_task_reminders(company, task, owner_id, jsonb_build_array(jsonb_build_object(
    'offset_minutes', 1440, 'body', 'See you Monday', 'send_at', monday - interval '1 day')),
    'America/Toronto', 'company', monday);
  if outcome ->> 'added' is distinct from '1' then raise exception 'A booked visit got no reminder: %', outcome; end if;
  select public.task_reminder_state(t) into outcome from public.tasks t where t.id = task;
  if outcome ->> 'state' is distinct from 'queued' then raise exception 'The reminder is not shown: %', outcome; end if;
  perform pg_temp.save(company, owner_id, pg_temp.booking(first_day, task, sam, monday - interval '1 hour'));
  if exists (select 1 from public.scheduled_messages where task_id = task and status in ('pending', 'held'))
  then raise exception 'A reminder for the old time could still go out'; end if;
  perform pg_temp.save(company, owner_id, pg_temp.booking(first_day, task, sam, monday));

  -- Once the customer knows, moving it tells them, and putting it back says nothing.
  perform pg_temp.told(task);
  if (select advertised_due_at from public.scheduled_messages where task_id = task and status = 'sent') is distinct from monday
  then raise exception 'The reminder does not record the visit it was for'; end if;
  outcome := pg_temp.save(company, owner_id, pg_temp.booking(first_day, task, sam, monday + interval '90 minutes'));
  if outcome ->> 'recipient' is distinct from 'Ana' or outcome ->> 'body' is distinct from pg_temp.news(task)
  then raise exception 'The planner was not shown the news for the customer: %', outcome; end if;
  if pg_temp.news(task) is distinct from
    'Your appointment is now ' || to_char(monday at time zone 'America/Toronto', 'FMDay, FMMonth FMDD') || ' at 10:30 AM.'
  then raise exception 'The moved visit was described as: %', pg_temp.news(task); end if;
  perform pg_temp.save(company, owner_id, pg_temp.booking(first_day, task, sam, monday));
  if pg_temp.news(task) is not null then raise exception 'Undo still sent news'; end if;
  perform pg_temp.save(company, owner_id, pg_temp.booking(second_day, task, owner_id, monday + interval '2 days'));
  if pg_temp.news(task) is not null then raise exception 'A later day of the visit was sent as news'; end if;

  -- The news goes out when its turn comes, whatever the reminder settings say.
  perform pg_temp.save(company, owner_id, pg_temp.booking(first_day, task, sam, monday + interval '1 hour'));
  select id into news_id from public.scheduled_messages
    where task_id = task and origin = 'correction' and status = 'held';
  outcome := public.api_fire_scheduled_message(news_id, 1);
  if outcome ->> 'outcome' is distinct from 'gone' then raise exception 'The news went out by itself: %', outcome; end if;
  perform public.api_send_offered_texts(company, owner_id, jsonb_build_array(jsonb_build_object('id', news_id, 'send_at', now())));
  outcome := public.api_fire_scheduled_message(news_id, 1);
  if outcome ->> 'outcome' is distinct from 'fired' then raise exception 'The news did not go out: %', outcome; end if;
  -- It went after the reminder, which one transaction's clock can't tell.
  update public.scheduled_messages set updated_at = now() + interval '1 minute' where id = news_id;

  -- With every day taken off, the customer hears which visit is canceled, and not the due date.
  perform pg_temp.save(company, owner_id, pg_temp.booking(second_day, task, owner_id, monday, true)
    || pg_temp.booking(later_day, task, owner_id, monday, true) || pg_temp.booking(first_day, task, sam, monday, true));
  if (select visit_at from public.tasks where id = task) is not null
  then raise exception 'A task with no bookings still has a visit'; end if;
  if pg_temp.news(task) is distinct from
    'Your appointment on ' || to_char(monday at time zone 'America/Toronto', 'FMDay, FMMonth FMDD') || ' at 10:00 AM was canceled.'
  then raise exception 'The canceled visit was described as: %', pg_temp.news(task); end if;
  update public.scheduled_messages set status = 'canceled', canceled_at = now()
   where task_id = task and origin = 'correction' and status = 'held';

  -- A return visit starts once the first one is over, without a word to the customer.
  perform pg_temp.save(company, owner_id, pg_temp.booking(first_day, task, sam, now() - interval '20 hours')
    || pg_temp.booking(later_day, task, sam, monday));
  if (select visit_at from public.tasks where id = task) is distinct from monday
  then raise exception 'A past visit is still the appointment'; end if;
  update public.tasks set visit_at = now() - interval '20 hours' where id = task;
  update public.scheduled_messages set status = 'canceled', canceled_at = now()
   where task_id = task and status in ('pending', 'held');
  delete from public.scheduled_messages where task_id = task and origin = 'correction';
  update public.scheduled_messages set advertised_due_at = now() - interval '20 hours', advertised_due_on = null
   where task_id = task and status = 'sent';
  delete from public.calendar_reminder_replans where task_id = task;
  perform public.api_start_next_visits();
  if (select visit_at from public.tasks where id = task) is distinct from monday
    or not exists (select 1 from public.calendar_reminder_replans where task_id = task and state = 'queued')
  then raise exception 'The return visit did not take over'; end if;
  if pg_temp.news(task) is not null then raise exception 'The return visit was sent as a change: %', pg_temp.news(task); end if;

  -- The booking form turns reminders off and on with the booking.
  perform pg_temp.save(company, owner_id, pg_temp.booking(later_day, task, sam, monday),
    jsonb_build_array(jsonb_build_object('task_id', task, 'on', false)));
  if not (select reminders_off from public.tasks where id = task) then raise exception 'The reminder was not turned off'; end if;
  perform pg_temp.save(company, owner_id, pg_temp.booking(later_day, task, sam, monday),
    jsonb_build_array(jsonb_build_object('task_id', task, 'on', true)));
  if (select reminders_off from public.tasks where id = task) then raise exception 'The reminder was not turned on'; end if;

  -- Each person's calendar has the hours they are booked, or the due time of what they are only on.
  perform pg_temp.save(company, owner_id, pg_temp.booking(gen_random_uuid(), loose_task, sam, monday));
  perform public.set_task_assignees(company, loose_task, array[sam, owner_id], owner_id);
  update public.tasks set due_at = monday + interval '9 days' where id = loose_task;
  select * into feed from public.api_calendar_feed_tasks(company, sam, now()) f where f.id = loose_task;
  if (feed.due_at, feed.ends_at) is distinct from (monday, monday + interval '4 hours') or feed.booking_id is null
  then raise exception 'Sam''s calendar shows %', to_jsonb(feed); end if;
  select * into feed from public.api_calendar_feed_tasks(company, owner_id, now()) f where f.id = loose_task;
  if feed.due_at is distinct from monday + interval '9 days' or feed.booking_id is not null
  then raise exception 'The owner''s calendar shows %', to_jsonb(feed); end if;
end $$;

rollback;
