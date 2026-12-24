-- A visit booked in Planner is the customer's appointment.
--
-- Reminders, replies that confirm, and the text that says an appointment moved
-- all read the task's due date, so a customer heard nothing about a visit booked
-- in Planner. The booked time now wins, and the due date stands in for a task
-- nobody has booked.
--
-- It also lets that "appointment moved" text send. It was dropped when its turn
-- came, because it failed a check meant for reminders.

alter table public.tasks add column visit_at timestamptz;
comment on column public.tasks.visit_at is
  'When the visit booked in Planner starts. Later days of the same visit do not move it.';

create index tasks_visit_idx on public.tasks (visit_at) where visit_at is not null and deleted_at is null;

-- Bookings less than 4 days apart are one visit, so a customer hears about the
-- first day of a week's work and not every day of it. A visit counts until it
-- ends, and for 12 hours at least, so finishing early doesn't look like a change.
create function public.task_visit_start(p_company_id uuid, p_task_id uuid) returns timestamptz
language sql stable set search_path = '' as $$
  with booked as (
    select b.starts_at, b.ends_at,
      b.starts_at >= lag(b.starts_at) over (order by b.starts_at) + interval '4 days' as after_gap
    from public.task_schedule_blocks b
    join public.company_members cm on cm.company_id = b.company_id and cm.user_id = b.assignee_id
    where b.company_id = p_company_id and b.task_id = p_task_id and cm.deactivated_at is null
  ), numbered as (
    select starts_at, ends_at, count(*) filter (where after_gap) over (order by starts_at) as visit from booked
  ), visits as (
    select min(starts_at) as starts_at, max(ends_at) as ends_at from numbered group by visit
  )
  select coalesce(
    min(starts_at) filter (where greatest(ends_at, starts_at + interval '12 hours') > now()),
    max(starts_at)
  ) from visits;
$$;

create function public.task_appointment_at(t public.tasks) returns timestamptz
language sql immutable set search_path = '' as $$
  select coalesce(t.visit_at, t.due_at);
$$;

create function public.task_appointment_on(t public.tasks) returns date
language sql immutable set search_path = '' as $$
  select case when t.visit_at is null then t.due_on end;
$$;

update public.tasks t set visit_at = v.visit_at
  from (
    select b.company_id, b.task_id, public.task_visit_start(b.company_id, b.task_id) as visit_at
    from (select distinct company_id, task_id from public.task_schedule_blocks) b
  ) v
 where t.company_id = v.company_id and t.id = v.task_id;

-- Reminders already waiting would give the due date.
select public.calendar_enqueue_reminder_replan(t.company_id, t.id, t.created_by_user_id)
  from public.tasks t
 where t.visit_at > now() and t.deleted_at is null and exists (
   select 1 from public.scheduled_messages s
    where s.company_id = t.company_id and s.task_id = t.id and s.origin = 'reminder'
      and s.status in ('pending', 'held')
 );

