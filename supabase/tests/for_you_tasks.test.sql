\set ON_ERROR_STOP on
begin;

create function pg_temp.queue(p_company uuid, p_user uuid, p_at timestamptz, p_hidden uuid[] default null)
returns jsonb language sql as $$
  select public.api_for_you_by_line(p_company, p_user, p_at, 20, p_hidden, null)
$$;

create function pg_temp.titles(p_tasks jsonb) returns text language sql as $$
  select string_agg(value ->> 'title', ', ' order by ordinality) from jsonb_array_elements(p_tasks) with ordinality
$$;

do $$
declare
  dana uuid := gen_random_uuid();
  sam uuid := gen_random_uuid();
  company uuid := gen_random_uuid();
  line uuid := gen_random_uuid();
  maria uuid := gen_random_uuid();
  lee uuid := gen_random_uuid();
  thread uuid := gen_random_uuid();
  -- 9 PM on Wednesday in Toronto, already Thursday in UTC.
  wednesday timestamptz := '2027-03-04 02:00:00+00';
  queue jsonb;
  mine jsonb;
  open_tasks jsonb;
begin
  insert into auth.users(id, email) values (dana, 'when-dana@example.test'), (sam, 'when-sam@example.test');
  insert into public.profiles(user_id, display_name) values (dana, 'Dana'), (sam, 'Sam')
    on conflict (user_id) do update set display_name = excluded.display_name;
  insert into public.companies(id, name, owner_user_id, country, requested_area_code, aup_accepted_at, timezone)
  values (company, 'When and where', dana, 'CA', '416', now(), 'America/Toronto');
  insert into public.company_members(company_id, user_id, role) values (company, dana, 'owner'), (company, sam, 'member');
  insert into public.phone_numbers(id, company_id, provisioning_key, number_e164, status, country)
    values (line, company, 'when-where', '+14165550177', 'active', 'CA');
  insert into public.contacts(id, company_id, phone_e164, name) values
    (maria, company, '+14165550178', 'Maria'), (lee, company, '+14165550179', 'Lee');
  insert into public.conversations(id, company_id, contact_id, contact_phone_e164, phone_number_id)
  values (thread, company, maria, '+14165550178', line);

  insert into public.tasks(company_id, created_by_user_id, title, conversation_id, contact_id, addr_street, due_on, due_at) values
    (company, dana, 'No date', null, null, null, null, null),
    (company, dana, 'Any time Wednesday', thread, null, '14 Birch Lane', '2027-03-03', null),
    (company, dana, 'Tuesday', null, null, null, '2027-03-02', null),
    (company, dana, 'Friday at noon', null, lee, null, null, '2027-03-05 17:00:00+00'),
    (company, dana, 'My visit', null, null, null, '2027-03-01', null),
    (company, dana, 'Sam goes', null, null, null, null, null);
  perform public.set_task_assignees(company, t.id, array[dana], dana) from public.tasks t where t.company_id = company;
  insert into public.task_schedule_blocks(id, company_id, task_id, assignee_id, starts_at, ends_at)
    select gen_random_uuid(), company, t.id, visit.who, visit.at, visit.at + interval '2 hours'
      from public.tasks t
      join (values ('My visit', sam, '2027-03-04 14:00:00+00'::timestamptz),
                   ('My visit', dana, '2027-03-04 15:00:00+00'),
                   ('Sam goes', sam, '2027-03-04 16:00:00+00')) as visit(title, who, at) on visit.title = t.title
     where t.company_id = company;

  queue := pg_temp.queue(company, dana, wednesday);
  mine := queue -> 'my_tasks';
  if pg_temp.titles(mine) is distinct from 'Tuesday, Any time Wednesday, My visit, Sam goes, Friday at noon, No date'
  then raise exception 'My tasks are not in the order they come up: %', pg_temp.titles(mine); end if;

  if mine -> 0 ->> 'overdue' is distinct from 'true' then raise exception 'Tuesday''s task is not late: %', mine -> 0; end if;
  if mine -> 1 ->> 'overdue' is distinct from 'false' or mine -> 1 ->> 'due_on' is distinct from '2027-03-03'
  then raise exception 'A task for any time today is late, or says no day: %', mine -> 1; end if;
  if mine -> 1 ->> 'customer' is distinct from 'Maria' or mine -> 1 ->> 'address' is distinct from '14 Birch Lane'
  then raise exception 'The task does not say who and where: %', mine -> 1; end if;
  if mine -> 4 ->> 'customer' is distinct from 'Lee' then raise exception 'The linked customer is missing: %', mine -> 4; end if;

  if (mine -> 2 ->> 'scheduled_at')::timestamptz is distinct from '2027-03-04 15:00:00+00' or mine -> 2 -> 'teammate_visit' is distinct from 'null'::jsonb
  then raise exception 'My own visit does not come first: %', mine -> 2; end if;
  if mine -> 3 -> 'scheduled_at' is distinct from 'null'::jsonb or mine -> 3 #>> '{teammate_visit,name}' is distinct from 'Sam'
    or (mine -> 3 #>> '{teammate_visit,starts_at}')::timestamptz is distinct from '2027-03-04 16:00:00+00'
  then raise exception 'It does not say Sam is going: %', mine -> 3; end if;

  -- What repeats months from now isn't ahead of her yet. Within two weeks it is.
  perform public.api_set_task_repeat(company, t.id, dana, '{"kind": "schedule", "unit": "year"}') from public.tasks t
    where t.company_id = company and t.title = 'Friday at noon';
  if pg_temp.titles(pg_temp.queue(company, dana, wednesday) -> 'my_tasks') is distinct from pg_temp.titles(mine)
  then raise exception 'Next year''s occurrence is among her tasks today'; end if;
  if (pg_temp.queue(company, dana, wednesday - interval '20 days') -> 'my_tasks')::text like '%Friday at noon%'
  then raise exception 'A repeating task is there three weeks ahead'; end if;

  -- The title is already hidden for a number she cannot see.
  mine := pg_temp.queue(company, dana, wednesday, array[line]) -> 'my_tasks' -> 1;
  if mine -> 'customer' is distinct from 'null'::jsonb or mine -> 'address' is distinct from 'null'::jsonb
  then raise exception 'A hidden number''s customer is shown: %', mine; end if;

  -- Its due date has passed, but somebody is booked to go: not late until that visit is over.
  if queue -> 'my_tasks' -> 0 ->> 'overdue' is distinct from 'true' or queue -> 'my_tasks' -> 2 ->> 'overdue' is distinct from 'false'
  then raise exception 'A task booked again counts as late, or one that isn''t booked does not: %', queue -> 'my_tasks'; end if;
  if (select value ->> 'overdue' from jsonb_array_elements(pg_temp.queue(company, dana, wednesday + interval '1 day') -> 'my_tasks')
       where value ->> 'title' = 'My visit') is distinct from 'true'
  then raise exception 'After its visit an open task is not late again'; end if;

  -- A teammate's task that was for any time Wednesday is late on Thursday.
  if queue -> 'waiting_on_you' is distinct from '[]'::jsonb then raise exception 'Something is waiting already: %', queue -> 'waiting_on_you'; end if;
  open_tasks := pg_temp.queue(company, sam, wednesday + interval '1 day') #> '{triage,conversations,0}';
  if open_tasks ->> 'conversation_id' is distinct from thread::text
  then raise exception 'Dana''s late task does not bring the conversation up for Sam: %', open_tasks; end if;

  -- Unassigned tasks follow the same rules.
  perform public.set_task_assignees(company, t.id, '{}', dana) from public.tasks t
    where t.company_id = company and t.title in ('Tuesday', 'Any time Wednesday', 'Friday at noon');
  open_tasks := pg_temp.queue(company, sam, wednesday) #> '{triage,tasks}';
  if pg_temp.titles(open_tasks) is distinct from 'Tuesday, Any time Wednesday, Friday at noon'
    or open_tasks -> 0 ->> 'overdue' is distinct from 'true' or open_tasks -> 1 ->> 'overdue' is distinct from 'false'
    or open_tasks -> 1 ->> 'customer' is distinct from 'Maria' or open_tasks -> 1 ->> 'address' is distinct from '14 Birch Lane'
    or open_tasks -> 2 ->> 'customer' is distinct from 'Lee'
  then raise exception 'Unassigned tasks do not say when, who and where: %', open_tasks; end if;
end;
$$;

rollback;
