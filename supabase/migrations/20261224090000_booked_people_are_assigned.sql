-- Booking somebody in Planner puts them on the task.
--
-- Publishing wrote only the booking, so the person was told "Schedule updated"
-- and then found nothing in For you or under their name in Tasks.

-- Who is on each edited task once this publish is saved. Somebody whose last
-- upcoming booking went to a teammate comes off. A task left with no upcoming
-- booking has no row here, so it keeps its people.
create function public.dispatch_crews(p_company_id uuid, p_blocks jsonb)
returns table (task_id uuid, crew uuid[])
language sql stable set search_path = '' as $$
  with edits as (
    select e.* from jsonb_to_recordset(p_blocks) e(
      id uuid, task_id uuid, remove boolean, assignee_id uuid, starts_at timestamptz, ends_at timestamptz)
  ), earlier as (
    select b.id, b.task_id, b.assignee_id, b.starts_at
    from public.task_schedule_blocks b
    where b.company_id = p_company_id and b.ends_at > now()
      and b.task_id in (select e.task_id from edits e)
  ), booked as (
    select x.task_id, x.assignee_id, min(x.starts_at) as starts_at
    from (
      select b.task_id, b.assignee_id, b.starts_at from earlier b
      where not exists (select 1 from edits e where e.id = b.id)
      union all
      select e.task_id, e.assignee_id, e.starts_at from edits e
      where not e.remove and e.ends_at > now()
    ) x
    group by x.task_id, x.assignee_id
  ), people as (
    select a.task_id, a.user_id, a.added_at, null::timestamptz as starts_at
    from public.task_assignees a
    where a.company_id = p_company_id
      and a.task_id in (select b.task_id from booked b)
      and (exists (select 1 from booked b where b.task_id = a.task_id and b.assignee_id = a.user_id)
        or not exists (select 1 from earlier b where b.task_id = a.task_id and b.assignee_id = a.user_id))
    union all
    select b.task_id, b.assignee_id, null, b.starts_at
    from booked b
    where not exists (select 1 from public.task_assignees a
      where a.task_id = b.task_id and a.user_id = b.assignee_id)
  )
  select p.task_id, array_agg(p.user_id order by p.added_at nulls last, p.starts_at, p.user_id)
  from people p
  join public.company_members cm on cm.company_id = p_company_id and cm.user_id = p.user_id
    and cm.deactivated_at is null
  group by p.task_id
$$;

-- False, with nothing written, when a task would hold more people than it can.
create function public.dispatch_assign_booked(p_company_id uuid, p_actor_id uuid, p_blocks jsonb)
returns boolean
language plpgsql set search_path = '' as $$
declare
  v_task record;
begin
  if exists (select 1 from public.dispatch_crews(p_company_id, p_blocks) c where cardinality(c.crew) > 10)
  then return false; end if;
  for v_task in select c.task_id, c.crew from public.dispatch_crews(p_company_id, p_blocks) c
  loop
    perform public.set_task_assignees(p_company_id, v_task.task_id, v_task.crew, p_actor_id);
  end loop;
  return true;
end;
$$;

revoke all on function public.dispatch_crews(uuid, jsonb), public.dispatch_assign_booked(uuid, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.dispatch_crews(uuid, jsonb), public.dispatch_assign_booked(uuid, uuid, jsonb)
  to service_role;

do $$
declare
  definition text;
  needle text;
begin
  definition := pg_get_functiondef('public.api_dispatch_publish(uuid,uuid,integer,jsonb,jsonb)'::regprocedure);
  -- The first write, so a refusal leaves nothing half saved.
  needle := '  update public.tasks t
    set dispatch_estimate = d.estimate';
  if strpos(definition, needle) = 0 then raise exception 'Dispatch publication changed'; end if;
  execute replace(definition, needle,
    '  if not public.dispatch_assign_booked(p_company_id, p_actor_id, p_blocks) then return ''crew''; end if;

' || needle);

  definition := pg_get_functiondef('public.api_for_you_by_line(uuid,uuid,timestamptz,integer,uuid[],uuid)'::regprocedure);
  needle := '           (t.due_at is not null and t.due_at < p_now) as overdue
    from public.tasks t
    where t.company_id = p_company_id
      and t.deleted_at is null
      and exists (select 1 from public.task_assignees';
  if strpos(definition, needle) = 0 then raise exception 'For you tasks changed'; end if;
  definition := replace(definition, needle, '           (t.due_at is not null and t.due_at < p_now) as overdue,
           booking.starts_at as scheduled_at
    from public.tasks t
    left join lateral (
      select b.starts_at from public.task_schedule_blocks b
       where b.company_id = t.company_id and b.task_id = t.id and b.assignee_id = p_user_id
         and b.ends_at > p_now
       order by b.starts_at limit 1
    ) booking on true
    where t.company_id = p_company_id
      and t.deleted_at is null
      and exists (select 1 from public.task_assignees');

  needle := '    select * from my_tasks_all
    order by overdue desc, due_at asc nulls last,';
  if strpos(definition, needle) = 0 then raise exception 'For you task order changed'; end if;
  definition := replace(definition, needle, '    select * from my_tasks_all
    order by overdue desc, least(scheduled_at, due_at) asc nulls last,');

  needle := '''overdue'', t.overdue, ''calendar_hold'', t.calendar_hold)
               order by t.overdue desc, t.due_at asc nulls last,';
  if strpos(definition, needle) = 0 then raise exception 'For you task fields changed'; end if;
  execute replace(definition, needle, '''overdue'', t.overdue, ''calendar_hold'', t.calendar_hold,
               ''scheduled_at'', t.scheduled_at)
               order by t.overdue desc, least(t.scheduled_at, t.due_at) asc nulls last,');
end;
$$;

-- Work booked before today reaches its people too.
insert into public.task_assignees (company_id, task_id, user_id)
select p.company_id, p.task_id, p.assignee_id
from (
  select b.company_id, b.task_id, b.assignee_id,
    (select count(*) from public.task_assignees a where a.task_id = b.task_id)
      + row_number() over (partition by b.task_id order by min(b.starts_at), b.assignee_id) as place
  from public.task_schedule_blocks b
  join public.company_members cm on cm.company_id = b.company_id and cm.user_id = b.assignee_id
    and cm.deactivated_at is null
  join public.tasks t on t.company_id = b.company_id and t.id = b.task_id and t.deleted_at is null
  where b.ends_at > now() and public.task_done_at(t) is null
    and not exists (select 1 from public.task_assignees a
      where a.task_id = b.task_id and a.user_id = b.assignee_id)
  group by b.company_id, b.task_id, b.assignee_id
) p
where p.place <= 10;
