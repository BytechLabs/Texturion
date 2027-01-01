-- D317: a text that follows from something else somebody did waits until a person has seen
-- it and pressed Send. A task that moves, a visit that is off, a repeat that changes: each
-- used to text the customer ten minutes later by itself.
--
-- The rule lives here, on the table every such text is written to, so that no feature can
-- skip it by forgetting. A row says yes in one place, `text_has_a_yes`. Everything else is
-- held, whatever the insert asked for, and can neither be queued nor sent.

alter table public.scheduled_messages
  add column approved_at timestamptz,
  add column approved_by uuid references auth.users (id) on delete set null,
  add column needs_yes boolean not null default false,
  add column tells_at timestamptz,
  add column tells_on date;

comment on column public.scheduled_messages.needs_yes is
  'Waits for a person to press Send. Set by a trigger from text_has_a_yes, never by a caller.';
comment on column public.scheduled_messages.tells_at is
  'The time a text about a visit says. Neither this nor tells_on: the visit is off.';

/**
 * Whether somebody meant this text to go: a person wrote it, an owner turned that kind on in
 * Settings, or a person pressed Send on it. A new way in is added here and nowhere else.
 */
create function public.text_has_a_yes(s public.scheduled_messages)
returns boolean language sql immutable set search_path to '' as $$
  select s.origin in ('human', 'reminder', 'rating') or s.approved_at is not null
$$;

create function public.scheduled_messages_wait_for_a_yes()
returns trigger language plpgsql set search_path to '' as $$
begin
  if tg_op = 'UPDATE' and not old.needs_yes then
    new.needs_yes := false;
    return new;
  end if;
  new.needs_yes := not public.text_has_a_yes(new);
  if new.needs_yes and tg_op = 'INSERT' and new.status = 'pending' then
    new.status := 'held';
  end if;
  if new.needs_yes and new.status = 'held' then
    new.held_reason := 'Nobody has sent this yet.';
    new.held_reason_key := 'domain.scheduledHoldNeedsYes';
    new.held_at := coalesce(new.held_at, now());
    new.claimed_at := null;
  end if;
  return new;
end $$;

-- What was on its way without a yes stops here, and is found in the conversation.
update public.scheduled_messages
   set status = 'held', needs_yes = true, held_at = now(), claimed_at = null, updated_at = now(),
       held_reason = 'Nobody has sent this yet.',
       held_reason_key = 'domain.scheduledHoldNeedsYes'
 where origin not in ('human', 'reminder', 'rating') and status in ('pending', 'held');

alter table public.scheduled_messages
  alter column needs_yes set default true,
  add constraint scheduled_messages_yes_before_it_goes check (not needs_yes or status not in ('pending', 'sent'));

create trigger scheduled_messages_wait_for_a_yes
  before insert or update on public.scheduled_messages
  for each row execute function public.scheduled_messages_wait_for_a_yes();

create index scheduled_messages_needs_yes_idx on public.scheduled_messages (company_id, created_at)
  where needs_yes and status = 'held';

/** One unsent text, the way the question about it shows it. */
create function public.text_offer(s public.scheduled_messages)
returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object(
    'id', s.id, 'task_id', s.task_id, 'conversation_id', s.conversation_id, 'body', s.body,
    'recipient', nullif(btrim(c.name), ''), 'phone_e164', cv.contact_phone_e164, 'phone_number_id', cv.phone_number_id,
    'contact_timezone', c.timezone, 'expires_at', s.expires_at,
    -- They replied STOP. Loonext can neither text nor call them about it.
    'opted_out', exists (select 1 from public.opt_outs o where o.company_id = s.company_id
      and o.phone_e164 = cv.contact_phone_e164 and o.revoked_at is null),
    'visit', case when s.origin = 'correction' then
      jsonb_build_object('at', s.tells_at, 'on', s.tells_on, 'timezone', s.clock_timezone) end)
    from public.conversations cv
    left join public.contacts c on c.company_id = cv.company_id and c.id = cv.contact_id
   where cv.company_id = s.company_id and cv.id = s.conversation_id
