-- A file is added to a note after the note itself has been announced, so everyone with the conversation open kept seeing the note without it.
-- The hash is written once the file is stored, so that is the moment it can be opened.

create function public.broadcast_note_file_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_number uuid;
begin
  select c.phone_number_id into v_number
  from public.conversations c
  where c.id = new.conversation_id;

  perform public.broadcast_number_scoped(
    jsonb_build_object('conversation_id', new.conversation_id),
    'conversation.updated', new.company_id, v_number);
  return null;
end $$;

revoke all on function public.broadcast_note_file_change()
  from public, anon, authenticated;

create trigger attachments_note_file_broadcast
  after update on public.attachments
  for each row
  when (new.owner_type = 'note'
        and new.conversation_id is not null
        and (old.content_sha256, old.deleted_at, old.quarantined_at)
            is distinct from (new.content_sha256, new.deleted_at, new.quarantined_at))
  execute function public.broadcast_note_file_change();
