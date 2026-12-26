-- D247: a reminder that has come due leaves For you once the member who set it
-- has texted the customer or talked to them. Until now only the customer's
-- answer cleared one, so chasing somebody left "chase the quote" on the list.
--
-- Only a due one, and only their own: a member who texts and then asks to be
-- reminded on Thursday still is.
create or replace function public.finish_due_reminder()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_row  jsonb := to_jsonb(new);
  -- A call's member is whoever placed or answered it.
  v_user uuid := coalesce(v_row->>'sent_by_user_id', v_row->>'answered_by_user_id')::uuid;
begin
  delete from public.conversation_snoozes
  where conversation_id = new.conversation_id
    and user_id = v_user
    and kind = 'follow_up'
    and until <= now();
  return null;
end;
$function$;

create trigger messages_finish_due_reminder
  after insert on public.messages
  for each row
  when (
    new.direction = 'outbound'
    and new.sent_by_user_id is not null
    and new.reaction_to_message_id is null
  )
  execute function public.finish_due_reminder();

create trigger calls_finish_due_reminder
  after insert or update of outcome, answered_by_user_id, conversation_id on public.calls
  for each row
  when (
    new.outcome = 'answered'
    and new.answered_by_user_id is not null
    and new.conversation_id is not null
  )
  execute function public.finish_due_reminder();

revoke all on function public.finish_due_reminder() from public, anon, authenticated;
