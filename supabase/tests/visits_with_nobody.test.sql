\set ON_ERROR_STOP on
begin;

create function pg_temp.booking(p_id uuid, p_task_id uuid, p_assignee_id uuid, p_starts_at timestamptz)
returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'task_id', p_task_id, 'updated_at', null, 'assignee_id', p_assignee_id,
    'starts_at', p_starts_at, 'ends_at', p_starts_at + interval '4 hours',
    'remove', false, 'locked', false, 'visit', false, 'confirm_address', false, 'reschedule', true)
$$;

create function pg_temp.going(p_id uuid) returns text language sql as $$
  select coalesce(p.display_name, 'nobody') from public.task_schedule_blocks b
    left join public.profiles p on p.user_id = b.assignee_id where b.id = p_id
$$;

do $$
declare
  owner_id uuid := gen_random_uuid();
  sam uuid := gen_random_uuid();
  mia uuid := gen_random_uuid();
  company uuid := gen_random_uuid();
  task uuid := gen_random_uuid();
  first_day uuid := gen_random_uuid();
  second_day uuid := gen_random_uuid();
  monday timestamptz := date_trunc('week', now()) + interval '14 days 15 hours';
  plan jsonb;
  waiting jsonb;
  outcome text;
begin
  insert into auth.users(id, email) values (owner_id, 'nobody-owner@example.test'),
    (sam, 'nobody-sam@example.test'), (mia, 'nobody-mia@example.test');
  insert into public.profiles(user_id, display_name) values (owner_id, 'Dana'), (sam, 'Sam'), (mia, 'Mia')
    on conflict (user_id) do update set display_name = excluded.display_name;
  insert into public.companies(id, name, owner_user_id, country, requested_area_code, aup_accepted_at, timezone)
  values (company, 'Nobody test', owner_id, 'CA', '416', now(), 'America/Toronto');
  insert into public.company_members(company_id, user_id, role) values
    (company, owner_id, 'owner'), (company, sam, 'member'), (company, mia, 'member');
  insert into public.tasks(id, company_id, created_by_user_id, title) values (task, company, owner_id, 'Paint the hall');

  outcome := public.api_planner_save(company, owner_id, jsonb_build_array(
    pg_temp.booking(first_day, task, null, monday), pg_temp.booking(second_day, task, null, monday + interval '1 day')), '[]') ->> 'outcome';
  if outcome is distinct from 'ok' then raise exception 'Could not book a day with nobody: %', outcome; end if;
  if exists (select 1 from public.task_assignees where task_id = task) then raise exception 'Somebody was put on the task'; end if;
  if (select visit_at from public.tasks where id = task) is distinct from monday
    or public.task_scheduled_start(company, task) is distinct from monday
  then raise exception 'The customer''s day is missing while nobody is going'; end if;

  plan := public.api_dispatch_read(company, owner_id, monday::date, 7);
  if jsonb_array_length(plan -> 'blocks') is distinct from 2 or plan -> 'blocks' -> 0 -> 'assignee_id' is distinct from 'null'::jsonb
    or (plan -> 'tasks' -> 0 ->> 'scheduled_count')::integer is distinct from 2
  then raise exception 'Planner does not show the visits with nobody: %', plan; end if;
  waiting := public.api_for_you_by_line(company, sam, now(), 20, null, null) -> 'triage' -> 'tasks' -> 0;
  if (waiting ->> 'scheduled_at')::timestamptz is distinct from monday
  then raise exception 'For you does not say when the visit is: %', waiting; end if;

  -- Moving one day to Sam in Planner leaves the other day alone.
  outcome := public.api_planner_save(company, owner_id, jsonb_build_array(pg_temp.booking(first_day, task, sam, monday)), '[]') ->> 'outcome';
  if outcome is distinct from 'ok' or pg_temp.going(first_day) <> 'Sam' or pg_temp.going(second_day) <> 'nobody'
  then raise exception 'Booking Sam for one day changed another: % % %', outcome, pg_temp.going(first_day), pg_temp.going(second_day); end if;
  if (select array_agg(user_id) from public.task_assignees where task_id = task) is distinct from array[sam]
  then raise exception 'Booking Sam did not put him on the task'; end if;

  -- Moving it back takes him off, and Undo puts back only who was on the task.
  outcome := public.api_planner_save(company, owner_id, jsonb_build_array(pg_temp.booking(first_day, task, null, monday)), '[]') ->> 'outcome';
  if outcome is distinct from 'ok' or exists (select 1 from public.task_assignees where task_id = task)
  then raise exception 'Sam is still on a task nobody is booked for: %', outcome; end if;
  outcome := public.api_planner_save(company, owner_id, jsonb_build_array(pg_temp.booking(first_day, task, sam, monday)),
    jsonb_build_array(jsonb_build_object('task_id', task, 'assignee_ids', array[sam, mia]))) ->> 'outcome';
  if outcome is distinct from 'ok' or pg_temp.going(second_day) <> 'nobody'
  then raise exception 'Undo booked somebody: %', outcome; end if;
  perform public.set_task_assignees(company, task, array[sam], owner_id);

  -- Anywhere else, whoever joins the task takes the days nobody has.
  perform public.set_task_assignees(company, task, array[sam, mia], owner_id);
  if pg_temp.going(first_day) <> 'Sam' or pg_temp.going(second_day) <> 'Mia'
  then raise exception 'Mia did not take the open day: % %', pg_temp.going(first_day), pg_temp.going(second_day); end if;
  -- Swapping people swaps who goes.
  perform public.set_task_assignees(company, task, array[owner_id, mia], owner_id);
  if pg_temp.going(first_day) <> 'Dana' or pg_temp.going(second_day) <> 'Mia'
  then raise exception 'Sam''s visit did not go to Dana'; end if;
  perform public.set_task_assignees(company, task, '{}', owner_id);
  if pg_temp.going(first_day) <> 'nobody' or pg_temp.going(second_day) <> 'nobody'
  then raise exception 'People taken off the task are still booked'; end if;

  -- With two people on one visit, taking one off keeps the visit with the other.
  outcome := public.api_planner_save(company, owner_id, jsonb_build_array(
    pg_temp.booking(first_day, task, sam, monday), pg_temp.booking(second_day, task, mia, monday)), '[]') ->> 'outcome';
  if outcome is distinct from 'ok' then raise exception 'Could not book two people: %', outcome; end if;
  perform public.set_task_assignees(company, task, array[sam], owner_id);
  if pg_temp.going(first_day) <> 'Sam' or exists (select 1 from public.task_schedule_blocks where id = second_day)
  then raise exception 'Taking Mia off left her booked, or left a second visit open'; end if;

  -- One person replacing two is booked once.
  outcome := public.api_planner_save(company, owner_id, jsonb_build_array(pg_temp.booking(second_day, task, mia, monday)), '[]') ->> 'outcome';
  perform public.set_task_assignees(company, task, array[owner_id], owner_id);
  if (select array_agg(assignee_id) from public.task_schedule_blocks where task_id = task) is distinct from array[owner_id]
  then raise exception 'Dana is not booked exactly once'; end if;

  -- What already happened stays with who did it.
  update public.task_schedule_blocks set starts_at = now() - interval '3 days', ends_at = now() - interval '3 days' + interval '4 hours'
    where task_id = task;
  perform public.set_task_assignees(company, task, array[sam], owner_id);
  if exists (select 1 from public.task_schedule_blocks where task_id = task and assignee_id is distinct from owner_id)
  then raise exception 'A past visit changed hands'; end if;
end;
$$;

rollback;
