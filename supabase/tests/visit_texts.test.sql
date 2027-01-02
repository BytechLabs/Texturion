\set ON_ERROR_STOP on
begin;

create function pg_temp.save(p_company uuid, p_owner uuid, p_task uuid, p_booking uuid, p_at timestamptz,
  p_text boolean default false, p_remove boolean default false)
returns jsonb language plpgsql as $$
declare
  v_saved jsonb := public.api_planner_save(p_company, p_owner, jsonb_build_array(jsonb_build_object(
    'id', p_booking, 'task_id', p_task, 'updated_at', null, 'assignee_id', p_owner, 'starts_at', p_at,
    'ends_at', p_at + interval '2 hours', 'remove', p_remove, 'locked', false, 'visit', false,
    'confirm_address', false, 'reschedule', true)), '[]', '[]',
    case when p_text then jsonb_build_array(jsonb_build_object('task_id', p_task,
      'clock_timezone', 'America/Toronto', 'clock_source', 'company')) else '[]' end);
begin
  if v_saved ->> 'outcome' is distinct from 'ok' then raise exception 'Could not save the booking: %', v_saved; end if;
  return v_saved;
end;
$$;

create function pg_temp.waiting(p_task uuid) returns text language sql as $$
  select string_agg(body, ' | ') from public.scheduled_messages
   where task_id = p_task and origin = 'correction' and status = 'held' and needs_yes
$$;

create function pg_temp.expect(p_what text, p_found text, p_wanted text) returns void language plpgsql as $$
begin
  if p_found is distinct from p_wanted then
    raise exception '%: expected "%", found "%"', p_what, p_wanted, p_found;
  end if;
end;
$$;

do $$
declare
  owner_id uuid := gen_random_uuid();
  company uuid := gen_random_uuid();
  line uuid := gen_random_uuid();
  ana uuid := gen_random_uuid();
  marc uuid := gen_random_uuid();
  ana_thread uuid := gen_random_uuid();
  marc_thread uuid := gen_random_uuid();
  hall uuid := gen_random_uuid();
  stairs uuid := gen_random_uuid();
  porch uuid := gen_random_uuid();
  hall_visit uuid := gen_random_uuid();
  stairs_visit uuid := gen_random_uuid();
  porch_visit uuid := gen_random_uuid();
  fence uuid := gen_random_uuid();
  shed uuid := gen_random_uuid();
  back uuid := gen_random_uuid();
  -- When somebody got there this morning.
  arrived timestamptz := date_trunc('hour', now()) - interval '2 hours';
  -- 9:00 AM in Toronto on a Monday, two to three weeks from now.
  monday timestamptz := (date_trunc('week', now() at time zone 'America/Toronto') + interval '21 days 9 hours')
    at time zone 'America/Toronto';
  saved jsonb;
  told text;
  late_task uuid;
