-- Somebody booking a weekly clean looks for "every week" where they book it. It
-- was only on the task, so they booked the first visit and stopped there.

-- Saves bookings, and makes the task repeat from them: `{task_id, unit, every}`.
-- Both or neither. Undo sends back what this answers with as `repeat`: the task
-- and the due day it had, without a unit.
create function public.api_planner_save_with_repeat(
  p_company_id uuid, p_actor_id uuid, p_blocks jsonb, p_crews jsonb,
  p_reminders jsonb, p_texts jsonb, p_later boolean, p_repeat jsonb
) returns jsonb
language plpgsql set search_path to '' as $$
declare
  v_task public.tasks;
  v_first date;
  v_due date;
  v_result jsonb;
  v_set jsonb;
begin
  select * into v_task from public.tasks t
   where t.company_id = p_company_id and t.id = (p_repeat ->> 'task_id')::uuid and t.deleted_at is null
   for update;
  if v_task.id is null then return jsonb_build_object('outcome', 'not_found'); end if;

  if p_repeat ->> 'unit' is null then
    perform public.api_set_task_repeat(p_company_id, v_task.id, p_actor_id, null);
    update public.tasks set due_on = (p_repeat ->> 'due_on')::date, due_at = (p_repeat ->> 'due_at')::timestamptz
     where id = v_task.id
       and (due_on, due_at) is distinct from ((p_repeat ->> 'due_on')::date, (p_repeat ->> 'due_at')::timestamptz);
    return public.api_planner_save_repeating(p_company_id, p_actor_id, p_blocks, p_crews, p_reminders, p_texts, p_later);
  end if;

  v_result := public.api_planner_save_repeating(p_company_id, p_actor_id, p_blocks, p_crews, p_reminders, p_texts, p_later);
  -- Somebody else made it repeat in the meantime: theirs stands, and this visit is in it.
  if v_result ->> 'outcome' <> 'ok' or v_task.series_id is not null then return v_result; end if;

  select min((b.starts_at at time zone co.timezone)::date),
      coalesce(v_task.due_on, (v_task.due_at at time zone min(co.timezone))::date)
    into v_first, v_due
    from public.companies co
    join public.task_schedule_blocks b on b.company_id = co.id and b.task_id = v_task.id and b.ends_at > now()
   where co.id = p_company_id;
  if v_first is null then return v_result; end if;
  -- It counts from the visit when it has no day of its own, or one that is already over by then.
  if v_due is null or v_due < v_first then
    update public.tasks set due_on = v_first, due_at = null where id = v_task.id;
  end if;
  v_set := public.api_set_task_repeat(p_company_id, v_task.id, p_actor_id, jsonb_build_object(
    'kind', 'schedule', 'unit', p_repeat ->> 'unit', 'every', p_repeat -> 'every',
    'remind_customer', (select not t.reminders_off from public.tasks t where t.id = v_task.id)));
  if v_set ->> 'outcome' <> 'set' then raise exception 'A booked task could not be made to repeat: %', v_set; end if;
  return v_result || jsonb_build_object('repeated', true, 'repeat_undo',
    jsonb_build_object('task_id', v_task.id, 'due_on', v_task.due_on, 'due_at', v_task.due_at));
end;
$$;

revoke all on function public.api_planner_save_with_repeat(uuid, uuid, jsonb, jsonb, jsonb, jsonb, boolean, jsonb)
  from public, anon, authenticated;
grant execute on function public.api_planner_save_with_repeat(uuid, uuid, jsonb, jsonb, jsonb, jsonb, boolean, jsonb)
  to service_role;
