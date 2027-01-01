-- Once a due date has passed, a visit still to come is the date to go by (D327). A task that is booked again is not
-- late in For you, and nobody is told that it is overdue.
create function public.task_visit_ahead(p_company uuid, p_task uuid, p_now timestamptz)
returns boolean language sql stable set search_path to '' as $$
  select exists (
    select 1
      from public.task_schedule_blocks b
      left join public.company_members cm on cm.company_id = b.company_id and cm.user_id = b.assignee_id
     where b.company_id = p_company and b.task_id = p_task and b.ends_at > p_now and cm.deactivated_at is null)
$$;
revoke all on function public.task_visit_ahead(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.task_visit_ahead(uuid, uuid, timestamptz) to service_role;

create function pg_temp.swapped(p_text text, p_from text, p_to text, p_times integer) returns text language plpgsql as $$
begin
  if (length(p_text) - length(replace(p_text, p_from, ''))) / length(p_from) <> p_times then
    raise exception 'This line is not there % time(s) any more: %', p_times, p_from;
  end if;
  return replace(p_text, p_from, p_to);
end $$;

do $migration$
declare
  v_for_you text := pg_get_functiondef('public.api_for_you_by_line(uuid,uuid,timestamptz,integer,uuid[],uuid)'::regprocedure);
  v_notices text := pg_get_functiondef('public.api_due_task_notices'::regproc);
begin
  v_for_you := pg_temp.swapped(v_for_you,
    'coalesce(t.due_at < p_now, t.due_on < clock.today, false) as overdue',
    'coalesce(t.due_at < p_now, t.due_on < clock.today, false) and not public.task_visit_ahead(t.company_id, t.id, p_now) as overdue', 2);
  v_for_you := pg_temp.swapped(v_for_you,
    'and (t.due_at < p_now or t.due_on < (select today from clock))',
    E'and (t.due_at < p_now or t.due_on < (select today from clock))\n      and not public.task_visit_ahead(t.company_id, t.id, p_now)', 1);
  execute v_for_you;

  execute pg_temp.swapped(v_notices,
    'and t.overdue_notified_at is null',
    E'and t.overdue_notified_at is null\n           and not public.task_visit_ahead(t.company_id, t.id, now())', 1);
end $migration$;

drop function pg_temp.swapped(text, text, text, integer);
