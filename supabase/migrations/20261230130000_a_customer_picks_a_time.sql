-- D277: a customer is texted two or three times for a visit, and answers with
-- the number of one.
create table public.visit_offers (
  id uuid primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  -- The text with the times. Null until it is written, and nobody can answer it before that.
  message_id uuid references public.messages(id) on delete cascade,
  -- In the order they were numbered: [{"starts_at", "ends_at", "booked_text"}].
  -- "booked_text" is what the customer hears once they pick it, in the same words they chose from.
  times jsonb not null check (jsonb_typeof(times) = 'array' and jsonb_array_length(times) between 2 and 3),
  -- Who goes. Empty is nobody yet.
  assignee_ids uuid[] not null default '{}',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  -- Which one they picked, counted from 1, and the text that said so.
  picked smallint check (picked between 1 and 3),
  picked_message_id uuid references public.messages(id) on delete set null,
  booked_at timestamptz,
  -- When the crew was alerted about the time in "picked".
  told_at timestamptz,
  -- Answers the crew was alerted about right away. After a few, more of them are ordinary texts.
  alerts smallint not null default 0,
  closed_at timestamptz,
  check (picked is null or closed_at is not null),
  check (booked_at is null or picked is not null)
);

-- One at a time for each, so a number never has two meanings.
create unique index visit_offers_open_conversation_idx on public.visit_offers (conversation_id)
  where closed_at is null and message_id is not null;
create unique index visit_offers_open_task_idx on public.visit_offers (task_id)
  where closed_at is null and message_id is not null;
create index visit_offers_company_idx on public.visit_offers (company_id, created_at desc);
create index visit_offers_conversation_idx on public.visit_offers (conversation_id, created_at desc);
create index visit_offers_task_idx on public.visit_offers (task_id);
create index visit_offers_message_idx on public.visit_offers (message_id);
create index visit_offers_picked_message_idx on public.visit_offers (picked_message_id);

alter table public.visit_offers enable row level security;
revoke all on public.visit_offers from public, anon, authenticated;
grant select, insert, update, delete on public.visit_offers to service_role;

-- What was over when a customer picked a time is an earlier appointment, however
-- recent. Without that, "come back tomorrow" would count as more of today's visit.
create or replace function public.task_visit_start(p_company_id uuid, p_task_id uuid) returns timestamptz
language sql stable set search_path = '' as $$
  with picked as (
    select max(o.booked_at) as at from public.visit_offers o where o.company_id = p_company_id and o.task_id = p_task_id
  ), booked as (
    select b.starts_at, b.ends_at, coalesce(b.ends_at <= picked.at, false) as is_earlier
    from public.task_schedule_blocks b cross join picked
    where b.company_id = p_company_id and b.task_id = p_task_id
  ), spaced as (
    select *, starts_at >= lag(starts_at) over (partition by is_earlier order by starts_at) + interval '4 days' as after_gap from booked
  ), numbered as (
    select *, count(*) filter (where after_gap) over (partition by is_earlier order by starts_at) as visit from spaced
  ), visits as (
    select is_earlier, min(starts_at) as starts_at, max(ends_at) as ends_at from numbered group by is_earlier, visit
  )
  select coalesce(
    min(starts_at) filter (where not is_earlier and greatest(ends_at, starts_at + interval '12 hours') > now()),
    max(starts_at)
  ) from visits;
$$;

-- Whether a task can still be given a time by its customer.
create function public.task_waits_for_a_time(t public.tasks) returns boolean
language sql stable set search_path = '' as $$
  select t.deleted_at is null and public.task_done_at(t) is null
    and not exists (select 1 from public.task_schedule_blocks b
      where b.company_id = t.company_id and b.task_id = t.id and b.ends_at > now());
$$;
revoke execute on function public.task_waits_for_a_time(public.tasks) from public, anon, authenticated;
grant execute on function public.task_waits_for_a_time(public.tasks) to service_role;

-- When people can't come: visits, days off, and times offered to other customers.
-- It says nothing about what for, so it can count work on lines the reader can't open.
create function public.api_busy_times(p_company_id uuid, p_from timestamptz, p_to timestamptz, p_task_id uuid)
returns table (assignee_id uuid, starts_at timestamptz, ends_at timestamptz)
language sql stable set search_path = '' as $$
  select b.assignee_id, b.starts_at, b.ends_at
    from public.task_schedule_blocks b join public.tasks t on t.id = b.task_id and t.company_id = b.company_id
   where b.company_id = p_company_id and b.assignee_id is not null and b.task_id <> p_task_id
     and b.starts_at < p_to and b.ends_at > p_from
     and t.deleted_at is null and public.task_done_at(t) is null
  union all
  select off.user_id, days.starts_at, days.ends_at
    from public.member_time_off off join public.companies co on co.id = off.company_id
    cross join lateral (select off.starts_on::timestamp at time zone co.timezone as starts_at,
      (off.ends_on + 1)::timestamp at time zone co.timezone as ends_at) days
   where off.company_id = p_company_id and days.starts_at < p_to and days.ends_at > p_from
  union all
  select going.id, offered.starts_at, offered.ends_at
    from public.visit_offers o join public.tasks t on t.id = o.task_id and t.company_id = o.company_id
    cross join lateral unnest(o.assignee_ids) going(id)
    cross join lateral jsonb_to_recordset(o.times) offered(starts_at timestamptz, ends_at timestamptz)
   where o.company_id = p_company_id and o.task_id <> p_task_id and o.closed_at is null and o.expires_at > now()
     -- One whose text was never written holds nothing for long.
     and (o.message_id is not null or o.created_at > now() - interval '5 minutes')
     and offered.starts_at < p_to and offered.ends_at > p_from and public.task_waits_for_a_time(t);
