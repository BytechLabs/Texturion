-- A customer's yes confirms the visit they were last told about, and only when it is still
-- at that time. A visit that moved, is over or is done is not confirmed by an old "C".
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values ('a7000000-0000-4000-8000-00000000000a', 'yes-a@test.local');
insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at, timezone)
values ('a7000000-0000-4000-8000-0000000000c1', 'Yes Plumbing', 'a7000000-0000-4000-8000-00000000000a', 'CA', '416', now(), 'America/Toronto');
insert into public.company_members (company_id, user_id, role)
values ('a7000000-0000-4000-8000-0000000000c1', 'a7000000-0000-4000-8000-00000000000a', 'owner');
insert into public.phone_numbers (id, company_id, provisioning_key, country, number_e164, status)
values ('a7000000-0000-4000-8000-0000000000f1', 'a7000000-0000-4000-8000-0000000000c1', 'yes-1', 'CA', '+14165557201', 'active');
insert into public.contacts (id, company_id, phone_e164, name)
values ('a7000000-0000-4000-8000-0000000000d1', 'a7000000-0000-4000-8000-0000000000c1', '+14165559901', 'Dana');
insert into public.conversations (id, company_id, contact_id, phone_number_id, status, last_message_at)
values ('a7000000-0000-4000-8000-0000000000e1', 'a7000000-0000-4000-8000-0000000000c1',
  'a7000000-0000-4000-8000-0000000000d1', 'a7000000-0000-4000-8000-0000000000f1', 'open', now());
insert into public.messages (id, company_id, conversation_id, direction, body, status, segments)
values ('a7000000-0000-4000-8000-00000000ab01', 'a7000000-0000-4000-8000-0000000000c1',
  'a7000000-0000-4000-8000-0000000000e1', 'inbound', 'the tap drips', 'received', 1);
insert into public.tasks (id, company_id, message_id, conversation_id, title, created_by_user_id, due_at)
values ('a7000000-0000-4000-8000-00000000ba01', 'a7000000-0000-4000-8000-0000000000c1',
  'a7000000-0000-4000-8000-00000000ab01', 'a7000000-0000-4000-8000-0000000000e1', 'Tap',
  'a7000000-0000-4000-8000-00000000000a', now() + interval '2 days');

create function pg_temp.told(p_origin text, p_body text, p_when timestamptz, p_after interval) returns void language sql as $$
  with said as (
    insert into public.messages (company_id, conversation_id, direction, body, status, segments, sent_by_user_id, automated, automation, created_at)
    values ('a7000000-0000-4000-8000-0000000000c1', 'a7000000-0000-4000-8000-0000000000e1', 'outbound', p_body, 'sent', 1, 'a7000000-0000-4000-8000-00000000000a', true, 'reminder', now() + p_after)
    returning id
  )
  insert into public.scheduled_messages (company_id, conversation_id, task_id, origin, reminder_offset_minutes, body, send_at,
    clock_timezone, clock_source, expires_at, created_by, status, sent_message_id, advertised_due_at, tells_at, approved_at)
  select 'a7000000-0000-4000-8000-0000000000c1', 'a7000000-0000-4000-8000-0000000000e1', 'a7000000-0000-4000-8000-00000000ba01',
    p_origin, case p_origin when 'reminder' then 1440 end, p_body, now(), 'America/Toronto', 'company', now() + interval '1 day',
    'a7000000-0000-4000-8000-00000000000a', 'sent', said.id,
    case p_origin when 'reminder' then p_when end, case p_origin when 'correction' then p_when end, now()
  from said;
$$;
create function pg_temp.confirms(p_plain_word boolean default false) returns uuid language sql as $$
  select public.visit_a_yes_confirms('a7000000-0000-4000-8000-0000000000c1', 'a7000000-0000-4000-8000-0000000000e1', p_plain_word)
$$;
create function pg_temp.expect(p_what text, p_got uuid, p_yes boolean) returns void language plpgsql as $$
begin
  if p_got is distinct from (case when p_yes then 'a7000000-0000-4000-8000-00000000ba01'::uuid end) then
    raise exception 'FAILED, %: got %', p_what, p_got;
  end if;
end $$;

select pg_temp.expect('nobody was told anything', pg_temp.confirms(), false);

select pg_temp.told('reminder', 'Reply C to confirm Tuesday', now() + interval '2 days', '1 minute');
select pg_temp.expect('the reminder says the time it is', pg_temp.confirms(), true);
select pg_temp.expect('another workspace asks',
  public.visit_a_yes_confirms('a7000000-0000-4000-8000-0000000000c2', 'a7000000-0000-4000-8000-0000000000e1', false), false);

-- It moves, and the customer hasn't been told.
update public.tasks set due_at = now() + interval '4 days' where id = 'a7000000-0000-4000-8000-00000000ba01';
select pg_temp.expect('the visit moved after the reminder', pg_temp.confirms(), false);

-- Now they have been.
select pg_temp.told('correction', 'Your appointment is now Thursday', now() + interval '4 days', '2 minutes');
select pg_temp.expect('the text about the change went out', pg_temp.confirms(true), true);

-- A colleague asked something else.
insert into public.messages (company_id, conversation_id, direction, body, status, segments, sent_by_user_id, created_at)
values ('a7000000-0000-4000-8000-0000000000c1', 'a7000000-0000-4000-8000-0000000000e1', 'outbound',
  'Can we park in the driveway?', 'sent', 1, 'a7000000-0000-4000-8000-00000000000a', now() + interval '3 minutes');
select pg_temp.expect('"ok" answers the question about parking', pg_temp.confirms(true), false);
select pg_temp.expect('"C" still confirms', pg_temp.confirms(false), true);

-- It is over.
update public.tasks set due_at = now() - interval '1 hour' where id = 'a7000000-0000-4000-8000-00000000ba01';
select pg_temp.told('reminder', 'Reply C to confirm', now() - interval '1 hour', '4 minutes');
select pg_temp.expect('the visit was an hour ago', pg_temp.confirms(), false);

-- Nobody but the server asks.
do $$ begin
  if has_function_privilege('authenticated', 'public.visit_a_yes_confirms(uuid, uuid, boolean)', 'execute') then
    raise exception 'FAILED: a signed-in person can ask about any workspace''s visits';
  end if;
end $$;

rollback;
