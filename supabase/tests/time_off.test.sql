\set ON_ERROR_STOP on
begin;

do $$
declare
  owner_id uuid := gen_random_uuid();
  sam uuid := gen_random_uuid();
  mia uuid := gen_random_uuid();
  company uuid := gen_random_uuid();
  other_company uuid := gen_random_uuid();
  task uuid := gen_random_uuid();
  monday date := date_trunc('week', now())::date + 14;
  saved jsonb;
  sams jsonb;
begin
  insert into auth.users(id, email) values (owner_id, 'off-owner@example.test'),
    (sam, 'off-sam@example.test'), (mia, 'off-mia@example.test');
  insert into public.companies(id, name, owner_user_id, country, requested_area_code, aup_accepted_at, timezone) values
    (company, 'Time off test', owner_id, 'CA', '416', now(), 'America/Toronto'),
    (other_company, 'Somebody else', owner_id, 'CA', '416', now(), 'America/Toronto');
  insert into public.company_members(company_id, user_id, role) values
    (company, owner_id, 'owner'), (company, sam, 'member'), (company, mia, 'member'), (other_company, owner_id, 'owner');
  insert into public.tasks(id, company_id, created_by_user_id, title) values (task, company, owner_id, 'Paint the hall');
  insert into public.task_schedule_blocks(id, company_id, task_id, assignee_id, starts_at, ends_at) values
    (gen_random_uuid(), company, task, sam, (monday + time '09:00') at time zone 'America/Toronto', (monday + time '11:00') at time zone 'America/Toronto'),
    (gen_random_uuid(), company, task, sam, (monday + 1 + time '23:00') at time zone 'America/Toronto', (monday + 2 + time '01:00') at time zone 'America/Toronto'),
    (gen_random_uuid(), company, task, sam, (monday + 2 + time '09:00') at time zone 'America/Toronto', (monday + 2 + time '11:00') at time zone 'America/Toronto'),
    (gen_random_uuid(), company, task, mia, (monday + time '09:00') at time zone 'America/Toronto', (monday + time '11:00') at time zone 'America/Toronto');

  saved := public.api_time_off_add(company, sam, sam, monday, monday + 1);
  if saved ->> 'outcome' is distinct from 'ok' then raise exception 'Sam could not say he is away: %', saved; end if;
  if (saved ->> 'visits')::int is distinct from 2 or (saved ->> 'first_visit')::date is distinct from monday
  then raise exception 'Sam has two visits on those days, the first on Monday: %', saved; end if;

  -- His weekly hours say he works Mondays, and the date wins.
  perform public.api_planner_set_hours(company, owner_id, sam, '{"1": {"start": "08:00", "end": "16:00", "breaks": []}}');
  if public.dispatch_worker_availability(company, sam, monday) is distinct from '{"start": null, "end": null, "breaks": []}'::jsonb
  then raise exception 'Sam still works a day he is away'; end if;
  if public.dispatch_worker_availability(company, sam, monday + 7) ->> 'start' is null
  then raise exception 'Sam lost the Monday after'; end if;
  if public.dispatch_worker_availability(company, mia, monday) is not null
  then raise exception 'Mia is away too'; end if;

  select member into sams from jsonb_array_elements(public.api_dispatch_read(company, owner_id, monday, 7) -> 'members') member
  where member ->> 'id' = sam::text;
  if sams #>> '{time_off,0,id}' is distinct from saved ->> 'id' or sams #>> '{time_off,0,to}' is distinct from (monday + 1)::text
  then raise exception 'The plan does not say when Sam is away: %', sams; end if;

  if public.api_time_off_add(company, mia, sam, monday, monday) ->> 'outcome' is distinct from 'not_found'
    or public.api_time_off_remove(company, mia, (saved ->> 'id')::uuid) ->> 'outcome' is distinct from 'not_found'
    or public.api_time_off_remove(other_company, owner_id, (saved ->> 'id')::uuid) ->> 'outcome' is distinct from 'not_found'
  then raise exception 'Somebody changed days off that are not theirs'; end if;

  saved := public.api_time_off_remove(company, owner_id, (saved ->> 'id')::uuid);
  if saved ->> 'assignee_id' is distinct from sam::text or saved ->> 'from' is distinct from monday::text
    or exists (select 1 from public.member_time_off where company_id = company)
  then raise exception 'The owner could not take it back: %', saved; end if;
end;
$$;

rollback;
