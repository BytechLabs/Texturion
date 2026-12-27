-- A reminder somebody cancelled is not planned again for the same visit.
--
-- Reminders are planned after every change to a task. One cancelled by hand left
-- nothing behind that the planning looked at, so a new title queued it again.
--
-- A new time is another visit, so its reminders are planned as before. So are the
-- ones the server cancelled itself, which have no canceled_by. Turning reminders
-- off and on for the task asks for the cancelled ones again.

-- Which visit it was about. It is filled in when a reminder is sent, and now when
-- somebody cancels one too.
create or replace trigger scheduled_messages_record_reminder_booking
  before update of status on public.scheduled_messages
  for each row when (
    old.status is distinct from new.status and (
      (new.origin in ('reminder', 'correction') and new.status = 'sent')
      or (new.origin = 'reminder' and new.status = 'canceled' and new.canceled_by is not null)
    )
  )
  execute function public.record_reminder_booking();

do $migration$
declare
  v_edit record;
  v_body text;
begin
  for v_edit in select * from (values
    ('public.api_sync_task_reminders(uuid,uuid,uuid,jsonb,text,text,timestamptz)',
      E'  loop\n    insert into public.scheduled_messages (',
      $new$  loop
    continue when exists (
      select 1 from public.scheduled_messages s
       where s.company_id = p_company_id and s.task_id = p_task_id and s.origin = 'reminder'
         and s.reminder_offset_minutes = (v_reminder->>'offset_minutes')::integer
         and s.status = 'canceled' and s.canceled_by is not null
         and (s.advertised_due_at, s.advertised_due_on)
           is not distinct from (public.task_appointment_at(v_task), public.task_appointment_on(v_task))
    );
    insert into public.scheduled_messages ($new$),
    ('public.set_task_reminders_off(uuid,uuid,boolean,uuid)',
      E'  perform set_config(''loonext.task_actor''',
      $new$  if v_task.reminders_off and not p_off then
    update public.scheduled_messages
       set advertised_due_at = null, advertised_due_on = null, updated_at = now()
     where company_id = p_company_id and task_id = p_task_id
       and origin = 'reminder' and status = 'canceled';
  end if;

  perform set_config('loonext.task_actor'$new$)
  ) as edits(name, old_text, new_text)
  loop
    v_body := pg_get_functiondef(v_edit.name::regprocedure);
    if strpos(v_body, v_edit.old_text) = 0 then
      raise exception '% no longer has the text this changes', v_edit.name;
    end if;
    execute replace(v_body, v_edit.old_text, v_edit.new_text);
  end loop;
end $migration$;
