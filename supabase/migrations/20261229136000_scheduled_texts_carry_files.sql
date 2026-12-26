-- A scheduled text can carry the same files a text sent now can. The files are
-- stored when the text is scheduled and become the message's own when it goes.
alter table public.scheduled_messages
  add column media jsonb not null default '[]'::jsonb
    constraint scheduled_messages_media_check check (jsonb_typeof(media) = 'array' and jsonb_array_length(media) <= 3);

comment on column public.scheduled_messages.media is
  'Files to send with the text: [{storage_path, content_type, size_bytes, sha256}], objects in the mms-media bucket.';

alter table public.scheduled_messages drop constraint scheduled_messages_body_check;
alter table public.scheduled_messages add constraint scheduled_messages_body_check check (
  char_length(btrim(body)) between 1 and 1600
  or (body = '' and (media <> '[]'::jsonb or status in ('canceled', 'expired', 'failed', 'sent'))));

create index scheduled_messages_media_idx on public.scheduled_messages using gin (media jsonb_path_ops)
  where media <> '[]'::jsonb;

-- The new argument has a default, so the version already running keeps working.
drop function public.api_schedule_message(uuid, uuid, uuid, text, timestamptz, text, text, timestamptz, text, boolean);
drop function public.api_schedule_message(uuid, uuid, uuid, text, timestamptz, text, text, timestamptz);

create function public.api_schedule_message(p_company_id uuid, p_conversation_id uuid, p_user_id uuid, p_body text, p_send_at timestamp with time zone, p_clock_timezone text, p_clock_source text, p_expires_at timestamp with time zone, p_media jsonb default '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_company_count integer;
  v_thread_count  integer;
  v_watermark     timestamptz;
  v_row           public.scheduled_messages;
begin
  -- The conversation must belong to the caller's workspace. Checked here and
  -- not only in the route because this function is SECURITY DEFINER: a bug in
  -- one caller must not be able to schedule into another tenant's thread.
  if not exists (
    select 1 from public.conversations c
     where c.id = p_conversation_id and c.company_id = p_company_id
  ) then
    return jsonb_build_object('outcome', 'not_found');
  end if;

  if p_send_at <= now() then
    return jsonb_build_object('outcome', 'in_the_past');
  end if;

  if p_send_at > now() + make_interval(
       days => public.scheduled_messages_horizon_days()) then
    return jsonb_build_object(
      'outcome', 'too_far_out',
      'limit_days', public.scheduled_messages_horizon_days());
  end if;

  select count(*) into v_company_count
    from public.scheduled_messages s
   where s.company_id = p_company_id
     and s.status in ('pending', 'held');

  if v_company_count >= public.scheduled_messages_per_company_cap() then
    return jsonb_build_object(
      'outcome', 'company_cap',
      'limit', public.scheduled_messages_per_company_cap());
  end if;

  select count(*) into v_thread_count
    from public.scheduled_messages s
   where s.conversation_id = p_conversation_id
     and s.status in ('pending', 'held');

  if v_thread_count >= public.scheduled_messages_per_thread_cap() then
    return jsonb_build_object(
      'outcome', 'thread_cap',
      'limit', public.scheduled_messages_per_thread_cap());
  end if;

  -- The newest inbound right now. Compared at fire time to notice that the
  -- customer answered in the meantime.
  select max(m.created_at) into v_watermark
    from public.messages m
   where m.conversation_id = p_conversation_id
     and m.direction = 'inbound';

  insert into public.scheduled_messages (
    company_id, conversation_id, body, send_at,
    clock_timezone, clock_source, expires_at, inbound_watermark, created_by, media)
  values (
    p_company_id, p_conversation_id, btrim(p_body), p_send_at,
    p_clock_timezone, p_clock_source, p_expires_at, v_watermark, p_user_id, coalesce(p_media, '[]'::jsonb))
  returning * into v_row;

  return jsonb_build_object('outcome', 'scheduled',
                            'scheduled_message', to_jsonb(v_row));
end;
$$;

create function public.api_schedule_message(p_company_id uuid, p_conversation_id uuid, p_user_id uuid, p_body text, p_send_at timestamp with time zone, p_clock_timezone text, p_clock_source text, p_expires_at timestamp with time zone, p_idempotency_key text, p_needs_quiet_confirmation boolean, p_media jsonb default '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $$
declare
  v_key_hash bytea;
  v_request_hash bytea;
  v_row public.scheduled_messages;
  v_result jsonb;
begin
  -- Serialize the replay check and the existing workspace and thread caps.
  perform 1 from public.companies where id = p_company_id for update;

  if p_idempotency_key is not null then
    v_key_hash := sha256(convert_to(p_idempotency_key, 'UTF8'));
    -- A text with no files hashes as it always has, so a retry that straddles
    -- this release is still recognised.
    v_request_hash := sha256(convert_to((jsonb_build_array(
      p_conversation_id, btrim(p_body), extract(epoch from p_send_at)
    ) || coalesce((select jsonb_agg(f -> 'sha256' order by n)
                     from jsonb_array_elements(p_media) with ordinality as files(f, n)), '[]'::jsonb)
    )::text, 'UTF8'));

    select * into v_row from public.scheduled_messages s
     where s.company_id = p_company_id and s.created_by = p_user_id
       and s.create_key_hash = v_key_hash;
    if found then
      if v_row.create_request_hash is distinct from v_request_hash then
        return jsonb_build_object('outcome', 'key_conflict');
      end if;
      return jsonb_build_object('outcome', 'replayed', 'scheduled_message',
        to_jsonb(v_row) - array['create_key_hash', 'create_request_hash']);
    end if;
  end if;

  if p_needs_quiet_confirmation then
    return jsonb_build_object('outcome', 'quiet_confirmation');
  end if;

  v_result := public.api_schedule_message(p_company_id, p_conversation_id, p_user_id,
    p_body, p_send_at, p_clock_timezone, p_clock_source, p_expires_at, p_media);
  if v_key_hash is not null and v_result->>'outcome' = 'scheduled' then
    update public.scheduled_messages set
      create_key_hash = v_key_hash,
      create_request_hash = v_request_hash
    where company_id = p_company_id and id = (v_result #>> '{scheduled_message,id}')::uuid;
  end if;
  if v_result ? 'scheduled_message' then
    v_result := jsonb_set(v_result, '{scheduled_message}',
      (v_result->'scheduled_message') - array['create_key_hash', 'create_request_hash']);
  end if;
  return v_result;
end;
$$;

revoke all on function public.api_schedule_message(uuid, uuid, uuid, text, timestamptz, text, text, timestamptz, jsonb) from public, anon, authenticated;
revoke all on function public.api_schedule_message(uuid, uuid, uuid, text, timestamptz, text, text, timestamptz, text, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.api_schedule_message(uuid, uuid, uuid, text, timestamptz, text, text, timestamptz, jsonb) to service_role;
grant execute on function public.api_schedule_message(uuid, uuid, uuid, text, timestamptz, text, text, timestamptz, text, boolean, jsonb) to service_role;

-- The migration before this one leaves a helper of the same name in the session.
drop function if exists pg_temp.reword(regprocedure, text, text);
create function pg_temp.reword(p_function regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v_source text := pg_get_functiondef(p_function);
begin
  if strpos(v_source, p_old) = 0 then raise exception 'text not found in %', p_function; end if;
  execute replace(v_source, p_old, p_new);
end $$;

-- The text and its files are written together, so a retry finds all of them.
-- A text a person scheduled also moves its conversation up, as sending does.
select pg_temp.reword(
  'public.api_fire_scheduled_message(uuid,integer,timestamptz)',
  $old$     sent_by_user_id, automated, automation)
$old$,
  $new$     sent_by_user_id, automated, automation, media_count)
$new$);
select pg_temp.reword(
  'public.api_fire_scheduled_message(uuid,integer,timestamptz)',
  $old$       when 'rating' then 'job_rating'
     end)
  returning * into v_message;
$old$,
  $new$       when 'rating' then 'job_rating'
     end,
     nullif(jsonb_array_length(v_scheduled.media), 0))
  returning * into v_message;

  insert into public.message_attachments (message_id, company_id, storage_path, content_type, size_bytes)
  select v_message.id, v_scheduled.company_id, f ->> 'storage_path', f ->> 'content_type', (f ->> 'size_bytes')::integer
    from jsonb_array_elements(v_scheduled.media) f;

  if v_scheduled.origin = 'human' then
    update public.conversations
       set last_message_at = greatest(last_message_at, v_message.created_at)
     where id = v_scheduled.conversation_id;
  end if;
$new$);

select pg_temp.reword(
  'public.erase_purged_conversation_content(uuid,uuid)',
  $old$     set body = '', updated_at = now()
   where company_id = p_company_id and conversation_id = p_conversation_id and body <> '';$old$,
  $new$     set body = '', media = '[]'::jsonb, updated_at = now()
   where company_id = p_company_id and conversation_id = p_conversation_id
     and (body <> '' or media <> '[]'::jsonb);$new$);


select pg_temp.reword(
  'public.api_restore_trash(uuid,uuid,text,uuid,uuid[])',
  $old$        expires_at, inbound_watermark, origin, task_id, created_by
      )$old$,
  $new$        expires_at, inbound_watermark, origin, task_id, created_by, media
      )$new$);
