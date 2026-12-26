-- A repeating task made its next occurrence without a visit, so somebody booked
-- the same job again every time. The series now keeps the visit: which day it
-- falls on, when, for how long and who goes. Every new occurrence is booked
-- from it.

alter table public.task_series add column visits jsonb;
comment on column public.task_series.visits is
  'The visits each occurrence is booked with: [{day, start, minutes, assignee_id, locked, visit, off_hours}]. '
  '`day` counts from the day the occurrence falls on, or from the first visit when the next one waits for this one '
  'to be done. Null when nobody has booked it, or somebody took the visits off for good.';

-- Whether the workspace is shut that day: 'holiday' for a date it said so, 'closed' for a weekday.
create function public.dispatch_day_closed(p_company uuid, p_day date) returns text
language sql stable set search_path to '' as $$
  select case
    when away.entry is not null then case when coalesce(away.entry -> 'hours', 'null') = 'null' then 'holiday' end
    when coalesce(co.business_hours, '{}') <> '{}'
      and coalesce(co.business_hours -> lower(to_char(p_day, 'Dy')), 'null') = 'null' then 'closed'
  end
  from public.companies co
  left join lateral (
    select item as entry from jsonb_array_elements(co.business_hours_exceptions) item
    where p_day::text between item ->> 'from' and item ->> 'to' limit 1
  ) away on true
  where co.id = p_company
$$;

-- What a booked occurrence says about the rest. Work already over is left out unless there is nothing else.
create function public.task_visit_pattern(p_company_id uuid, p_task_id uuid) returns jsonb
language sql stable set search_path to '' as $$
  with booked as (
    select b.*, (b.starts_at at time zone co.timezone) as starts,
      s.kind, t.occurrence_on
    from public.tasks t
    join public.task_series s on s.id = t.series_id
    join public.companies co on co.id = t.company_id
    join public.task_schedule_blocks b on b.company_id = t.company_id and b.task_id = t.id
    where t.company_id = p_company_id and t.id = p_task_id
      and b.starts_at >= public.task_visit_start(p_company_id, p_task_id)
  )
  select jsonb_agg(jsonb_build_object(
    'day', booked.starts::date - case when booked.kind = 'schedule' then booked.occurrence_on
      else (select min(first.starts)::date from booked first) end,
    'start', to_char(booked.starts, 'HH24:MI:SS'),
    'minutes', round(extract(epoch from booked.ends_at - booked.starts_at) / 60)::integer,
    'assignee_id', booked.assignee_id, 'locked', booked.locked, 'visit', booked.address_key is not null,
    -- Somebody who was booked outside their hours on purpose is booked there again.
    'off_hours', public.dispatch_fits_worker_shift(p_company_id, booked.assignee_id, booked.starts_at, booked.ends_at) is false
      or public.dispatch_day_closed(p_company_id, booked.starts::date) = 'closed'
  ) order by booked.starts_at, booked.id)
  from booked
$$;

-- Books one occurrence from its series. Somebody who is off, busy or gone is
-- left out. When that is everybody, the visit keeps its time with nobody on it.
create function public.task_series_book(
  p_series_id uuid, p_task_id uuid, p_on date, p_actor_id uuid, p_leaving uuid[] default '{}'
) returns uuid[]
language plpgsql set search_path to '' as $$
declare
  s public.task_series;
  v_task public.tasks;
  v_zone text;
  v_number uuid;
  v_address text;
  v_ids uuid[];
  v_people uuid[];
  v_crew uuid[];