$$;
revoke execute on function public.api_busy_times(uuid, timestamptz, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.api_busy_times(uuid, timestamptz, timestamptz, uuid) to service_role;

-- Holds the times before the text is written. p_known are the ones somebody
-- chose although they saw them taken; any other that is taken stops it here.
create function public.api_open_visit_offer(
  p_id uuid, p_company_id uuid, p_actor_id uuid, p_task_id uuid, p_times jsonb, p_assignee_ids uuid[],
  p_known integer[], p_expires_at timestamptz
) returns text language plpgsql set search_path = '' as $$
declare
  v_task public.tasks;
  v_line uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_company_id::text, 876));
  if exists (select 1 from public.visit_offers o where o.id = p_id) then
    return case when exists (select 1 from public.visit_offers o where o.id = p_id and o.company_id = p_company_id
      and o.task_id = p_task_id and o.closed_at is null and o.times = p_times) then 'ok' else 'not_found' end;
  end if;
  select * into v_task from public.tasks t
   where t.company_id = p_company_id and t.id = p_task_id for update;
  if v_task.id is null or v_task.conversation_id is null then return 'not_found'; end if;
  if not public.task_waits_for_a_time(v_task) then return 'booked'; end if;
  select c.phone_number_id into v_line from public.conversations c
   where c.company_id = p_company_id and c.id = v_task.conversation_id and c.deleted_at is null and c.purged_at is null;
  if not found then return 'not_found'; end if;
  if exists (select 1 from unnest(p_assignee_ids) going(id) where not exists (
      select 1 from public.company_members cm where cm.company_id = p_company_id and cm.user_id = going.id
        and cm.deactivated_at is null and (v_line is null or public.member_number_level(cm.user_id, v_line) <> 'none')))
  then return 'assignee'; end if;
  if exists (select 1 from rows from (jsonb_to_recordset(p_times) as (starts_at timestamptz, ends_at timestamptz))
        with ordinality x(starts_at, ends_at, number)
      cross join lateral public.api_busy_times(p_company_id, x.starts_at, x.ends_at, p_task_id) busy
      where busy.assignee_id = any(p_assignee_ids) and x.number <> all(p_known))
  then return 'taken'; end if;

  insert into public.visit_offers (id, company_id, conversation_id, task_id, times, assignee_ids, created_by, expires_at)
  values (p_id, p_company_id, v_task.conversation_id, p_task_id, p_times, p_assignee_ids, p_actor_id, p_expires_at);
  return 'ok';
end;
$$;
revoke execute on function public.api_open_visit_offer(uuid, uuid, uuid, uuid, jsonb, uuid[], integer[], timestamptz)
  from public, anon, authenticated;
grant execute on function public.api_open_visit_offer(uuid, uuid, uuid, uuid, jsonb, uuid[], integer[], timestamptz) to service_role;

-- Tells every open app that what a task or a conversation says about its offer changed.
create function public.visit_offer_changed(o public.visit_offers) returns void
language sql set search_path = '' as $$
  select public.broadcast_number_scoped(jsonb_build_object('conversation_id', o.conversation_id), 'task.changed', o.company_id,
    (select c.phone_number_id from public.conversations c where c.id = o.conversation_id));
$$;
revoke execute on function public.visit_offer_changed(public.visit_offers) from public, anon, authenticated;
grant execute on function public.visit_offer_changed(public.visit_offers) to service_role;

-- The text is written, so from here a number answers it. It takes the place of
-- any other offer to the same customer or for the same task.
create function public.api_send_visit_offer(p_company_id uuid, p_id uuid, p_message_id uuid)
returns boolean language plpgsql set search_path = '' as $$
declare
  v_offer public.visit_offers;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_company_id::text, 876));
  select * into v_offer from public.visit_offers o where o.company_id = p_company_id and o.id = p_id for update;
  if v_offer.message_id = p_message_id then return true; end if;
  if v_offer.id is null or v_offer.message_id is not null or v_offer.closed_at is not null
    or not exists (select 1 from public.messages m where m.id = p_message_id and m.company_id = p_company_id
      and m.conversation_id = v_offer.conversation_id and m.direction = 'outbound')
  then
    -- A text whose answer wouldn't count must not go out by itself later.
    update public.messages m set status = 'failed', error_code = 'send_interrupted', error_reason = null
     where m.company_id = p_company_id and m.id = p_message_id and m.status = 'queued' and m.telnyx_message_id is null
       and m.idempotency_key = 'visit-offer:' || p_id;
    return false;
  end if;
  update public.visit_offers o set closed_at = coalesce(o.closed_at, now()), picked = null
   where o.company_id = p_company_id and o.id <> p_id and o.booked_at is null and o.message_id is not null
     and (o.closed_at is null or o.picked is not null)
     and (o.task_id = v_offer.task_id or o.conversation_id = v_offer.conversation_id);
  update public.visit_offers o set message_id = p_message_id where o.id = p_id;
  perform public.visit_offer_changed(v_offer);
  return true;