create function public.refresh_task_visits(p_company_id uuid, p_task_ids uuid[], p_actor_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_task record;
begin
  for v_task in
    update public.tasks t set visit_at = v.visit_at
      from (
        select changed.id, public.task_visit_start(p_company_id, changed.id) as visit_at
        from unnest(p_task_ids) as changed(id)
      ) v
     where t.company_id = p_company_id and t.id = v.id and t.visit_at is distinct from v.visit_at
    returning t.id, t.conversation_id, t.created_by_user_id
  loop
    if v_task.conversation_id is not null then
      perform public.calendar_enqueue_reminder_replan(
        p_company_id, v_task.id, coalesce(p_actor_id, v_task.created_by_user_id));
    end if;
  end loop;
end;
$$;

-- Once a visit is over, the next one booked for the same task takes its place.
create function public.api_start_next_visits() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_over record;
  v_count integer := 0;
begin
  for v_over in
    select t.company_id, t.id from public.tasks t
     where t.visit_at <= now() - interval '12 hours' and t.deleted_at is null
       and public.task_done_at(t) is null
       and exists (
         select 1 from public.task_schedule_blocks b
          where b.company_id = t.company_id and b.task_id = t.id and b.starts_at > now()
       )
       and public.task_visit_start(t.company_id, t.id) is distinct from t.visit_at
     limit 500
  loop
    perform public.refresh_task_visits(v_over.company_id, array[v_over.id], null);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- A confirmation, and a reminder already written, are for the time they name.
create function public.task_visit_moved() returns trigger
language plpgsql set search_path = '' as $$
begin
  if public.task_appointment_at(new) is distinct from public.task_appointment_at(old) then
    new.confirmed_at := null;
    new.confirmed_by := null;
    update public.scheduled_messages
       set status = 'canceled', canceled_at = now(), claimed_at = null, updated_at = now()
     where company_id = old.company_id and task_id = old.id and origin = 'reminder'
       and status in ('pending', 'held');
  end if;
  return new;
end;
$$;

create trigger tasks_visit_moved before update of visit_at on public.tasks for each row
  when (new.visit_at is distinct from old.visit_at) execute function public.task_visit_moved();

-- "Thursday, December 24 at 9:00 AM", or the day alone for work booked at any time.
create function public.appointment_words(p_at timestamptz, p_on date, p_time_zone text, p_french boolean)
returns text language sql stable set search_path = '' as $$
  select case when p_french then
      (array['dimanche','lundi','mardi','mercredi','jeudi','vendredi','samedi'])[extract(dow from d.day)::integer + 1]
      || ' ' || case when extract(day from d.day) = 1 then '1er' else to_char(d.day, 'FMDD') end || ' '
      || (array['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre',
        'décembre'])[extract(month from d.day)::integer]
      || coalesce(' à ' || to_char(d.clock, 'FMHH24') || ' h' || case when to_char(d.clock, 'MI') = '00' then ''
        else ' ' || to_char(d.clock, 'MI') end, '')
    else
      (array['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'])[extract(dow from d.day)::integer + 1]
      || ', ' || (array['January','February','March','April','May','June','July','August','September','October','November',
        'December'])[extract(month from d.day)::integer]
      || ' ' || to_char(d.day, 'FMDD') || coalesce(' at ' || to_char(d.clock, 'FMHH12:MI AM'), '')
    end
  from (select coalesce(p_on, (p_at at time zone p_time_zone)::date) as day, p_at at time zone p_time_zone as clock) d;
$$;

create or replace function public.record_reminder_booking() returns trigger
language plpgsql set search_path = '' as $$
begin
  select case when t.deleted_at is null then public.task_appointment_at(t) end,
         case when t.deleted_at is null then public.task_appointment_on(t) end
    into new.advertised_due_at, new.advertised_due_on
    from public.tasks t where t.company_id = new.company_id and t.id = new.task_id;
  return new;
end;
$$;

create or replace function public.queue_booking_correction() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_last public.scheduled_messages;
  v_pending public.scheduled_messages;
  v_at timestamptz;
  v_on date;
  v_told_at timestamptz;
  v_told_on date;
  v_french boolean;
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
  if not found then return new; end if;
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

  select coalesce(c.locale, co.locale, 'en') like 'fr%' into v_french
    from public.conversations cv join public.companies co on co.id = cv.company_id
    left join public.contacts c on c.id = cv.contact_id and c.company_id = cv.company_id
    where cv.company_id = new.company_id and cv.id = new.conversation_id
      and cv.deleted_at is null and cv.purged_at is null;
  if not found then return new; end if;
  v_new_time := public.appointment_words(v_at, v_on, v_last.clock_timezone, v_french);
  if v_new_time is null then
    v_body := case when v_french then 'Votre rendez-vous a été annulé.' else 'Your appointment was canceled.' end;
  elsif v_french then
    v_body := 'Votre rendez-vous est maintenant le ' || v_new_time || '.';
  else
    v_body := 'Your appointment is now ' || v_new_time || '.';
  end if;

  insert into public.scheduled_messages (
    company_id, conversation_id, task_id, origin, body, send_at,
    clock_timezone, clock_source, expires_at, created_by, advertised_due_at, advertised_due_on
  ) values (
    new.company_id, new.conversation_id, new.id, 'correction', v_body, now() + interval '10 minutes',
    v_last.clock_timezone, v_last.clock_source, now() + interval '1 day', v_last.created_by,
    v_told_at, v_told_on
  );
  return new;
end;
$$;

drop trigger tasks_queue_booking_correction on public.tasks;
create trigger tasks_queue_booking_correction
  after update of due_at, due_on, visit_at, deleted_at, conversation_id on public.tasks for each row
  when ((new.due_at, new.due_on, new.visit_at, new.deleted_at, new.conversation_id)
     is distinct from (old.due_at, old.due_on, old.visit_at, old.deleted_at, old.conversation_id))
  execute function public.queue_booking_correction();

create or replace function public.task_reminder_state(t public.tasks)
returns jsonb language sql stable set search_path = '' as $$
  select case
    when not exists (
      select 1 from public.conversations c
       where c.company_id = t.company_id and c.id = t.conversation_id
         and c.deleted_at is null and c.purged_at is null
    ) then jsonb_build_object('state', 'no_customer_thread')
    when t.confirmed_at is not null then jsonb_build_object('state', 'confirmed')
    when t.reminders_off then jsonb_build_object('state', 'off')
    when not exists (
      select 1 from public.appointment_reminder_rules r
       where r.company_id = t.company_id and r.enabled
    ) then jsonb_build_object('state', 'none_configured')
    when (public.task_appointment_at(t) is null and public.task_appointment_on(t) is null)
      or public.task_done_at(t) is not null then jsonb_build_object('state', 'none_queued')
    else coalesce((
      select case s.status
        when 'pending' then jsonb_build_object('state', 'queued', 'next_send_at', s.send_at)
        else jsonb_build_object('state', s.status)
      end
        from public.scheduled_messages s
       where s.company_id = t.company_id and s.task_id = t.id and s.origin = 'reminder'
         and s.status in ('pending', 'held', 'sent')
         -- A reminder that went out for an earlier time doesn't count for this one.
         and case
           when s.status = 'sent' and (s.advertised_due_at is not null or s.advertised_due_on is not null)
             then (s.advertised_due_at, s.advertised_due_on)
               is not distinct from (public.task_appointment_at(t), public.task_appointment_on(t))
           -- Quiet hours can move send_at earlier than the nominal offset.
           else s.created_at >= coalesce((
             select max(e.created_at) from public.task_events e
              where e.company_id = t.company_id and e.task_id = t.id and e.kind = 'due'
           ), '-infinity'::timestamptz)
         end
         and (s.status = 'sent' or (s.expires_at > now() and exists (
           select 1 from public.appointment_reminder_rules r
            where r.company_id = t.company_id and r.enabled
              and r.offset_minutes = s.reminder_offset_minutes
         )))
       order by case s.status when 'held' then 0 when 'pending' then 1 else 2 end, s.send_at
       limit 1
    ), jsonb_build_object('state', 'none_queued'))
  end
$$;

-- A subscribed calendar shows each day somebody is booked, for as long as they are
-- booked. A task they are on without a booking keeps its due time.
drop function public.api_calendar_feed_tasks(uuid, uuid, timestamptz);
create function public.api_calendar_feed_tasks(p_company_id uuid, p_user_id uuid, p_since timestamptz)
returns table (
  id uuid, booking_id uuid, title text, description text, due_at timestamptz, ends_at timestamptz,
  addr_street text, addr_unit text, addr_city text, addr_state text, addr_postal_code text, updated_at timestamptz
) language sql stable security definer set search_path = '' as $$
  select t.id, b.id, t.title, t.description, coalesce(b.starts_at, t.due_at), b.ends_at,
         t.addr_street, t.addr_unit, t.addr_city, t.addr_state, t.addr_postal_code, t.updated_at
    from public.task_assignees a
    join public.tasks t on t.company_id = a.company_id and t.id = a.task_id
    join public.companies c on c.id = t.company_id
    left join public.task_schedule_blocks b
      on b.company_id = t.company_id and b.task_id = t.id and b.assignee_id = a.user_id
   where a.company_id = p_company_id and a.user_id = p_user_id
     and c.deleted_at is null and t.deleted_at is null and coalesce(b.starts_at, t.due_at) >= p_since
     and public.calendar_task_access_allowed(p_user_id, p_company_id, t.conversation_id)
   order by 5, t.id
   limit 1000;
$$;
revoke execute on function public.api_calendar_feed_tasks(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.api_calendar_feed_tasks(uuid, uuid, timestamptz) to service_role;

-- One transaction for a booking, who is on the task, and whether its customer gets a
-- reminder. Gives back the news a customer is about to be sent, so it can be edited.
drop function public.api_planner_save(uuid, uuid, jsonb, jsonb);
create function public.api_planner_save(
  p_company_id uuid, p_actor_id uuid, p_blocks jsonb, p_crews jsonb, p_reminders jsonb default '[]'
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_result text;
  v_crew record;
  v_reminder record;
begin
  v_result := public.api_dispatch_publish(p_company_id, p_actor_id, null, p_blocks, '[]');
  if v_result <> 'ok' then return jsonb_build_object('outcome', v_result); end if;
  for v_crew in select c.task_id, c.assignee_ids from jsonb_to_recordset(p_crews) c(task_id uuid, assignee_ids uuid[])
    where c.task_id in (select b.task_id from jsonb_to_recordset(p_blocks) b(task_id uuid))
  loop
    perform public.set_task_assignees(p_company_id, v_crew.task_id, v_crew.assignee_ids, p_actor_id);
  end loop;
  for v_reminder in select r.task_id, r."on" from jsonb_to_recordset(p_reminders) r(task_id uuid, "on" boolean)
    join public.tasks t on t.company_id = p_company_id and t.id = r.task_id and t.reminders_off = r."on"
    where r.task_id in (select b.task_id from jsonb_to_recordset(p_blocks) b(task_id uuid))
  loop
    perform public.set_task_reminders_off(p_company_id, v_reminder.task_id, not v_reminder."on", p_actor_id);
    perform public.calendar_enqueue_reminder_replan(p_company_id, v_reminder.task_id, p_actor_id);
  end loop;
  return jsonb_build_object('outcome', 'ok', 'correction', (
    select notice from jsonb_to_recordset(p_blocks) b(task_id uuid)
      cross join public.booking_correction_notice(p_company_id, b.task_id, p_actor_id) notice
    where notice is not null limit 1
  ));
end;
$$;

revoke execute on function
  public.task_visit_start(uuid, uuid), public.refresh_task_visits(uuid, uuid[], uuid),
  public.api_start_next_visits(), public.task_visit_moved(),
  public.appointment_words(timestamptz, date, text, boolean),
  public.task_appointment_at(public.tasks), public.task_appointment_on(public.tasks),
  public.api_planner_save(uuid, uuid, jsonb, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function
  public.api_start_next_visits(), public.api_planner_save(uuid, uuid, jsonb, jsonb, jsonb),
  public.task_appointment_at(public.tasks), public.task_appointment_on(public.tasks)
  to service_role;

-- The rest keep their bodies and only read the appointment where they read the due date.
do $migration$
declare
  v_edit record;
  v_body text;
begin
  for v_edit in select * from (values
    ('public.api_dispatch_publish(uuid,uuid,integer,jsonb,jsonb)',
      'update public.companies set dispatch_revision = dispatch_revision + 1 where id = p_company_id;',
      $new$perform public.refresh_task_visits(p_company_id,
    array(select distinct b.task_id from jsonb_to_recordset(p_blocks) b(task_id uuid)), p_actor_id);
  update public.companies set dispatch_revision = dispatch_revision + 1 where id = p_company_id;$new$),
    -- What the booking form needs to offer the customer a reminder.
    ('public.api_dispatch_read(uuid,uuid,date,integer,uuid)',
      'public.task_done_at(t) is not null as done,',
      $new$public.task_done_at(t) is not null as done,
      (select jsonb_build_object('on', not t.reminders_off, 'minutes', min(r.offset_minutes), 'customer', (
          select k.name from public.contacts k where k.company_id = w.id and k.id = c.contact_id))
        from public.appointment_reminder_rules r
        where r.company_id = w.id and r.enabled and c.deleted_at is null and c.purged_at is null
        having c.id is not null and count(*) > 0) as reminder,$new$),
    ('public.erase_task_dispatch()', E'new.dispatch_estimate := null;\n',
      E'new.dispatch_estimate := null;\n  new.visit_at := null;\n'),
    ('public.api_sync_task_reminders(uuid,uuid,uuid,jsonb,text,text,timestamptz)',
      'if v_task.due_on is not null then', 'if public.task_appointment_on(v_task) is not null then'),
    ('public.api_sync_task_reminders(uuid,uuid,uuid,jsonb,text,text,timestamptz)',
      '(v_task.due_at is null and v_task.due_on is null)',
      '(public.task_appointment_at(v_task) is null and public.task_appointment_on(v_task) is null)'),
    ('public.api_set_task_confirmation(uuid,uuid,uuid,boolean)',
      '(v_task.due_at is null and v_task.due_on is null)',
      '(public.task_appointment_at(v_task) is null and public.task_appointment_on(v_task) is null)'),
    ('public.api_fire_scheduled_message(uuid,integer,timestamptz)',
      '(v_task.due_at is null and (v_task.due_on is null or v_scheduled.reminder_offset_minutes < 1440))',
      '(public.task_appointment_at(v_task) is null
         and (public.task_appointment_on(v_task) is null or v_scheduled.reminder_offset_minutes < 1440))'),
    ('public.api_fire_scheduled_message(uuid,integer,timestamptz)',
      E'if not exists (\n      select 1 from public.appointment_reminder_rules r',
      E'if v_scheduled.origin = ''reminder'' and not exists (\n      select 1 from public.appointment_reminder_rules r'),
    ('public.api_replace_reminder_rules(uuid,uuid,jsonb)',
      't.due_at > now()', 'public.task_appointment_at(t) > now()'),
    ('public.api_replace_reminder_rules(uuid,uuid,jsonb)',
      'order by t.due_at, t.id', 'order by public.task_appointment_at(t), t.id'),
    ('public.api_restore_trash(uuid,uuid,text,uuid,uuid[])',
      't.due_at > now()', 'public.task_appointment_at(t) > now()'),
    ('public.api_bulk_tasks(uuid,uuid,text,uuid[],uuid,uuid[],text,uuid,uuid[])',
      't.due_at > v_now', 'public.task_appointment_at(t) > v_now')
  ) as edits(name, old_text, new_text)
  loop
    v_body := pg_get_functiondef(v_edit.name::regprocedure);
    if strpos(v_body, v_edit.old_text) = 0 then
      raise exception '% no longer has the text this changes', v_edit.name;
    end if;
    execute replace(v_body, v_edit.old_text, v_edit.new_text);
  end loop;
end $migration$;
