-- Planner saves a booking the moment it's made.
--
-- Publishing refused a plan that had changed since it was loaded, and refused
-- any booking outside somebody's hours or on top of another. Planner now warns
-- about those and saves what it was asked to. Phone apps already installed still
-- publish with a revision, and keep the old checks.

-- Without a revision, only what can't be stored is refused.
CREATE OR REPLACE FUNCTION public.api_dispatch_publish(p_company_id uuid, p_actor_id uuid, p_revision integer, p_blocks jsonb, p_details jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_revision integer;
  v_change record;
  v_task public.tasks;
  v_number_id uuid;
  v_old public.task_schedule_blocks;
  v_windows tstzmultirange;
begin
  if not exists (select 1 from public.company_members cm where cm.company_id = p_company_id
    and cm.user_id = p_actor_id and cm.deactivated_at is null) then
    return 'not_found';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_company_id::text, 876));
  select dispatch_revision into v_revision from public.companies where id = p_company_id;
  if v_revision <> p_revision then return 'stale'; end if;

  for v_change in
    select a.task_id, a.updated_at from jsonb_to_recordset(p_blocks) a(task_id uuid, updated_at timestamptz)
    union
    select a.task_id, a.updated_at from jsonb_to_recordset(p_details) a(task_id uuid, updated_at timestamptz)
    order by task_id
  loop
    select t.* into v_task from public.tasks t
      where t.company_id = p_company_id and t.id = v_change.task_id and t.deleted_at is null
      for update;
    if not found then return 'not_found'; end if;
    select c.phone_number_id into v_number_id from public.conversations c
      where c.company_id = p_company_id and c.id = v_task.conversation_id;
    if v_number_id is not null and public.member_number_level(p_actor_id, v_number_id) = 'none' then
      return 'not_found';
    end if;
    if v_task.updated_at <> v_change.updated_at then return 'stale'; end if;
  end loop;

  for v_change in select * from jsonb_to_recordset(p_details)
    as d(task_id uuid, estimate integer, windows jsonb)
  loop
    select coalesce(range_agg(tstzrange(w.start, w."end", '[)')), '{}')
      into v_windows from jsonb_to_recordset(v_change.windows) w(start timestamptz, "end" timestamptz);
    if exists (
      select 1 from public.task_schedule_blocks b
      where b.company_id = p_company_id and b.task_id = v_change.task_id
        and not isempty(v_windows) and not (v_windows @> tstzrange(b.starts_at, b.ends_at, '[)'))
        and not exists (select 1 from jsonb_to_recordset(p_blocks) e(id uuid) where e.id = b.id)
    ) then return 'window'; end if;
  end loop;

  for v_change in select * from jsonb_to_recordset(p_blocks) as b(
    id uuid, task_id uuid, remove boolean, assignee_id uuid, starts_at timestamptz, ends_at timestamptz,
    visit boolean, confirm_address boolean, locked boolean, reschedule boolean
  )
  loop
    select * into v_old from public.task_schedule_blocks b where b.id = v_change.id;
    if found then
      if v_old.company_id <> p_company_id or v_old.task_id <> v_change.task_id then return 'not_found'; end if;
      if v_old.locked and not v_change.reschedule and
        (v_change.remove or not v_change.locked or
         row(v_old.assignee_id, v_old.starts_at, v_old.ends_at, v_old.address_key is not null)
          is distinct from row(v_change.assignee_id, v_change.starts_at, v_change.ends_at, v_change.visit))
      then return 'locked'; end if;
    elsif v_change.remove then
      return 'not_found';
    end if;
    if v_change.remove then continue; end if;

    select t.* into strict v_task from public.tasks t
      where t.company_id = p_company_id and t.id = v_change.task_id;
    select c.phone_number_id into v_number_id from public.conversations c
      where c.company_id = p_company_id and c.id = v_task.conversation_id;
    if not exists (select 1 from public.company_members cm where cm.company_id = p_company_id
      and cm.user_id = v_change.assignee_id and cm.deactivated_at is null)
      or (v_number_id is not null and public.member_number_level(v_change.assignee_id, v_number_id) = 'none')
    then return 'assignee'; end if;
    if v_change.visit and (public.dispatch_address(v_task) is null or
      (not v_change.confirm_address and v_old.address_key is distinct from md5(public.dispatch_address(v_task))))
    then return 'address'; end if;

    select coalesce(range_agg(tstzrange(w.start, w."end", '[)')), '{}')
      into v_windows from jsonb_to_recordset(p_details) d(task_id uuid, windows jsonb)
      cross join lateral jsonb_to_recordset(d.windows) w(start timestamptz, "end" timestamptz)
      where d.task_id = v_change.task_id;
    if not exists (select 1 from jsonb_to_recordset(p_details) d(task_id uuid) where d.task_id = v_change.task_id)
    then v_windows := v_task.dispatch_windows; end if;
    if v_change.ends_at - v_change.starts_at not between interval '5 minutes' and interval '12 hours'
    then return 'duration'; end if;
    if p_revision is null then continue; end if;
    if public.dispatch_fits_worker_shift(p_company_id, v_change.assignee_id, v_change.starts_at, v_change.ends_at) is false
    then return 'hours'; end if;
    if not isempty(v_windows) and not (v_windows @> tstzrange(v_change.starts_at, v_change.ends_at, '[)'))
    then return 'window'; end if;
    if exists (
      select 1 from public.task_schedule_blocks b
      join public.tasks t on t.company_id = b.company_id and t.id = b.task_id and t.deleted_at is null
      where b.company_id = p_company_id and b.assignee_id = v_change.assignee_id
        and b.starts_at < v_change.ends_at and b.ends_at > v_change.starts_at
        and not exists (select 1 from jsonb_to_recordset(p_blocks) e(id uuid) where e.id = b.id)
    ) or exists (
      select 1 from jsonb_to_recordset(p_blocks) b(
        id uuid, remove boolean, assignee_id uuid, starts_at timestamptz, ends_at timestamptz
      ) where b.id <> v_change.id and not b.remove and b.assignee_id = v_change.assignee_id
        and b.starts_at < v_change.ends_at and b.ends_at > v_change.starts_at
    ) then return 'overlap'; end if;
  end loop;

  if not public.dispatch_assign_booked(p_company_id, p_actor_id, p_blocks) then return 'crew'; end if;

  update public.tasks t
    set dispatch_estimate = d.estimate, dispatch_windows = coalesce((
      select range_agg(tstzrange(w.start, w."end", '[)'))
      from jsonb_to_recordset(d.windows) w(start timestamptz, "end" timestamptz)
    ), '{}')
    from jsonb_to_recordset(p_details) d(task_id uuid, estimate integer, windows jsonb)
    where t.company_id = p_company_id and t.id = d.task_id;

  delete from public.task_schedule_blocks b using jsonb_to_recordset(p_blocks) e(id uuid, remove boolean)
    where b.company_id = p_company_id and b.id = e.id and e.remove;
  insert into public.task_schedule_blocks (id, company_id, task_id, assignee_id, starts_at, ends_at, locked, address_key)
    select b.id, p_company_id, b.task_id, b.assignee_id, b.starts_at, b.ends_at, b.locked,
      case when b.visit then md5(public.dispatch_address(t)) end
    from jsonb_to_recordset(p_blocks) b(id uuid, task_id uuid, remove boolean, assignee_id uuid,
      starts_at timestamptz, ends_at timestamptz, locked boolean, visit boolean)
    join public.tasks t on t.company_id = p_company_id and t.id = b.task_id
    where not b.remove
    on conflict (id) do update set assignee_id = excluded.assignee_id, starts_at = excluded.starts_at,
      ends_at = excluded.ends_at, locked = excluded.locked, address_key = excluded.address_key
      where task_schedule_blocks.company_id = excluded.company_id
        and task_schedule_blocks.task_id = excluded.task_id;

  for v_change in
    select distinct t.conversation_id, c.phone_number_id
    from jsonb_to_recordset(p_blocks) b(task_id uuid)
    join public.tasks t on t.company_id = p_company_id and t.id = b.task_id
    left join public.conversations c on c.company_id = t.company_id and c.id = t.conversation_id
  loop
    perform public.broadcast_number_scoped(jsonb_build_object('conversation_id', v_change.conversation_id),
      'task.changed', p_company_id, v_change.phone_number_id);
  end loop;
  update public.companies set dispatch_revision = dispatch_revision + 1 where id = p_company_id;
  return 'ok';
