-- "It leaves your inbox until then, or until they write back." A customer who
-- phoned instead, and left a voicemail, stayed hidden until the date.
create function public.cancel_snoozes_on_missed_call() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.conversation_snoozes
   where conversation_id = new.conversation_id;
  return null;
end $$;

revoke execute on function public.cancel_snoozes_on_missed_call()
  from public, anon, authenticated;

create trigger calls_cancel_snoozes_on_insert
after insert on public.calls
for each row when (new.conversation_id is not null and new.direction = 'inbound'
  and new.outcome in ('missed', 'voicemail') and new.deleted_at is null)
execute function public.cancel_snoozes_on_missed_call();

-- Not again when the same missed call turns out to have a voicemail: by then
-- somebody may have set the customer aside once more.
create trigger calls_cancel_snoozes_on_update
after update of outcome, conversation_id on public.calls
for each row when (new.conversation_id is not null and new.direction = 'inbound'
  and new.outcome in ('missed', 'voicemail') and new.deleted_at is null
  and (old.conversation_id is distinct from new.conversation_id
    or old.outcome is null or old.outcome not in ('missed', 'voicemail')))
execute function public.cancel_snoozes_on_missed_call();