begin
  select * into s from public.task_series where id = p_series_id;
  select * into v_task from public.tasks where id = p_task_id;
  if s.visits is null or p_on is null or v_task.id is null then return '{}'; end if;
  select co.timezone into v_zone from public.companies co where co.id = s.company_id;
  select c.phone_number_id into v_number from public.conversations c where c.id = v_task.conversation_id;
  v_address := public.dispatch_address(v_task);

  with wanted as (
    select w.*, p_on + w.day as on_day, (p_on + w.day + w.start) at time zone v_zone as starts_at,
      ((p_on + w.day + w.start) at time zone v_zone) + make_interval(mins => w.minutes) as ends_at
    from jsonb_to_recordset(s.visits) w(
      day integer, start time, minutes integer, assignee_id uuid, locked boolean, visit boolean, off_hours boolean)
  ), checked as (
    select w.*, coalesce(w.assignee_id is not null
      and exists (select 1 from public.company_members cm
        where cm.company_id = s.company_id and cm.user_id = w.assignee_id and cm.deactivated_at is null)
      and (v_number is null or public.member_number_level(w.assignee_id, v_number) <> 'none')
      and not exists (select 1 from public.member_time_off o
        where o.company_id = s.company_id and o.user_id = w.assignee_id and w.on_day between o.starts_on and o.ends_on)
      and public.dispatch_day_closed(s.company_id, w.on_day) is distinct from 'holiday'
      and (w.off_hours or case public.dispatch_fits_worker_shift(s.company_id, w.assignee_id, w.starts_at, w.ends_at)
        when true then true when false then false
        else public.dispatch_day_closed(s.company_id, w.on_day) is null end)
      and not exists (select 1 from public.task_schedule_blocks b
        join public.tasks t on t.company_id = b.company_id and t.id = b.task_id
          and t.deleted_at is null and public.task_done_at(t) is null
        where b.company_id = s.company_id and b.assignee_id = w.assignee_id and b.task_id <> p_task_id
          and b.starts_at < w.ends_at and b.ends_at > w.starts_at), false) as going
    from wanted w
  ), placed as (
    select distinct w.starts_at, w.ends_at, w.locked, w.visit, case when w.going then w.assignee_id end as assignee_id
    from checked w
    where w.going or not exists (
      select 1 from checked other where other.going and other.starts_at = w.starts_at and other.ends_at = w.ends_at)
  ), booked as (
    insert into public.task_schedule_blocks (id, company_id, task_id, assignee_id, starts_at, ends_at, locked, address_key)
    select gen_random_uuid(), s.company_id, p_task_id, p.assignee_id, p.starts_at, p.ends_at, p.locked,
      case when p.visit then md5(v_address) end
    from placed p
    -- Never half a job, and never one in the past.
    where not exists (select 1 from checked w where w.starts_at <= now())
    returning id, assignee_id, starts_at
  )
  select coalesce(array_agg(b.id), '{}'),
    coalesce(array_agg(b.assignee_id order by b.starts_at) filter (where b.assignee_id is not null), '{}')
    into v_ids, v_people from booked b;

  if cardinality(v_ids) > 0 then
    -- Everybody going is on the task, as when a visit is booked by hand.
    select coalesce(array_agg(x.user_id order by x.place), '{}') into v_crew from (
      select person.user_id, min(person.place) as place from (
        select a.user_id, row_number() over (order by a.added_at, a.user_id) as place
          from public.task_assignees a where a.task_id = p_task_id and a.user_id <> all (p_leaving)
        union all
        select u, 100 + ord from unnest(v_people) with ordinality as going(u, ord)
      ) person group by person.user_id order by 2 limit 10
    ) x;
    perform set_config('loonext.booking', 'on', true);
    perform public.task_set_assignees(p_task_id, v_crew, p_actor_id);
    perform set_config('loonext.booking', '', true);
    perform public.refresh_task_visits(s.company_id, array[p_task_id], p_actor_id);
    update public.companies set dispatch_revision = dispatch_revision + 1 where id = s.company_id;
  end if;
  return v_ids;
end;
$$;

-- Saves bookings as before. The first time a repeating task is booked, the ones
-- after it are booked too. `p_later` makes them match this one again, whether
-- its visit moved, changed hands or was taken off. What that did to them comes
-- back with the answer, so Undo can put every one of them back.
create function public.api_planner_save_repeating(
  p_company_id uuid, p_actor_id uuid, p_blocks jsonb, p_crews jsonb,
  p_reminders jsonb default '[]'::jsonb, p_texts jsonb default '[]'::jsonb, p_later boolean default false
) returns jsonb
language plpgsql set search_path to '' as $$
declare
  v_result jsonb := public.api_planner_save(p_company_id, p_actor_id, p_blocks, p_crews, p_reminders, p_texts);
  v_first record;
  v_next public.tasks;
  s public.task_series;
  v_before jsonb;
  v_was uuid[];
  v_leaving uuid[];
  v_added uuid[];
  v_repeated boolean := false;
  v_tasks jsonb := '[]';
  v_removed jsonb := '[]';
  v_new jsonb := '[]';
