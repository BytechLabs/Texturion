-- 20260804480000 rewrote api_storage_usage to count photo previews, starting from the
-- version before 20260724100000. That dropped the split and the total measured from
-- storage, so the Usage page showed nothing for photos received, photos sent and
-- voicemails. This has both: previews are counted, and every kind is named again.
--
-- attachments_bytes keeps what 20260804480000 gave it. other_bytes is what storage holds
-- beyond the named kinds, such as recorded greetings and files waiting in the Trash.
create or replace function public.api_storage_usage(
  p_company_id uuid
) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with stored as (
    -- A range, not LIKE: the pattern is only known when the function runs, and LIKE
    -- would then read every workspace's files.
    select o.bucket_id, (o.metadata ->> 'size')::bigint as size_bytes
      from storage.objects o
     where o.name operator(pg_catalog.~>=~) (p_company_id::text || '/')
       and o.name operator(pg_catalog.~<~) (p_company_id::text || '0')
  ),
  media as (
    select m.direction, a.size_bytes
      from public.message_attachments a
      join public.messages m on m.id = a.message_id
     where a.company_id = p_company_id
  ),
  kinds as (
    select
      coalesce((
        select sum(coalesce(a.size_bytes, 0) + coalesce(a.preview_bytes, 0))
          from public.attachments a
         where a.company_id = p_company_id and a.deleted_at is null
      ), 0)::bigint as attachments_bytes,
      coalesce((select sum(size_bytes) from media), 0)::bigint as mms_bytes,
      coalesce((
        select sum(size_bytes) from media where direction = 'inbound'
      ), 0)::bigint as received_media_bytes,
      coalesce((
        select sum(size_bytes) from media where direction = 'outbound'
      ), 0)::bigint as sent_media_bytes,
      coalesce((
        select sum(size_bytes) from stored where bucket_id = 'voicemails'
      ), 0)::bigint as voicemail_bytes,
      coalesce((select sum(size_bytes) from stored), 0)::bigint as total_bytes
  )
  select jsonb_build_object(
    'attachments_bytes', k.attachments_bytes,
    'mms_bytes', k.mms_bytes,
    'received_media_bytes', k.received_media_bytes,
    'sent_media_bytes', k.sent_media_bytes,
    'voicemail_bytes', k.voicemail_bytes,
    'total_bytes', k.total_bytes,
    -- Rows and stored files are read separately, so a file on its way out could
    -- otherwise take this below zero.
    'other_bytes', greatest(
      k.total_bytes - k.attachments_bytes - k.mms_bytes - k.voicemail_bytes, 0)
  )
  from kinds k
$$;

revoke execute on function public.api_storage_usage(uuid) from public, anon, authenticated;
grant execute on function public.api_storage_usage(uuid) to service_role;
