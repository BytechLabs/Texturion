-- The Trash named a linked task by its number only. It now also carries the title,
-- on the same rows as before: only the text or call the caller can see brings its
-- tasks along.
create or replace function public.trash_source_task_refs(
  p_company_id uuid, p_message_id uuid, p_call_id uuid, p_stamp timestamptz
) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'number', t.number, 'title', t.title, 'trashed', t.deleted_at is not null
  ) order by t.number), '[]'::jsonb)
    from public.tasks t
   where t.company_id = p_company_id and t.purged_at is null
     and (t.message_id = p_message_id or t.source_call_id = p_call_id)
     and (t.deleted_at is null or (t.trashed_with_source_at = p_stamp and t.deleted_at = p_stamp));
$$;

-- Where a photo in the Trash is stored, for exactly the rows api_list_trash shows.
-- A photo somebody reported stays hidden here too.
create function public.api_trashed_photo(
  p_company_id uuid, p_id uuid, p_hidden_number_ids uuid[]
) returns table (
  storage_path text, size_bytes bigint, preview_path text, preview_bytes bigint, content_type text
)
language sql stable security definer set search_path = '' as $$
  select a.storage_path, a.size_bytes, a.preview_path, a.preview_bytes, a.content_type
    from public.trashed_files(p_company_id) f
    join public.attachments a on a.id = f.id
   where f.id = p_id
     and a.content_type like 'image/%'
     and a.quarantined_at is null
     and (p_hidden_number_ids is null or f.phone_number_id is null
          or not (f.phone_number_id = any (p_hidden_number_ids)));
$$;

revoke execute on function public.api_trashed_photo(uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.api_trashed_photo(uuid, uuid, uuid[]) to service_role;
