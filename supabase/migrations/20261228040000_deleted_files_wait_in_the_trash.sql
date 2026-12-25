-- A file somebody deletes waits in the Trash for 30 days, like a message.
--
-- trashed_at marks a file a person deleted on its own. A file deleted along with
-- its task has only deleted_at, and the sweep still clears that one.

alter table public.attachments
  add column trashed_at timestamptz,
  add column deleted_by_user_id uuid references auth.users(id) on delete set null,
  add constraint attachments_trashed_is_deleted_ck
    check (trashed_at is null or deleted_at is not null);

comment on column public.attachments.trashed_at is
  'When a person deleted this file on its own. It can be restored from the Trash for 30 days.';

create index attachments_trash_idx on public.attachments (company_id, trashed_at desc)
  where trashed_at is not null;
create index attachments_trash_due_idx on public.attachments (trashed_at)
  where trashed_at is not null;

-- Who the file belongs with, for the files whose owner is still there. A file on a
-- deleted note, comment or task comes back into view when its owner does.
create function public.trashed_files(p_company_id uuid)
returns table (
  id uuid, trashed_at timestamptz, deleted_by_user_id uuid, file_name text,
  content_type text, size_bytes bigint, owner_type text,
  phone_number_id uuid, contact_name text, contact_phone text
)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.trashed_at, a.deleted_by_user_id, a.file_name,
         a.content_type, a.size_bytes, a.owner_type,
         c.phone_number_id, ct.name, coalesce(c.contact_phone_e164, ct.phone_e164)
    from public.attachments a
    left join public.conversations c on c.id = a.conversation_id
    left join public.contacts ct on ct.id = c.contact_id
   where a.company_id = p_company_id
     and a.trashed_at is not null
     and c.deleted_at is null and c.purged_at is null
     and (ct.id is null or not public.customer_erasure_pending(ct.id))
     and case a.owner_type
       when 'note' then exists (
         select 1 from public.messages m
          where m.id = a.owner_id and m.deleted_at is null and m.purged_at is null)
       when 'task' then exists (
         select 1 from public.tasks t where t.id = a.owner_id and t.deleted_at is null)
       else exists (
         select 1 from public.task_comments k
           join public.tasks t on t.id = k.task_id
          where k.id = a.owner_id and k.deleted_at is null and t.deleted_at is null)
     end
$$;

create function public.restore_trashed_file(
  p_company_id uuid, p_id uuid, p_hidden_number_ids uuid[]
) returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  perform 1 from public.attachments a
   where a.id = p_id and a.company_id = p_company_id and a.trashed_at is not null
     for update;
  if not found or not exists (
    select 1 from public.trashed_files(p_company_id) f
     where f.id = p_id
       and (p_hidden_number_ids is null or f.phone_number_id is null
            or not (f.phone_number_id = any (p_hidden_number_ids)))
  ) then
    return jsonb_build_object('outcome', 'not_found');
  end if;
  update public.attachments
     set deleted_at = null, trashed_at = null, deleted_by_user_id = null
   where id = p_id;
  return jsonb_build_object('outcome', 'restored', 'kind', 'file', 'id', p_id);
end;
$$;

-- The storage paths only this file uses.
create function public.trashed_file_paths(
  p_id uuid, p_company_id uuid, p_hidden_number_ids uuid[]
) returns table (bucket text, path text)
language sql
stable
set search_path = ''
as $$
  select distinct 'attachments'::text, paths.path
    from public.attachments a
    left join public.conversations c on c.id = a.conversation_id
    cross join lateral (values (a.storage_path), (a.preview_path)) paths(path)
   where a.id = p_id and a.trashed_at is not null and paths.path is not null
     and (p_company_id is null or a.company_id = p_company_id)
     and (p_hidden_number_ids is null or c.phone_number_id is null
          or not (c.phone_number_id = any (p_hidden_number_ids)))
     and not public.is_on_legal_hold(a.company_id)
     and not exists (
       select 1 from public.attachments other
        where other.id <> a.id
          and (other.storage_path = paths.path or other.preview_path = paths.path))
$$;

