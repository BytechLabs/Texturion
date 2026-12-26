-- The upload claim now measures what a workspace really keeps in storage: every
-- stored file once, with its preview, including the ones waiting in the Trash.
-- A second copy of a file already on hand shares its bytes and adds nothing.

create index attachments_company_storage_idx on public.attachments
  (company_id, storage_path) include (size_bytes, preview_bytes);

create or replace function public.claim_attachment_storage(
  p_company_id      uuid,
  p_owner_type      text,
  p_owner_id        uuid,
  p_conversation_id uuid,
  p_storage_path    text,
  p_file_name       text,
  p_content_type    text,
  p_size_bytes      bigint,
  p_uploaded_by     uuid,
  p_budget_bytes    bigint
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_used  bigint;
  v_added bigint := p_size_bytes;
  v_row   public.attachments%rowtype;
begin
  if p_size_bytes is null or p_size_bytes < 0 then
    raise exception 'claim_attachment_storage: p_size_bytes must be >= 0';
  end if;
  if p_budget_bytes is null or p_budget_bytes < 0 then
    raise exception 'claim_attachment_storage: p_budget_bytes must be >= 0';
  end if;

  -- Serialize per company, so two uploads at once cannot both take the last of it.
  perform pg_advisory_xact_lock(hashtext(p_company_id::text));

  select coalesce(sum(stored.bytes), 0)::bigint into v_used
    from (
      select max(coalesce(a.size_bytes, 0) + coalesce(a.preview_bytes, 0)) as bytes
        from public.attachments a
       where a.company_id = p_company_id
       group by a.storage_path
    ) stored;

  if exists (select 1 from public.attachments a
              where a.company_id = p_company_id and a.storage_path = p_storage_path) then
    v_added := 0;
  end if;

  if v_used + v_added > p_budget_bytes then
    return jsonb_build_object('allowed', false);
  end if;

  insert into public.attachments
    (company_id, owner_type, owner_id, conversation_id, storage_path,
     file_name, content_type, size_bytes, uploaded_by_user_id)
  values
    (p_company_id, p_owner_type, p_owner_id, p_conversation_id, p_storage_path,
     p_file_name, p_content_type, p_size_bytes, p_uploaded_by)
  returning * into v_row;

  return jsonb_build_object('allowed', true, 'attachment', to_jsonb(v_row));
end $$;

revoke execute on function public.claim_attachment_storage(
  uuid, text, uuid, uuid, text, text, text, bigint, uuid, bigint)
  from public, anon, authenticated;
grant execute on function public.claim_attachment_storage(
  uuid, text, uuid, uuid, text, text, text, bigint, uuid, bigint)
  to service_role;
