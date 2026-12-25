-- A customer is told when a visit is booked, not only when it moves.
--
-- The booking form asks for the text, so nothing goes out for a booking made any
-- other way. It waits like the text about a change does, and it is one: a change
-- from having been told nothing, so advertised_due_at and advertised_due_on are empty.

create function public.queue_visit_text(
  t public.tasks, p_actor_id uuid, p_send_at timestamptz, p_clock_timezone text, p_clock_source text
) returns void language sql security definer set search_path = '' as $$
  insert into public.scheduled_messages (
    company_id, conversation_id, task_id, origin, body, send_at, clock_timezone, clock_source, expires_at, created_by
  )
  select t.company_id, t.conversation_id, t.id, 'correction',
    case when customer.french
      then 'Votre rendez-vous avec ' || customer.business || ' est le '
        || public.appointment_words(t.visit_at, null, p_clock_timezone, true)
        || '. Répondez à ce texto si ce moment ne vous convient pas.'
      else 'You''re booked with ' || customer.business || ' for '
        || public.appointment_words(t.visit_at, null, p_clock_timezone, false)
        || '. Reply here if you need a different time.'
    end,
    p_send_at, p_clock_timezone, p_clock_source, t.visit_at, p_actor_id
  from (
    select co.name as business, coalesce(c.locale, co.locale, 'en') like 'fr%' as french
      from public.conversations cv join public.companies co on co.id = cv.company_id
      left join public.contacts c on c.id = cv.contact_id and c.company_id = cv.company_id
     where cv.company_id = t.company_id and cv.id = t.conversation_id
       and cv.deleted_at is null and cv.purged_at is null
  ) customer
  where p_send_at < t.visit_at;
$$;

