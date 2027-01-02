-- D350: a customer who waits for somebody who is off today was on nobody's list. For you
-- now gives everybody else those conversations too, apart from their own and the ones
-- nobody has, so an installed app that doesn't know the list counts what it counted before.
do $migration$
declare
  v_name constant text :=
    'public.api_for_you_by_line(uuid,uuid,timestamptz,integer,uuid[],uuid)';
  v_def text := pg_get_functiondef(v_name::regprocedure);
  v_edit record;
begin
  for v_edit in select * from (values
    ($$  conv as (
    select c.id,$$,
     $$  listed as (
    select c.id,$$),
    ($$         and k.assigned_user_id is null
    ) c
    where$$,
     $$         and k.assigned_user_id is null
      union all
      -- D350: the customers of everybody else who is off today.
      select k.id, k.status, k.contact_id, k.assigned_user_id,
             k.last_message_at, k.phone_number_id,
             false as unread_mine
        from public.conversations k
       where k.company_id = p_company_id
         and k.is_spam = false
         and k.closed_at is null
         and k.assigned_user_id <> p_user_id
         and k.assigned_user_id = any (array(
               select a.user_id
                 from public.member_time_off a, clock
                where a.company_id = p_company_id
                  and clock.today between a.starts_on and a.ends_on))
    ) c
    where$$),
    ($$           and s.until > now())
  ),$$,
     $$           and s.until > now())
  ),
  conv as (
    select * from listed
     where assigned_user_id is null or assigned_user_id = p_user_id
  ),$$),
    ($$  needs_me as (
    select c.*, late.conversation_id is not null as has_overdue_task
    from conv c$$,
     $$  needs_somebody as (
    select c.*, late.conversation_id is not null as has_overdue_task
    from listed c$$),
    ($$       or (c.status = 'new' and last.customer_at is null and last.crew_at is null)
  ),$$,
     $$       or (c.status = 'new' and last.customer_at is null and last.crew_at is null)
  ),
  needs_me as (
    select * from needs_somebody
     where assigned_user_id is null or assigned_user_id = p_user_id
  ),
  covering as (
    select p.*, who.display_name as assignee_name, coalesce((
             select case when b.latest_by is distinct from p_user_id
                         then b.latest_at else b.other_at end
                    > coalesce(r.last_read_at, '-infinity'::timestamptz)
               from public.conversation_unread_basis b
               left join public.conversation_reads r
                 on r.conversation_id = b.conversation_id and r.user_id = p_user_id
              where b.conversation_id = p.id), false) as unread
    from (
      select c.id, c.status, c.contact_id, c.assigned_user_id, c.last_message_at
      from needs_somebody c
      where c.assigned_user_id <> p_user_id
      order by c.last_message_at desc, c.id desc
      limit greatest(p_limit, 0)
    ) p
    left join public.profiles who on who.user_id = p.assigned_user_id
  ),$$),
    ($$        union select contact_id from triage_convs)$$,
     $$        union select contact_id from triage_convs
        union select contact_id from covering)$$),
    ($$    'triage', jsonb_build_object($$,
     $$    'covering', coalesce((
      select jsonb_agg(jsonb_build_object(
               'conversation_id', v.id, 'status', v.status, 'contact', cm.j,
               'assigned_user_id', v.assigned_user_id,
               'assignee_name', nullif(v.assignee_name, ''),
               'last_message_at', v.last_message_at, 'unread', v.unread)
               order by v.last_message_at desc, v.id desc)
      from covering v left join contact_map cm on cm.id = v.contact_id),
      '[]'::jsonb),
    'triage', jsonb_build_object($$),
    ($$        'triage_conversations', ct.triage_conversations,$$,
     $$        'triage_conversations', ct.triage_conversations,
        'covering', (select count(*) from needs_somebody n where n.assigned_user_id <> p_user_id),$$)
  ) as edits(old_text, new_text) loop
    if array_length(string_to_array(v_def, v_edit.old_text), 1) <> 2 then
      raise exception 'api_for_you_by_line no longer has, exactly once: %', v_edit.old_text;
    end if;
    v_def := replace(v_def, v_edit.old_text, v_edit.new_text);
  end loop;
  execute v_def;
end $migration$;
