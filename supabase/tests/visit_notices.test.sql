\set ON_ERROR_STOP on
begin;

do $$
declare
  owner_id uuid := gen_random_uuid();
  sam uuid := gen_random_uuid();
  company uuid := gen_random_uuid();
  task uuid := gen_random_uuid();
  block uuid := gen_random_uuid();
  start_at timestamptz := date_trunc('hour', now()) + interval '2 days';
  told record;
  heard integer;
begin
  insert into auth.users(id, email) values (owner_id, 'visit-owner@example.test'), (sam, 'visit-sam@example.test');
  insert into public.companies(id, name, owner_user_id, country, requested_area_code, aup_accepted_at, timezone)
  values (company, 'Visit notices', owner_id, 'CA', '416', now(), 'America/Toronto');
  insert into public.company_members(company_id, user_id, role) values (company, owner_id, 'owner'), (company, sam, 'member');
  insert into public.tasks(id, company_id, created_by_user_id, title) values (task, company, owner_id, 'Paint the hall');
  insert into public.task_schedule_blocks(id, company_id, task_id, assignee_id, starts_at, ends_at)
  values (block, company, task, sam, start_at, start_at + interval '2 hours');

  select count(*) into heard from public.claim_visit_notices(start_at - interval '40 minutes') n where n.company_id = company;
  if heard is distinct from 0 then raise exception 'Sam heard about the visit too early'; end if;
  select * into told from public.claim_visit_notices(start_at - interval '25 minutes') n where n.company_id = company;
  if (told.kind, told.user_id, told.title, told.timezone) is distinct from ('starting', sam, 'Paint the hall', 'America/Toronto')
  then raise exception 'Sam did not hear that the visit starts soon: %', told; end if;
  select count(*) into heard from public.claim_visit_notices(start_at - interval '10 minutes') n where n.company_id = company;
  if heard is distinct from 0 then raise exception 'Sam heard twice'; end if;

  update public.task_schedule_blocks set starts_at = start_at + interval '1 hour', ends_at = start_at + interval '3 hours' where id = block;
  select count(*) into heard from public.claim_visit_notices(start_at + interval '40 minutes') n where n.company_id = company;
  if heard is distinct from 1 then raise exception 'A visit that moved was not announced again'; end if;

  -- Another visit to come: nobody is asked whether the task is done.
  insert into public.task_schedule_blocks(id, company_id, task_id, assignee_id, starts_at, ends_at)
  values (gen_random_uuid(), company, task, sam, start_at + interval '1 day', start_at + interval '26 hours');
  select count(*) into heard from public.claim_visit_notices(start_at + interval '3 hours 20 minutes') n where n.company_id = company;
  if heard is distinct from 0 then raise exception 'Sam was asked about a task with another visit to come'; end if;
  delete from public.task_schedule_blocks where task_id = task and id <> block;

  select * into told from public.claim_visit_notices(start_at + interval '3 hours 20 minutes') n where n.company_id = company;
  if (told.kind, told.user_id) is distinct from ('over', sam) then raise exception 'Sam was not asked about an unfinished visit: %', told; end if;
  select count(*) into heard from public.claim_visit_notices(start_at + interval '3 hours 40 minutes') n where n.company_id = company;
  if heard is distinct from 0 then raise exception 'Sam was asked twice'; end if;

  update public.task_schedule_blocks set ends_at = start_at + interval '4 hours' where id = block;
  update public.tasks set done_at = now() where id = task;
  select count(*) into heard from public.claim_visit_notices(start_at + interval '4 hours 20 minutes') n where n.company_id = company;
  if heard is distinct from 0 then raise exception 'Sam was asked about a finished task'; end if;

  insert into public.task_schedule_blocks(id, company_id, task_id, assignee_id, starts_at, ends_at)
  values (gen_random_uuid(), company, task, sam, now() - interval '1 day', now() - interval '20 hours');
  if exists (select 1 from public.task_schedule_blocks where task_id = task and starts_at < now() and end_notified_at is null)
  then raise exception 'Work written down afterwards will be asked about'; end if;
end $$;

rollback;
