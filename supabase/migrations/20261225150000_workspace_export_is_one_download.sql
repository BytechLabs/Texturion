-- A workspace export is handed over as zip files that hold the spreadsheets and every
-- photo, file and voicemail. zip_sizes has one entry per zip: roughly how many bytes of
-- files it carries. Nearly every workspace has one.
alter table public.data_exports add column zip_sizes bigint[];

create function public.workspace_export_files(p_company uuid, p_before timestamptz)
returns table (
  kind text, id uuid, folder text, file_name text, content_type text,
  size_bytes bigint, storage_path text, created_at timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select 'attachment', a.id, coalesce(k.name, k.phone_e164, t.title), a.file_name, a.content_type,
    coalesce(a.size_bytes, 0), a.storage_path, a.created_at
  from public.attachments a
  left join public.conversations c on c.id = a.conversation_id and c.company_id = a.company_id
  left join public.task_comments tc on a.owner_type = 'task_comment' and tc.id = a.owner_id
  left join public.tasks t on t.company_id = a.company_id
    and t.id = case a.owner_type when 'task' then a.owner_id else tc.task_id end
  left join public.contacts k on k.company_id = a.company_id and k.id = coalesce(c.contact_id, t.contact_id)
  where a.company_id = p_company and a.created_at <= p_before
    and a.deleted_at is null and a.quarantined_at is null
    and (a.conversation_id is null or (c.id is not null and c.deleted_at is null))
  union all
  select 'mms', a.id, coalesce(k.name, k.phone_e164), null, a.content_type,
    coalesce(a.size_bytes, 0), a.storage_path, a.created_at
  from public.message_attachments a
  join public.messages m on m.id = a.message_id and m.company_id = a.company_id
  join public.conversations c on c.id = m.conversation_id and c.company_id = a.company_id
  left join public.contacts k on k.id = c.contact_id and k.company_id = a.company_id
  where a.company_id = p_company and a.created_at <= p_before
    and a.quarantined_at is null and a.storage_path is not null
    and m.deleted_at is null and c.deleted_at is null
  union all
  -- Recordings have no stored size: 8 kB a second is a little more than they take.
  select 'voicemail', v.id, coalesce(k.name, k.phone_e164, v.caller_e164), 'voicemail.mp3', 'audio/mpeg',
    coalesce(v.voicemail_seconds, 60) * 8000::bigint, v.voicemail_path, v.created_at
  from public.calls v
  left join public.contacts k on k.id = v.contact_id and k.company_id = v.company_id
  where v.company_id = p_company and v.created_at <= p_before
    and v.deleted_at is null and v.voicemail_deleted_at is null and v.voicemail_path is not null;
$$;

-- A file's zip comes from its id, so it stays in the same one when others are deleted
-- between two downloads.
create function public.workspace_export_zip_of(p_file uuid, p_zips integer)
returns integer
language sql immutable set search_path = ''
as $$
  select 1 + ((hashtextextended(p_file::text, 0) & 9223372036854775807) % p_zips)::integer;
$$;

create function public.api_workspace_export_zip_sizes(
  p_company uuid, p_before timestamptz, p_zip_bytes bigint, p_zip_files integer
)
returns bigint[]
language sql stable security definer set search_path = ''
as $$
  with files as materialized (
    select f.id, f.size_bytes from public.workspace_export_files(p_company, p_before) f
  ), zips as (
    select greatest(1, ceil(sum(size_bytes) / p_zip_bytes), ceil(count(*)::numeric / p_zip_files))::integer as total
    from files
  )
  select array_agg(sizes.bytes order by sizes.zip)
  from (
    select zip, coalesce(sum(files.size_bytes), 0)::bigint as bytes
    from zips
    cross join generate_series(1, zips.total) zip
    left join files on public.workspace_export_zip_of(files.id, zips.total) = zip
    group by zip
  ) sizes;
$$;

create function public.api_workspace_export_zip_files(
  p_company uuid, p_before timestamptz, p_zip integer, p_zips integer
)
returns table (
  kind text, id uuid, folder text, file_name text, content_type text,
  size_bytes bigint, storage_path text, created_at timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select f.* from public.workspace_export_files(p_company, p_before) f
  where public.workspace_export_zip_of(f.id, p_zips) = p_zip
  order by f.folder nulls last, f.created_at, f.id;
$$;

revoke execute on function public.workspace_export_files(uuid, timestamptz),
  public.workspace_export_zip_of(uuid, integer),
  public.api_workspace_export_zip_sizes(uuid, timestamptz, bigint, integer),
  public.api_workspace_export_zip_files(uuid, timestamptz, integer, integer)
  from public, anon, authenticated;
grant execute on function
  public.api_workspace_export_zip_sizes(uuid, timestamptz, bigint, integer),
  public.api_workspace_export_zip_files(uuid, timestamptz, integer, integer)
  to service_role;