end;
$$;
revoke execute on function public.api_send_visit_offer(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.api_send_visit_offer(uuid, uuid, uuid) to service_role;

-- A text that answers what the customer just wrote. It goes at any hour, and
-- isn't held for something else they wrote after it.
alter table public.scheduled_messages add column is_answer boolean not null default false;

-- What happened to an answer, in what the crew has to hear about it.
create function public.visit_answer(p_id uuid, p_outcome text, p_number integer) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('outcome', p_outcome, 'offer_id', o.id, 'task_id', o.task_id, 'title', t.title,
      'conversation_id', o.conversation_id, 'starts_at', picked.starts_at, 'offered_by', o.created_by, 'told', o.told_at is not null,
      'nobody', p_outcome = 'booked' and not exists (select 1 from public.task_schedule_blocks b
        where b.company_id = o.company_id and b.task_id = o.task_id and b.assignee_id is not null and b.ends_at > now()),
      'clash', p_outcome = 'booked' and exists (select 1 from public.api_busy_times(o.company_id, picked.starts_at, picked.ends_at, o.task_id) busy
        join public.task_schedule_blocks b on b.company_id = o.company_id and b.task_id = o.task_id
          and b.assignee_id = busy.assignee_id and b.starts_at = picked.starts_at))
    from public.visit_offers o join public.tasks t on t.id = o.task_id and t.company_id = o.company_id
    cross join lateral (select (o.times -> (p_number - 1) ->> 'starts_at')::timestamptz as starts_at,
      (o.times -> (p_number - 1) ->> 'ends_at')::timestamptz as ends_at) picked
   where o.id = p_id;
$$;
revoke execute on function public.visit_answer(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.visit_answer(uuid, text, integer) to service_role;

-- Books an offered time: the visit, the people, and the text saying so, all or nothing.
-- Null when the task or the customer can't have it any more.
create function public.book_offered_time(
  p_offer public.visit_offers, p_number integer, p_actor_id uuid,
  p_send_at timestamptz, p_clock_timezone text, p_clock_source text
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_task public.tasks;
  v_line uuid;
  v_time jsonb := p_offer.times -> (p_number - 1);
  v_starts timestamptz := (v_time ->> 'starts_at')::timestamptz;
  v_ends timestamptz := (v_time ->> 'ends_at')::timestamptz;
  v_going uuid[];
  v_blocks jsonb;
  v_text public.scheduled_messages;
begin
  select * into v_task from public.tasks t
   where t.company_id = p_offer.company_id and t.id = p_offer.task_id for update;
  if v_task.id is null or v_task.conversation_id is distinct from p_offer.conversation_id
    or not public.task_waits_for_a_time(v_task) then return null; end if;
  select c.phone_number_id into v_line from public.conversations c
   where c.company_id = p_offer.company_id and c.id = p_offer.conversation_id
     and c.deleted_at is null and c.purged_at is null and not c.is_spam;
  if not found then return null; end if;

  -- Whoever left since, or can't open this line any more, isn't sent there.
  v_going := array(select cm.user_id from public.company_members cm
    where cm.company_id = p_offer.company_id and cm.user_id = any(p_offer.assignee_ids) and cm.deactivated_at is null
      and (v_line is null or public.member_number_level(cm.user_id, v_line) <> 'none')
    order by array_position(p_offer.assignee_ids, cm.user_id));
  v_blocks := (select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'task_id', v_task.id, 'remove', false,
      'assignee_id', going.id, 'starts_at', v_starts, 'ends_at', v_ends))
    from unnest(case when cardinality(v_going) = 0 then array[null::uuid] else v_going end) going(id));

  if not public.dispatch_assign_booked(p_offer.company_id, p_actor_id, v_blocks) then return null; end if;
  -- First, because it is what makes this an appointment of its own.
  update public.visit_offers o set picked = p_number, booked_at = now(), closed_at = coalesce(o.closed_at, now())
   where o.id = p_offer.id;
  insert into public.task_schedule_blocks (id, company_id, task_id, assignee_id, starts_at, ends_at, locked, address_key)
  select b.id, p_offer.company_id, v_task.id, b.assignee_id, v_starts, v_ends, false, md5(public.dispatch_address(v_task))
    from jsonb_to_recordset(v_blocks) b(id uuid, assignee_id uuid);
  update public.companies set dispatch_revision = dispatch_revision + 1 where id = p_offer.company_id;
  perform public.refresh_task_visits(p_offer.company_id, array[v_task.id], p_actor_id);
  perform public.api_confirm_task(p_offer.company_id, v_task.id, 'customer');

  -- They hear about this visit once, in the words they chose from.
  update public.scheduled_messages s set status = 'canceled', canceled_at = now(), claimed_at = null, updated_at = now()
   where s.company_id = p_offer.company_id and s.task_id = v_task.id and s.origin = 'correction' and s.status in ('pending', 'held');
  select * into v_task from public.tasks t where t.id = v_task.id;
  perform public.queue_visit_text(v_task,
    coalesce(p_actor_id, p_offer.created_by, (select co.owner_user_id from public.companies co where co.id = p_offer.company_id)),
    p_send_at, p_clock_timezone, p_clock_source);
  update public.scheduled_messages s set body = v_time ->> 'booked_text', is_answer = p_actor_id is null
   where s.company_id = p_offer.company_id and s.task_id = v_task.id and s.origin = 'correction' and s.status = 'pending'
     and v_task.visit_at = v_starts
  returning * into v_text;
  -- Nobody is there to tell the customer another way, so without the text it isn't booked.
  if v_text.id is null and p_actor_id is null then
    raise exception 'the customer would not hear that it is booked' using errcode = 'VO001';
  end if;

  perform public.visit_offer_changed(p_offer);
  return public.visit_answer(p_offer.id, 'booked', p_number) || jsonb_build_object('text', case when v_text.id is not null then
    (select jsonb_build_object('recipient', c.name, 'send_at', v_text.send_at) from public.conversations cv
      left join public.contacts c on c.id = cv.contact_id and c.company_id = cv.company_id
     where cv.company_id = p_offer.company_id and cv.id = p_offer.conversation_id) end);
end;
$$;
revoke execute on function public.book_offered_time(public.visit_offers, integer, uuid, timestamptz, text, text)
  from public, anon, authenticated;
grant execute on function public.book_offered_time(public.visit_offers, integer, uuid, timestamptz, text, text) to service_role;

-- A customer's text was nothing but a number. It can only ever choose between
-- times the crew offered this customer, for the one task they were offered for.
-- What can't be booked by itself is kept for the crew to look at.
create function public.api_pick_visit_time(
  p_company_id uuid, p_conversation_id uuid, p_message_id uuid, p_number integer, p_said_at timestamptz, p_book boolean,
  p_send_at timestamptz, p_clock_timezone text, p_clock_source text
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_offer public.visit_offers;
  v_asked public.messages;
  v_answer public.messages;
  v_task public.tasks;
  v_starts timestamptz;
  v_result jsonb;
  v_booked boolean;
  v_is_news boolean;
begin
  if not exists (select 1 from public.visit_offers o where o.company_id = p_company_id and o.conversation_id = p_conversation_id)
  then return jsonb_build_object('outcome', 'not_asked'); end if;
  perform pg_advisory_xact_lock(hashtextextended(p_company_id::text, 876));
  select * into v_answer from public.messages m where m.id = p_message_id and m.company_id = p_company_id
    and m.conversation_id = p_conversation_id and m.direction = 'inbound' and m.source = 'carrier';
  if v_answer.id is null then return jsonb_build_object('outcome', 'not_asked'); end if;

  -- The same text, read again.
  select * into v_offer from public.visit_offers o
   where o.company_id = p_company_id and o.conversation_id = p_conversation_id and o.picked_message_id = p_message_id for update;
  if v_offer.id is not null then
    return public.visit_answer(v_offer.id, case when v_offer.booked_at is null then 'look' else 'booked' end, coalesce(v_offer.picked, p_number))
      || jsonb_build_object('again', true);
  end if;

  -- The newest times they can have read when they wrote it.
  select o.* into v_offer from public.visit_offers o join public.messages m on m.id = o.message_id
   where o.company_id = p_company_id and o.conversation_id = p_conversation_id
     and m.created_at > now() - interval '14 days' and m.created_at <= p_said_at and m.status is distinct from 'failed'
   order by m.created_at desc limit 1 for update of o;
  if v_offer.id is null then return jsonb_build_object('outcome', 'not_asked'); end if;
  select * into v_asked from public.messages m where m.id = v_offer.message_id;
  if exists (select 1 from public.conversations c where c.id = p_conversation_id and (c.is_spam
      or exists (select 1 from public.blocked_senders s where s.company_id = p_company_id and s.phone_e164 = c.contact_phone_e164)
      -- Opting in again later doesn't bring an offer back.
      or exists (select 1 from public.opt_outs x where x.company_id = p_company_id and x.phone_e164 = c.contact_phone_e164
        and (x.revoked_at is null or x.revoked_at >= v_offer.created_at))))
    -- "How did it go?" was asked after it, and that takes a number too.
    or exists (select 1 from public.messages m where m.conversation_id = p_conversation_id and m.direction = 'outbound'
      and m.automation = 'job_rating' and m.created_at > v_asked.created_at)
  then return jsonb_build_object('outcome', 'not_asked'); end if;

  v_starts := (v_offer.times -> (p_number - 1) ->> 'starts_at')::timestamptz;
  if p_number < 1 or v_starts is null then return jsonb_build_object('outcome', 'not_offered'); end if;
  select * into v_task from public.tasks t where t.company_id = p_company_id and t.id = v_offer.task_id;
  if v_offer.booked_at is not null or not public.task_waits_for_a_time(v_task) then
    -- Once we have texted about something else, a number is about that.
    if exists (select 1 from public.messages m where m.conversation_id = p_conversation_id and m.direction = 'outbound'
      and m.id <> v_asked.id and m.created_at >= v_asked.created_at and m.status is distinct from 'failed'
      and coalesce(m.automation, '') not in ('away_reply', 'help_reply', 'reminder'))
    then return jsonb_build_object('outcome', 'not_offered'); end if;
    v_booked := v_task.deleted_at is null and public.task_done_at(v_task) is null and exists (select 1 from public.task_schedule_blocks b
      where b.company_id = p_company_id and b.task_id = v_task.id and b.ends_at > now());
    -- The number they picked, once more.
    if v_booked and v_offer.booked_at is not null and v_offer.picked = p_number and v_task.visit_at = v_starts
    then return public.visit_answer(v_offer.id, 'booked', p_number) || jsonb_build_object('again', true); end if;
    update public.visit_offers o set alerts = o.alerts + 1 where o.id = v_offer.id and o.alerts < 3;
    v_is_news := found;
    return public.visit_answer(v_offer.id, case when v_booked then 'already' else 'nothing' end, p_number)
      || jsonb_build_object('told', not v_is_news);
  end if;

  update public.visit_offers o set picked = p_number, picked_message_id = p_message_id, closed_at = coalesce(o.closed_at, now()),
      told_at = case when o.picked = p_number then o.told_at when o.alerts >= 3 then now() end,
      alerts = case when o.picked is distinct from p_number then least(o.alerts + 1, 3) else o.alerts end
   where o.id = v_offer.id;
  if p_book and v_offer.closed_at is null and v_offer.expires_at > now() and v_starts > now() + interval '2 hours'
    -- Anything we said since may have asked for a number of its own. An away reply never does.
    and not exists (select 1 from public.messages m where m.conversation_id = p_conversation_id and m.direction = 'outbound'
      and m.id <> v_asked.id and m.created_at >= v_asked.created_at and m.status is distinct from 'failed'
      and coalesce(m.automation, '') not in ('away_reply', 'help_reply'))
    -- Whatever they wrote after the number may take it back.
    and not exists (select 1 from public.messages m where m.conversation_id = p_conversation_id and m.direction = 'inbound'
      and m.id <> p_message_id and m.reaction_to_message_id is null and m.created_at > least(p_said_at, v_answer.created_at))
  then
    begin
      v_result := public.book_offered_time(v_offer, p_number, null, p_send_at, p_clock_timezone, p_clock_source);
    exception when sqlstate 'VO001' then v_result := null;
    end;
    if v_result is not null then return v_result; end if;
  end if;
  perform public.visit_offer_changed(v_offer);
  return public.visit_answer(v_offer.id, 'look', p_number);
end;
$$;
revoke execute on function public.api_pick_visit_time(uuid, uuid, uuid, integer, timestamptz, boolean, timestamptz, text, text)
  from public, anon, authenticated;
grant execute on function public.api_pick_visit_time(uuid, uuid, uuid, integer, timestamptz, boolean, timestamptz, text, text) to service_role;

-- Somebody on the crew books what the customer answered.
create function public.api_book_picked_time(
  p_company_id uuid, p_actor_id uuid, p_id uuid, p_send_at timestamptz, p_clock_timezone text, p_clock_source text
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_offer public.visit_offers;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_company_id::text, 876));
  select * into v_offer from public.visit_offers o where o.company_id = p_company_id and o.id = p_id for update;
  if v_offer.id is null or v_offer.picked is null or v_offer.booked_at is not null
    or (v_offer.times -> (v_offer.picked - 1) ->> 'starts_at')::timestamptz <= now()
  then return jsonb_build_object('outcome', 'over'); end if;
  return coalesce(public.book_offered_time(v_offer, v_offer.picked, p_actor_id, p_send_at, p_clock_timezone, p_clock_source),
    jsonb_build_object('outcome', 'over'));
end;
$$;
revoke execute on function public.api_book_picked_time(uuid, uuid, uuid, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.api_book_picked_time(uuid, uuid, uuid, timestamptz, text, text) to service_role;

-- The offer is over. The customer isn't told, and a number they text after this waits for the crew.
-- False when the customer was faster and it is booked.
create function public.api_end_visit_offer(p_company_id uuid, p_id uuid) returns boolean
language plpgsql set search_path = '' as $$
declare
  v_offer public.visit_offers;
begin
  update public.visit_offers o set closed_at = coalesce(o.closed_at, now()), picked = null
   where o.company_id = p_company_id and o.id = p_id and o.booked_at is null
  returning * into v_offer;
  if v_offer.id is not null then perform public.visit_offer_changed(v_offer); end if;
  return not exists (select 1 from public.visit_offers o where o.company_id = p_company_id and o.id = p_id and o.booked_at is not null);
end;
$$;
revoke execute on function public.api_end_visit_offer(uuid, uuid) from public, anon, authenticated;
grant execute on function public.api_end_visit_offer(uuid, uuid) to service_role;

-- What is still going on: a customer with times to pick from, or an answer nobody has acted on.
create function public.api_visit_offers(p_company_id uuid, p_task_id uuid default null, p_conversation_id uuid default null)
returns table (id uuid, task_id uuid, conversation_id uuid, times jsonb, assignee_ids uuid[], expires_at timestamptz,
  picked smallint, clash boolean, customer text, title text)
language sql stable set search_path = '' as $$
  select o.id, o.task_id, o.conversation_id,
      (select jsonb_agg(x - 'booked_text' order by n) from jsonb_array_elements(o.times) with ordinality e(x, n)),
      o.assignee_ids, o.expires_at, o.picked,
      -- Whoever would go has something else then.
      o.picked is not null and exists (select 1
        from public.api_busy_times(p_company_id, (o.times -> (o.picked - 1) ->> 'starts_at')::timestamptz,
          (o.times -> (o.picked - 1) ->> 'ends_at')::timestamptz, o.task_id) busy
       where busy.assignee_id = any(o.assignee_ids)),
      c.name, t.title
    from public.visit_offers o join public.tasks t on t.id = o.task_id and t.company_id = o.company_id
    join public.messages m on m.id = o.message_id
    join public.conversations cv on cv.id = o.conversation_id and cv.deleted_at is null
    left join public.contacts c on c.id = cv.contact_id and c.company_id = cv.company_id
   where o.company_id = p_company_id and (p_task_id is null or o.task_id = p_task_id)
     and (p_conversation_id is null or o.conversation_id = p_conversation_id)
     and o.booked_at is null and t.conversation_id = o.conversation_id and public.task_waits_for_a_time(t)
     and case when o.picked is null then o.closed_at is null and o.expires_at > now() and m.status is distinct from 'failed'
       else (o.times -> (o.picked - 1) ->> 'starts_at')::timestamptz > now() end
   -- An answer comes before newer times that are still out.
   order by o.picked is null, o.created_at desc limit 200;
$$;
revoke execute on function public.api_visit_offers(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.api_visit_offers(uuid, uuid, uuid) to service_role;

-- A number is only a rating once the question has gone out.
CREATE OR REPLACE FUNCTION public.api_record_job_rating(p_company_id uuid, p_conversation_id uuid, p_score smallint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_row public.job_ratings;
begin
  if p_score is null or p_score < 1 or p_score > 5 then
    return jsonb_build_object('outcome', 'out_of_range');
  end if;

  select * into v_row
    from public.job_ratings
   where company_id = p_company_id
     and conversation_id = p_conversation_id
     and answered_at is null
     and exists (select 1 from public.scheduled_messages s
       where s.company_id = p_company_id and s.task_id = job_ratings.task_id
         and s.origin = 'rating' and s.status = 'sent')
   order by asked_at desc
   limit 1
   for update;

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
end $function$;

-- An answer doesn't wait for a calendar to agree: the time was chosen a moment ago.
CREATE OR REPLACE FUNCTION public.api_fire_scheduled_message(p_id uuid, p_segments_estimate integer, p_claimed_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_company         public.companies%rowtype;
  v_reason          text;
  v_hint_at         timestamptz;
  v_probe           public.scheduled_messages%rowtype;
  v_scheduled       public.scheduled_messages%rowtype;
  v_message         public.messages%rowtype;
  v_task            public.tasks%rowtype;
  v_source_done_at  timestamptz;
  v_calendar_backed boolean := false;
  v_calendar_safe   boolean := true;
  v_now             timestamptz := now();
  v_hold_unverified boolean := true;
  -- #722: whether the hold below enters the state, read before the update.
  v_entered         boolean;
begin
  -- Identity probe only.  The authoritative row is locked after the calendar
  -- serialization rows so provider apply keeps connection->link->outbox->send
  -- ordering and cannot deadlock this transaction.
  select * into v_probe
    from public.scheduled_messages s
   where s.id = p_id and s.status in ('pending', 'held');
  if not found then
    return jsonb_build_object('outcome', 'gone');
  end if;

  select * into v_company
    from public.companies co
   where co.id = v_probe.company_id
     and co.deleted_at is null
   for update;
  if not found then
    return jsonb_build_object('outcome', 'gone');
  end if;

  if v_probe.origin in ('reminder', 'correction') and v_probe.task_id is not null then
    -- Include the assigned member's connection even before its first link,
    -- plus every connection named by a mapping or live outbox intent.
    perform 1
      from public.calendar_connections c
     where c.company_id = v_probe.company_id
       and (
         c.user_id in (
           select a.user_id from public.task_assignees a
            where a.task_id = v_probe.task_id and a.company_id = v_probe.company_id
         )
         or exists (
           select 1 from public.task_calendar_links l
            where l.company_id = v_probe.company_id
              and l.task_id = v_probe.task_id
              and l.connection_id = c.id
              and l.link_state <> 'unlinked'
         )
         or exists (
           select 1 from public.calendar_outbox o
            where o.company_id = v_probe.company_id
              and o.task_id = v_probe.task_id
              and o.connection_id = c.id
              and o.state in ('queued', 'leased')
         )
       )
     order by c.id
     for update;
    perform 1
      from public.task_calendar_links l
     where l.company_id = v_probe.company_id
       and l.task_id = v_probe.task_id
       and l.link_state <> 'unlinked'
     order by l.id
     for update;
    select * into v_task
      from public.tasks t
     where t.id = v_probe.task_id and t.company_id = v_probe.company_id
     for update;
    if found then
      select m.done_at into v_source_done_at
        from public.messages m
       where m.id = v_task.message_id and m.company_id = v_probe.company_id
       for update;
    end if;
    perform 1
      from public.calendar_outbox o
     where o.company_id = v_probe.company_id
       and o.task_id = v_probe.task_id
       and o.state in ('queued', 'leased')
     order by o.id
     for update;
  end if;

  select * into v_scheduled
    from public.scheduled_messages s
   where s.id = p_id
     and s.status in ('pending', 'held')
     and (p_claimed_at is null or (s.claimed_at = p_claimed_at and s.send_at <= v_now))
   for update;
  if not found then
    return jsonb_build_object('outcome', 'gone');
  end if;

  if v_scheduled.origin in ('reminder', 'correction') and v_scheduled.task_id is not null then
    if v_scheduled.origin = 'reminder' and (v_task.id is null
       or v_task.deleted_at is not null
       or v_task.reminders_off
       or (public.task_appointment_at(v_task) is null
         and (public.task_appointment_on(v_task) is null or v_scheduled.reminder_offset_minutes < 1440))
       or public.task_done_at(v_task) is not null) then
      update public.scheduled_messages s
         set status = 'failed',
             held_reason = 'The job is no longer scheduled.',
             held_reason_key = 'job_no_longer_scheduled',
             claimed_at = null,
             updated_at = v_now
       where s.id = p_id
      returning * into v_scheduled;
      return jsonb_build_object(
        'outcome', 'failed',
        'reason_key', 'job_no_longer_scheduled',
        'scheduled_message', to_jsonb(v_scheduled)
      );
    end if;


    if v_scheduled.origin = 'reminder' and not exists (
      select 1 from public.appointment_reminder_rules r
       where r.company_id = v_scheduled.company_id and r.enabled
         and r.offset_minutes = v_scheduled.reminder_offset_minutes
    ) then
      update public.scheduled_messages s
         set status = 'canceled', canceled_at = v_now, claimed_at = null, updated_at = v_now
       where s.id = p_id;
      return jsonb_build_object('outcome', 'gone');
    end if;

    select co.hold_reminders_unverified_calendar into v_hold_unverified
      from public.companies co
     where co.id = v_scheduled.company_id;
    v_hold_unverified := coalesce(v_hold_unverified, true);

    v_calendar_backed := exists (
      select 1 from public.calendar_outbox o
       where o.company_id = v_scheduled.company_id
         and o.task_id = v_scheduled.task_id
         and o.state in ('queued', 'leased')
    ) or exists (
      select 1 from public.task_calendar_links l
       where l.company_id = v_scheduled.company_id
         and l.task_id = v_scheduled.task_id
         and l.link_state <> 'unlinked'
    );

    if v_calendar_backed then
      v_calendar_safe := exists (
        select 1 from public.companies co
         where co.id = v_scheduled.company_id and co.deleted_at is null
      )
      and not exists (
        select 1 from public.calendar_outbox o
         where o.company_id = v_scheduled.company_id
           and o.task_id = v_scheduled.task_id
           and o.state in ('queued', 'leased')
      )
      and not exists (
        select 1
          from public.task_calendar_links l
          left join public.calendar_connections c
            on c.id = l.connection_id and c.company_id = l.company_id
         where l.company_id = v_scheduled.company_id
           and l.task_id = v_scheduled.task_id
           and l.link_state <> 'unlinked'
           and (
             l.link_state <> 'active'
             or c.id is null
             or c.status <> 'active'
             or c.revoked_at is not null
             or c.last_verified_at is null
             or c.last_verified_at < v_now - interval '15 minutes'
             or (c.sync_due_at is not null and c.sync_due_at <= v_now)
             or c.pull_lease_owner is not null
           )
      );
    end if;

    if v_calendar_backed and not v_calendar_safe and v_hold_unverified
       and not (v_scheduled.is_answer and v_scheduled.send_at > v_now - interval '1 hour') then
      v_entered := v_scheduled.status <> 'held'
        or v_scheduled.held_reason_key is distinct from 'calendar_unverified';
      update public.scheduled_messages s
         set status = 'held',
             held_reason = 'Calendar verification is pending.',
             held_reason_key = 'calendar_unverified',
             held_at = coalesce(s.held_at, v_now),
             claimed_at = null,
             next_attempt_at = v_now + interval '2 minutes',
             updated_at = v_now
       where s.id = p_id
      returning * into v_scheduled;
      return jsonb_build_object(
        'outcome', 'held',
        'reason_key', 'calendar_unverified',
        'entered', v_entered,
        'scheduled_message', to_jsonb(v_scheduled)
      );
    end if;
  end if;

  if v_scheduled.origin = 'human' and not public.member_may_text_from(
       v_scheduled.company_id, v_scheduled.created_by,
       (select c.phone_number_id from public.conversations c
         where c.id = v_scheduled.conversation_id)) then
    return public.api_hold_scheduled_message(
      p_id,
      'The person who scheduled this can no longer text from this number. Change the time to send it yourself.',
      'domain.scheduledHoldAuthorLostAccess'
    ) || jsonb_build_object('reason_key', 'author_lost_access');
  end if;

  if exists (
    select 1
      from public.opt_outs o
      join public.conversations c
        on c.company_id = o.company_id and c.contact_phone_e164 = o.phone_e164
     where c.id = v_scheduled.conversation_id
       and c.company_id = v_scheduled.company_id
       and o.revoked_at is null
  ) then
    return public.api_fail_scheduled_message(
      p_id,
      'This customer opted out. Only they can opt in again.',
      'domain.scheduledHoldOptedOut'
    ) || jsonb_build_object('reason_key', 'recipient_opted_out');
  end if;

  select c.opt_out_hint_at into v_hint_at
    from public.conversations c
   where c.id = v_scheduled.conversation_id
     and c.company_id = v_scheduled.company_id;
  if v_hint_at is not null then
    return public.api_hold_scheduled_message(
      p_id,
      'Review the customer''s opt-out request before this text can send.',
      'domain.scheduledHoldOptOutUnresolved'
    ) || jsonb_build_object('reason_key', 'opt_out_unresolved');
  end if;

  v_reason := coalesce(
    public.company_send_block(v_company),
    public.outbound_spend_check(v_scheduled.company_id, p_segments_estimate)
  );
  if v_reason is not null then
    if v_reason not in ('usage_cap_reached', 'rate_limited', 'workspace_paused', 'subscription_inactive') then
      v_reason := 'service_unavailable';
    end if;
    return public.api_hold_scheduled_message(
      p_id,
      case v_reason
        when 'usage_cap_reached' then 'The workspace spending cap has been reached.'
        when 'rate_limited' then 'The workspace has reached its hourly texting limit.'
        when 'workspace_paused' then 'The workspace is paused.'
        when 'subscription_inactive' then 'Outbound texting requires an active subscription.'
        else 'Texting is temporarily unavailable.'
      end,
      case v_reason
        when 'usage_cap_reached' then 'domain.scheduledHoldUsageCap'
        when 'rate_limited' then 'domain.scheduledHoldRateLimit'
        when 'workspace_paused' then 'domain.scheduledHoldWorkspacePaused'
        when 'subscription_inactive' then 'domain.scheduledHoldSubscriptionInactive'
        else 'domain.scheduledHoldServiceUnavailable'
      end
    ) || jsonb_build_object('reason_key', v_reason);
  end if;

  insert into public.messages
    (company_id, conversation_id, direction, body, status, segments,
     sent_by_user_id, automated, automation, media_count)
  values
    (v_scheduled.company_id, v_scheduled.conversation_id, 'outbound',
     v_scheduled.body, 'queued', p_segments_estimate, v_scheduled.created_by,
     v_scheduled.origin <> 'human',
     case v_scheduled.origin
       when 'reminder' then 'reminder'
       when 'correction' then 'reminder'
       when 'rating' then 'job_rating'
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

  update public.scheduled_messages s
     set status = 'sent',
         sent_message_id = v_message.id,
         held_reason = null,
         held_reason_key = null,
         updated_at = v_now
   where s.id = p_id;

  return jsonb_build_object(
    'outcome', 'fired', 'message', to_jsonb(v_message)
  );
end $function$;

-- Offered times are not sent again later as they were.
CREATE OR REPLACE FUNCTION public.claim_message_retry(p_company_id uuid, p_message_id uuid, p_stuck_after_seconds integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_block      text;
  v_company    public.companies%rowtype;
  v_message    public.messages%rowtype;
  v_dest_phone text;
  v_spend_err  text;
begin
  if p_company_id is null or p_message_id is null
     or p_stuck_after_seconds is null or p_stuck_after_seconds < 1 then
    return jsonb_build_object('error', 'validation_failed');
  end if;

  -- Serialize this company's sends through the rate/cap arithmetic (same
  -- lock discipline as gate_outbound_send).
  select c.* into v_company
    from public.companies c
   where c.id = p_company_id
   for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  -- Lock the row: concurrent retries queue up HERE, and the loser re-reads
  -- the winner's requeued (fresh updated_at) row.
  select m.* into v_message
    from public.messages m
   where m.id = p_message_id
     and m.company_id = p_company_id
   for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  -- §7 retry rules + #20a: failed with no carrier id, or queued and stale.
  if v_message.direction <> 'outbound'
     or v_message.telnyx_message_id is not null
     or not (
       v_message.status = 'failed'
       or (v_message.status = 'queued'
           and v_message.updated_at
               < now() - make_interval(secs => p_stuck_after_seconds))
     ) then
    return jsonb_build_object('error', 'conflict');
  end if;

  -- Offered times go out again from the task, where they are checked first. The
  -- key says what the text is, also when it was never tied to its offer.
  if (v_message.idempotency_key like 'visit-offer:%' or exists (select 1 from public.visit_offers o where o.message_id = v_message.id))
    and not exists (select 1 from public.visit_offers o where o.company_id = p_company_id and o.message_id = v_message.id
      and o.closed_at is null and o.created_at >= now() - interval '15 minutes') then
    return jsonb_build_object('error', 'times_offered');
  end if;

  -- #277 pause: the reasons this workspace may not send, asked ONCE.
  --
  -- This was `subscription_status <> 'active' or plan is null`, inline. A
  -- paused workspace is genuinely `active` in Stripe — the pause is a
  -- licensed-PRICE swap, so the status mirror stays truthful — which means
  -- that test passed for a workspace that is paying us a holding fee, and
  -- this backstop quietly stopped being one.
  v_block := public.company_send_block(v_company);
  if v_block is not null then
    return jsonb_build_object('error', v_block);
  end if;

  -- Backstop opt-out mirror (the route pre-checks; matches Gate 2).
  select conv.contact_phone_e164 into v_dest_phone
    from public.conversations conv
   where conv.id = v_message.conversation_id
     and conv.company_id = p_company_id;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if exists (select 1 from public.opt_outs o
              where o.company_id = p_company_id
                and o.phone_e164 = v_dest_phone
                and o.revoked_at is null) then
    return jsonb_build_object('error', 'recipient_opted_out');
  end if;

  -- #20a: fail a stuck-queued row out BEFORE the spend check so its own
  -- estimate leaves the Gate-4 pending sum, and so a rejected retry leaves
  -- the row failed + error-coded (retryable later) instead of stuck queued.
  if v_message.automated and exists (
    select 1 from public.conversations c
     where c.company_id = p_company_id
       and c.contact_phone_e164 = v_dest_phone
       and c.deleted_at is null
       and c.opt_out_hint_at is not null
  ) then
    return jsonb_build_object('error', 'opt_out_unresolved');
  end if;

  if v_message.status = 'queued' then
    update public.messages
       set status       = 'failed',
           error_code   = 'send_interrupted',
           error_detail = 'The send was interrupted before reaching the carrier.'
     where id = v_message.id
    returning * into v_message;
  end if;

  -- #47: the SAME rate/cap gates as a fresh send (shared helper,
  -- 20260704090000_auto_reply_respects_send_cap.sql).
  v_spend_err := public.outbound_spend_check(
    p_company_id, coalesce(v_message.segments, 1));
  if v_spend_err is not null then
    return jsonb_build_object('error', v_spend_err);
  end if;

  -- The requeue IS the claim (#19): back to queued, error columns cleared;
  -- moddatetime refreshes updated_at so the row is never immediately "stuck".
  update public.messages
     set status = 'queued', error_code = null, error_detail = null, error_reason = null
   where id = v_message.id
  returning * into v_message;

  return jsonb_build_object('message', to_jsonb(v_message) - 'body_tsv');
end $function$;

-- A customer whose next visit is taken off reads that, not the date of the last one.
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
  if not found then
    if v_pending.id is not null and new.visit_at is not null and new.deleted_at is null then
      perform public.queue_visit_text(new, v_pending.created_by,
        greatest(v_pending.send_at, now() + interval '10 minutes'), v_pending.clock_timezone, v_pending.clock_source);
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
     or v_told_on < (now() at time zone v_last.clock_timezone)::date then
    return new;
  end if;

  -- With its visit taken off the schedule, a task's due date is not an appointment.
  if new.deleted_at is null and not (old.visit_at is not null and new.visit_at is null) then
    v_at := public.task_appointment_at(new);
    v_on := public.task_appointment_on(new);
  end if;
  -- With the next visit taken off, what is left is one they already had.
  if v_told_at > now() and v_at <= now() and not exists (select 1 from public.task_schedule_blocks b
      where b.company_id = new.company_id and b.task_id = new.id and b.ends_at > now()) then
    v_at := null;
    v_on := null;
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
$function$;
