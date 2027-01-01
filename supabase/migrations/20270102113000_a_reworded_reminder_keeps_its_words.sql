-- A reminder somebody reworded or moved keeps their words and their time.
--
-- Reminders are planned after every change to a task: the waiting ones are
-- taken away and the planned ones put in. A reminder whose words or time
-- somebody had changed by hand was taken away with the rest, so a new title
-- on the task put the planned words back, and nobody was told.
--
-- Now a waiting reminder says who last changed it, and which visit it was
-- about when they did. Planning leaves it as it is while the task still has
-- that visit, that conversation and that reminder. A new time is another
-- visit, so its reminders are planned as before, in the planned words: what
-- somebody wrote about Tuesday is not sent about Thursday.

alter table public.scheduled_messages
  add column edited_by uuid references auth.users (id) on delete set null;

comment on column public.scheduled_messages.edited_by is
  'Who last changed the words or the time of this text while it waited. Nobody: it is as it was planned.';

-- Which visit it was about. It is filled in when a reminder is sent, when
-- somebody cancels one, and now when somebody changes one that waits.
create trigger scheduled_messages_record_edited_booking
  before update of edited_by on public.scheduled_messages
  for each row when (
    new.origin = 'reminder' and new.edited_by is not null and new.status in ('pending', 'held')
  )
  execute function public.record_reminder_booking();

do $migration$
declare
  v_edit record;
  v_body text;
begin
  for v_edit in select * from (values
    -- The waiting ones are taken away, except one somebody changed for this visit.
    ('public.api_sync_task_reminders(uuid,uuid,uuid,jsonb,text,text,timestamptz)',
      E'       and origin = ''reminder''\n       and status = ''pending''\n    returning 1',
      $new$       and origin = 'reminder'
       and status = 'pending'
       and not (
         edited_by is not null
         and v_task.deleted_at is null and not v_task.reminders_off
         and conversation_id is not distinct from v_task.conversation_id
         and (advertised_due_at, advertised_due_on)
           is not distinct from (public.task_appointment_at(v_task), public.task_appointment_on(v_task))
         and exists (
           select 1 from jsonb_array_elements(coalesce(p_reminders, '[]'::jsonb)) item
            where (item->>'offset_minutes')::integer = reminder_offset_minutes
         )
       )
    returning 1$new$),
    -- A held one is brought up to date with the plan, except one somebody changed for this visit.
    -- Brought up to date, it is the planned words again, and nobody's.
    ('public.api_sync_task_reminders(uuid,uuid,uuid,jsonb,text,text,timestamptz)',
      E'       set body = p.body,\n           send_at = p.send_at,',
      $new$       set body = p.body,
           edited_by = null,
           send_at = p.send_at,$new$),
    ('public.api_sync_task_reminders(uuid,uuid,uuid,jsonb,text,text,timestamptz)',
      E'       and s.status = ''held''\n       and s.reminder_offset_minutes = p.offset_minutes;',
      $new$       and s.status = 'held'
       and s.reminder_offset_minutes = p.offset_minutes
       and not (
         s.edited_by is not null
         and s.conversation_id is not distinct from v_task.conversation_id
         and (s.advertised_due_at, s.advertised_due_on)
           is not distinct from (public.task_appointment_at(v_task), public.task_appointment_on(v_task))
       );$new$)
  ) as edits(name, old_text, new_text)
  loop
    v_body := pg_get_functiondef(v_edit.name::regprocedure);
    if strpos(v_body, v_edit.old_text) = 0 or strpos(v_body, v_edit.old_text) <> length(v_body) - strpos(reverse(v_body), reverse(v_edit.old_text)) - length(v_edit.old_text) + 2 then
      raise exception '% no longer has, exactly once, the text this changes', v_edit.name;
    end if;
    execute replace(v_body, v_edit.old_text, v_edit.new_text);
  end loop;
end $migration$;