select pg_temp.reword(
  'public.api_restore_trash(uuid,uuid,text,uuid,uuid[])',
  $old$s.expires_at, s.inbound_watermark, s.origin, s.task_id, s.created_by
$old$,
  $new$s.expires_at, s.inbound_watermark, s.origin, s.task_id, s.created_by, s.media
$new$);

-- Files waiting with a scheduled text are not lost ones. A canceled text keeps
-- its files while it can still be brought back.
create or replace function public.api_orphan_mms_media_objects(p_cutoff timestamptz, p_limit integer)
returns setof text
language sql
stable security definer
set search_path = ''
as $$
  select o.name
  from storage.objects o
  where o.bucket_id = 'mms-media'
    and o.created_at < p_cutoff
    and not exists (
      select 1 from public.message_attachments a
      where a.storage_path = o.name
    )
    and not exists (
      select 1 from public.scheduled_messages s
      where s.media <> '[]'::jsonb
        and s.media @> jsonb_build_array(jsonb_build_object('storage_path', o.name))
        and (s.status in ('pending', 'held')
             or s.trashed_with_conversation_at is not null
             or (s.status = 'canceled' and s.canceled_at > now() - interval '1 day'))
    )
  order by o.created_at
  limit p_limit
$$;

-- A conversation whose first text is still waiting says so in the inbox,
-- instead of showing an empty row.
select pg_temp.reword(
  'public.api_list_conversations(uuid,uuid,integer,text,uuid,uuid,boolean,boolean,text,timestamptz,uuid,text,uuid[],text,text,boolean,uuid)',
  $old$             'attachment_kind', lm.attachment_kind)
         end)
$old$,
  $new$             'attachment_kind', lm.attachment_kind)
         end,
         'first_text_at', case when lm.id is null then (
           select min(s.send_at) from public.scheduled_messages s
            where s.company_id = p_company_id and s.conversation_id = c.id
              and s.status in ('pending', 'held')) end)
$new$);

drop function pg_temp.reword(regprocedure, text, text);
