-- A visit can be promised before anybody knows who will go.
--
-- A booking always needed a person, so a customer's day could not go in Planner
-- until the crew was settled. A booking with no assignee now means nobody yet.
-- Whoever is put on the task next takes it, and a person taken off the task
-- leaves it with nobody instead of staying on the schedule.

alter table public.task_schedule_blocks alter column assignee_id drop not null;

create or replace function public.task_scheduled_start(p_company uuid, p_task uuid) returns timestamptz
language sql stable set search_path = '' as $$
  select coalesce(min(b.starts_at) filter (where b.ends_at > now()), max(b.starts_at))
  from public.task_schedule_blocks b
  left join public.company_members cm on cm.company_id = b.company_id and cm.user_id = b.assignee_id
  where b.company_id = p_company and b.task_id = p_task and cm.deactivated_at is null
$$;

create or replace function public.task_scheduled_times(p_company uuid, p_task uuid) returns tstzmultirange
language sql stable set search_path = '' as $$
  select coalesce(range_agg(tstzrange(b.starts_at, b.ends_at, '[)')), '{}')
  from public.task_schedule_blocks b
  left join public.company_members cm on cm.company_id = b.company_id and cm.user_id = b.assignee_id
  where b.company_id = p_company and b.task_id = p_task and cm.deactivated_at is null
$$;

create or replace function public.dispatch_crews(p_company_id uuid, p_blocks jsonb)
returns table(task_id uuid, crew uuid[]) language sql stable set search_path = '' as $$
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
  select b.task_id, coalesce(array_agg(p.user_id order by p.added_at nulls last, p.starts_at, p.user_id)
    filter (where cm.user_id is not null), '{}')
  from (select distinct booked.task_id from booked) b
  left join people p on p.task_id = b.task_id
  left join public.company_members cm on cm.company_id = p_company_id and cm.user_id = p.user_id
    and cm.deactivated_at is null
  group by b.task_id
$$;

-- Planner saves its own bookings, so putting people on a task from there moves nothing else.
create or replace function public.dispatch_assign_booked(p_company_id uuid, p_actor_id uuid, p_blocks jsonb)
returns boolean language plpgsql set search_path = '' as $$
declare
  v_task record;
begin
  if exists (select 1 from public.dispatch_crews(p_company_id, p_blocks) c where cardinality(c.crew) > 10)
  then return false; end if;
  perform set_config('loonext.booking', 'on', true);
  for v_task in select c.task_id, c.crew from public.dispatch_crews(p_company_id, p_blocks) c
  loop
    perform public.set_task_assignees(p_company_id, v_task.task_id, v_task.crew, p_actor_id);
  end loop;
  perform set_config('loonext.booking', '', true);
  return true;
end;
$$;

-- The visits still to come that `p_from` were booked on, and any with nobody, go to
-- `p_to`. With no `p_to` they are left with nobody. Returns the tasks they are on.
create function public.move_bookings(p_company_id uuid, p_task_ids uuid[], p_from uuid[], p_to uuid) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare
  v_moved uuid[];
begin
  -- Somebody else is already going at that time.
  delete from public.task_schedule_blocks b
   where b.company_id = p_company_id and b.task_id = any (p_task_ids) and b.assignee_id = any (p_from) and b.ends_at > now()
     and exists (
       select 1 from public.task_schedule_blocks o
        where o.company_id = b.company_id and o.task_id = b.task_id
          and o.starts_at <= b.starts_at and o.ends_at > b.starts_at
          and case when o.assignee_id = any (p_from) then (o.starts_at, o.id) < (b.starts_at, b.id)
            else o.assignee_id is not null and (p_to is null or o.assignee_id = p_to) end
     );

  with moved as (
    update public.task_schedule_blocks b set assignee_id = p_to
     where b.company_id = p_company_id and b.task_id = any (p_task_ids) and b.ends_at > now()
       and (b.assignee_id = any (p_from) or (b.assignee_id is null and p_to is not null))
    returning b.task_id
  )
  select coalesce(array_agg(task_id), '{}') into v_moved from moved;
  return v_moved;
end;
$$;

revoke execute on function public.move_bookings(uuid, uuid[], uuid[], uuid) from public, anon, authenticated;

