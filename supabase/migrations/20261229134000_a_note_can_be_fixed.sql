-- Whoever wrote a note can change its words, the way they can on a task's comment.
alter table public.messages add column if not exists edited_at timestamptz;
comment on column public.messages.edited_at is
  'When its author last changed the words of a note. Null for every other message.';
alter table public.messages drop constraint if exists messages_edited_is_note;
alter table public.messages add constraint messages_edited_is_note
  check (edited_at is null or direction = 'note') not valid;
alter table public.messages validate constraint messages_edited_is_note;

-- A changed or deleted note reaches the apps that have its conversation open.
CREATE OR REPLACE FUNCTION public.broadcast_message_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_number uuid;
begin
  select c.phone_number_id into v_number
  from public.conversations c
  where c.id = new.conversation_id;

  if tg_op = 'INSERT' then
    perform public.broadcast_number_scoped(
      jsonb_build_object('conversation_id', new.conversation_id,
                         'message_id', new.id, 'direction', new.direction),
      'message.created', new.company_id, v_number);
  elsif tg_op = 'UPDATE'
        and (new.status is distinct from old.status
             or new.done_at is distinct from old.done_at
             or new.done_by_user_id is distinct from old.done_by_user_id
             or new.pinned_at is distinct from old.pinned_at
             or new.pinned_by_user_id is distinct from old.pinned_by_user_id) then
    -- One event for delivery-state, done-state, AND pin-state changes; the
    -- payload always carries the current done + pin fields so any of the three
    -- kinds of change keeps every open client's cache exact.
    perform public.broadcast_number_scoped(
      jsonb_build_object('message_id', new.id, 'status', new.status,
                         'done_at', new.done_at,
                         'done_by_user_id', new.done_by_user_id,
                         'pinned_at', new.pinned_at,
                         'pinned_by_user_id', new.pinned_by_user_id),
      'message.status', new.company_id, v_number);
  end if;
  -- Open apps load the conversation again on this one.
  if tg_op = 'UPDATE' and new.direction = 'note'
     and (new.edited_at is distinct from old.edited_at
          or new.deleted_at is distinct from old.deleted_at) then
    perform public.broadcast_number_scoped(
      jsonb_build_object('conversation_id', new.conversation_id),
      'conversation.updated', new.company_id, v_number);
  end if;
  return null;
end $function$;

-- A deleted note leaves its task too, and a changed one says so there.
CREATE OR REPLACE FUNCTION public.api_task_activity(p_company_id uuid, p_task_id uuid, p_hidden_number_ids uuid[] DEFAULT NULL::uuid[], p_limit integer DEFAULT 50, p_before_ts timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_visible boolean;
  v_items   jsonb;
begin
  select true
    into v_visible
    from public.tasks t
    left join public.conversations c on c.id = t.conversation_id
   where t.company_id = p_company_id
     and t.id = p_task_id
     and t.deleted_at is null
     and (
       p_hidden_number_ids is null
       or array_length(p_hidden_number_ids, 1) is null
       or c.phone_number_id is null
       or not (c.phone_number_id = any(p_hidden_number_ids)));
  if v_visible is not true then
    return jsonb_build_object('outcome', 'not_found');
  end if;

  with entries as (
    select 'event'::text as kind, e.id, e.created_at as at,
           e.actor_user_id as user_id,
           jsonb_build_object('event', e.kind, 'from', e.from_value,
                              'to', e.to_value) as detail
      from public.task_events e
     where e.company_id = p_company_id
       and e.task_id = p_task_id
    union all
    select 'comment', k.id, k.created_at, k.author_user_id,
           jsonb_build_object('body', k.body, 'edited_at', k.edited_at)
      from public.task_comments k
     where k.company_id = p_company_id
       and k.task_id = p_task_id
       and k.deleted_at is null
    union all
    select 'note', m.id, m.created_at, m.sent_by_user_id,
           jsonb_build_object('body', m.body, 'edited_at', m.edited_at)
      from public.messages m
     where m.company_id = p_company_id
       and m.task_id = p_task_id
       and m.direction = 'note'
       and m.deleted_at is null
    union all
    -- Back-references: somewhere else points at this task. The source's own
    -- conversation must be on a number the caller may see, or the row is not
    -- there at all.
    select 'reference', r.id, r.created_at, r.created_by,
           jsonb_build_object(
             'direction', 'in',
             'source_kind', r.source_kind,
             'source_id', r.source_id,
             'conversation_id', sc.id,
             'contact_id', sct.id,
             'contact_name', sct.name,
             'task_id', st.id,
             'task_number', st.number,
             'task_title', st.title)
      from public.record_references r
      left join public.messages sm
             on r.source_kind = 'note' and sm.id = r.source_message_id
      left join public.task_comments sk
             on r.source_kind = 'task_comment' and sk.id = r.source_id
      left join public.tasks st on st.id = r.source_task_id
      left join public.conversations sc on sc.id = coalesce(sm.conversation_id, st.conversation_id)
      left join public.contacts sct on sct.id = sc.contact_id
     where r.company_id = p_company_id
       and r.target_task_id = p_task_id
       and (r.source_kind <> 'note' or (sm.id is not null and sm.deleted_at is null))
       and (r.source_kind <> 'task_comment' or (sk.id is not null and sk.deleted_at is null))
       and (r.source_task_id is null or st.deleted_at is null)
       and (sc.id is null or sc.deleted_at is null)
       and (p_hidden_number_ids is null
            or sc.phone_number_id is null
            or not (sc.phone_number_id = any(p_hidden_number_ids)))
    union all
    -- What this task points at: "Linked to contact Jane Smith".
    select 'reference', r.id, r.created_at, r.created_by,
           jsonb_build_object(
             'direction', 'out',
             'source_kind', r.source_kind,
             'source_id', r.source_id,
             'target_kind', r.target_kind,
             'conversation_id', tc.id,
             'contact_id', coalesce(tct.id, cc.id),
             'contact_name', coalesce(tct.name, cc.name),
             'task_id', tt.id,
             'task_number', tt.number,
             'task_title', tt.title)
      from public.record_references r
      left join public.tasks tt on tt.id = r.target_task_id
      left join public.conversations tc on tc.id = r.target_conversation_id
      left join public.contacts tct on tct.id = tc.contact_id
      left join public.contacts cc on cc.id = r.target_contact_id
      left join public.conversations ttc on ttc.id = tt.conversation_id
     where r.company_id = p_company_id
       and r.source_task_id = p_task_id
       and (r.source_kind <> 'task_comment' or exists (
              select 1 from public.task_comments k
               where k.id = r.source_id and k.deleted_at is null))
       and (tt.id is null or tt.deleted_at is null)
       and (tc.id is null or tc.deleted_at is null)
       and (cc.id is null or cc.deleted_at is null)
       and (p_hidden_number_ids is null
            or (coalesce(tc.phone_number_id, ttc.phone_number_id) is null
                or not (coalesce(tc.phone_number_id, ttc.phone_number_id)
                        = any(p_hidden_number_ids))))
  ),
  page as (
    select *
      from entries e
     where p_before_ts is null
        or (e.at, e.id) < (p_before_ts, p_before_id)
     order by e.at desc, e.id desc
     limit greatest(1, least(coalesce(p_limit, 50), 201))
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'kind', p.kind, 'id', p.id, 'at', p.at, 'user_id', p.user_id,
           'detail', p.detail) order by p.at desc, p.id desc), '[]'::jsonb)
    into v_items
    from page p;

  return jsonb_build_object('outcome', 'ok', 'items', v_items);
end $function$;
