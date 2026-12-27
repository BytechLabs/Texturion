-- A text the app sent by itself was written into the history as the owner's, because
-- every outgoing text carries somebody's id and an automatic one carries theirs. The
-- history said they had texted a customer they never wrote to.
--
-- An automatic text is the automation's now. Who wrote the others is unchanged.
-- The inbox gets to know it too: its row said "You: Thanks for texting us", which reads
-- as if somebody on the crew had answered. When the app answered a customer by itself, the
-- row shows what they wrote, because the answer is the same for everybody.

create or replace function public.record_activity_message(m public.messages)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_contact uuid;
  v_number  uuid;
  v_member  uuid;
  v_kind    text;
  v_type    text;
  v_payload jsonb;
begin
  if m.direction::text not in ('inbound', 'outbound') then
    return;
  end if;
  select c.contact_id, c.phone_number_id into v_contact, v_number
    from public.conversations c where c.id = m.conversation_id;
  v_kind := case when m.direction::text = 'inbound' then 'text_in' else 'text_out' end;
  v_member := case
    when m.direction::text = 'outbound' and m.automated is not true then m.sent_by_user_id end;
  v_type := case
    when m.direction::text = 'inbound' then 'customer'
    when m.automated is true then 'automation'
    else 'system' end;
  v_payload := jsonb_build_object('media_count', m.media_count,
                                  'automated', coalesce(m.automated, false),
                                  'automation', m.automation);
  perform public.record_activity_add(m.company_id, 'conversation', m.conversation_id,
    v_kind, v_member, v_type, v_payload, 'message', m.id, m.conversation_id, v_number,
    m.created_at, 'message:' || m.id);
  perform public.record_activity_add(m.company_id, 'contact', v_contact,
    v_kind, v_member, v_type, v_payload, 'message', m.id, m.conversation_id, v_number,
    m.created_at, 'message:' || m.id);
end $$;

update public.record_activity
   set actor_type = 'automation', actor_id = null
 where kind = 'text_out'
   and actor_type = 'member'
   and payload->>'automated' = 'true';

do $mig$
declare
  v_def text := pg_get_functiondef(
    (select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'api_list_conversations'));
  v_new text;
begin
  v_new := replace(v_def, $o$'direction', lm.direction,$o$, $n$'direction', lm.direction,
             'automated', lm.automated,$n$);
  v_new := replace(v_new, 'select m.id, m.direction, m.body, m.created_at,', 'select m.id, m.direction, m.automated, m.body, m.created_at,');
  v_new := replace(v_new, $o$    where m.conversation_id = c.id
      and m.deleted_at is null
    order by m.created_at desc, m.id desc
    limit 1
  ) lm on true$o$, $n$    where m.id = (
      select case when newest.automated and said.direction = 'inbound'
                   and said.created_at >= newest.created_at - interval '1 hour'
                  then said.id else newest.id end
        from (select t.id, t.automated, t.created_at from public.messages t
               where t.conversation_id = c.id and t.deleted_at is null
               order by t.created_at desc, t.id desc limit 1) newest
        left join lateral (
          select t.id, t.direction, t.created_at from public.messages t
           where newest.automated and t.conversation_id = c.id and t.deleted_at is null
             and t.automated is not true
           order by t.created_at desc, t.id desc limit 1) said on true)
  ) lm on true$n$);
  if v_new not like '%said.id else newest.id%' or v_new not like '%lm.automated%' or v_new not like '%m.direction, m.automated%' then
    raise exception 'api_list_conversations: an anchor was not found';
  end if;
  execute v_new;
end $mig$;
