\set ON_ERROR_STOP on
begin;

-- D277: a customer answers with the number of the time they want. It books that
-- time, once, and can't do anything else.
create function pg_temp.pick(company uuid, conversation uuid, message uuid, number integer) returns jsonb language sql as $$
  select public.api_pick_visit_time(company, conversation, message, number, now(), true, now(), 'America/Toronto', 'company');
$$;

do $$
declare
  owner_id uuid := gen_random_uuid();
  sam uuid := gen_random_uuid();
  gone uuid := gen_random_uuid();
  company uuid := gen_random_uuid();
  other uuid := gen_random_uuid();
  line uuid;
  contact uuid := gen_random_uuid();
  conversation uuid := gen_random_uuid();
  task uuid := gen_random_uuid();
  elsewhere uuid := gen_random_uuid();
  asked uuid;
  refused uuid;
  answer uuid;
  offer uuid;
  later timestamptz := date_trunc('hour', now()) + interval '2 days';
  times jsonb;
  result jsonb;
  texts integer;
  n integer;
  second uuid := gen_random_uuid();
  newer uuid;
begin
  times := jsonb_build_array(
    jsonb_build_object('starts_at', now() + interval '90 minutes', 'ends_at', now() + interval '3 hours', 'booked_text', 'Booked: the first'),
    jsonb_build_object('starts_at', later, 'ends_at', later + interval '2 hours', 'booked_text', 'Booked: the second'));
  insert into auth.users(id, email) values (owner_id, 'offer-owner@example.test'), (sam, 'offer-sam@example.test'), (gone, 'offer-gone@example.test');
  insert into public.companies(id, name, owner_user_id, country, requested_area_code, aup_accepted_at, subscription_status, plan)
  values (company, 'Offers', owner_id, 'CA', '416', now(), 'active', 'starter'), (other, 'Elsewhere', owner_id, 'CA', '416', now(), 'active', 'starter');
  insert into public.company_members(company_id, user_id, role, deactivated_at)
  values (company, owner_id, 'owner', null), (company, sam, 'member', null), (company, gone, 'member', now()), (other, owner_id, 'owner', null);
  insert into public.phone_numbers(company_id, country, status, provisioning_key) values (company, 'CA', 'active', gen_random_uuid()::text) returning id into line;
  insert into public.contacts(id, company_id, phone_e164) values (contact, company, '+14165550148');
  insert into public.conversations(id, company_id, contact_id, contact_phone_e164, phone_number_id)
  values (conversation, company, contact, '+14165550148', line);
  insert into public.tasks(id, company_id, conversation_id, title, created_by_user_id) values
    (task, company, conversation, 'Water heater', owner_id), (elsewhere, company, conversation, 'Faucet', owner_id);
  insert into public.messages(company_id, conversation_id, direction, body, status, segments, sent_by_user_id, created_at)
  values (company, conversation, 'outbound', 'Reply 1 or 2', 'sent', 1, owner_id, now() - interval '1 hour') returning id into asked;
  insert into public.messages(company_id, conversation_id, direction, body, status, segments)
  values (company, conversation, 'inbound', '2', 'received', 1) returning id into answer;

  -- The task a rating will be asked about, done while the times were out.
  insert into public.job_ratings(company_id, task_id, conversation_id, contact_id) values (company, elsewhere, conversation, contact);
  if public.api_record_job_rating(company, conversation, 2::smallint) ->> 'outcome' is distinct from 'nothing_asked'
  then raise exception 'A number was taken as a rating nobody asked for'; end if;

  result := pg_temp.pick(company, conversation, answer, 2);
  if result ->> 'outcome' is distinct from 'not_asked' then raise exception 'A number nobody asked for did something: %', result; end if;

  offer := gen_random_uuid();
  if public.api_open_visit_offer(offer, other, owner_id, task, times, array[]::uuid[], '{}', now() + interval '3 days') <> 'not_found'
  then raise exception 'One workspace offered times for the task of another'; end if;
  if public.api_open_visit_offer(offer, company, owner_id, task, times, array[gone], '{}', now() + interval '3 days') <> 'assignee'
  then raise exception 'Somebody who left was offered'; end if;
  if public.api_open_visit_offer(offer, company, owner_id, task, times, array[sam], '{}', now() + interval '3 days') <> 'ok'
  then raise exception 'The times could not be offered'; end if;
  if pg_temp.pick(company, conversation, answer, 2) ->> 'outcome' is distinct from 'not_asked'
  then raise exception 'An offer nobody was texted was answered'; end if;

  -- What is offered to one customer is taken for the next.
  if public.api_open_visit_offer(second, company, owner_id, elsewhere, times, array[sam], '{}', now() + interval '3 days') <> 'taken'
    or public.api_open_visit_offer(second, company, owner_id, elsewhere, times, array[sam], array[2], now() + interval '3 days') <> 'taken'
  then raise exception 'One hour was offered twice without a word'; end if;
  if public.api_open_visit_offer(second, company, owner_id, elsewhere, times, array[sam], array[1, 2], now() + interval '3 days') <> 'ok'
  then raise exception 'An hour somebody chose anyway was refused'; end if;

  if public.api_send_visit_offer(company, offer, answer) then raise exception 'A text of theirs carried our times'; end if;
  insert into public.messages(company_id, conversation_id, direction, body, status, segments, sent_by_user_id, idempotency_key)
  values (company, conversation, 'outbound', 'Reply 1 or 2', 'queued', 1, owner_id, 'visit-offer:' || other) returning id into refused;
  if public.api_send_visit_offer(company, other, refused) then raise exception 'An offer that is not there was sent'; end if;
  if (select m.status from public.messages m where m.id = refused) <> 'failed'
  then raise exception 'A text nobody can answer stays waiting to go out'; end if;
  -- One offer at a time for a customer, so a number has one meaning.
  if not public.api_send_visit_offer(company, second, asked) or not public.api_send_visit_offer(company, offer, asked)
  then raise exception 'The text was not taken'; end if;
  update public.visit_offers set created_at = now() - interval '1 minute' where id = second;
  if (select array_agg(o.id) from public.api_visit_offers(company) o) is distinct from array[offer]
  then raise exception 'The same number stands for two times'; end if;
  delete from public.visit_offers where id = second;

  if pg_temp.pick(other, conversation, answer, 2) ->> 'outcome' is distinct from 'not_asked' then raise exception 'Another workspace answered'; end if;
  if pg_temp.pick(company, conversation, asked, 2) ->> 'outcome' is distinct from 'not_asked' then raise exception 'Our own text answered'; end if;
  if public.api_pick_visit_time(company, conversation, answer, 2, now() - interval '2 hours', true, now(), 'America/Toronto', 'company')
    ->> 'outcome' is distinct from 'not_asked' then raise exception 'A number written before the times were sent picked one'; end if;
  update public.messages set source = 'widget' where id = answer;
  if pg_temp.pick(company, conversation, answer, 2) ->> 'outcome' is distinct from 'not_asked' then raise exception 'The website form picked a time'; end if;
  update public.messages set source = 'carrier' where id = answer;
  insert into public.blocked_senders(company_id, phone_e164) values (company, '+14165550148');
  if pg_temp.pick(company, conversation, answer, 2) ->> 'outcome' is distinct from 'not_asked' then raise exception 'A blocked sender picked a time'; end if;
  delete from public.blocked_senders where company_id = company;
  insert into public.opt_outs(company_id, phone_e164, source, revoked_at) values (company, '+14165550148', 'stop_keyword', now());
  if pg_temp.pick(company, conversation, answer, 2) ->> 'outcome' is distinct from 'not_asked' then raise exception 'An offer came back after an opt-out'; end if;
  delete from public.opt_outs where opt_outs.company_id = company;
  insert into public.messages(company_id, conversation_id, direction, body, status, segments, sent_by_user_id, created_at)
  values (company, conversation, 'outbound', 'Reply 1 or 2', 'failed', 1, owner_id, now() - interval '1 hour') returning id into refused;
  update public.visit_offers set message_id = refused where id = offer;
  if pg_temp.pick(company, conversation, answer, 2) ->> 'outcome' is distinct from 'not_asked' or exists (select 1 from public.api_visit_offers(company))
  then raise exception 'Times that never arrived were picked'; end if;
  update public.visit_offers set message_id = asked where id = offer;
  for n in select unnest(array[0, 3, -1]) loop
    if pg_temp.pick(company, conversation, answer, n) ->> 'outcome' is distinct from 'not_offered' then raise exception '% can be picked', n; end if;
  end loop;

  -- What can't be booked by itself waits for somebody to look: too soon, over, asked something else since, switched off.
  for n in 1..4 loop
    insert into public.messages(company_id, conversation_id, direction, body, status, segments, sent_by_user_id)
    values (company, conversation, 'outbound', 'How many bathrooms?', case when n = 3 then 'sent' else 'failed' end::public.message_status, 1, owner_id);
    update public.visit_offers set expires_at = now() + case when n = 2 then interval '-1 second' else interval '1 day' end where id = offer;
    result := public.api_pick_visit_time(company, conversation, answer, case when n = 1 then 1 else 2 end, now(), n <> 4, now(), 'America/Toronto', 'company');
    if result ->> 'outcome' is distinct from 'look' or (select o.picked from public.api_visit_offers(company) o) is distinct from (case when n = 1 then 1 else 2 end)
    then raise exception 'Case % was not kept for the crew: %', n, result; end if;
    if pg_temp.pick(company, conversation, answer, 2) ->> 'outcome' is distinct from 'look' then raise exception 'The same text did something else the second time'; end if;
    update public.visit_offers set closed_at = null, picked = null, picked_message_id = null, alerts = 0, expires_at = now() + interval '1 day' where id = offer;
    delete from public.messages where conversation_id = conversation and body = 'How many bathrooms?';
  end loop;
  if exists (select 1 from public.task_schedule_blocks where company_id = company) then raise exception 'Something was booked already'; end if;

  -- A number that is read late, after they wrote something else.
  update public.messages set created_at = now() - interval '2 minutes' where id = answer;
  insert into public.messages(company_id, conversation_id, direction, body, status, segments, created_at)
  values (company, conversation, 'inbound', 'Sorry, neither works', 'received', 1, now() - interval '1 minute');
  if pg_temp.pick(company, conversation, answer, 2) ->> 'outcome' is distinct from 'look' then raise exception 'It was booked over a changed mind'; end if;
  update public.visit_offers set closed_at = null, picked = null, picked_message_id = null, alerts = 0 where id = offer;
  delete from public.messages where conversation_id = conversation and body = 'Sorry, neither works';

  -- A number they wrote before they got newer times is about the ones they had.
  second := gen_random_uuid();
  insert into public.messages(company_id, conversation_id, direction, body, status, segments, sent_by_user_id, created_at, idempotency_key)
  values (company, conversation, 'outbound', 'Reply 1 or 2', 'sent', 1, owner_id, now() - interval '1 minute', 'visit-offer:' || second) returning id into newer;
  if public.api_open_visit_offer(second, company, owner_id, elsewhere, times, array[]::uuid[], '{}', now() + interval '3 days') <> 'ok'
    or not public.api_send_visit_offer(company, second, newer) then raise exception 'Newer times could not be offered'; end if;
  result := public.api_pick_visit_time(company, conversation, answer, 2, now() - interval '2 minutes', true, now(), 'America/Toronto', 'company');
  if (result ->> 'outcome', result ->> 'offer_id') is distinct from ('look', offer::text) then raise exception 'The number went to times they had not read: %', result; end if;
  delete from public.visit_offers where id = second;
  delete from public.messages where id = newer;
  update public.visit_offers set closed_at = null, picked = null, picked_message_id = null, alerts = 0 where id = offer;

  -- The work was started yesterday, and reminders are off. This is still an appointment of its own, and they hear about it.
  insert into public.task_schedule_blocks(id, company_id, task_id, assignee_id, starts_at, ends_at, booked_at)
  values (gen_random_uuid(), company, task, sam, now() - interval '5 hours', now() - interval '3 hours', now() - interval '1 day');
  perform public.refresh_task_visits(company, array[task], owner_id);
  update public.tasks set reminders_off = true where id = task;
  insert into public.member_time_off(company_id, user_id, starts_on, ends_on, created_by_user_id) values (company, sam, current_date, current_date + 10, owner_id);

  -- Whoever left in the meantime isn't sent, and nobody has to have stayed for it to work.
  update public.visit_offers set assignee_ids = array[gone, sam], created_by = gone where id = offer;
  result := pg_temp.pick(company, conversation, answer, 2);
  if (result ->> 'outcome', result ->> 'task_id', result ->> 'clash') is distinct from ('booked', task::text, 'true')
  then raise exception 'It was not booked: %', result; end if;
  if (select array_agg(b.assignee_id) from public.task_schedule_blocks b where b.task_id = task and b.starts_at = later) is distinct from array[sam]
  then raise exception 'The wrong people go'; end if;
  if exists (select 1 from public.task_schedule_blocks where task_id = elsewhere) then raise exception 'Another task was booked'; end if;
  if (select (t.confirmed_by, t.visit_at) from public.tasks t where t.id = task) is distinct from ('customer'::text, later)
  then raise exception 'The task does not say that the customer agreed'; end if;
  if not (select t.reminders_off from public.tasks t where t.id = task) then raise exception 'Reminders the crew switched off are on again'; end if;
  if result ->> 'told' is distinct from 'false' or result ->> 'nobody' is distinct from 'false' then raise exception 'The crew is not told: %', result; end if;
  if public.api_end_visit_offer(company, offer) then raise exception 'A booked offer was ended'; end if;
  if exists (select 1 from public.task_events e where e.task_id = task and e.kind <> 'created' and e.actor_user_id is not null)
  then raise exception 'The history says somebody on the crew did it'; end if;

  result := pg_temp.pick(company, conversation, answer, 2);
  if (result ->> 'outcome', result ->> 'again') is distinct from ('booked', 'true') then raise exception 'The same text was read twice: %', result; end if;
  select count(*) into texts from public.scheduled_messages s where s.task_id = task and s.status = 'pending' and s.is_answer and not s.needs_yes and s.held_reason is null and s.held_at is null and s.body = 'Booked: the second';
  if texts <> 1 or (select count(*) from public.scheduled_messages s where s.task_id = task) <> 1 then raise exception 'The customer hears % times', texts; end if;
  insert into public.messages(company_id, conversation_id, direction, body, status, segments)
  values (company, conversation, 'inbound', '1', 'received', 1) returning id into answer;
  result := pg_temp.pick(company, conversation, answer, 2);
  if (result ->> 'outcome', result ->> 'again') is distinct from ('booked', 'true') then raise exception 'The same number again was read as a change: %', result; end if;
  if pg_temp.pick(company, conversation, answer, 1) ->> 'outcome' is distinct from 'already' or (select count(*) from public.task_schedule_blocks where task_id = task and starts_at > now()) <> 1
  then raise exception 'A second answer moved the visit'; end if;
  select count(*) filter (where pg_temp.pick(company, conversation, answer, 1) ->> 'told' = 'false') into n from generate_series(1, 9);
  if n <> 1 then raise exception 'The crew was alerted right away about % more answers', n; end if;
  insert into public.messages(company_id, conversation_id, direction, body, status, segments, sent_by_user_id)
  values (company, conversation, 'outbound', 'How many bathrooms?', 'sent', 1, owner_id);
  if pg_temp.pick(company, conversation, answer, 1) ->> 'outcome' is distinct from 'not_offered' then raise exception 'A number about something else was read as a time'; end if;

  -- They were told, so whoever changes it is asked to tell them.
  update public.scheduled_messages set status = 'sent' where task_id = task;
  update public.task_schedule_blocks set starts_at = later + interval '1 day', ends_at = later + interval '26 hours' where task_id = task and starts_at = later;
  perform public.refresh_task_visits(company, array[task], owner_id);
  if (select count(*) from public.scheduled_messages s where s.task_id = task and s.status = 'held' and s.needs_yes and s.origin = 'correction') <> 1
  then raise exception 'Nobody is asked to tell the customer that the visit moved'; end if;
  perform public.api_send_offered_texts(company, owner_id, (select jsonb_agg(jsonb_build_object('id', s.id, 'send_at', now()))
    from public.scheduled_messages s where s.task_id = task and s.status = 'held'));
  -- It went after the first text, which one transaction's clock can't tell.
  update public.scheduled_messages set status = 'sent', updated_at = now() + interval '1 minute' where task_id = task and status = 'pending';
  delete from public.task_schedule_blocks where task_id = task and starts_at > now();
  perform public.refresh_task_visits(company, array[task], owner_id);
  if (select s.body from public.scheduled_messages s where s.task_id = task and s.status = 'held' and s.origin = 'correction') is distinct from
    'Your appointment on ' || public.appointment_words(later + interval '1 day', null, 'America/Toronto', false) || ' was canceled.'
  then raise exception 'The customer reads another day than the one they were last told'; end if;
  perform public.api_drop_offered_texts(company, owner_id, array(select s.id from public.scheduled_messages s where s.task_id = task and s.status = 'held'));
  delete from public.messages where conversation_id = conversation and body = 'How many bathrooms?';
  result := pg_temp.pick(company, conversation, answer, 1);
  if result ->> 'outcome' is distinct from 'nothing' then raise exception 'The crew reads that something is booked: %', result; end if;

  -- Times that were given away don't go out again.
  update public.visit_offers set message_id = refused where id = offer;
  if public.claim_message_retry(company, refused, 60) ->> 'error' <> 'times_offered' then raise exception 'An old offer was sent again'; end if;

  insert into public.messages(company_id, conversation_id, direction, body, status, segments, sent_by_user_id, idempotency_key)
  values (company, conversation, 'outbound', 'Reply 1 or 2', 'failed', 1, owner_id, 'visit-offer:' || gen_random_uuid()) returning id into refused;
  if public.claim_message_retry(company, refused, 60) ->> 'error' <> 'times_offered' then raise exception 'Times without an offer were sent'; end if;

  -- Booked by hand while the offer was open, and picked where somebody has to look.
  insert into public.messages(company_id, conversation_id, direction, body, status, segments, sent_by_user_id)
  values (company, conversation, 'outbound', 'Reply 1 or 2', 'sent', 1, owner_id) returning id into asked;
  update public.messages set created_at = now() - interval '1 minute' where conversation_id = conversation and direction = 'outbound' and id <> asked;
  offer := gen_random_uuid();
  if public.api_open_visit_offer(offer, company, owner_id, elsewhere, times, array[]::uuid[], '{}', now() + interval '3 days') <> 'ok'
    or not public.api_send_visit_offer(company, offer, asked) then raise exception 'The other task could not be offered'; end if;
  result := public.api_pick_visit_time(company, conversation, answer, 2, now(), false, now(), 'America/Toronto', 'company');
  if result ->> 'outcome' is distinct from 'look' then raise exception 'It was not kept: %', result; end if;
  if public.api_book_picked_time(other, owner_id, offer, 'America/Toronto', 'company') ->> 'outcome' is distinct from 'over'
  then raise exception 'Another workspace booked it'; end if;
  -- An answer that is read again after somebody stopped waiting still says which time it was.
  perform public.api_end_visit_offer(company, offer);
  if (pg_temp.pick(company, conversation, answer, 2) ->> 'starts_at')::timestamptz is distinct from later or exists (select 1 from public.api_visit_offers(company))
  then raise exception 'An answer came back after it was ended'; end if;
  update public.visit_offers set picked = 2, assignee_ids = array[sam] where id = offer;
  if (select o.clash from public.api_visit_offers(company) o) is distinct from true then raise exception 'Nothing says that Sam is away then'; end if;
  update public.visit_offers set assignee_ids = '{}' where id = offer;
  if (select o.clash from public.api_visit_offers(company) o) is distinct from false then raise exception 'Nobody goes yet, and somebody is said to be away'; end if;
  -- Booked by hand, the customer hears nothing until whoever booked it presses Send.
  result := public.api_book_picked_time(company, owner_id, offer, 'America/Toronto', 'company');
  if (result ->> 'outcome', result ->> 'nobody', jsonb_array_length(result -> 'offers'), result #>> '{offers,0,body}') is distinct from ('booked', 'true', 1, 'Booked: the second')
    or not exists (select 1 from public.task_schedule_blocks where task_id = elsewhere and starts_at = later and assignee_id is null)
    or (select string_agg(concat_ws(' ', s.status, s.needs_yes, s.is_answer, s.held_reason_key), ', ') from public.scheduled_messages s where s.task_id = elsewhere and s.status <> 'canceled')
      is distinct from 'held t f domain.scheduledHoldNeedsYes'
  then raise exception 'The crew could not book it, or the customer hears it unasked: %', result; end if;
  perform public.api_send_offered_texts(company, owner_id, jsonb_build_array(jsonb_build_object('id', result #> '{offers,0,id}', 'send_at', now())));
  if (select s.status from public.scheduled_messages s where s.id = (result #>> '{offers,0,id}')::uuid) is distinct from 'pending' then raise exception 'Send did not send it'; end if;
  if exists (select 1 from public.api_visit_offers(company)) then raise exception 'A booked task still waits for its customer'; end if;
  if public.api_book_picked_time(company, owner_id, offer, 'America/Toronto', 'company') ->> 'outcome' is distinct from 'over'
    or public.api_open_visit_offer(gen_random_uuid(), company, owner_id, elsewhere, times, array[]::uuid[], '{}', now() + interval '3 days') <> 'booked'
  then raise exception 'It was booked twice'; end if;

  -- While support has the workspace closed, no answer books by itself.
  delete from public.task_schedule_blocks where task_id = elsewhere;
  update public.visit_offers set closed_at = null, booked_at = null, picked = null, picked_message_id = null, alerts = 0, expires_at = now() + interval '1 day' where id = offer;
  perform support.keep_out(jsonb_populate_record(null::support.requests, jsonb_build_object('company_id', company, 'taken_over', '[]'::jsonb)));
  result := pg_temp.pick(company, conversation, answer, 2);
  if result ->> 'outcome' is distinct from 'look' or exists (select 1 from public.task_schedule_blocks where task_id = elsewhere)
    or (select o.picked from public.api_visit_offers(company) o) is distinct from 2
  then raise exception 'A closed workspace booked a visit, or the answer was dropped'; end if;

  if has_table_privilege('authenticated', 'public.visit_offers', 'select') or has_table_privilege('anon', 'public.visit_offers', 'select')
    or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in ('task_waits_for_a_time', 'api_busy_times', 'api_open_visit_offer', 'visit_offer_changed',
        'api_send_visit_offer', 'visit_answer', 'book_offered_time', 'api_pick_visit_time', 'api_book_picked_time', 'api_end_visit_offer', 'api_visit_offers')
        and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')))
  then raise exception 'Offers can be reached from outside'; end if;
end $$;

drop function pg_temp.pick(uuid, uuid, uuid, integer);
rollback;