drop function public.api_planner_save(uuid, uuid, jsonb, jsonb, jsonb);
create function public.api_planner_save(
  p_company_id uuid, p_actor_id uuid, p_blocks jsonb, p_crews jsonb, p_reminders jsonb default '[]',
  p_texts jsonb default '[]'
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_result text;
  v_crew record;
  v_reminder record;
  v_text record;
  v_task_ids uuid[] := array(select distinct b.task_id from jsonb_to_recordset(p_blocks) b(task_id uuid));
  v_visits jsonb;
  v_waiting uuid[];
begin
  select jsonb_object_agg(t.id, t.visit_at) into v_visits from public.tasks t
   where t.company_id = p_company_id and t.id = any(v_task_ids);
  v_waiting := array(select s.task_id from public.scheduled_messages s
    where s.company_id = p_company_id and s.task_id = any(v_task_ids) and s.origin = 'correction'
      and s.status = 'pending' and s.advertised_due_at is null and s.advertised_due_on is null);

  v_result := public.api_dispatch_publish(p_company_id, p_actor_id, null, p_blocks, '[]');
  if v_result <> 'ok' then return jsonb_build_object('outcome', v_result); end if;
  perform set_config('loonext.booking', 'on', true);
  for v_crew in select c.task_id, c.assignee_ids from jsonb_to_recordset(p_crews) c(task_id uuid, assignee_ids uuid[])
    where c.task_id = any(v_task_ids)
  loop
    perform public.set_task_assignees(p_company_id, v_crew.task_id, v_crew.assignee_ids, p_actor_id);
  end loop;
  perform set_config('loonext.booking', '', true);
  for v_reminder in select r.task_id, r."on" from jsonb_to_recordset(p_reminders) r(task_id uuid, "on" boolean)
    join public.tasks t on t.company_id = p_company_id and t.id = r.task_id and t.reminders_off = r."on"
    where r.task_id = any(v_task_ids)
  loop
    perform public.set_task_reminders_off(p_company_id, v_reminder.task_id, not v_reminder."on", p_actor_id);
    perform public.calendar_enqueue_reminder_replan(p_company_id, v_reminder.task_id, p_actor_id);
  end loop;

  -- The form's choice covers the text about a change too.
  update public.scheduled_messages s set status = 'canceled', canceled_at = now(), claimed_at = null, updated_at = now()
    from jsonb_to_recordset(p_reminders) r(task_id uuid, "on" boolean)
   where not r."on" and r.task_id = any(v_task_ids) and s.company_id = p_company_id and s.task_id = r.task_id
     and s.origin = 'correction' and s.status = 'pending' and s.created_at = now();

  for v_text in
    select t as task, x.send_at, x.clock_timezone, x.clock_source
      from jsonb_to_recordset(p_texts) x(task_id uuid, send_at timestamptz, clock_timezone text, clock_source text)
      join public.tasks t on t.company_id = p_company_id and t.id = x.task_id
     where t.id = any(v_task_ids) and public.task_done_at(t) is null
       and t.visit_at is distinct from (v_visits ->> t.id::text)::timestamptz
       and not exists (
         select 1 from public.scheduled_messages s
          where s.company_id = p_company_id and s.task_id = t.id and s.origin in ('reminder', 'correction')
            and case when s.status = 'sent' then s.advertised_due_at = t.visit_at
              else s.origin = 'correction' and s.status in ('pending', 'held') end
       )
  loop
    perform public.queue_visit_text(
      v_text.task, p_actor_id, v_text.send_at, v_text.clock_timezone, v_text.clock_source);
  end loop;

  return jsonb_build_object('outcome', 'ok', 'correction', (
    select notice from unnest(v_task_ids) as booked(id)
      cross join public.booking_correction_notice(p_company_id, booked.id, p_actor_id) notice
    where notice is not null limit 1
  ), 'text', (
    select jsonb_build_object('recipient', c.name, 'send_at', s.send_at)
      from public.scheduled_messages s
      join public.conversations cv on cv.company_id = s.company_id and cv.id = s.conversation_id
      left join public.contacts c on c.company_id = cv.company_id and c.id = cv.contact_id
     where s.company_id = p_company_id and s.task_id = any(v_task_ids) and s.origin = 'correction'
       and s.status = 'pending' and s.created_at = now()
       and s.advertised_due_at is null and s.advertised_due_on is null
     limit 1
  ), 'stopped_texts', (
    select coalesce(jsonb_agg(waiting.id), '[]') from unnest(v_waiting) as waiting(id)
     where not exists (
       select 1 from public.scheduled_messages s
        where s.company_id = p_company_id and s.task_id = waiting.id and s.origin = 'correction'
          and s.status in ('pending', 'held'))
  ));
end;
$$;

revoke execute on function
  public.queue_visit_text(public.tasks, uuid, timestamptz, text, text),
  public.api_planner_save(uuid, uuid, jsonb, jsonb, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function
  public.queue_visit_text(public.tasks, uuid, timestamptz, text, text),
  public.api_planner_save(uuid, uuid, jsonb, jsonb, jsonb, jsonb)
  to service_role;

do $migration$
declare
  v_edit record;
  v_body text;
begin
  for v_edit in select * from (values
    -- A visit that moves before its customer is told still gets one text, with the new time.
    ('public.queue_booking_correction()',
      E'  if not found then return new; end if;\n  if v_pending.id is not null and',
      E'  if not found then\n    if v_pending.id is not null and new.visit_at is not null and new.deleted_at is null then\n'
        || E'      perform public.queue_visit_text(new, v_pending.created_by,\n'
        || E'        greatest(v_pending.send_at, now() + interval ''10 minutes''), v_pending.clock_timezone, v_pending.clock_source);\n'
        || E'    end if;\n    return new;\n  end if;\n  if v_pending.id is not null and'),
    ('public.booking_correction_notice(uuid,uuid,uuid)',
      's.origin = ''correction''',
      's.origin = ''correction'' and (s.advertised_due_at is not null or s.advertised_due_on is not null)'),
    -- The booking form offers a text whether or not the workspace sends reminders.
    ('public.api_dispatch_read(uuid,uuid,date,integer,uuid)',
      $old$      (select jsonb_build_object('on', not t.reminders_off, 'minutes', min(r.offset_minutes), 'customer', (
          select k.name from public.contacts k where k.company_id = w.id and k.id = c.contact_id))
        from public.appointment_reminder_rules r
        where r.company_id = w.id and r.enabled and c.deleted_at is null and c.purged_at is null
        having c.id is not null and count(*) > 0) as reminder,$old$,
      $new$      (select jsonb_build_object('on', not t.reminders_off, 'customer', (
          select k.name from public.contacts k where k.company_id = w.id and k.id = c.contact_id))
        where c.id is not null and c.deleted_at is null and c.purged_at is null
          and not exists (select 1 from public.opt_outs o
            where o.company_id = w.id and o.phone_e164 = c.contact_phone_e164 and o.revoked_at is null)) as customer_text,$new$)
  ) as edits(name, old_text, new_text)
  loop
    v_body := pg_get_functiondef(v_edit.name::regprocedure);
    if strpos(v_body, v_edit.old_text) = 0 then
      raise exception '% no longer has the text this changes', v_edit.name;
    end if;
    execute replace(v_body, v_edit.old_text, v_edit.new_text);
  end loop;
end $migration$;
