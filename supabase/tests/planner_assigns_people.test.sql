\set ON_ERROR_STOP on
begin;

create function pg_temp.booking(p_id uuid, p_task_id uuid, p_assignee_id uuid, p_starts_at timestamptz)
returns jsonb language sql as $$
  select jsonb_build_object(
    'id', p_id, 'task_id', p_task_id, 'updated_at', (select updated_at from public.tasks where id = p_task_id),
    'assignee_id', p_assignee_id, 'starts_at', p_starts_at, 'ends_at', p_starts_at + interval '4 hours',
    'remove', false, 'locked', false, 'visit', false, 'confirm_address', false, 'reschedule', false)
$$;

do $$
declare
  owner_id uuid := gen_random_uuid();
  sam uuid := gen_random_uuid();
  mia uuid := gen_random_uuid();
  company uuid := gen_random_uuid();
  task uuid := gen_random_uuid();
  block uuid := gen_random_uuid();
  other_task uuid := gen_random_uuid();
  monday timestamptz := date_trunc('week', now()) + interval '14 days 15 hours';
  extra uuid;
  too_many jsonb := '[]';
  my_task jsonb;
  outcome text;
begin
  insert into auth.users(id, email) values (owner_id, 'planner-owner@example.test'),
    (sam, 'planner-sam@example.test'), (mia, 'planner-mia@example.test');
  insert into public.companies(id, name, owner_user_id, country, requested_area_code, aup_accepted_at, timezone)
  values (company, 'Planner test', owner_id, 'CA', '416', now(), 'America/Toronto');
  insert into public.company_members(company_id, user_id, role) values
    (company, owner_id, 'owner'), (company, sam, 'member'), (company, mia, 'member');
  insert into public.tasks(id, company_id, created_by_user_id, title) values (task, company, owner_id, 'Paint the hall');
  perform public.set_task_assignees(company, task, array[owner_id], owner_id);

  outcome := public.api_dispatch_publish(company, owner_id, 0,
    jsonb_build_array(pg_temp.booking(block, task, sam, monday)), '[]');
  if outcome is distinct from 'ok' then raise exception 'Could not book Sam: %', outcome; end if;
  if (select array_agg(user_id order by added_at) from public.task_assignees where task_id = task)
    is distinct from array[owner_id, sam] then raise exception 'Booking Sam did not put him on the task'; end if;
  if (select assigned_user_id from public.tasks where id = task) is distinct from owner_id
  then raise exception 'Booking somebody replaced the person who already had the task'; end if;

  if (public.api_dispatch_read(company, owner_id, current_date, 7) #>> '{tasks,0,last_visit_ends}')::timestamptz
    is distinct from monday + interval '4 hours'
  then raise exception 'The Planner cannot tell when the last visit ends'; end if;

  my_task := public.api_for_you_by_line(company, sam, now(), 20, null, null) -> 'my_tasks' -> 0;
  if (my_task ->> 'task_id')::uuid is distinct from task or (my_task ->> 'scheduled_at')::timestamptz is distinct from monday
  then raise exception 'Sam cannot see when he is booked: %', my_task; end if;
  my_task := public.api_for_you_by_line(company, owner_id, now(), 20, null, null) -> 'my_tasks' -> 0;
  if my_task -> 'scheduled_at' is distinct from 'null'::jsonb
    or (my_task #>> '{teammate_visit,starts_at}')::timestamptz is distinct from monday
  then raise exception 'The owner cannot tell that the booking is Sam''s: %', my_task; end if;

  outcome := public.api_dispatch_publish(company, owner_id, 1,
    jsonb_build_array(pg_temp.booking(block, task, mia, monday)), '[]');
  if outcome is distinct from 'ok' then raise exception 'Could not hand the task to Mia: %', outcome; end if;
  if (select array_agg(user_id order by added_at) from public.task_assignees where task_id = task)
    is distinct from array[owner_id, mia] then raise exception 'Moving the booking did not move the task'; end if;

  outcome := public.api_dispatch_publish(company, owner_id, 2,
    jsonb_build_array(pg_temp.booking(gen_random_uuid(), task, sam, now() - interval '3 days')), '[]');
  if outcome is distinct from 'ok' then raise exception 'Could not record past work: %', outcome; end if;
  if exists (select 1 from public.task_assignees where task_id = task and user_id = sam)
  then raise exception 'Past work put Sam on the task'; end if;

  outcome := public.api_dispatch_publish(company, owner_id, 3,
    jsonb_build_array(pg_temp.booking(block, task, mia, monday) || '{"remove": true}'), '[]');
  if outcome is distinct from 'ok' then raise exception 'Could not remove the booking: %', outcome; end if;
  if not exists (select 1 from public.task_assignees where task_id = task and user_id = mia)
  then raise exception 'Unbooking the task took its last person off'; end if;

  for i in 1..9 loop
    extra := gen_random_uuid();
    insert into auth.users(id, email) values (extra, 'planner-extra-' || i || '@example.test');
    insert into public.company_members(company_id, user_id, role) values (company, extra, 'member');
    too_many := too_many || pg_temp.booking(gen_random_uuid(), task, extra, monday);
  end loop;
  if public.api_dispatch_publish(company, owner_id, 4, too_many, '[]') is distinct from 'crew'
  then raise exception 'Eleven people fit on one task'; end if;
  if (select count(*) from public.task_assignees where task_id = task) is distinct from 2
    or exists (select 1 from public.task_schedule_blocks where task_id = task and starts_at = monday)
  then raise exception 'A refused publish left something behind'; end if;

  -- The Planner saves over a clash, and Undo puts back who was on the task.
  insert into public.tasks(id, company_id, created_by_user_id, title) values (other_task, company, owner_id, 'Paint the stairs');
  outcome := public.api_planner_save(company, owner_id, jsonb_build_array(
    pg_temp.booking(block, task, sam, monday), pg_temp.booking(gen_random_uuid(), other_task, sam, monday)), '[]') ->> 'outcome';
  if outcome is distinct from 'ok' or
    (select count(*) from public.task_schedule_blocks where assignee_id = sam and starts_at = monday) is distinct from 2::bigint
  then raise exception 'The Planner refused two bookings at the same time: %', outcome; end if;

  outcome := public.api_planner_save(company, owner_id,
    jsonb_build_array(pg_temp.booking(block, task, sam, monday) || '{"remove": true}'),
    jsonb_build_array(jsonb_build_object('task_id', task, 'assignee_ids', array[owner_id]),
      jsonb_build_object('task_id', other_task, 'assignee_ids', array[mia]))) ->> 'outcome';
  if outcome is distinct from 'ok' then raise exception 'Could not undo the booking: %', outcome; end if;
  if (select array_agg(user_id) from public.task_assignees where task_id = task) is distinct from array[owner_id]
  then raise exception 'Undo did not put back who was on the task'; end if;
  if (select array_agg(user_id) from public.task_assignees where task_id = other_task) is distinct from array[sam]
  then raise exception 'Undo changed a task it was not undoing'; end if;

  outcome := public.api_planner_save(gen_random_uuid(), owner_id, jsonb_build_array(pg_temp.booking(block, task, sam, monday)), '[]') ->> 'outcome';
  if outcome is distinct from 'not_found' then raise exception 'Another workspace booked this task: %', outcome; end if;

  outcome := public.api_planner_set_hours(company, sam, sam, '{}');
  if outcome is distinct from 'not_found' then raise exception 'Sam changed his own hours: %', outcome; end if;
  outcome := public.api_planner_set_hours(company, owner_id, sam, '{"1": {"start": null, "end": null, "breaks": []}}');
  if outcome is distinct from 'ok' or
    public.dispatch_worker_availability(company, sam, monday::date) ->> 'start' is not null
  then raise exception 'Sam still works the Monday he has off: %', outcome; end if;
end;
$$;

rollback;