begin
  if v_result ->> 'outcome' <> 'ok' then return v_result; end if;
  for v_first in
    select distinct on (t.series_id) t.id, t.series_id, t.occurrence_no
      from jsonb_to_recordset(p_blocks) b(task_id uuid)
      join public.tasks t on t.company_id = p_company_id and t.id = b.task_id
     where t.series_id is not null order by t.series_id, t.occurrence_no
  loop
    select * into s from public.task_series where id = v_first.series_id for update;
    continue when not p_later and (s.visits is not null or not exists (
      select 1 from public.task_schedule_blocks b
       where b.company_id = p_company_id and b.task_id = v_first.id and b.ends_at > now()));

    v_was := array(select w.assignee_id from jsonb_to_recordset(s.visits) w(assignee_id uuid) where w.assignee_id is not null);
    update public.task_series set visits = public.task_visit_pattern(p_company_id, v_first.id)
     where id = s.id returning * into s;
    v_leaving := array(select unnest(v_was) except
      select w.assignee_id from jsonb_to_recordset(s.visits) w(assignee_id uuid) where s.visits is not null);
    if s.visits is not null and cardinality(v_leaving) > 0 then
      update public.task_series
         set assignee_ids = array(select u from unnest(assignee_ids) with ordinality x(u, ord) where u <> all (v_leaving) order by ord),
             assigned_user_id = (select u from unnest(assignee_ids) with ordinality x(u, ord) where u <> all (v_leaving) order by ord limit 1)
       where id = s.id returning * into s;
    end if;
    v_repeated := v_repeated or s.stopped_at is null;

    for v_next in
      select t.* from public.tasks t
       where t.series_id = s.id and t.occurrence_no > v_first.occurrence_no
         and t.deleted_at is null and public.task_done_at(t) is null
         and not exists (select 1 from jsonb_to_recordset(p_blocks) b(task_id uuid) where b.task_id = t.id)
       order by t.occurrence_no for update
    loop
      select coalesce(jsonb_agg(to_jsonb(b) - 'company_id' - 'address_key'), '[]') into v_before
        from public.task_schedule_blocks b where b.company_id = p_company_id and b.task_id = v_next.id;
      continue when not p_later and v_before <> '[]';
      v_tasks := v_tasks || jsonb_build_object('id', v_next.id, 'title', v_next.title, 'conversation_id', v_next.conversation_id,
        'assignee_ids', (select coalesce(jsonb_agg(a.user_id order by a.added_at, a.user_id), '[]')
          from public.task_assignees a where a.task_id = v_next.id));
      delete from public.task_schedule_blocks b where b.company_id = p_company_id and b.task_id = v_next.id;
      v_added := public.task_series_book(s.id, v_next.id,
        coalesce(v_next.occurrence_on, v_next.due_on, (v_next.due_at at time zone s.time_zone)::date), p_actor_id, v_leaving);
      if cardinality(v_added) = 0 then
        perform public.refresh_task_visits(p_company_id, array[v_next.id], p_actor_id);
      end if;
      v_removed := v_removed || v_before;
      v_new := v_new || to_jsonb(v_added);
      v_repeated := true;
      perform public.broadcast_number_scoped(jsonb_build_object('conversation_id', v_next.conversation_id), 'task.changed',
        p_company_id, (select c.phone_number_id from public.conversations c where c.id = v_next.conversation_id));
    end loop;
  end loop;
  return v_result || jsonb_build_object('repeated', v_repeated,
    'later', jsonb_build_object('tasks', v_tasks, 'removed', v_removed, 'added', v_new));
end;
$$;

revoke all on function public.dispatch_day_closed(uuid, date),
  public.task_visit_pattern(uuid, uuid),
  public.task_series_book(uuid, uuid, date, uuid, uuid[]),
  public.api_planner_save_repeating(uuid, uuid, jsonb, jsonb, jsonb, jsonb, boolean)
  from public, anon, authenticated;
grant execute on function public.dispatch_day_closed(uuid, date),
  public.task_visit_pattern(uuid, uuid),
  public.task_series_book(uuid, uuid, date, uuid, uuid[]),
  public.api_planner_save_repeating(uuid, uuid, jsonb, jsonb, jsonb, jsonb, boolean)
  to service_role;