$$;

/**
 * Every text the change that is being saved right now would send, for whoever makes it.
 * Somebody who replied STOP can't be texted: they are marked, so the question only names them.
 */
create function public.texts_just_offered(p_company_id uuid, p_user_id uuid)
returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(public.text_offer(s) order by s.expires_at, s.id), '[]')
    from public.scheduled_messages s
    join public.conversations cv on cv.company_id = s.company_id and cv.id = s.conversation_id
   where s.company_id = p_company_id and s.needs_yes and s.status = 'held' and s.created_at = now()
     and cv.deleted_at is null and cv.purged_at is null
     and public.member_may_text_from(p_company_id, p_user_id, cv.phone_number_id)
$$;

/** The ones of these that still wait for a yes, for somebody who may give it. */
create function public.texts_offered(p_company_id uuid, p_user_id uuid, p_ids uuid[])
returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(public.text_offer(s)), '[]')
    from public.scheduled_messages s
    join public.conversations cv on cv.company_id = s.company_id and cv.id = s.conversation_id
   where s.id = any (p_ids) and s.company_id = p_company_id and s.needs_yes and s.status = 'held' and s.expires_at > now()
     and cv.deleted_at is null and cv.purged_at is null
     and public.member_may_text_from(p_company_id, p_user_id, cv.phone_number_id)
$$;

/**
 * Customers who still believe what they were told before: the unsent texts about a change.
 * They wait for whoever made it, or for everybody when that person can't text from the line.
 */
create function public.customers_not_told(p_company_id uuid, p_user_id uuid, p_limit integer)
returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(public.text_offer(w) || jsonb_build_object('created_at', w.created_at)
      order by w.expires_at, w.id), '[]')
    from (
      select s.*
        from public.scheduled_messages s
        join public.conversations cv on cv.company_id = s.company_id and cv.id = s.conversation_id
        join public.tasks t on t.company_id = s.company_id and t.id = s.task_id
       where s.company_id = p_company_id and s.needs_yes and s.status = 'held' and s.expires_at > now()
         and cv.deleted_at is null and cv.purged_at is null and public.task_done_at(t) is null
         and public.member_may_text_from(p_company_id, p_user_id, cv.phone_number_id)
         and (s.created_by = p_user_id
           or not public.member_may_text_from(p_company_id, s.created_by, cv.phone_number_id))
         and exists (
           select 1 from public.scheduled_messages told
            where told.company_id = s.company_id and told.task_id = s.task_id
              and told.conversation_id = s.conversation_id
              and told.status = 'sent' and told.origin in ('reminder', 'correction'))
       order by s.expires_at, s.id
       limit p_limit
    ) w
$$;

/**
 * Send: `p_texts` is [{id, send_at, body?}]. It goes as the person who pressed it. Whoever
 * is told about a visit also gets the reminders the workspace sends about it (D210).
 * Answers with the ids that are going. What somebody else settled first is left out.
 */
create function public.api_send_offered_texts(p_company_id uuid, p_user_id uuid, p_texts jsonb)
returns uuid[] language plpgsql security definer set search_path to '' as $$
declare
  v_text record;
  v_sent uuid[] := '{}';
