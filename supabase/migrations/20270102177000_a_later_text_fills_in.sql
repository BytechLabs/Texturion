-- A text sent later went out as it was written, "Hi {first_name}" and all. The server now
-- hands in the words as they stand when it goes, and the message keeps those.
do $migration$
declare
  v_name constant text := 'public.api_fire_scheduled_message(uuid,integer,timestamptz)';
  v_def text := pg_get_functiondef(v_name::regprocedure);
  v_edit record;
begin
  for v_edit in select * from (values
    ('p_claimed_at timestamp with time zone DEFAULT NULL::timestamp with time zone)',
     'p_claimed_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_body text DEFAULT NULL::text)'),
    ('v_scheduled.body, ''queued''', 'coalesce(p_body, v_scheduled.body), ''queued''')
  ) as edits(old_text, new_text) loop
    if array_length(string_to_array(v_def, v_edit.old_text), 1) <> 2 then
      raise exception 'api_fire_scheduled_message no longer has, exactly once: %', v_edit.old_text;
    end if;
    v_def := replace(v_def, v_edit.old_text, v_edit.new_text);
  end loop;
  execute 'drop function ' || v_name;
  execute v_def;
end $migration$;

revoke all on function public.api_fire_scheduled_message(uuid, integer, timestamptz, text) from public, anon, authenticated;
grant execute on function public.api_fire_scheduled_message(uuid, integer, timestamptz, text) to service_role;

-- "How many outlets?" "2". A bare digit rated the work two out of five, even before the
-- question about the work had gone out. It counts for a week after that question, and not
-- once a person has asked something else since.
create or replace function public.api_record_job_rating(p_company_id uuid, p_conversation_id uuid, p_score smallint)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  v_row public.job_ratings;
begin
  if p_score is null or p_score < 1 or p_score > 5 then
    return jsonb_build_object('outcome', 'out_of_range');
  end if;

  select r.* into v_row
    from public.job_ratings r
    join public.scheduled_messages s on s.company_id = r.company_id and s.task_id = r.task_id
     and s.conversation_id = r.conversation_id and s.origin = 'rating' and s.status = 'sent'
    join public.messages ask on ask.company_id = s.company_id and ask.id = s.sent_message_id
   where r.company_id = p_company_id
     and r.conversation_id = p_conversation_id
     and r.answered_at is null
     and ask.created_at > now() - interval '7 days'
     and not exists (
       select 1 from public.messages m
        where m.company_id = p_company_id and m.conversation_id = p_conversation_id
          and m.direction = 'outbound' and not m.automated
          and m.created_at > ask.created_at and strpos(m.body, '?') > 0
     )
   order by ask.created_at desc
   limit 1
   for update of r;

  if not found then
    return jsonb_build_object('outcome', 'nothing_asked');
  end if;

  update public.job_ratings
     set score = p_score, answered_at = now(), updated_at = now()
   where id = v_row.id;

  return jsonb_build_object(
    'outcome', 'recorded',
    'id', v_row.id,
    'task_id', v_row.task_id,
    'score', p_score,
    'rated_user_id', v_row.rated_user_id
  );
end $$;

-- A customer answered "C" to Tuesday's reminder after the visit had moved to Thursday, and
-- Thursday read "Confirmed by customer". A yes is about the last time they were told.
create function public.visit_a_yes_confirms(p_company_id uuid, p_conversation_id uuid, p_plain_word boolean)
returns uuid language sql stable security definer set search_path to '' as $$
  select t.id
    from (
      select s.task_id, s.clock_timezone, m.created_at as told_at,
             case when s.origin = 'reminder' then s.advertised_due_at else s.tells_at end as visit_at,
             case when s.origin = 'reminder' then s.advertised_due_on else s.tells_on end as visit_on
        from public.scheduled_messages s
        join public.messages m on m.company_id = s.company_id and m.id = s.sent_message_id
       where s.company_id = p_company_id and s.conversation_id = p_conversation_id
         and s.origin in ('reminder', 'correction') and s.status = 'sent' and s.task_id is not null
       order by m.created_at desc
       limit 1
    ) told
    join public.tasks t on t.company_id = p_company_id and t.id = told.task_id
   where t.deleted_at is null and public.task_done_at(t) is null
     and public.task_appointment_at(t) is not distinct from told.visit_at
     and public.task_appointment_on(t) is not distinct from told.visit_on
     and (told.visit_at > now() or told.visit_on >= (now() at time zone told.clock_timezone)::date)
     -- "Ok" after a colleague asked something else answers that.
     and not (p_plain_word and exists (
       select 1 from public.messages m
        where m.company_id = p_company_id and m.conversation_id = p_conversation_id
          and m.direction = 'outbound' and not m.automated
          and m.created_at > told.told_at and strpos(m.body, '?') > 0
     ))
$$;

comment on function public.visit_a_yes_confirms(uuid, uuid, boolean) is
  'The visit a customer''s yes confirms: the last one they were told about, if that is still when it is.';
revoke all on function public.visit_a_yes_confirms(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.visit_a_yes_confirms(uuid, uuid, boolean) to service_role;
