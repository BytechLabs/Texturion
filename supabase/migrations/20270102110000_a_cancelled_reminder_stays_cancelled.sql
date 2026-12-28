-- A reminder somebody cancelled stays cancelled.
--
-- Every change to a task plans its reminders again: the waiting ones are taken
-- away and the planned ones written. A reminder a person had cancelled is not
-- waiting, so it was written again, and a new title on the task was enough to
-- send the customer the text somebody had decided against.
--
-- Now the plan leaves out a reminder that a person cancelled, for as long as
-- it would go out at the same time. When the visit moves, its reminder is a
-- new one and is planned as before. Restoring the cancelled one brings it
-- back, as it always did. What the plan itself cancels has nobody's name on
-- it, so it is not kept back.

do $migration$
declare
  v_definition text := pg_get_functiondef(
    'public.api_sync_task_reminders(uuid, uuid, uuid, jsonb, text, text, timestamptz)'::regprocedure
  );
  v_anchor constant text := E'  loop\n    insert into public.scheduled_messages (';
  v_kept constant text := $sql$  loop
    -- Somebody cancelled this very reminder. It stays cancelled.
    if exists (
      select 1 from public.scheduled_messages s
       where s.company_id = p_company_id
         and s.task_id = p_task_id
         and s.origin = 'reminder'
         and s.status = 'canceled'
         and s.canceled_by is not null
         and s.reminder_offset_minutes = (v_reminder->>'offset_minutes')::integer
         and s.send_at = (v_reminder->>'send_at')::timestamptz
    ) then
      continue;
    end if;
    insert into public.scheduled_messages ($sql$;
begin
  if (length(v_definition) - length(replace(v_definition, v_anchor, ''))) / length(v_anchor) <> 1 then
    raise exception 'api_sync_task_reminders: where a reminder is written was not found once';
  end if;
  execute replace(v_definition, v_anchor, v_kept);
end $migration$;