begin
  for v_text in
    select s.id, s.task_id, s.conversation_id, x.send_at, nullif(btrim(x.body), '') as body, t.reminders_off,
           t.visit_at is not null and t.deleted_at is null and not exists (
             select 1 from public.scheduled_messages told
              where told.company_id = s.company_id and told.task_id = s.task_id
                and told.status = 'sent' and told.origin in ('reminder', 'correction')) as is_first
      from jsonb_to_recordset(p_texts) x(id uuid, send_at timestamptz, body text)
      join public.scheduled_messages s on s.id = x.id and s.company_id = p_company_id
      join public.conversations cv on cv.company_id = s.company_id and cv.id = s.conversation_id
      left join public.tasks t on t.company_id = s.company_id and t.id = s.task_id
     where s.needs_yes and s.status = 'held' and s.expires_at > now()
       and cv.deleted_at is null and cv.purged_at is null
       and public.member_may_text_from(p_company_id, p_user_id, cv.phone_number_id)
     order by s.id for update of s
  loop
    update public.scheduled_messages s
       set approved_at = now(), approved_by = p_user_id, created_by = p_user_id, status = 'pending',
           body = coalesce(v_text.body, s.body), send_at = v_text.send_at,
           expires_at = greatest(s.expires_at, v_text.send_at + interval '1 hour'),
           inbound_watermark = (select max(m.created_at) from public.messages m
             where m.company_id = p_company_id and m.conversation_id = v_text.conversation_id and m.direction = 'inbound'),
           held_reason = null, held_reason_key = null, held_at = null, next_attempt_at = null, updated_at = now()
     where s.id = v_text.id;
    if v_text.is_first and v_text.reminders_off then
      perform public.set_task_reminders_off(p_company_id, v_text.task_id, false, p_user_id);
      perform public.calendar_enqueue_reminder_replan(p_company_id, v_text.task_id, p_user_id);
    end if;
    v_sent := v_sent || v_text.id;
  end loop;
  return v_sent;
end $$;

/** Don't send. */
create function public.api_drop_offered_texts(p_company_id uuid, p_user_id uuid, p_ids uuid[])
returns void language sql security definer set search_path to '' as $$
  update public.scheduled_messages s
     set status = 'canceled', canceled_at = now(), canceled_by = p_user_id, updated_at = now()
    from public.conversations cv
   where s.id = any (p_ids) and s.company_id = p_company_id and s.needs_yes and s.status = 'held'
     and cv.company_id = s.company_id and cv.id = s.conversation_id
     and public.member_may_text_from(p_company_id, p_user_id, cv.phone_number_id)
$$;

revoke execute on function
  public.text_has_a_yes(public.scheduled_messages), public.scheduled_messages_wait_for_a_yes(),
  public.text_offer(public.scheduled_messages), public.texts_just_offered(uuid, uuid),
  public.customers_not_told(uuid, uuid, integer), public.texts_offered(uuid, uuid, uuid[]),
  public.api_send_offered_texts(uuid, uuid, jsonb), public.api_drop_offered_texts(uuid, uuid, uuid[])
  from public, anon, authenticated;
grant execute on function
  public.text_has_a_yes(public.scheduled_messages), public.text_offer(public.scheduled_messages),
  public.texts_just_offered(uuid, uuid), public.customers_not_told(uuid, uuid, integer),
  public.texts_offered(uuid, uuid, uuid[]), public.api_send_offered_texts(uuid, uuid, jsonb),
  public.api_drop_offered_texts(uuid, uuid, uuid[])
  to service_role;

-- What changed, for whom, and until when it is worth saying.
CREATE OR REPLACE FUNCTION public.queue_booking_correction()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_last public.scheduled_messages;
  v_pending public.scheduled_messages;
  v_at timestamptz;
  v_on date;
  v_told_at timestamptz;
  v_told_on date;
  v_french boolean;
  v_expires timestamptz;
  v_actor uuid;
  v_new_time text;
  v_body text;