create or replace function public.hand_over_bookings(p_company_id uuid, p_from uuid, p_to uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_open uuid[];
  v_moved uuid[];
begin
  select array_agg(distinct b.task_id) into v_open
    from public.task_schedule_blocks b
    join public.tasks t on t.company_id = b.company_id and t.id = b.task_id
   where b.company_id = p_company_id and b.assignee_id = p_from and b.ends_at > now()
     and t.deleted_at is null and public.task_done_at(t) is null;
  if v_open is null then return 0; end if;

  v_moved := public.move_bookings(p_company_id, v_open, array[p_from], p_to);
  if p_to is not null then
    insert into public.task_assignees (company_id, task_id, user_id)
      select distinct p_company_id, task_id, p_to from unnest(v_moved) task_id
      on conflict do nothing;
  end if;
  return cardinality(v_moved);
end;
$$;

do $migration$
declare
  v_edit record;
  v_body text;
begin
  for v_edit in select * from (values
    ('public.api_member_holdings(uuid,uuid)',
      $old$    'bookings', (
      select count(*) from public.task_schedule_blocks b
        join public.tasks t on t.company_id = b.company_id and t.id = b.task_id
       where b.company_id = p_company_id and b.assignee_id = p_user_id and b.ends_at > now()
         and t.deleted_at is null and public.task_done_at(t) is null
    ),
$old$, ''),
    ('public.api_dispatch_read(uuid,uuid,date,integer,uuid)',
      'join public.company_members cm on cm.company_id = b.company_id and cm.user_id = b.assignee_id',
      'left join public.company_members cm on cm.company_id = b.company_id and cm.user_id = b.assignee_id'),
    ('public.api_dispatch_publish(uuid,uuid,integer,jsonb,jsonb)',
      $old$if not exists (select 1 from public.company_members cm where cm.company_id = p_company_id
      and cm.user_id = v_change.assignee_id and cm.deactivated_at is null)
      or (v_number_id is not null and public.member_number_level(v_change.assignee_id, v_number_id) = 'none')
    then$old$,
      $new$if v_change.assignee_id is not null and (not exists (select 1 from public.company_members cm
        where cm.company_id = p_company_id and cm.user_id = v_change.assignee_id and cm.deactivated_at is null)
      or (v_number_id is not null and public.member_number_level(v_change.assignee_id, v_number_id) = 'none'))
    then$new$),
    ('public.api_planner_save(uuid,uuid,jsonb,jsonb,jsonb)',
      $old$for v_crew in select$old$,
      $new$perform set_config('loonext.booking', 'on', true);
  for v_crew in select$new$),
    ('public.api_planner_save(uuid,uuid,jsonb,jsonb,jsonb)',
      $old$end loop;
  for v_reminder$old$,
      $new$end loop;
  perform set_config('loonext.booking', '', true);
  for v_reminder$new$),
    ('public.task_set_assignees(uuid,uuid[],uuid)',
      $old$from fresh f;$old$,
      $new$from fresh f;

  if coalesce(current_setting('loonext.booking', true), '') <> 'on' and cardinality(v_added || v_removed) > 0 then
    perform public.move_bookings(v_company, array[p_task_id], v_removed, (
      select w.u from unnest(v_want) with ordinality as w(u, ord) where w.u = any (v_added) order by w.ord limit 1));
  end if;$new$),
    ('public.api_for_you_by_line(uuid,uuid,timestamptz,integer,uuid[],uuid)',
      $old$           t.due_at, t.created_at,
           (t.due_at is not null and t.due_at < p_now) as overdue
    from public.tasks t
    where$old$,
      $new$           t.due_at, t.created_at,
           (t.due_at is not null and t.due_at < p_now) as overdue,
           booking.starts_at as scheduled_at
    from public.tasks t
    left join lateral (
      select min(b.starts_at) as starts_at from public.task_schedule_blocks b
       where b.company_id = t.company_id and b.task_id = t.id and b.assignee_id is null and b.ends_at > p_now
    ) booking on true
    where$new$),
    ('public.api_for_you_by_line(uuid,uuid,timestamptz,integer,uuid[],uuid)',
      $old$select * from triage_tasks_all
    order by overdue desc, due_at asc$old$,
      $new$select * from triage_tasks_all
    order by overdue desc, least(scheduled_at, due_at) asc$new$),
    ('public.api_for_you_by_line(uuid,uuid,timestamptz,integer,uuid[],uuid)',
      $old$'due_at', t.due_at, 'overdue', t.overdue)
                 order by t.overdue desc, t.due_at asc$old$,
      $new$'due_at', t.due_at, 'overdue', t.overdue, 'scheduled_at', t.scheduled_at)
                 order by t.overdue desc, least(t.scheduled_at, t.due_at) asc$new$)
  ) as edits(name, old_text, new_text)
  loop
    v_body := pg_get_functiondef(v_edit.name::regprocedure);
    if strpos(v_body, v_edit.old_text) = 0 then
      raise exception '% no longer has the text this changes', v_edit.name;
    end if;
    execute replace(v_body, v_edit.old_text, v_edit.new_text);
  end loop;
end $migration$;
