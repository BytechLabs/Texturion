-- A reminder somebody reworded or moved keeps their words and their time.
--
-- Reminders are planned after every change to a task: the waiting ones are
-- taken away and the planned ones put in. A reminder whose words or time
-- somebody had changed by hand was taken away with the rest, so a new title
-- on the task put the planned words back, and nobody was told.
--
-- Now a waiting reminder says who last changed it, and every reminder says
-- which visit it was planned for. Planning leaves a changed one as it is while
-- the task still has that visit, that conversation and that reminder rule. A
-- new time is another visit, so its reminders are planned as before, in the
-- planned words: what somebody wrote about Tuesday is not sent about Thursday.

alter table public.scheduled_messages
  add column edited_by uuid references auth.users (id) on delete set null;

comment on column public.scheduled_messages.edited_by is
  'Who last changed the words or the time of this text while it waited. Nobody: it is as it was planned.';

-- Whether planning leaves a waiting reminder as somebody changed it.
--
-- The visit is the one it was planned for, not the one the task has when it
-- is changed: a change to the task can wait a minute for its plan, and what
-- is written in that minute is still about the old visit.
--
-- The rule is asked, not the plan. The plan leaves out a reminder whose hour
-- has passed, and one somebody moved later is past its planned hour.
create function public.reminder_stays_as_changed(s public.scheduled_messages, t public.tasks)
returns boolean
language sql
stable
set search_path = ''
as $$
  select s.edited_by is not null
     and s.origin = 'reminder'
     and t.deleted_at is null
     and not t.reminders_off
     and t.conversation_id is not null
     and s.conversation_id is not distinct from t.conversation_id
     and public.task_done_at(t) is null
     and (public.task_appointment_at(t) is not null or public.task_appointment_on(t) is not null)
     and (s.advertised_due_at, s.advertised_due_on)
       is not distinct from (public.task_appointment_at(t), public.task_appointment_on(t))
     -- A visit on a day without a time has no reminder closer than a day.
     and (public.task_appointment_on(t) is null or s.reminder_offset_minutes >= 1440)
     and exists (
       select 1 from public.appointment_reminder_rules r
        where r.company_id = s.company_id
          and r.offset_minutes = s.reminder_offset_minutes
          and r.enabled
     );
$$;

revoke all on function public.reminder_stays_as_changed(public.scheduled_messages, public.tasks) from public;
do $$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format(
        'revoke all on function public.reminder_stays_as_changed(public.scheduled_messages, public.tasks) from %I', r);
    end if;
  end loop;
end $$;

-- A reminder planned before this one says no visit. Changed while it waits,
-- it is about the visit the task has then. One that says its visit keeps it.
create trigger scheduled_messages_record_edited_booking
  before update of edited_by on public.scheduled_messages
  for each row when (
    new.origin = 'reminder' and new.edited_by is not null and new.status in ('pending', 'held')
    and new.advertised_due_at is null and new.advertised_due_on is null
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
       and not public.reminder_stays_as_changed(scheduled_messages, v_task)
    returning 1$new$),
    -- A held one is brought up to date with the plan, except one somebody changed for this visit.
    -- Brought up to date, it is the planned words again, nobody's, and about the visit the task has now.
    ('public.api_sync_task_reminders(uuid,uuid,uuid,jsonb,text,text,timestamptz)',
      E'       set body = p.body,\n           send_at = p.send_at,',
      $new$       set body = p.body,
           edited_by = null,
           advertised_due_at = public.task_appointment_at(v_task),
           advertised_due_on = public.task_appointment_on(v_task),
           send_at = p.send_at,$new$),
    ('public.api_sync_task_reminders(uuid,uuid,uuid,jsonb,text,text,timestamptz)',
      E'       and s.status = ''held''\n       and s.reminder_offset_minutes = p.offset_minutes;',
      $new$       and s.status = 'held'
       and s.reminder_offset_minutes = p.offset_minutes
       and not public.reminder_stays_as_changed(s, v_task);$new$),
    -- A held one that is no longer planned is cancelled, except one somebody changed for this visit:
    -- a held one is nearly always past its planned hour.
    ('public.api_sync_task_reminders(uuid,uuid,uuid,jsonb,text,text,timestamptz)',
      E'       or not exists (\n         select 1 from planned p\n          where p.offset_minutes = s.reminder_offset_minutes\n       )\n     );',
      $new$       or (
         not exists (
           select 1 from planned p
            where p.offset_minutes = s.reminder_offset_minutes
         )
         and not public.reminder_stays_as_changed(s, v_task)
       )
     );$new$),
    -- A reminder that went out for this visit is not planned a second time. One somebody sent or
    -- moved earlier went before its planned hour, so the plan still holds it. What one customer
    -- got, or was spared, says nothing about another the task is given to.
    ('public.api_sync_task_reminders(uuid,uuid,uuid,jsonb,text,text,timestamptz)',
      E'         and s.status = ''canceled'' and s.canceled_by is not null\n',
      $new$         and ((s.status = 'canceled' and s.canceled_by is not null) or s.status = 'sent')
         and s.conversation_id is not distinct from v_task.conversation_id
$new$),
    -- Every planned reminder says which visit it was planned for.
    ('public.api_sync_task_reminders(uuid,uuid,uuid,jsonb,text,text,timestamptz)',
      E'      body, send_at, clock_timezone, clock_source, expires_at, created_by\n    ) values (',
      $new$      body, send_at, clock_timezone, clock_source, expires_at, created_by,
      advertised_due_at, advertised_due_on
    ) values ($new$),
    ('public.api_sync_task_reminders(uuid,uuid,uuid,jsonb,text,text,timestamptz)',
      E'      p_clock_timezone, p_clock_source, p_expires_at, p_user_id\n    ) on conflict do nothing;',
      $new$      p_clock_timezone, p_clock_source, p_expires_at, p_user_id,
      public.task_appointment_at(v_task), public.task_appointment_on(v_task)
    ) on conflict do nothing;$new$)
  ) as edits(name, old_text, new_text)
  loop
    v_body := pg_get_functiondef(v_edit.name::regprocedure);
    if strpos(v_body, v_edit.old_text) = 0 or strpos(v_body, v_edit.old_text) <> length(v_body) - strpos(reverse(v_body), reverse(v_edit.old_text)) - length(v_edit.old_text) + 2 then
      raise exception '% no longer has, exactly once, the text this changes', v_edit.name;
    end if;
    execute replace(v_body, v_edit.old_text, v_edit.new_text);
  end loop;
end $migration$;