begin
  select * into v_pending from public.scheduled_messages
    where company_id = new.company_id and task_id = new.id and origin = 'correction'
      and status in ('pending', 'held') for update;
  if found then
    update public.scheduled_messages set status = 'canceled', canceled_at = now(),
      claimed_at = null, updated_at = now() where id = v_pending.id;
  end if;
  if new.conversation_id is null or new.conversation_id is distinct from old.conversation_id
     or public.task_done_at(new) is not null then
    return new;
  end if;

  select * into v_last from public.scheduled_messages
    where company_id = new.company_id and task_id = new.id and status = 'sent'
      and conversation_id = new.conversation_id and origin in ('reminder', 'correction')
    order by updated_at desc, id desc limit 1;
  if not found or (v_pending.id is not null and v_pending.advertised_due_at is null
      and v_pending.advertised_due_on is null) then
    if v_pending.id is not null and new.visit_at is not null and new.deleted_at is null then
      perform public.queue_visit_text(new, public.task_event_actor(v_pending.created_by),
        now(), v_pending.clock_timezone, v_pending.clock_source);
    end if;
    return new;
  end if;
  if v_pending.id is not null and v_pending.conversation_id = new.conversation_id then
    v_told_at := v_pending.advertised_due_at;
    v_told_on := v_pending.advertised_due_on;
  elsif v_last.origin = 'correction' or v_last.advertised_due_at is not null or v_last.advertised_due_on is not null then
    v_told_at := v_last.advertised_due_at;
    v_told_on := v_last.advertised_due_on;
  else
    v_told_at := public.task_appointment_at(old);
    v_told_on := public.task_appointment_on(old);
  end if;

  -- What happens to a task after its appointment is no news to the customer.
  if v_told_at <= now() - interval '12 hours'
     or (v_told_at <= now() and exists (select 1 from public.task_schedule_blocks b
       where b.company_id = new.company_id and b.task_id = new.id and b.starts_at = v_told_at))
     or v_told_on < (now() at time zone v_last.clock_timezone)::date then
    return new;
  end if;

  -- With its visit taken off the schedule, a task's due date is not an appointment.
  if new.deleted_at is null and not (old.visit_at is not null and new.visit_at is null) then
    v_at := public.task_appointment_at(new);
    v_on := public.task_appointment_on(new);
  end if;
  if (v_at, v_on) is not distinct from (v_told_at, v_told_on) then return new; end if;
  if old.deleted_at is not null and v_last.origin = 'reminder' and v_pending.id is null
     and (v_at, v_on) is not distinct from (public.task_appointment_at(old), public.task_appointment_on(old)) then
    return new;
  end if;

  -- It is worth saying until the new time comes, or the one that is off.
  v_expires := coalesce(v_at, (v_on + 1)::timestamp at time zone v_last.clock_timezone,
    v_told_at, (v_told_on + 1)::timestamp at time zone v_last.clock_timezone);
  if v_expires <= now() then return new; end if;

  select coalesce(c.locale, co.locale, 'en') like 'fr%' into v_french
    from public.conversations cv join public.companies co on co.id = cv.company_id
    left join public.contacts c on c.id = cv.contact_id and c.company_id = cv.company_id
    where cv.company_id = new.company_id and cv.id = new.conversation_id
      and cv.deleted_at is null and cv.purged_at is null;
  if not found then return new; end if;
  v_new_time := public.appointment_words(v_at, v_on, v_last.clock_timezone, v_french);
  if v_new_time is null then
    v_new_time := public.appointment_words(v_told_at, v_told_on, v_last.clock_timezone, v_french);
    v_body := case when v_french then 'Votre rendez-vous' || coalesce(' du ' || v_new_time, '') || ' a été annulé.'
      else 'Your appointment' || coalesce(' on ' || v_new_time, '') || ' was canceled.' end;
  elsif v_french then
    v_body := 'Votre rendez-vous est maintenant le ' || v_new_time || '.';
  else
    v_body := 'Your appointment is now ' || v_new_time || '.';
  end if;

  -- A change made in Google or Outlook is the change of whoever connected that calendar.
  if current_setting('loonext.calendar_provider_apply', true) = 'on' then
    select c.user_id into v_actor
      from public.task_calendar_links l
      join public.calendar_connections c on c.id = l.connection_id and c.company_id = l.company_id
     where l.company_id = new.company_id and l.task_id = new.id and l.link_state <> 'unlinked'
     limit 1;
  end if;

  insert into public.scheduled_messages (
    company_id, conversation_id, task_id, origin, body, send_at,
    clock_timezone, clock_source, expires_at, created_by, advertised_due_at, advertised_due_on,
    tells_at, tells_on
  ) values (
    new.company_id, new.conversation_id, new.id, 'correction', v_body, now(),
    v_last.clock_timezone, v_last.clock_source, v_expires,
    coalesce(v_actor, public.task_event_actor(v_last.created_by)),
    v_told_at, v_told_on, v_at, v_on
  );
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.api_planner_save(p_company_id uuid, p_actor_id uuid, p_blocks jsonb, p_crews jsonb, p_reminders jsonb DEFAULT '[]'::jsonb, p_texts jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
      and s.status in ('pending', 'held') and s.advertised_due_at is null and s.advertised_due_on is null);

  perform set_config('loonext.task_actor', p_actor_id::text, true);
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
     and s.origin = 'correction' and s.status = 'held' and s.created_at = now();

  -- Undo asks nothing that wasn't being asked before.
  update public.scheduled_messages s set status = 'canceled', canceled_at = now(), updated_at = now()
    from jsonb_to_recordset(p_texts) x(task_id uuid, off boolean)
   where x.off and x.task_id = any(v_task_ids) and s.company_id = p_company_id and s.task_id = x.task_id
     and s.origin = 'correction' and s.status = 'held' and s.created_at = now()
     and s.advertised_due_at is null and s.advertised_due_on is null;

  for v_text in
    select t as task, x.clock_timezone, x.clock_source
      from jsonb_to_recordset(p_texts) x(task_id uuid, clock_timezone text, clock_source text, off boolean)
      join public.tasks t on t.company_id = p_company_id and t.id = x.task_id
     where x.off is not true and t.id = any(v_task_ids) and public.task_done_at(t) is null
       and t.visit_at is distinct from (v_visits ->> t.id::text)::timestamptz
       and not exists (
         select 1 from public.scheduled_messages s
          where s.company_id = p_company_id and s.task_id = t.id and s.origin in ('reminder', 'correction')
            and case when s.status = 'sent' then s.advertised_due_at = t.visit_at
              else s.origin = 'correction' and s.status in ('pending', 'held') end
       )
  loop
    perform public.queue_visit_text(
      v_text.task, p_actor_id, now(), v_text.clock_timezone, v_text.clock_source);
  end loop;

  return jsonb_build_object('outcome', 'ok', 'stopped_texts', (
    select coalesce(jsonb_agg(waiting.id), '[]') from unnest(v_waiting) as waiting(id)
     where not exists (
       select 1 from public.scheduled_messages s
        where s.company_id = p_company_id and s.task_id = waiting.id and s.origin = 'correction'
          and s.status in ('pending', 'held'))
  ));