create function public.purge_trashed_file(
  p_id uuid, p_actor uuid, p_company_id uuid, p_hidden_number_ids uuid[]
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_company uuid;
  v_number  uuid;
begin
  select a.company_id, c.phone_number_id into v_company, v_number
    from public.attachments a
    left join public.conversations c on c.id = a.conversation_id
   where a.id = p_id and a.trashed_at is not null
     and (p_company_id is null or a.company_id = p_company_id)
     for update of a;
  if v_company is null
     or (p_hidden_number_ids is not null and v_number = any (p_hidden_number_ids)) then
    return jsonb_build_object('outcome', 'not_found');
  end if;
  if public.is_on_legal_hold(v_company) then
    return jsonb_build_object('outcome', 'legal_hold');
  end if;

  delete from public.attachments where id = p_id;
  insert into public.audit_log
    (company_id, actor_user_id, action, target_type, target_id, before, after)
  values
    (v_company, p_actor, 'record.purged', 'file', p_id::text, '{}'::jsonb,
     jsonb_build_object('by', case when p_actor is null then 'trash_expiry' else 'delete_forever' end));
  return jsonb_build_object('outcome', 'purged', 'kind', 'file', 'id', p_id, 'company_id', v_company);
end;
$$;

revoke execute on function
  public.trashed_files(uuid),
  public.restore_trashed_file(uuid, uuid, uuid[]),
  public.trashed_file_paths(uuid, uuid, uuid[]),
  public.purge_trashed_file(uuid, uuid, uuid, uuid[])
  from public, anon, authenticated, service_role;

do $migration$
declare
  edit record;
  definition text;
  updated text;
begin
  for edit in select * from (values
    ('public.api_trash_due(integer)',
     'with due as (',
     $due$with due as (
    select 'file'::text as kind, a.id, a.company_id, a.trashed_at as at
      from public.attachments a
     where a.trashed_at < now() - interval '30 days'
    union all$due$),
    ('public.api_restore_trash(uuid,uuid,text,uuid,uuid[])',
     $restore$if (p_kind = 'contact' and public.customer_erasure_pending(p_id))$restore$,
     $restore$if p_kind = 'file' then
    return public.restore_trashed_file(p_company_id, p_id, p_hidden_number_ids);
  end if;
  if (p_kind = 'contact' and public.customer_erasure_pending(p_id))$restore$),
    ('public.api_trash_object_paths(text,uuid,uuid,uuid[])',
     $paths$if p_kind in ('task', 'task_comment') then$paths$,
     $paths$if p_kind = 'file' then
    return query select * from public.trashed_file_paths(p_id, p_company_id, p_hidden_number_ids);
    return;
  elsif p_kind in ('task', 'task_comment') then$paths$),
    ('public.api_purge_trash_item(text,uuid,uuid,uuid,uuid[])',
     $purge$if p_kind in ('task', 'task_comment') then$purge$,
     $purge$if p_kind = 'file' then
    return public.purge_trashed_file(p_id, p_actor, p_company_id, p_hidden_number_ids);
  elsif p_kind in ('task', 'task_comment') then$purge$)
  ) as edits(signature, anchor, replacement)
  loop
    definition := pg_get_functiondef(edit.signature::regprocedure);
    updated := replace(definition, edit.anchor, edit.replacement);
    if updated = definition then
      raise exception 'The file Trash anchor changed in %', edit.signature;
    end if;
    execute updated;
  end loop;
end $migration$;

-- The list names files only when asked, so an app from before files could be in the
-- Trash never gets a kind of item it does not know.
do $migration$
declare
  definition text := pg_get_functiondef(
    'public.api_list_trash(uuid,integer,timestamptz,uuid,uuid[])'::regprocedure);
  signature constant text := 'p_hidden_number_ids uuid[] DEFAULT NULL::uuid[])';
  first_arm constant text := 'with items as (';
begin
  if strpos(definition, signature) = 0 or strpos(definition, first_arm) = 0 then
    raise exception 'The Trash list changed, so files could not be added to it';
  end if;
  definition := replace(definition, signature,
    'p_hidden_number_ids uuid[] DEFAULT NULL::uuid[], p_include_files boolean DEFAULT false)');
  definition := replace(definition, first_arm, $list$with items as (
    select 'file'::text as kind, f.id, f.trashed_at as deleted_at,
           f.deleted_by_user_id as deleted_by,
           jsonb_build_object(
             'contact_name', f.contact_name,
             'contact_phone', f.contact_phone,
             'file_name', f.file_name,
             'content_type', f.content_type,
             'size_bytes', f.size_bytes) as detail
      from public.trashed_files(p_company_id) f
     where p_include_files
       and (p_hidden_number_ids is null or f.phone_number_id is null
            or not (f.phone_number_id = any (p_hidden_number_ids)))
    union all$list$);
  drop function public.api_list_trash(uuid, integer, timestamptz, uuid, uuid[]);
  execute definition;
end $migration$;

revoke execute on function
  public.api_list_trash(uuid, integer, timestamptz, uuid, uuid[], boolean)
  from public, anon, authenticated;
grant execute on function
  public.api_list_trash(uuid, integer, timestamptz, uuid, uuid[], boolean)
  to service_role;

-- A stored file is in use while any restorable row points at it.
create or replace function public.api_attachment_paths_in_use(p_paths text[])
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select p.path
  from unnest(p_paths) as p(path)
  where exists (
    select 1 from public.attachments a
    where (a.deleted_at is null or a.trashed_at is not null)
      and (a.storage_path = p.path or a.preview_path = p.path)
  )
$$;

revoke execute on function public.api_attachment_paths_in_use(text[])
  from public, anon, authenticated;
grant execute on function public.api_attachment_paths_in_use(text[])
  to service_role;