end;
$function$;

-- Adds the workspace's hours and who is on each task.
CREATE OR REPLACE FUNCTION public.api_dispatch_read(p_company_id uuid, p_actor_id uuid, p_day date, p_days integer, p_task_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with workspace as (
    select co.*,
      p_day::timestamp at time zone co.timezone as range_start,
      (p_day + p_days)::timestamp at time zone co.timezone as range_end
    from public.companies co
    where co.id = p_company_id and p_days between 1 and 14
      and exists (select 1 from public.company_members cm where cm.company_id = co.id
        and cm.user_id = p_actor_id and cm.deactivated_at is null)
  ), hidden as (
    select phone_number_id from public.member_number_levels(p_actor_id, p_company_id)
    where level = 'none'
  ), active_blocks as (
    select b.*
    from workspace w join public.task_schedule_blocks b on b.company_id = w.id
    join public.company_members cm on cm.company_id = b.company_id and cm.user_id = b.assignee_id
    where b.starts_at < w.range_end and b.ends_at > w.range_start
      and cm.deactivated_at is null
  ), relevant as (
    select t.id, t.title, t.due_on, t.due_at, t.dispatch_estimate, t.dispatch_windows,
      t.conversation_id, t.message_id, t.source_call_id,
      public.dispatch_address(t) as address, t.lat, t.lng, t.updated_at,
      t.assigned_user_id, (select coalesce(jsonb_agg(a.user_id order by a.added_at, a.user_id), '[]')
        from public.task_assignees a where a.task_id = t.id) as assignee_ids,
      public.task_done_at(t) is not null as done,
      (select count(*) from public.task_schedule_blocks b
        join public.company_members cm on cm.company_id = b.company_id and cm.user_id = b.assignee_id
        where b.company_id = w.id and b.task_id = t.id and cm.deactivated_at is null) as scheduled_count
    from workspace w join public.tasks t on t.company_id = w.id
    left join public.conversations c on c.company_id = w.id and c.id = t.conversation_id
    where t.deleted_at is null
      and not exists (select 1 from hidden h where h.phone_number_id = c.phone_number_id)
      and (t.id = p_task_id or public.task_done_at(t) is null
        or exists (select 1 from active_blocks b where b.task_id = t.id))
  ), queue as (
    select r.* from relevant r
    order by (r.id is not distinct from p_task_id) desc, r.due_on nulls last,
      r.due_at nulls last, r.updated_at desc, r.id
    limit 201
  ), days as (
    select p_day + n as day, w.timezone,
      case when e.entry is not null then e.entry -> 'hours'
        else w.business_hours -> lower(to_char(p_day + n, 'Dy')) end as hours
    from workspace w cross join generate_series(0, p_days - 1) n
    left join lateral (
      select item as entry from jsonb_array_elements(w.business_hours_exceptions) item
      where (p_day + n)::text between item ->> 'from' and item ->> 'to'
      limit 1
    ) e on true
  )
  select jsonb_build_object(
    'revision', w.dispatch_revision, 'timezone', w.timezone, 'business_hours', w.business_hours,
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('id', cm.user_id, 'name', p.display_name, 'shifts', cm.dispatch_shifts,
        'availability', coalesce((select jsonb_object_agg(d.day, a.hours) from days d
          cross join lateral (select public.dispatch_worker_availability(w.id, cm.user_id, d.day) as hours) a
          where a.hours is not null), '{}'::jsonb))
        order by p.display_name, cm.user_id)
      from public.company_members cm left join public.profiles p on p.user_id = cm.user_id
      where cm.company_id = w.id and cm.deactivated_at is null
    ), '[]'::jsonb),
    'days', coalesce((
      select jsonb_agg(jsonb_build_object('date', d.day,
        'start', d.day::timestamp at time zone d.timezone,
        'end', (d.day + 1)::timestamp at time zone d.timezone,
        'closed', coalesce(d.hours = 'null'::jsonb, w.business_hours <> '{}'::jsonb),
        'opens_at', (d.day + (d.hours ->> 'open')::time) at time zone d.timezone,
        'closes_at', (d.day + (d.hours ->> 'close')::time +
          case when d.hours ->> 'close' < d.hours ->> 'open' then interval '1 day' else interval '0' end)
          at time zone d.timezone) order by d.day)
      from days d
    ), '[]'::jsonb),
    'tasks', coalesce((
      select jsonb_agg((to_jsonb(q) - 'dispatch_windows') || jsonb_build_object('windows',
        coalesce((select jsonb_agg(jsonb_build_object('start', lower(a), 'end', upper(a)))
          from unnest(q.dispatch_windows) a), '[]'::jsonb)) order by q.due_on nulls last, q.due_at nulls last, q.id)
      from relevant q
      where exists (select 1 from queue x where x.id = q.id)
        or exists (select 1 from active_blocks b where b.task_id = q.id)
    ), '[]'::jsonb),
    'queue_truncated', (select count(*) > 200 from queue),
    'blocks', coalesce((
      select jsonb_agg((to_jsonb(b) - 'company_id' - 'address_key') ||
        jsonb_build_object('visit', b.address_key is not null,
          'address_confirmed', coalesce(b.address_key = md5(r.address), false))
        order by b.starts_at, b.id)
      from active_blocks b join relevant r on r.id = b.task_id
    ), '[]'::jsonb)
  ) from workspace w