end;
$function$;

create function pg_temp.swapped(p_text text, p_from text, p_to text) returns text language plpgsql as $$
begin
  if strpos(p_text, p_from) = 0 then
    raise exception 'A function no longer has the text this replaces: %', p_from;
  end if;
  return replace(p_text, p_from, p_to);
end $$;

do $migration$
declare
  v_def text;
begin
  v_def := pg_get_functiondef('public.queue_visit_text(public.tasks,uuid,timestamptz,text,text)'::regprocedure);
  v_def := pg_temp.swapped(v_def, $a$p_send_at, p_clock_timezone, p_clock_source, t.visit_at, p_actor_id$a$, $b$p_send_at, p_clock_timezone, p_clock_source, least(t.visit_at, now() + interval '7 days'), p_actor_id, t.visit_at$b$);
  v_def := pg_temp.swapped(v_def, 'expires_at, created_by', 'expires_at, created_by, tells_at');
  v_def := pg_temp.swapped(v_def, $a$where p_send_at < t.visit_at$a$, $b$where now() < t.visit_at$b$);
  execute v_def;

  v_def := pg_get_functiondef('public.api_planner_save_repeating(uuid,uuid,jsonb,jsonb,jsonb,jsonb,boolean,jsonb)'::regprocedure);
  v_def := pg_temp.swapped(v_def, $a$jsonb_build_object('repeated', v_repeated, 'series', v_series,$a$, $b$jsonb_build_object('repeated', v_repeated, 'series', v_series,
    'offers', public.texts_just_offered(p_company_id, p_actor_id),$b$);
  execute v_def;

  v_def := pg_get_functiondef('public.update_task(uuid,uuid,text,text,timestamptz,boolean,uuid,boolean,text,text,text,text,text,text,text,text)'::regprocedure);
  v_def := pg_temp.swapped(v_def, $a$'correction',
       case when p_clear_due or p_due_at is not null then public.booking_correction_notice(p_company_id, p_task_id, p_actor_user_id) end)$a$, $b$'offers', public.texts_just_offered(p_company_id, p_actor_user_id))$b$);
  execute v_def;

  v_def := pg_get_functiondef('public.set_task_due_on(uuid,uuid,uuid,date)'::regprocedure);
  v_def := pg_temp.swapped(v_def, $a$'correction', public.booking_correction_notice(p_company_id, p_task_id, p_actor_user_id)$a$, $b$'offers', public.texts_just_offered(p_company_id, p_actor_user_id)$b$);
  execute v_def;

  v_def := pg_get_functiondef('public.delete_task(uuid,uuid,uuid)'::regprocedure);
  v_def := pg_temp.swapped(v_def, $a$'correction', public.booking_correction_notice(p_company_id, p_task_id, p_actor_user_id)$a$, $b$'offers', public.texts_just_offered(p_company_id, p_actor_user_id)$b$);
  execute v_def;

  v_def := pg_get_functiondef('public.api_delete_task_series(uuid,uuid,uuid)'::regprocedure);
  v_def := pg_temp.swapped(v_def, $a$'correction', v_res->'correction'$a$, $b$'offers', v_res->'offers'$b$);
  execute v_def;

  v_def := pg_get_functiondef('public.api_bulk_tasks(uuid,uuid,text,uuid[],uuid,uuid[],text,uuid,uuid[])'::regprocedure);
  v_def := pg_temp.swapped(v_def, $a$    'capped',  v_matched > v_cap);$a$, $b$    'capped',  v_matched > v_cap,
    'offers', public.texts_just_offered(p_company_id, p_user_id));$b$);
  execute v_def;

  v_def := pg_get_functiondef('public.api_edit_task_series(uuid,uuid,uuid,jsonb)'::regprocedure);
  v_def := pg_temp.swapped(v_def, $a$jsonb_build_object('outcome', 'updated', 'later', v_n)$a$, $b$jsonb_build_object('outcome', 'updated', 'later', v_n, 'offers', public.texts_just_offered(p_company_id, p_actor_user_id))$b$);
  execute v_def;

  v_def := pg_get_functiondef('public.restore_trashed_task(uuid,uuid,uuid,uuid[])'::regprocedure);
  v_def := pg_temp.swapped(v_def, $a$  v_told jsonb;
$a$, $b$$b$);
  v_def := pg_temp.swapped(v_def, $a$  -- They were told that it's off, so they hear that it is on again. `booking_correction_notice`
  -- names only a time that changed, and to them there was none left.
  select jsonb_build_object('id', s.id, 'body', s.body, 'recipient', ct.name) into v_told
    from public.scheduled_messages s
    join public.conversations c on c.id = s.conversation_id
    join public.contacts ct on ct.id = c.contact_id
   where s.company_id = p_company_id and s.task_id = p_id and s.origin = 'correction'
     and s.status = 'pending' and s.created_at = now()
     and public.calendar_task_access_allowed(p_user_id, p_company_id, s.conversation_id);

$a$, $b$$b$);
  v_def := pg_temp.swapped(v_def, $a$  -- "You're booked" was still waiting to go out, and nobody has told them yet.$a$, $b$  -- "You're booked" was still waiting for somebody to send it.$b$);
  v_def := pg_temp.swapped(v_def, $a$v_text.created_by,
      greatest(v_text.send_at, now() + interval '10 minutes'),$a$, $b$p_user_id, now(),$b$);
  v_def := pg_temp.swapped(v_def, $a$'correction', v_told)$a$, $b$'offers', public.texts_just_offered(p_company_id, p_user_id))$b$);
  execute v_def;

  v_def := pg_get_functiondef((select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'api_list_conversations'));
  v_def := pg_temp.swapped(v_def, $a$and s.status in ('pending', 'held')) end)$a$, $b$and s.status in ('pending', 'held') and not s.needs_yes) end)$b$);
  execute v_def;

  v_def := pg_get_functiondef('public.api_claim_due_scheduled_messages(timestamptz,integer,integer)'::regprocedure);
  v_def := pg_temp.swapped(v_def, $a$     where s.status in ('pending', 'held')
       and s.send_at <= p_now
$a$, $b$     where s.status in ('pending', 'held')
       and not s.needs_yes
       and s.send_at <= p_now
$b$);
  v_def := pg_temp.swapped(v_def, $a$       and s.status in ('pending', 'held')
       and s.send_at <= p_now
$a$, $b$       and s.status in ('pending', 'held')
       and not s.needs_yes
       and s.send_at <= p_now
$b$);
  execute v_def;

  v_def := pg_get_functiondef('public.api_expire_scheduled_messages(timestamptz,integer)'::regprocedure);
  v_def := pg_temp.swapped(v_def, $a$     where s.status in ('pending', 'held')
       and s.expires_at <= p_now$a$, $b$     where s.status in ('pending', 'held')
       and (s.expires_at <= p_now or (s.needs_yes and exists (
         select 1 from public.tasks t where t.id = s.task_id and public.task_done_at(t) is not null)))$b$);
  v_def := pg_temp.swapped(v_def, $a$  select coalesce(jsonb_agg(to_jsonb(expired)), '[]'::jsonb)$a$, $b$  -- What nobody chose to send is no news when it lapses.
  select coalesce(jsonb_agg(to_jsonb(expired)) filter (where not expired.needs_yes), '[]'::jsonb)$b$);
  execute v_def;

  v_def := pg_get_functiondef('public.api_schedule_message(uuid,uuid,uuid,text,timestamptz,text,text,timestamptz,jsonb)'::regprocedure);
  v_def := pg_temp.swapped(v_def, $a$   where s.company_id = p_company_id
     and s.status in ('pending', 'held');$a$, $b$   where s.company_id = p_company_id
     and s.status in ('pending', 'held') and not s.needs_yes;$b$);
  v_def := pg_temp.swapped(v_def, $a$   where s.conversation_id = p_conversation_id
     and s.status in ('pending', 'held');$a$, $b$   where s.conversation_id = p_conversation_id
     and s.status in ('pending', 'held') and not s.needs_yes;$b$);
  execute v_def;

  v_def := pg_get_functiondef('public.api_restore_scheduled_message(uuid,uuid,uuid,timestamptz)'::regprocedure);
  v_def := pg_temp.swapped(v_def, $a$  if (select count(*)$a$, $b$  if not v_row.needs_yes and ((select count(*)$b$);
  v_def := pg_temp.swapped(v_def, $a$s.company_id = p_company_id and s.status in ('pending', 'held'))$a$, $b$s.company_id = p_company_id and s.status in ('pending', 'held') and not s.needs_yes)$b$);
  v_def := pg_temp.swapped(v_def, $a$s.conversation_id = v_row.conversation_id and s.status in ('pending', 'held'))
       >= public.scheduled_messages_per_thread_cap() then$a$, $b$s.conversation_id = v_row.conversation_id and s.status in ('pending', 'held') and not s.needs_yes)
       >= public.scheduled_messages_per_thread_cap()) then$b$);
  execute v_def;

  v_def := pg_get_functiondef('public.api_fire_scheduled_message(uuid,integer,timestamptz)'::regprocedure);
  v_def := pg_temp.swapped(v_def, $a$   where s.id = p_id and s.status in ('pending', 'held');$a$, $b$   where s.id = p_id and s.status in ('pending', 'held') and not s.needs_yes;$b$);
  v_def := pg_temp.swapped(v_def, $a$if v_calendar_backed and not v_calendar_safe and v_hold_unverified then$a$, $b$if v_calendar_backed and not v_calendar_safe and v_hold_unverified and v_scheduled.approved_at is null then$b$);
  v_def := pg_temp.swapped(v_def, $a$  if v_scheduled.origin = 'human' and not public.member_may_text_from($a$, $b$  if (v_scheduled.origin = 'human' or v_scheduled.approved_at is not null) and not public.member_may_text_from($b$);
  v_def := pg_temp.swapped(v_def, $a$     v_scheduled.origin <> 'human',
     case v_scheduled.origin
       when 'reminder'$a$, $b$     v_scheduled.origin <> 'human' and v_scheduled.approved_at is null,
     case when v_scheduled.approved_at is null then case v_scheduled.origin
       when 'reminder'$b$);
  v_def := pg_temp.swapped(v_def, $a$       when 'rating' then 'job_rating'
     end,$a$, $b$       when 'rating' then 'job_rating'
     end end,$b$);
  v_def := pg_temp.swapped(v_def, $a$  if v_scheduled.origin = 'human' then
    update public.conversations$a$, $b$  if v_scheduled.origin = 'human' or v_scheduled.approved_at is not null then
    update public.conversations$b$);
  execute v_def;

  v_def := pg_get_functiondef('public.record_activity_scheduled(public.scheduled_messages,public.scheduled_messages)'::regprocedure);
  v_def := pg_temp.swapped(v_def, $a$             s.created_at as at, 'scheduled_message'::text as stype, s.id as sid,
             (o.id is null) as due$a$, $b$             coalesce(s.approved_at, s.created_at) as at, 'scheduled_message'::text as stype, s.id as sid,
             -- What nobody has said yes to is not queued, and dropping it cancels nothing.
             (not s.needs_yes and (o.id is null or o.needs_yes)) as due$b$);
  v_def := pg_temp.swapped(v_def, $a$(s.canceled_at is not null and (o.id is null or o.canceled_at is null))$a$, $b$(not s.needs_yes and s.canceled_at is not null and (o.id is null or o.canceled_at is null))$b$);
  v_def := pg_temp.swapped(v_def, $a$case when s.origin = 'human' then 'system'$a$, $b$case when s.origin = 'human' or s.approved_at is not null then 'system'$b$);
  execute v_def;
end $migration$;

drop function pg_temp.swapped(text, text, text);

drop function public.booking_correction_notice(uuid, uuid, uuid);

-- Starting out held is what such a text does now, and no fault to report.
alter function public.state_transition_expected(text, text, text) rename to state_transition_expected_before_held_texts;

create function public.state_transition_expected(p_machine text, p_from text, p_to text)
returns boolean
language sql immutable set search_path = '' as $$
  select public.state_transition_expected_before_held_texts(p_machine, p_from, p_to) or exists (
    select 1 from (values
      ('scheduled_message', null::text, 'held')
    ) e(machine, from_state, to_state)
    where e.machine = p_machine and e.from_state is not distinct from p_from and e.to_state = p_to
  );
$$;

revoke execute on function public.state_transition_expected(text, text, text) from public, anon, authenticated;
