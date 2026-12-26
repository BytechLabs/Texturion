-- A note's words can change, and a deleted one leaves its task.
-- One transaction, rolled back. Phone numbers are in the fictional 555-01xx range.

\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email) values
  ('ed000000-0000-4000-8000-000000000001', 'note-edit@test.local');
insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at) values
  ('ed000000-0000-4000-8000-0000000000c1', 'Note Edit Co', 'ed000000-0000-4000-8000-000000000001', 'CA', '416', now());
insert into public.company_members (company_id, user_id, role) values
  ('ed000000-0000-4000-8000-0000000000c1', 'ed000000-0000-4000-8000-000000000001', 'owner');
insert into public.phone_numbers (id, company_id, number_e164, country, status, provisioning_key) values
  ('ed000000-0000-4000-8000-0000000000f1', 'ed000000-0000-4000-8000-0000000000c1', '+14165550171', 'CA', 'active', 'ed-key');
insert into public.contacts (id, company_id, phone_e164) values
  ('ed000000-0000-4000-8000-0000000000a1', 'ed000000-0000-4000-8000-0000000000c1', '+14165550172');
insert into public.conversations (id, company_id, contact_id, phone_number_id, status) values
  ('ed000000-0000-4000-8000-0000000000d1', 'ed000000-0000-4000-8000-0000000000c1',
   'ed000000-0000-4000-8000-0000000000a1', 'ed000000-0000-4000-8000-0000000000f1', 'open');
insert into public.tasks (id, company_id, conversation_id, title, created_by_user_id) values
  ('ed000000-0000-4000-8000-0000000000e1', 'ed000000-0000-4000-8000-0000000000c1',
   'ed000000-0000-4000-8000-0000000000d1', 'Fix the gate', 'ed000000-0000-4000-8000-000000000001');
insert into public.messages (id, company_id, conversation_id, direction, body, status, sent_by_user_id, task_id) values
  ('ed000000-0000-4000-8000-0000000000b1', 'ed000000-0000-4000-8000-0000000000c1',
   'ed000000-0000-4000-8000-0000000000d1', 'note', 'Code 1234', null,
   'ed000000-0000-4000-8000-000000000001', 'ed000000-0000-4000-8000-0000000000e1'),
  ('ed000000-0000-4000-8000-0000000000b2', 'ed000000-0000-4000-8000-0000000000c1',
   'ed000000-0000-4000-8000-0000000000d1', 'inbound', 'Hello', 'received', null, null);

do $$
declare
  company constant uuid := 'ed000000-0000-4000-8000-0000000000c1';
  task constant uuid := 'ed000000-0000-4000-8000-0000000000e1';
  note constant uuid := 'ed000000-0000-4000-8000-0000000000b1';
  shown jsonb;
  told integer;
begin
  delete from realtime.messages where event = 'conversation.updated';
  update public.messages set body = 'Code 4321', edited_at = now() where id = note;
  select count(*) into told from realtime.messages where event = 'conversation.updated';
  if told = 0 then raise exception 'Nobody with the conversation open was told a note changed'; end if;

  select item into shown
    from jsonb_array_elements(public.api_task_activity(company, task) -> 'items') item
   where item ->> 'kind' = 'note';
  if shown #>> '{detail,body}' is distinct from 'Code 4321' or shown #>> '{detail,edited_at}' is null then
    raise exception 'The task does not show the changed note: %', shown;
  end if;

  delete from realtime.messages where event = 'conversation.updated';
  if public.api_trash_message(company, 'ed000000-0000-4000-8000-000000000001', note) ->> 'outcome' is distinct from 'trashed' then
    raise exception 'The note was not deleted';
  end if;
  select count(*) into told from realtime.messages where event = 'conversation.updated';
  if told = 0 then raise exception 'Nobody with the conversation open was told a note was deleted'; end if;
  if exists (select 1 from jsonb_array_elements(public.api_task_activity(company, task) -> 'items') item
              where item ->> 'kind' = 'note') then
    raise exception 'A deleted note is still on its task';
  end if;

  begin
    update public.messages set edited_at = now() where id = 'ed000000-0000-4000-8000-0000000000b2';
    raise exception 'A text can be marked as changed';
  exception when check_violation then null;
  end;
  raise notice 'note edit: all assertions passed';
end $$;

rollback;
