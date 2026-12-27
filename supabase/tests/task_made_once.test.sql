-- A press of Create that is sent again answers with the task it already made, for that person only.
begin;

insert into auth.users (id, email) values
  ('8e000000-0000-4000-8000-00000000000a', 'once-owner@test.local'),
  ('8e000000-0000-4000-8000-00000000000b', 'once-member@test.local');
insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at) values
  ('8e000000-0000-4000-8000-0000000000c1', 'Made Once', '8e000000-0000-4000-8000-00000000000a', 'US', '415', now()),
  ('8e000000-0000-4000-8000-0000000000c2', 'Made Elsewhere', '8e000000-0000-4000-8000-00000000000a', 'US', '415', now());
insert into public.company_members (company_id, user_id, role) values
  ('8e000000-0000-4000-8000-0000000000c1', '8e000000-0000-4000-8000-00000000000a', 'owner'),
  ('8e000000-0000-4000-8000-0000000000c1', '8e000000-0000-4000-8000-00000000000b', 'member'),
  ('8e000000-0000-4000-8000-0000000000c2', '8e000000-0000-4000-8000-00000000000a', 'owner');
insert into public.tags (id, company_id, name)
values ('8e000000-0000-4000-8000-0000000000e1', '8e000000-0000-4000-8000-0000000000c1', 'Warranty');
insert into public.contacts (id, company_id, phone_e164)
values ('8e000000-0000-4000-8000-0000000000d1', '8e000000-0000-4000-8000-0000000000c1', '+14155550181');
insert into public.phone_numbers (id, company_id, provisioning_key, number_e164, country, status)
values ('8e000000-0000-4000-8000-0000000000d4', '8e000000-0000-4000-8000-0000000000c1', 'made-once', '+14155550180', 'US', 'active');
insert into public.conversations (id, company_id, contact_id, phone_number_id, status, last_message_at)
values ('8e000000-0000-4000-8000-0000000000d2', '8e000000-0000-4000-8000-0000000000c1',
  '8e000000-0000-4000-8000-0000000000d1', '8e000000-0000-4000-8000-0000000000d4', 'open', now());
insert into public.messages (id, company_id, conversation_id, direction, body, status)
values ('8e000000-0000-4000-8000-0000000000d3', '8e000000-0000-4000-8000-0000000000c1',
  '8e000000-0000-4000-8000-0000000000d2', 'inbound', 'The sink leaks', 'received');

set local role service_role;

do $$
declare
  shop constant uuid := '8e000000-0000-4000-8000-0000000000c1';
  other_shop constant uuid := '8e000000-0000-4000-8000-0000000000c2';
  owner constant uuid := '8e000000-0000-4000-8000-00000000000a';
  member constant uuid := '8e000000-0000-4000-8000-00000000000b';
  request constant jsonb := jsonb_build_object(
    'p_company_id', shop, 'p_actor_user_id', owner, 'p_title', 'Fix the sink',
    'p_assignee_ids', array[owner], 'p_priority', 'high', 'p_due_on', '2027-01-04',
    'p_addr_street', '14 Birch Lane', 'p_addr_provenance', 'manual',
    'label_ids', array['8e000000-0000-4000-8000-0000000000e1'],
    'repeat', '{"kind":"after_done","unit":"week"}'::jsonb);
  first jsonb;
  again jsonb;
  made integer;
begin
  -- A refused tag leaves no task behind, and the key can be used again.
  first := public.api_create_task_once(
    request || '{"label_ids":["8e000000-0000-4000-8000-0000000000ff"]}', 'press-1');
  if first->>'outcome' is distinct from 'tag_not_found'
     or exists (select 1 from public.tasks where company_id = shop) then
    raise exception 'a refused tag must leave no task: %', first;
  end if;

  first := public.api_create_task_once(request, 'press-1');
  if first->>'outcome' is distinct from 'created'
     or first #>> '{task,due_on}' is distinct from '2027-01-04'
     or first #>> '{task,addr_street}' is distinct from '14 Birch Lane'
     or first #>> '{task,priority}' is distinct from 'high'
     or first #>> '{task,series_id}' is null
     or (first->'task') ? 'create_key_hash'
     or not exists (select 1 from public.task_tags where task_id = (first #>> '{task,id}')::uuid) then
    raise exception 'the task must have everything the form held: %', first;
  end if;

  update public.tasks set title = 'Edited since' where id = (first #>> '{task,id}')::uuid;
  again := public.api_create_task_once(request, 'press-1');
  if again->>'outcome' is distinct from 'replayed'
     or again #>> '{task,id}' is distinct from first #>> '{task,id}'
     or again #>> '{task,title}' is distinct from 'Edited since'
     or (again->'task') ? 'create_key_hash' then
    raise exception 'the second press must answer with the first task: %', again;
  end if;
  select count(*) into made from public.tasks where company_id = shop;
  if made is distinct from 1 then raise exception 'expected one task, found %', made; end if;

  again := public.api_create_task_once(request || '{"p_title":"Something else"}', 'press-1');
  if again is distinct from '{"outcome":"key_conflict"}'::jsonb then
    raise exception 'a key used for something else must be refused: %', again;
  end if;

  -- The same key from a teammate, or in another workspace, is a different key.
  again := public.api_create_task_once(
    request || jsonb_build_object('p_actor_user_id', member), 'press-1');
  if again->>'outcome' is distinct from 'created' or again #>> '{task,id}' = first #>> '{task,id}' then
    raise exception 'a teammate must never be answered with somebody else''s task: %', again;
  end if;
  again := public.api_create_task_once(
    request || jsonb_build_object('p_company_id', other_shop, 'label_ids', '[]'::jsonb), 'press-1');
  if again->>'outcome' is distinct from 'created' or again #>> '{task,company_id}' is distinct from other_shop::text then
    raise exception 'another workspace must never be answered with this one''s task: %', again;
  end if;

  update public.tasks set deleted_at = now() where id = (first #>> '{task,id}')::uuid;
  again := public.api_create_task_once(request, 'press-1');
  if again is distinct from '{"outcome":"key_conflict"}'::jsonb then
    raise exception 'a deleted task must not come back: %', again;
  end if;

  -- A second task from the same text, the way every app makes one.
  first := public.api_create_task_once(jsonb_build_object(
    'p_company_id', shop, 'p_actor_user_id', owner, 'p_title', 'Call back', 'independent_source', true,
    'p_message_id', '8e000000-0000-4000-8000-0000000000d3'), 'press-2');
  again := public.api_create_task_once(jsonb_build_object(
    'p_company_id', shop, 'p_actor_user_id', owner, 'p_title', 'Call back', 'independent_source', true,
    'p_message_id', '8e000000-0000-4000-8000-0000000000d3'), 'press-2');
  if first->>'outcome' is distinct from 'created' or (first #>> '{task,independent_source}')::boolean is not true
     or again->>'outcome' is distinct from 'replayed' or again #>> '{task,id}' is distinct from first #>> '{task,id}' then
    raise exception 'a task from a text must be made once: % then %', first, again;
  end if;
end $$;

reset role;

do $$
begin
  if has_function_privilege('anon', 'public.api_create_task_once(jsonb,text)', 'execute')
     or has_function_privilege('authenticated', 'public.api_create_task_once(jsonb,text)', 'execute') then
    raise exception 'a browser role can call api_create_task_once';
  end if;
end $$;

rollback;