create function pg_temp.reword(p_name regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_body text := pg_get_functiondef(p_name);
begin
  if strpos(v_body, p_old) = 0 then raise exception '% no longer has the text this changes', p_name; end if;
  execute replace(v_body, p_old, p_new);
end $$;

-- A new occurrence comes with its visit.
select pg_temp.reword(
  'public.task_series_spawn(public.task_series,integer,date,timestamptz)',
  $old$  if s.remind_customer and s.kind = 'schedule' and s.conversation_id is not null then
    perform public.calendar_enqueue_reminder_replan$old$,
  $new$  perform public.task_series_book(
    s.id, v_id, coalesce(p_on, (p_due at time zone s.time_zone)::date), s.created_by_user_id);

  if s.remind_customer and s.kind = 'schedule' and s.conversation_id is not null then
    perform public.calendar_enqueue_reminder_replan$new$);

-- A task booked before it was made to repeat repeats with its visit.
select pg_temp.reword(
  'public.api_set_task_repeat(uuid,uuid,uuid,jsonb)',
  $old$         occurrence_on = case when v_new.kind = 'schedule' then v_anchor end
   where id = v_task.id
  returning * into v_task;
$old$,
  $new$         occurrence_on = case when v_new.kind = 'schedule' then v_anchor end
   where id = v_task.id
  returning * into v_task;
  update public.task_series
     set visits = coalesce(public.task_visit_pattern(p_company_id, v_task.id),
       case when v_old.kind = v_new.kind then v_old.visits end)
   where id = v_new.id
  returning * into v_new;
$new$);

-- Giving this one and the ones after it to somebody else gives them the visits still to be made.
select pg_temp.reword(
  'public.api_edit_task_series(uuid,uuid,uuid,jsonb)',
  $old$  -- The crew on the later occurrences: exactly this set.
  if v_set_as then
$old$,
  $new$  -- The crew on the later occurrences: exactly this set.
  if v_set_as then
    update public.task_series
       set visits = (
         select jsonb_agg(distinct case when (w ->> 'assignee_id')::uuid = any (v_assignees) then w
           else w || jsonb_build_object('assignee_id', v_assignees[1]) end)
         from jsonb_array_elements(visits) w)
     where id = s.id and visits is not null;
$new$);

-- Somebody who leaves hands over the visits still to be made as well.
select pg_temp.reword(
  'public.hand_over_bookings(uuid,uuid,uuid)',
  $old$begin
$old$,
  $new$begin
  update public.task_series s
     set visits = (
           select jsonb_agg(distinct case when (w ->> 'assignee_id')::uuid = p_from
             then w || jsonb_build_object('assignee_id', p_to) else w end)
           from jsonb_array_elements(s.visits) w),
         assignee_ids = case when p_to is null or p_to = any (s.assignee_ids) then array_remove(s.assignee_ids, p_from)
           else array_replace(s.assignee_ids, p_from, p_to) end,
         assigned_user_id = case when s.assigned_user_id = p_from then p_to else s.assigned_user_id end
   where s.company_id = p_company_id and s.stopped_at is null
     and exists (select 1 from jsonb_array_elements(s.visits) w where (w ->> 'assignee_id')::uuid = p_from);
$new$);

select pg_temp.reword(
  'public.api_dispatch_read(uuid,uuid,date,integer,uuid)',
  $old$      public.task_done_at(t) is not null as done,
$old$,
  $new$      public.task_done_at(t) is not null as done,
      exists (select 1 from public.task_series s where s.id = t.series_id and (s.stopped_at is null or exists (
        select 1 from public.tasks later where later.series_id = s.id and later.occurrence_no > t.occurrence_no
          and later.deleted_at is null and public.task_done_at(later) is null))) as repeats,
$new$);

-- Repeating tasks already booked by hand carry on from the last visit they have.
update public.task_series s
   set visits = public.task_visit_pattern(s.company_id, booked.id)
  from (
    select distinct on (t.series_id) t.series_id, t.id
      from public.tasks t
     where t.series_id is not null and t.deleted_at is null
       and exists (select 1 from public.task_schedule_blocks b where b.company_id = t.company_id and b.task_id = t.id)
     order by t.series_id, t.occurrence_no desc
  ) booked
 where booked.series_id = s.id and s.stopped_at is null;

-- Every migration can run in one session, where this would still be there for the next.
drop function pg_temp.reword(regprocedure, text, text);
