-- One page of the files on a conversation's notes and tasks, newest first. A file
-- whose note is in the Trash is left out until the note is restored.

create function public.api_conversation_files(
  p_company_id uuid, p_conversation_id uuid, p_limit integer,
  p_before_ts timestamptz default null, p_before_id uuid default null
) returns table (
  id uuid, owner_type text, storage_path text, preview_path text,
  preview_bytes bigint, file_name text, content_type text,
  size_bytes bigint, created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.owner_type, a.storage_path, a.preview_path, a.preview_bytes,
         a.file_name, a.content_type, a.size_bytes, a.created_at
    from public.attachments a
   where a.company_id = p_company_id and a.conversation_id = p_conversation_id
     and a.owner_type in ('note', 'task')
     and a.deleted_at is null and a.quarantined_at is null
     and (a.owner_type <> 'note' or exists (
       select 1 from public.messages m
        where m.id = a.owner_id and m.company_id = p_company_id
          and m.deleted_at is null and m.purged_at is null))
     and (p_before_ts is null or (a.created_at, a.id) < (p_before_ts, p_before_id))
   order by a.created_at desc, a.id desc
   limit greatest(p_limit, 0)
$$;

revoke execute on function public.api_conversation_files(uuid, uuid, integer, timestamptz, uuid)
  from public, anon, authenticated;
grant execute on function public.api_conversation_files(uuid, uuid, integer, timestamptz, uuid)
  to service_role;
