-- No text that follows from something else goes out before a person presses Send (D317).
\set ON_ERROR_STOP on
begin;

create function pg_temp.want(p_what text, p_got text, p_want text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception '% FAILED: got "%", wanted "%"', p_what, p_got, p_want; end if;
end $$;

do $$
declare
  owner_id uuid := gen_random_uuid();
  sam uuid := gen_random_uuid();
  company uuid := gen_random_uuid();
  line uuid := gen_random_uuid();
  ana uuid := gen_random_uuid();
  thread uuid := gen_random_uuid();
  roof uuid := gen_random_uuid();
  hall uuid := gen_random_uuid();
  text_id uuid;
  kind text;
  result jsonb;
  tomorrow timestamptz := date_trunc('hour', now()) + interval '1 day';
begin
  insert into auth.users(id, email) values (owner_id, 'a-yes-owner@example.test'), (sam, 'a-yes-sam@example.test');
  insert into public.companies(id, name, owner_user_id, country, requested_area_code, aup_accepted_at, timezone,
    subscription_status, plan)
  values (company, 'Harbour Painting', owner_id, 'CA', '416', now(), 'America/Toronto', 'active', 'starter');
  insert into public.company_members(company_id, user_id, role)
  values (company, owner_id, 'owner'), (company, sam, 'member');
  insert into public.phone_numbers(id, company_id, provisioning_key, country, number_e164, status)
  values (line, company, 'a-yes-line', 'CA', '+14165557192', 'active');
  insert into public.contacts(id, company_id, phone_e164, name) values (ana, company, '+14165559192', 'Ana');
  insert into public.conversations(id, company_id, contact_id, phone_number_id, status, last_message_at)
  values (thread, company, ana, line, 'open', now());
  insert into public.tasks(id, company_id, conversation_id, created_by_user_id, title, visit_at, reminders_off)
  values (roof, company, thread, owner_id, 'Fix the roof', tomorrow, true),
    (hall, company, thread, owner_id, 'Paint the hall', tomorrow, true);

  -- NY-1  Whatever writes a text, it waits. Also a kind of text nobody has thought of yet.
  alter table public.scheduled_messages drop constraint scheduled_messages_origin_ck,
    drop constraint scheduled_messages_reminder_shape_ck;
  foreach kind in array array['correction', 'something_new'] loop
    insert into public.scheduled_messages(company_id, conversation_id, task_id, origin, body, send_at,
      clock_timezone, clock_source, expires_at, created_by, status, needs_yes)
    values (company, thread, roof, kind, 'We are coming', now() - interval '1 minute', 'America/Toronto', 'company',
      now() + interval '1 day', owner_id, 'pending', false)
    returning id into text_id;
    perform pg_temp.want('NY-1 ' || kind, (select concat_ws(' ', status, needs_yes, held_reason_key)
      from public.scheduled_messages where id = text_id), 'held t domain.scheduledHoldNeedsYes');
    -- It is never taken for sending, can't be sent by hand, and can't be put in the queue.
    if public.api_claim_due_scheduled_messages(now(), 100) @> jsonb_build_array(jsonb_build_object('id', text_id)) then
      raise exception 'NY-1 FAILED: a text without a yes was taken for sending';
    end if;
    perform pg_temp.want('NY-1 fired', public.api_fire_scheduled_message(text_id, 1) ->> 'outcome', 'gone');
    begin
      update public.scheduled_messages set status = 'pending' where id = text_id;
      raise exception 'NY-1 FAILED: a text without a yes was queued';
    exception when check_violation then null;
    end;
    begin
      update public.scheduled_messages set status = 'sent', needs_yes = false where id = text_id;
      raise exception 'NY-1 FAILED: a text without a yes counts as sent';
    exception when check_violation then null;
    end;
    delete from public.scheduled_messages where id = text_id;
  end loop;
  raise notice 'NY-1 PASSED: a text nobody asked for waits, whoever writes it';

  -- NY-2  What a person wrote, and what an owner turned on in Settings, goes as before.
  foreach kind in array array['human', 'reminder', 'rating'] loop
    insert into public.scheduled_messages(company_id, conversation_id, task_id, origin, reminder_offset_minutes, body, send_at,
      clock_timezone, clock_source, expires_at, created_by)
    values (company, thread, roof, kind, case when kind = 'reminder' then 60 end, 'Hello', now() + interval '1 hour', 'America/Toronto', 'company',
      now() + interval '1 day', owner_id)
    returning id into text_id;
    perform pg_temp.want('NY-2 ' || kind, (select status from public.scheduled_messages where id = text_id), 'pending');
    delete from public.scheduled_messages where id = text_id;
  end loop;
  -- So does the text that confirms the time a customer picked by themselves (D277).
  insert into public.scheduled_messages(company_id, conversation_id, task_id, origin, body, send_at, clock_timezone, clock_source, expires_at, created_by, is_answer)
  values (company, thread, roof, 'correction', 'You are booked', now(), 'America/Toronto', 'company', now() + interval '1 day', owner_id, true) returning id into text_id;
  perform pg_temp.want('NY-2 answer', (select status from public.scheduled_messages where id = text_id), 'pending');
  delete from public.scheduled_messages where id = text_id;
  raise notice 'NY-2 PASSED: their own texts and the automatic ones still go';

  -- NY-3  Send. It goes as whoever pressed it, in their words, and the reminders come with it.
  perform public.queue_visit_text(t, owner_id, now(), 'America/Toronto', 'company') from public.tasks t where t.id = hall;
  result := public.texts_just_offered(company, sam);
  perform pg_temp.want('NY-3 offered', concat_ws(' ', jsonb_array_length(result), result -> 0 ->> 'recipient', result -> 0 ->> 'task_id'), '1 Ana ' || hall);
  perform pg_temp.want('NY-3 what it says', concat_ws(' ', (result -> 0 #>> '{visit,at}')::timestamptz = tomorrow, result -> 0 #>> '{visit,on}',
    result -> 0 #>> '{visit,timezone}'), 't America/Toronto');
  perform pg_temp.want('NY-3 can be texted', result -> 0 ->> 'opted_out', 'false');
  -- Somebody who replied STOP can't be texted, and whoever made the change is told so.
  insert into public.opt_outs(company_id, phone_e164, source) values (company, '+14165559192', 'manual');
  perform pg_temp.want('NY-3 replied STOP', public.texts_just_offered(company, sam) -> 0 ->> 'opted_out', 'true');
  delete from public.opt_outs where company_id = company;
  perform pg_temp.want('NY-3 nothing on the timeline', (select count(*)::text from public.scheduled_messages s
    where s.task_id = hall and s.status = 'pending'), '0');
  text_id := (result -> 0 ->> 'id')::uuid;
  perform pg_temp.want('NY-3 another workspace', public.api_send_offered_texts(gen_random_uuid(), sam,
    jsonb_build_array(jsonb_build_object('id', text_id, 'send_at', now())))::text, '{}');
  perform pg_temp.want('NY-3 sent', public.api_send_offered_texts(company, sam, jsonb_build_array(jsonb_build_object(
    'id', text_id, 'send_at', now(), 'body', 'See you tomorrow, Ana')))::text, '{' || text_id || '}');
  if not public.api_claim_due_scheduled_messages(now(), 100) @> jsonb_build_array(jsonb_build_object('id', text_id)) then
    raise exception 'NY-3 FAILED: a text somebody sent was not taken for sending';
  end if;
  perform pg_temp.want('NY-3 reminders', (select reminders_off::text from public.tasks where id = hall), 'false');
  -- Pressed twice, it goes once.
  perform pg_temp.want('NY-3 twice', public.api_send_offered_texts(company, owner_id,
    jsonb_build_array(jsonb_build_object('id', text_id, 'send_at', now())))::text, '{}');
  result := public.api_fire_scheduled_message(text_id, 1);
  perform pg_temp.want('NY-3 fired', result ->> 'outcome', 'fired');
  perform pg_temp.want('NY-3 whose', (select concat_ws(' ', body, sent_by_user_id = sam, automated, coalesce(automation, 'none'))
    from public.messages where id = (result #>> '{message,id}')::uuid), 'See you tomorrow, Ana t f none');

  -- A text somebody sent goes, also when the reminders are off.
  update public.scheduled_messages set updated_at = now() - interval '1 minute' where id = text_id;
  update public.tasks set reminders_off = true where id = hall;
  update public.tasks set visit_at = tomorrow + interval '2 hours' where id = hall;
  select id into text_id from public.scheduled_messages where task_id = hall and needs_yes and status = 'held';
  perform public.api_send_offered_texts(company, owner_id, jsonb_build_array(jsonb_build_object('id', text_id, 'send_at', now())));
  perform pg_temp.want('NY-3 without reminders', public.api_fire_scheduled_message(text_id, 1) ->> 'outcome', 'fired');
  raise notice 'NY-3 PASSED: Send sends it, once, as the person who pressed it';

  -- NY-4  Not told yet: it waits for whoever made the change, and for everybody when they can't text.
  update public.scheduled_messages set updated_at = now() - interval '30 seconds' where id = text_id;
  perform set_config('loonext.task_actor', sam::text, true);
  update public.tasks set visit_at = tomorrow + interval '4 hours' where id = hall;
  update public.tasks set visit_at = tomorrow + interval '5 hours' where id = hall;
  perform pg_temp.want('NY-4 one, with the latest facts', (select string_agg(item ->> 'body', ' | ')
      from jsonb_array_elements(public.customers_not_told(company, sam, 10)) item),
    'Your appointment is now ' || public.appointment_words(tomorrow + interval '5 hours', null, 'America/Toronto', false) || '.');
  perform pg_temp.want('NY-4 the new time', (public.customers_not_told(company, sam, 10) -> 0 #>> '{visit,at}')::timestamptz::text,
    (tomorrow + interval '5 hours')::text);
  perform pg_temp.want('NY-4 not mine', public.customers_not_told(company, owner_id, 10)::text, '[]');
  update public.company_members set deactivated_at = now() where company_id = company and user_id = sam;
  perform pg_temp.want('NY-4 left the team', jsonb_array_length(public.customers_not_told(company, owner_id, 10))::text, '1');
  -- A first text nobody answered is no wrong information, so it isn't on that list.
  perform public.queue_visit_text(t, owner_id, now(), 'America/Toronto', 'company') from public.tasks t where t.id = roof;
  perform pg_temp.want('NY-4 first texts', jsonb_array_length(public.customers_not_told(company, owner_id, 10))::text, '1');
  raise notice 'NY-4 PASSED: a customer who was told something else is not forgotten';

  -- NY-5  Don't send, and it is gone without a trace. Left alone, it lapses, and nobody hears of it.
  select id into text_id from public.scheduled_messages where task_id = hall and needs_yes and status = 'held';
  perform public.api_drop_offered_texts(company, owner_id, array[text_id]);
  perform pg_temp.want('NY-5', public.customers_not_told(company, owner_id, 10)::text, '[]');
  perform pg_temp.want('NY-5 lapsed', public.api_expire_scheduled_messages(now() + interval '30 days')::text, '[]');
  perform pg_temp.want('NY-5 over', (select status from public.scheduled_messages where task_id = roof and needs_yes), 'expired');
  if exists (select 1 from public.record_activity e where e.payload ->> 'scheduled_id' = text_id::text) then
    raise exception 'NY-5 FAILED: a text nobody sent is in the history';
  end if;
  raise notice 'NY-5 PASSED: what nobody sends leaves quietly';
end $$;

-- NY-6  Everything in the database that writes a text to a customer, by name. A new one changes
-- this list, and changing it is the moment to ask how the person says yes.
do $$
declare
  found text;
begin
  select string_agg(p.proname, ', ' order by p.proname) into found from (
    select distinct p.proname from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prosrc ~* 'insert\s+into\s+public\.scheduled_messages') p;
  perform pg_temp.want('NY-6 queued', found,
    'api_restore_trash, api_schedule_message, api_sync_task_reminders, queue_booking_correction, queue_visit_text');
  -- These write a message that leaves at once: a person's own, an automatic reply an owner turned on, or a queued text whose turn came.
  select string_agg(p.proname, ', ' order by p.proname) into found from (
    select distinct p.proname from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prosrc ~* 'insert\s+into\s+public\.messages\M' and p.prosrc ~ '''outbound'''
       and p.proname <> 'thread_inbound_message') p;  -- What a customer wrote. It only reads ours.
  perform pg_temp.want('NY-6 at once', found,
    'api_fire_scheduled_message, claim_auto_reply, claim_emergency_ack, claim_front_desk_text, claim_missed_call_text, gate_outbound_send');
  raise notice 'NY-6 PASSED: every way a text is written is on the list';
end $$;

rollback;

select 'ALL TESTS PASSED' as result;
