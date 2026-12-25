-- D218: a booked visit is an event in its person's connected calendar.
\set ON_ERROR_STOP on
begin;

create function pg_temp.connect(p_company uuid, p_user uuid, p_watch text) returns uuid language plpgsql as $$
declare
  v jsonb := public.api_complete_calendar_connection(
    p_company, p_user, 'google', p_watch || '@example.test', null, 'primary', 'Work', 'America/Toronto',
    'Y2lwaGVy', 'AAECAwQFBgcICQoL', 'v1', p_watch, 'resource', repeat('a', 64), now() + interval '6 days');
begin
  if v ->> 'outcome' is distinct from 'connected' then raise exception 'could not connect: %', v; end if;
  return (v ->> 'connection_id')::uuid;
end $$;

-- What the worker would do next, as "action booking".
create function pg_temp.todo(p_connection uuid) returns text language sql as $$
  select coalesce(string_agg(action || ' ' || left(booking_id::text, 1), ', ' order by starts_at, booking_id), '')
    from public.api_calendar_visit_changes(p_connection, 100)
$$;

create function pg_temp.due(p_connection uuid) returns boolean language sql as $$
  select exists (select 1 from public.calendar_visit_syncs where connection_id = p_connection and due_at <= now())
$$;

create function pg_temp.settle(p_connection uuid) returns void language plpgsql as $$
declare
  c record;
  v_id uuid;
begin
  for c in select * from public.api_calendar_visit_changes(p_connection, 100) loop
    if c.action in ('delete', 'replace') then perform public.api_forget_calendar_visit(c.event_id); end if;
    if c.action = 'delete' then continue; end if;
    v_id := case when c.action in ('create', 'replace')
      then public.api_begin_calendar_visit(p_connection, c.booking_id, c.task_id, c.starts_at, c.ends_at)
      else c.event_id end;
    perform public.api_record_calendar_visit(
      v_id, coalesce(c.provider_event_id, 'event-' || c.booking_id), 'v1', c.content_hash, c.starts_at, c.ends_at);
  end loop;
  delete from public.calendar_visit_syncs where connection_id = p_connection;
end $$;

do $$
declare
  owner_id uuid := gen_random_uuid();
  sam uuid := gen_random_uuid();
  company uuid := gen_random_uuid();
  task uuid := gen_random_uuid();
  first_day constant uuid := '11111111-0000-4000-8000-000000000218';
  second_day constant uuid := '22222222-0000-4000-8000-000000000218';
  hers uuid;
  sams uuid;
  v_action text;
  v_claim record;
