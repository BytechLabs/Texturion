-- A visit moved by mistake and put straight back is still the one the customer said yes to.
--
-- Moving a visit takes its confirmation off, and Undo moved the visit back without it, so
-- the crew asked a customer again who had already said yes. The confirmation is now kept
-- with the time it was for, and returns with that time.
--
-- Only within ten minutes, and only when no text went out in between: that is how long the
-- text about a change waits, so until then the customer has heard of nothing else.

alter table public.tasks add column moved_confirmation jsonb;

comment on column public.tasks.moved_confirmation is
  'The confirmation a task had before its time changed: { at, on, confirmed_at, confirmed_by, moved_at }.';

create or replace function public.keep_confirmation_of_time()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  v_kept jsonb := old.moved_confirmation;
begin
  if old.confirmed_at is not null then
    new.moved_confirmation := jsonb_build_object(
      'at', public.task_appointment_at(old), 'on', public.task_appointment_on(old),
      'confirmed_at', old.confirmed_at, 'confirmed_by', old.confirmed_by, 'moved_at', now());
  elsif (v_kept ->> 'moved_at')::timestamptz > now() - interval '10 minutes'
    and (public.task_appointment_at(new), public.task_appointment_on(new))
      is not distinct from ((v_kept ->> 'at')::timestamptz, (v_kept ->> 'on')::date)
    and not exists (
      select 1 from public.scheduled_messages s
       where s.company_id = new.company_id and s.task_id = new.id and s.status = 'sent'
         and s.updated_at > (v_kept ->> 'moved_at')::timestamptz)
  then
    new.confirmed_at := (v_kept ->> 'confirmed_at')::timestamptz;
    new.confirmed_by := v_kept ->> 'confirmed_by';
    new.moved_confirmation := null;
  end if;
  return new;
end;
$function$;

revoke all on function public.keep_confirmation_of_time() from public, anon, authenticated;

-- Triggers run by name: this one comes after those that take the confirmation off.
create trigger tasks_visit_moved_back
  before update on public.tasks
  for each row when (
    new.confirmed_at is null and (
      new.visit_at is distinct from old.visit_at
      or new.due_at is distinct from old.due_at
      or new.due_on is distinct from old.due_on
    )
  )
  execute function public.keep_confirmation_of_time();
