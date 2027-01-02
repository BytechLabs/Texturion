-- A row in the inbox said "You:" in front of any text from the crew, also one a colleague had
-- sent, and "For you" read its own newest text, so the automatic answer stood there in place
-- of what the customer wrote. Both lists now read the line a conversation shows from here.

create function public.conversation_previews(p_company uuid, p_reader uuid, p_conversations uuid[])
returns table (conversation_id uuid, last_message jsonb)
language sql
stable
rows 25
set search_path = ''
as $$
  select c.id, jsonb_build_object(
      'id', m.id,
      'direction', m.direction,
      'automated', m.automated,
      'sent_by_name', case when m.direction = 'outbound' and not m.automated and m.sent_by_user_id <> p_reader
                           then coalesce(btrim(p.display_name), '') end,
      'body', left(m.body, 160),
      'created_at', m.created_at,
      'has_attachments', att.files > 0,
      'attachment_count', att.files,
      'attachment_kind', att.kind,
      'failed', m.direction = 'outbound' and m.status = 'failed')
    from public.conversations c
    -- The automatic answer says nothing new within an hour of what the customer wrote.
    cross join lateral (
      select case when newest.automated and said.direction = 'inbound'
                   and said.created_at >= newest.created_at - interval '1 hour'
                  then said.id else newest.id end as id
        from (select t.id, t.automated, t.created_at from public.messages t
               where t.conversation_id = c.id and t.deleted_at is null
               order by t.created_at desc, t.id desc limit 1) newest
        left join lateral (
          select t.id, t.direction, t.created_at from public.messages t
           where newest.automated and t.conversation_id = c.id and t.deleted_at is null and not t.automated
           order by t.created_at desc, t.id desc limit 1) said on true) shown
    join public.messages m on m.id = shown.id
    left join public.profiles p on p.user_id = m.sent_by_user_id
    left join lateral (
      select count(*)::int as files,
             case
               when count(*) filter (where a.content_type like 'image/%') > 0 then 'image'
               when count(*) filter (where a.content_type like 'audio/%') > 0 then 'audio'
               when count(*) filter (where a.content_type like 'video/%') > 0 then 'video'
               when count(*) > 0 then 'file'
             end as kind
        from public.message_attachments a
       where a.message_id = m.id) att on true
   where c.company_id = p_company and c.id = any(p_conversations)
$$;
comment on function public.conversation_previews(uuid, uuid, uuid[]) is
  'What each conversation last said, for a row in a list. "sent_by_name" is the colleague who texted, empty without a name, and null when it was the reader, the customer or the app.';
revoke all on function public.conversation_previews(uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.conversation_previews(uuid, uuid, uuid[]) to service_role;

do $migration$
declare
  v_def  text := pg_get_functiondef('public.api_list_conversations'::regproc);
  v_from integer;
  v_to   integer;
begin
  -- The line it built by itself.
  v_from := position(E'''last_message'', case when lm.id is null' in v_def);
  v_to := position(E'''first_text_at'', case when lm.id is null' in v_def);
  if v_from = 0 or v_to < v_from then
    raise exception 'api_list_conversations no longer builds last_message before first_text_at';
  end if;
  v_def := left(v_def, v_from - 1) || E'''last_message'', lm.last_message,\n         '
    || replace(substr(v_def, v_to), E'''first_text_at'', case when lm.id is null', E'''first_text_at'', case when lm.last_message is null');
  v_from := position(E'  left join lateral (\n    select m.id, m.direction' in v_def);
  v_to := position(E'\n  ) lm on true' in v_def);
  if v_from = 0 or v_to < v_from then
    raise exception 'api_list_conversations no longer joins lm the way this expects';
  end if;
  execute left(v_def, v_from - 1)
    || E'  left join public.conversation_previews(p_company_id, p_user_id, array(select id from page)) lm\n'
    || E'    on lm.conversation_id = c.id'
    || substr(v_def, v_to + length(E'\n  ) lm on true'));
end $migration$;