begin
  insert into auth.users(id, email) values (owner_id, 'visits-owner@example.test'), (sam, 'visits-sam@example.test');
  insert into public.companies(id, name, owner_user_id, country, requested_area_code, aup_accepted_at, timezone,
      subscription_status, plan)
    values (company, 'Bluebird Painting', owner_id, 'CA', '416', now(), 'America/Toronto', 'active', 'starter');
  insert into public.company_members(company_id, user_id, role) values (company, owner_id, 'owner'), (company, sam, 'member');
  insert into public.tasks(id, company_id, title, description, assigned_user_id, due_at, created_by_user_id)
    values (task, company, 'Paint the porch', 'White', sam, now() + interval '10 days', owner_id);
  insert into public.task_assignees(company_id, task_id, user_id) values (company, task, sam) on conflict do nothing;
  hers := pg_temp.connect(company, owner_id, 'owner-watch');
  sams := pg_temp.connect(company, sam, 'sam-watch');

  -- Nothing booked: the due date is on its way and there are no visits.
  select action into v_action from public.calendar_outbox where connection_id = sams and task_id = task and state = 'queued';
  if v_action is distinct from 'create' or pg_temp.todo(sams) is distinct from '' then
    raise exception 'the due date of a task nobody has booked is not going to the calendar: % / %', v_action, pg_temp.todo(sams);
  end if;
  perform pg_temp.settle(sams);
  if pg_temp.due(sams) then raise exception 'a settled calendar is still due'; end if;

  -- Booked: two events for the days, and the due date steps aside.
  insert into public.task_schedule_blocks(id, company_id, task_id, assignee_id, starts_at, ends_at) values
    (first_day, company, task, sam, now() + interval '2 days', now() + interval '2 days 4 hours'),
    (second_day, company, task, sam, now() + interval '3 days', now() + interval '3 days 4 hours');
  if not pg_temp.due(sams) or pg_temp.todo(sams) is distinct from 'create 1, create 2' then
    raise exception 'booked days did not reach the calendar: %', pg_temp.todo(sams);
  end if;
  if pg_temp.todo(hers) is distinct from '' then raise exception 'a visit reached somebody who is not on it'; end if;
  if exists (select 1 from public.calendar_outbox where task_id = task and state in ('queued', 'leased')) then
    raise exception 'a booked task still sends its due date';
  end if;
  perform pg_temp.settle(sams);
  if pg_temp.todo(sams) is distinct from '' then raise exception 'visits were written twice: %', pg_temp.todo(sams); end if;

  -- Moved, renamed, given to somebody else.
  update public.task_schedule_blocks set starts_at = starts_at + interval '1 hour' where id = first_day;
  if not pg_temp.due(sams) or pg_temp.todo(sams) is distinct from 'update 1' then
    raise exception 'a moved visit did not move: %', pg_temp.todo(sams);
  end if;
  perform pg_temp.settle(sams);
  update public.tasks set addr_street = '12 Oak Street' where id = task;
  if not pg_temp.due(sams) or pg_temp.todo(sams) is distinct from 'update 1, update 2' then
    raise exception 'a new address did not reach the visits: %', pg_temp.todo(sams);
  end if;
  perform pg_temp.settle(sams);
  insert into public.task_assignees(company_id, task_id, user_id) values (company, task, owner_id);
  perform pg_temp.settle(hers);
  update public.task_schedule_blocks set assignee_id = owner_id where id = second_day;
  if pg_temp.todo(sams) is distinct from 'delete 2' or pg_temp.todo(hers) is distinct from 'create 2' then
    raise exception 'a visit that changed hands: % / %', pg_temp.todo(sams), pg_temp.todo(hers);
  end if;
  perform pg_temp.settle(sams);
  perform pg_temp.settle(hers);

  -- Moved in the calendar: put back once. Our own write is not a change.
  if public.api_note_calendar_visit_changes(sams, jsonb_build_array(
       jsonb_build_object('id', 'event-' || first_day, 'version', 'v1', 'removed', false))) is distinct from 0 then
    raise exception 'our own write counted as a change';
  end if;
  if public.api_note_calendar_visit_changes(sams, jsonb_build_array(
       jsonb_build_object('id', 'event-' || first_day, 'version', 'v2', 'removed', false))) is distinct from 1
     or not pg_temp.due(sams) or pg_temp.todo(sams) is distinct from 'check 1' then
    raise exception 'an event moved in the calendar was missed: %', pg_temp.todo(sams);
  end if;

  -- Deleted there: left alone until the visit changes.
  perform public.api_record_calendar_visit(event_id, provider_event_id, null, content_hash, starts_at, ends_at, true)
    from public.api_calendar_visit_changes(sams, 10);
  if pg_temp.todo(sams) is distinct from '' then raise exception 'a deleted event came straight back'; end if;
  update public.task_schedule_blocks set starts_at = starts_at + interval '1 hour' where id = first_day;
  if pg_temp.todo(sams) is distinct from 'replace 1' then
    raise exception 'a changed visit stayed deleted: %', pg_temp.todo(sams);
  end if;
  perform pg_temp.settle(sams);

  -- An answer that never came back is asked for again under the same id.
  update public.calendar_visit_events set provider_event_id = null, sent_hash = null where booking_id = first_day;
  if pg_temp.todo(sams) is distinct from 'recover 1' then raise exception 'a lost create: %', pg_temp.todo(sams); end if;
  perform pg_temp.settle(sams);

  -- Finished: visits still to come go, past ones stay.
  update public.task_schedule_blocks set starts_at = now() - interval '2 days', ends_at = now() - interval '1 day 20 hours'
   where id = first_day;
  perform pg_temp.settle(sams);
  update public.tasks set done_at = now() where id = task;
  if pg_temp.todo(sams) is distinct from '' or pg_temp.todo(hers) is distinct from 'delete 2' then
    raise exception 'a finished task: % / %', pg_temp.todo(sams), pg_temp.todo(hers);
  end if;
  update public.tasks set done_at = null where id = task;

  -- Taken off the schedule: the due date comes back.
  delete from public.task_schedule_blocks where id = first_day;
  select action into v_action from public.calendar_outbox where connection_id = sams and task_id = task and state = 'queued';
  if pg_temp.todo(sams) is distinct from 'delete 1' or v_action is distinct from 'create' then
    raise exception 'an unbooked task: % / %', pg_temp.todo(sams), v_action;
  end if;
  perform pg_temp.settle(sams);

  -- A claim is held by one worker, and news that lands meanwhile is kept.
  perform public.calendar_queue_visits(company, owner_id);
  select * into v_claim from public.api_claim_calendar_visit_syncs('one', 1, 60);
  if v_claim.connection_id is distinct from hers then raise exception 'nothing to claim'; end if;
  if exists (select 1 from public.api_claim_calendar_visit_syncs('two', 1, 60)) then
    raise exception 'two workers claimed the same calendar';
  end if;
  perform public.calendar_queue_visits(company, owner_id);
  perform public.api_finish_calendar_visit_sync(hers, 'one', v_claim.generation, false);
  if not pg_temp.due(hers) then raise exception 'news during a pass was lost'; end if;

  -- Disconnecting waits for the visits to be taken out.
  perform public.api_revoke_calendar_connection(company, owner_id, hers);
  update public.webhook_subscriptions set status = 'revoked', revoked_at = now() where connection_id = hers;
  if public.calendar_finalize_disconnected_connection(hers) or pg_temp.todo(hers) is distinct from 'delete 2' then
    raise exception 'a calendar let go of its key with visits still in it: %', pg_temp.todo(hers);
  end if;
  select * into v_claim from public.api_claim_calendar_visit_syncs('one', 1, 60);
  perform public.api_forget_calendar_visit(event_id) from public.api_calendar_visit_changes(hers, 10);
  perform public.api_finish_calendar_visit_sync(hers, 'one', v_claim.generation, false);
  if not exists (select 1 from public.calendar_connections where id = hers and status = 'revoked') then
    raise exception 'the disconnect never finished';
  end if;
  raise notice 'booked visits reach the connected calendar';
end $$;
rollback;