$function$;

-- Bookings and, when undoing, the people each task had before, saved together.
create function public.api_planner_save(p_company_id uuid, p_actor_id uuid, p_blocks jsonb, p_crews jsonb)
returns text language plpgsql set search_path = '' as $$
declare
  v_result text;
  v_crew record;
begin
  v_result := public.api_dispatch_publish(p_company_id, p_actor_id, null, p_blocks, '[]');
  if v_result <> 'ok' then return v_result; end if;
  for v_crew in select c.task_id, c.assignee_ids from jsonb_to_recordset(p_crews) c(task_id uuid, assignee_ids uuid[])
    where c.task_id in (select b.task_id from jsonb_to_recordset(p_blocks) b(task_id uuid))
  loop
    perform public.set_task_assignees(p_company_id, v_crew.task_id, v_crew.assignee_ids, p_actor_id);
  end loop;
  return 'ok';
end;
$$;

-- A person's whole week at once. Keys are weekdays from 1 (Monday); a missing one follows the workspace.
create function public.api_planner_set_hours(p_company_id uuid, p_actor_id uuid, p_worker_id uuid, p_shifts jsonb)
returns text language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.company_members cm where cm.company_id = p_company_id
    and cm.user_id = p_actor_id and cm.deactivated_at is null and cm.role in ('owner', 'admin'))
  then return 'not_found'; end if;
  update public.company_members cm set dispatch_shifts = p_shifts
  where cm.company_id = p_company_id and cm.user_id = p_worker_id and cm.deactivated_at is null;
  if not found then return 'not_found'; end if;
  update public.companies set dispatch_revision = dispatch_revision + 1 where id = p_company_id;
  return 'ok';
end;
$$;

revoke all on function public.api_planner_save(uuid, uuid, jsonb, jsonb),
  public.api_planner_set_hours(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.api_planner_save(uuid, uuid, jsonb, jsonb),
  public.api_planner_set_hours(uuid, uuid, uuid, jsonb) to service_role;
