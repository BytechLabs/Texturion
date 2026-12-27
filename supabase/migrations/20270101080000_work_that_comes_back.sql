-- Work somebody does again months from now. The next one is made when this one is
-- finished, for a day nobody has agreed to yet, so it comes without a visit. Until
-- that day is near it isn't among what waits for a place in the week.

create function pg_temp.reword(p_name regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_body text := pg_get_functiondef(p_name);
begin
  if strpos(v_body, p_old) = 0 then raise exception '% no longer has the text this changes', p_name; end if;
  execute replace(v_body, p_old, p_new);
end $$;

comment on column public.task_series.visits is
  'The visits each occurrence is booked with: [{day, start, minutes, assignee_id, locked, visit, off_hours}]. '
  '`day` counts from the day the occurrence falls on, or from the first visit when the next one waits for this one '
  'to be done. Null when nobody has booked it, or somebody took the visits off for good. Empty when each one is '
  'agreed on before it is booked.';

select pg_temp.reword(
  'public.api_set_task_repeat(uuid,uuid,uuid,jsonb)',
  $old$     set visits = coalesce(public.task_visit_pattern(p_company_id, v_task.id),
       case when v_old.kind = v_new.kind then v_old.visits end),
$old$,
  $new$     set visits = case when (p_repeat ->> 'books_itself')::boolean is false then '[]'
         else coalesce(public.task_visit_pattern(p_company_id, v_task.id),
           case when v_old.kind = v_new.kind then v_old.visits end) end,
$new$);

-- "In a year" is a year from the day somebody says so, also about work finished long ago.
select pg_temp.reword(
  'public.api_set_task_repeat(uuid,uuid,uuid,jsonb)',
  $old$    -- Repeat-after-done set on a job that is already done.
    perform public.task_series_on_done(v_task);
$old$,
  $new$    -- Repeat-after-done set on a job that is already done.
    if (p_repeat ->> 'books_itself')::boolean is false then
      perform public.task_series_spawn_after(v_new, 1, (now() at time zone v_tz)::date);
    else
      perform public.task_series_on_done(v_task);
    end if;
$new$);

-- A repeat somebody stopped has nothing left to carry on from, so this one starts a new one.
select pg_temp.reword(
  'public.api_set_task_repeat(uuid,uuid,uuid,jsonb)',
  $old$  v_same := v_old.id is not null
$old$,
  $new$  v_same := v_old.id is not null
    and (v_old.stopped_at is null or (p_repeat ->> 'books_itself')::boolean is distinct from false)
$new$);

-- A task without a time is followed by one without a time. It used to say 9 AM, which nobody chose.
select pg_temp.reword(
  'public.api_set_task_repeat(uuid,uuid,uuid,jsonb)',
  $old$     v_task.due_on is null, v_anchor,$old$,
  $new$     v_task.due_at is not null and (p_repeat ->> 'books_itself')::boolean is distinct from false, v_anchor,$new$);

select pg_temp.reword(
  'public.task_series_spawn(public.task_series,integer,date,timestamptz)',
  $old$     case when s.due_time_set or s.kind = 'after_done' then p_due end,
     case when not s.due_time_set and s.kind = 'schedule' then p_on end,
$old$,
  $new$     case when s.due_time_set then p_due end,
     case when not s.due_time_set then coalesce(p_on, (p_due at time zone s.time_zone)::date) end,
$new$);

-- The Planner shows what waits, and "Book all" gives it a place. A task that repeats has its
-- own day, so it waits from the week that day is in and is never done weeks early.
select pg_temp.reword(
  'public.api_dispatch_read(uuid,uuid,date,integer,uuid)',
  $old$      and (t.id = p_task_id or public.task_done_at(t) is null
$old$,
  $new$      and (t.id = p_task_id or (public.task_done_at(t) is null and (t.series_id is null
          or coalesce(t.due_on, (t.due_at at time zone w.timezone)::date, p_day) < p_day + p_days))
$new$);

-- For you counts the work ahead of somebody. What repeats months from now isn't that yet.
select pg_temp.reword(
  'public.api_for_you_by_line(uuid,uuid,timestamptz,integer,uuid[],uuid)',
  $old$      and exists (select 1 from public.task_assignees tas where tas.task_id = t.id and tas.user_id = p_user_id and tas.company_id = p_company_id)
      and public.task_done_at(t) is null
$old$,
  $new$      and exists (select 1 from public.task_assignees tas where tas.task_id = t.id and tas.user_id = p_user_id and tas.company_id = p_company_id)
      and public.task_done_at(t) is null
      and (t.series_id is null or coalesce(booking.starts_at, t.due_at, t.due_on::timestamp at time zone clock.timezone, p_now) < p_now + interval '14 days')
$new$);

select pg_temp.reword(
  'public.api_for_you_by_line(uuid,uuid,timestamptz,integer,uuid[],uuid)',
  $old$      and t.assigned_user_id is null
      and public.task_done_at(t) is null
$old$,
  $new$      and t.assigned_user_id is null
      and public.task_done_at(t) is null
      and (t.series_id is null or coalesce(booking.starts_at, t.due_at, t.due_on::timestamp at time zone clock.timezone, p_now) < p_now + interval '14 days')
$new$);

drop function pg_temp.reword(regprocedure, text, text);