begin
  insert into auth.users(id, email) values (owner_id, 'visit-text-owner@example.test');
  insert into public.companies(id, name, owner_user_id, country, requested_area_code, aup_accepted_at, timezone,
    subscription_status, plan)
  values (company, 'Harbour Painting', owner_id, 'CA', '416', now(), 'America/Toronto', 'active', 'starter');
  insert into public.company_members(company_id, user_id, role) values (company, owner_id, 'owner');
  insert into public.phone_numbers(id, company_id, provisioning_key, country, number_e164, status)
  values (line, company, 'visit-text-line', 'CA', '+14165557191', 'active');
  insert into public.contacts(id, company_id, phone_e164, name, locale) values
    (ana, company, '+14165559191', 'Ana', null), (marc, company, '+15145559191', 'Marc', 'fr-CA');
  insert into public.conversations(id, company_id, contact_id, phone_number_id, status, last_message_at) values
    (ana_thread, company, ana, line, 'open', now()), (marc_thread, company, marc, line, 'open', now());
  insert into public.tasks(id, company_id, conversation_id, created_by_user_id, title) values
    (hall, company, ana_thread, owner_id, 'Paint the hall'),
    (stairs, company, marc_thread, owner_id, 'Paint the stairs'),
    (porch, company, ana_thread, owner_id, 'Paint the porch'),
    (fence, company, ana_thread, owner_id, 'Paint the fence'),
    (shed, company, ana_thread, owner_id, 'Paint the shed');

  -- Nobody hears about a booking unless the form asked for it.
  saved := pg_temp.save(company, owner_id, hall, hall_visit, monday);
  perform pg_temp.expect('a booking without a text', pg_temp.waiting(hall), null);

  saved := pg_temp.save(company, owner_id, hall, hall_visit, monday + interval '1 day', p_text => true);
  told := 'You''re booked with Harbour Painting for ' || public.appointment_words(monday + interval '1 day', null,
    'America/Toronto', false) || '. Reply here if you need a different time.';
  perform pg_temp.expect('a booked visit', pg_temp.waiting(hall), told);
  perform pg_temp.expect('who is told', public.texts_just_offered(company, owner_id) -> 0 ->> 'recipient', 'Ana');

  -- Saving again without moving the visit doesn't bring back a text somebody stopped.
  update public.scheduled_messages set status = 'canceled', canceled_at = now() where task_id = hall and status = 'held';
  perform pg_temp.save(company, owner_id, hall, gen_random_uuid(), monday + interval '2 days', p_text => true);
  perform pg_temp.expect('a stopped text', pg_temp.waiting(hall), null);

  saved := pg_temp.save(company, owner_id, stairs, stairs_visit, monday, p_text => true);
  perform pg_temp.expect('a French customer', pg_temp.waiting(stairs),
    'Votre rendez-vous avec Harbour Painting est le ' || public.appointment_words(monday, null, 'America/Toronto', true)
    || '. Répondez à ce texto si ce moment ne vous convient pas.');

  -- Moved before it was told, by dragging: one text, with the new time.
  perform pg_temp.save(company, owner_id, stairs, stairs_visit, monday + interval '1 day');
  perform pg_temp.expect('a visit moved before its text went',
    (pg_temp.waiting(stairs) like '%' || public.appointment_words(monday + interval '1 day', null, 'America/Toronto', true) || '%')::text,
    'true');

  -- Taking it off the schedule stops the text, and Undo knows to ask for it again.
  saved := pg_temp.save(company, owner_id, stairs, stairs_visit, monday, p_remove => true);
  perform pg_temp.expect('a removed visit', pg_temp.waiting(stairs), null);
  perform pg_temp.expect('the text Undo brings back', saved -> 'stopped_texts' ->> 0, stairs::text);

  -- Undoing a move asks nothing, when nothing was being asked before it.
  perform pg_temp.save(company, owner_id, hall, hall_visit, monday + interval '3 days', p_text => true);
  perform public.api_planner_save(company, owner_id, jsonb_build_array(jsonb_build_object(
    'id', hall_visit, 'task_id', hall, 'updated_at', null, 'assignee_id', owner_id, 'starts_at', monday,
    'ends_at', monday + interval '2 hours', 'remove', false, 'locked', false, 'visit', false,
    'confirm_address', false, 'reschedule', true)), '[]', '[]', jsonb_build_array(jsonb_build_object('task_id', hall, 'off', true)));
  perform pg_temp.expect('a move that was undone', pg_temp.waiting(hall), null);

  -- Once told, a customer hears about a change instead, and only once.
  perform pg_temp.save(company, owner_id, stairs, stairs_visit, monday, p_text => true);
  update public.scheduled_messages set status = 'sent', approved_at = now() where task_id = stairs and status = 'held';
  saved := pg_temp.save(company, owner_id, stairs, stairs_visit, monday + interval '1 day', p_text => true);
  perform pg_temp.expect('a visit moved after its text went', pg_temp.waiting(stairs),
    'Votre rendez-vous est maintenant le '
    || public.appointment_words(monday + interval '1 day', null, 'America/Toronto', true) || '.');
  saved := public.api_planner_save(company, owner_id, jsonb_build_array(jsonb_build_object(
    'id', stairs_visit, 'task_id', stairs, 'updated_at', null, 'assignee_id', owner_id, 'starts_at', monday + interval '2 days',
    'ends_at', monday + interval '50 hours', 'remove', false, 'locked', false, 'visit', false,
    'confirm_address', false, 'reschedule', true)), '[]', jsonb_build_array(jsonb_build_object('task_id', stairs, 'on', false)));
  perform pg_temp.expect('a change with the text turned off', pg_temp.waiting(stairs), null);
  perform pg_temp.save(company, owner_id, stairs, stairs_visit, monday, p_text => true);
  perform pg_temp.expect('a visit put back where they were told', pg_temp.waiting(stairs), null);

  -- A text about a visit that has started is no use.
  perform pg_temp.save(company, owner_id, porch, porch_visit, now() - interval '5 minutes', p_text => true);
  perform pg_temp.expect('a text too late', pg_temp.waiting(porch), null);

  -- Running late is offered in those words, whether they were told a time before or never.
  foreach late_task in array array[porch, stairs] loop
    perform public.api_planner_save(company, owner_id, jsonb_build_array(jsonb_build_object(
      'id', case when late_task = stairs then stairs_visit else porch_visit end, 'task_id', late_task, 'updated_at', null,
      'assignee_id', owner_id, 'starts_at', monday + interval '90 minutes', 'ends_at', monday + interval '3 hours', 'remove', false,
      'locked', false, 'visit', false, 'confirm_address', false, 'reschedule', true)), '[]', '[]',
      jsonb_build_array(jsonb_build_object('task_id', late_task,
        'clock_timezone', 'America/Toronto', 'clock_source', 'company', 'late', true)));
  end loop;
  perform pg_temp.expect('running late, never told a time', pg_temp.waiting(porch),
    'Harbour Painting is running late, sorry. Your appointment is now at about 10:30 AM. Reply here if you need a different time.');
  perform pg_temp.expect('running late, told another time', pg_temp.waiting(stairs),
    'Harbour Painting a du retard, toutes nos excuses. Votre rendez-vous est maintenant vers 10 h 30. '
    || 'Répondez à ce texto si ce moment ne vous convient pas.');

  -- Somebody pressed "Don't send", and the customer still expects them earlier. The text can be had again, once.
  perform pg_temp.expect('a text that waits is the one', public.api_offer_late_text(company, owner_id, porch, 'America/Toronto', 'company')
    -> 0 ->> 'id', (select id::text from public.scheduled_messages where task_id = porch and status = 'held'));
  foreach late_task in array array[porch, stairs] loop
    update public.scheduled_messages set status = 'canceled', canceled_at = now() where task_id = late_task and status = 'held';
    saved := public.api_offer_late_text(company, owner_id, late_task, 'America/Toronto', 'company');
    perform pg_temp.expect('the text that came back', saved -> 0 ->> 'body', pg_temp.waiting(late_task));
  end loop;
  perform pg_temp.expect('a text that came back', pg_temp.waiting(porch),
    'Harbour Painting is running late, sorry. Your appointment is now at about 10:30 AM. Reply here if you need a different time.');
  perform pg_temp.expect('a French text that came back', saved -> 0 ->> 'body',
    'Harbour Painting a du retard, toutes nos excuses. Votre rendez-vous est maintenant vers 10 h 30. '
    || 'Répondez à ce texto si ce moment ne vous convient pas.');
  update public.scheduled_messages set status = 'pending', approved_at = now(), approved_by = owner_id where task_id = porch and status = 'held';
  perform pg_temp.expect('a text on its way', public.api_offer_late_text(company, owner_id, porch, 'America/Toronto', 'company')::text, '[]');
  perform pg_temp.expect('somebody who may not text them', public.api_offer_late_text(company, gen_random_uuid(), stairs, 'America/Toronto', 'company')::text, '[]');
  perform pg_temp.expect('another workspace', public.api_offer_late_text(gen_random_uuid(), owner_id, stairs, 'America/Toronto', 'company')::text, '[]');

  -- Coming back is a visit of its own, however soon. It isn't news about the one they were told of.
  insert into public.task_schedule_blocks(id, company_id, task_id, assignee_id, starts_at, ends_at, booked_at)
  values (gen_random_uuid(), company, fence, owner_id, arrived, arrived + interval '6 hours', now() - interval '5 days');
  perform public.refresh_task_visits(company, array[fence], owner_id);
  insert into public.scheduled_messages(company_id, conversation_id, task_id, origin, reminder_offset_minutes,
    body, send_at, clock_timezone, clock_source, expires_at, created_by)
  values (company, ana_thread, fence, 'reminder', 1440, 'See you soon', now(), 'America/Toronto', 'company',
    now() + interval '1 day', owner_id);
  update public.scheduled_messages set status = 'sent' where task_id = fence;
  perform pg_temp.save(company, owner_id, fence, back, arrived + interval '1 day');
  perform pg_temp.expect('coming back, with the text left out', pg_temp.waiting(fence), null);
  perform pg_temp.expect('the next visit', (select (visit_at - arrived)::text from public.tasks where id = fence), '1 day');
  perform pg_temp.save(company, owner_id, fence, back, arrived, p_remove => true);
  saved := pg_temp.save(company, owner_id, fence, back, arrived + interval '2 days', p_text => true);
  perform pg_temp.expect('coming back', pg_temp.waiting(fence), 'You''re booked with Harbour Painting for '
    || public.appointment_words(arrived + interval '2 days', null, 'America/Toronto', false) || '. Reply here if you need a different time.');
  perform pg_temp.save(company, owner_id, fence, back, arrived + interval '3 days');
  perform pg_temp.expect('coming back on another day', pg_temp.waiting(fence), 'You''re booked with Harbour Painting for '
    || public.appointment_words(arrived + interval '3 days', null, 'America/Toronto', false) || '. Reply here if you need a different time.');
  perform pg_temp.save(company, owner_id, fence, back, arrived, p_remove => true);
  perform pg_temp.expect('not coming back after all', pg_temp.waiting(fence), null);

  -- One more day at the end of a job that is still going is none.
  insert into public.task_schedule_blocks(id, company_id, task_id, assignee_id, starts_at, ends_at, booked_at)
  select gen_random_uuid(), company, shed, owner_id, at, at + interval '6 hours', now() - interval '5 days'
    from unnest(array[arrived, arrived + interval '1 day']) at;
  perform public.refresh_task_visits(company, array[shed], owner_id);
  saved := pg_temp.save(company, owner_id, shed, gen_random_uuid(), arrived + interval '2 days', p_text => true);
  perform pg_temp.expect('one more day', pg_temp.waiting(shed), null);
  perform pg_temp.expect('the same visit', (select (visit_at - arrived)::text from public.tasks where id = shed), '00:00:00');
  if (select (t ->> 'next_visit_starts')::timestamptz from jsonb_array_elements(
      public.api_dispatch_read(company, owner_id, current_date, 14, null) -> 'tasks') t where t ->> 'id' = shed::text)
    is distinct from arrived + interval '1 day' then raise exception 'The booking form cannot tell what they hear about'; end if;
  -- The three days of it are what the Planner offers again a week later, and not the week after that.
  if (select string_agg(t ->> 'days_before', ' ' order by day) from generate_series(0, 14, 7) as days(day),
      jsonb_array_elements(public.api_dispatch_read(company, owner_id, (arrived - interval '1 day')::date + day, 14, null) -> 'tasks') t
      where t ->> 'id' = shed::text)
    is distinct from '0 3 0' then raise exception 'The Planner cannot tell which jobs go on'; end if;

  if (select t -> 'customer_text' ->> 'customer' from jsonb_array_elements(
      public.api_dispatch_read(company, owner_id, monday::date, 14, null) -> 'tasks') t where t ->> 'id' = hall::text)
    is distinct from 'Ana' then raise exception 'The booking form has no customer to text'; end if;
  insert into public.opt_outs(company_id, phone_e164, source) values (company, '+14165559191', 'manual');
  if (select t -> 'customer_text' from jsonb_array_elements(
      public.api_dispatch_read(company, owner_id, monday::date, 14, null) -> 'tasks') t where t ->> 'id' = hall::text)
    is distinct from 'null' then raise exception 'A customer who opted out can be texted'; end if;

  -- The Planner still says whose visit it is, and where.
  update public.tasks set addr_street = ' 1214 Cypress Ave ', addr_city = 'San Rafael' where id = hall;
  if (select concat_ws(', ', t ->> 'customer', t ->> 'street') from jsonb_array_elements(
      public.api_dispatch_read(company, owner_id, monday::date, 14, null) -> 'tasks') t where t ->> 'id' = hall::text)
    is distinct from 'Ana, 1214 Cypress Ave' then raise exception 'A visit does not say whose it is and where'; end if;
end $$;

rollback;
