-- D220: a booked visit is an event in its person's connected calendar.
--
-- D183 put bookings in the subscribed feed and left Google and Outlook showing
-- the due date. A booking now gets its own event, and a task booked for
-- somebody stops putting its due date in that person's calendar as well.
--
-- Visits go one way. `calendar_visit_events` records the event written for each
-- booking and a hash of what it said, so the worker only has to compare. A row
-- is written before the event is created: its id is the create's idempotency
-- key, so a lost answer never leaves a second event behind.

create table public.calendar_visit_events (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null,
  connection_id     uuid not null,
  -- No foreign key: the row has to outlive its booking until the event is gone.
  booking_id        uuid not null,
  task_id           uuid not null,
  starts_at         timestamptz not null,
  ends_at           timestamptz not null,
  provider_event_id text check (length(provider_event_id) between 1 and 2000),
  provider_version  text check (length(provider_version) <= 2000),
  sent_hash         text,
  -- The provider reported a version Loonext did not write.
  changed_there     boolean not null default false,
  -- Its person deleted it, or made it a meeting with guests. Left alone.
  let_go            boolean not null default false,
  created_at        timestamptz not null default now(),
  foreign key (company_id, connection_id)
    references public.calendar_connections (company_id, id) on delete cascade,
  unique (connection_id, booking_id)
);
create index calendar_visit_events_provider_idx
  on public.calendar_visit_events (connection_id, provider_event_id);
create index calendar_visit_events_task_idx
  on public.calendar_visit_events (company_id, task_id);

-- One row per connection with visits to compare. Its own table, so saving a
-- booking never waits for a lock the provider sync holds on the connection.
create table public.calendar_visit_syncs (
  connection_id    uuid primary key,
  company_id       uuid not null,
  due_at           timestamptz not null default now(),
  generation       bigint not null default 1,
  attempts         integer not null default 0,
  lease_owner      text,
  lease_expires_at timestamptz,
  last_error_code  text check (length(last_error_code) <= 100),
  foreign key (company_id, connection_id)
    references public.calendar_connections (company_id, id) on delete cascade,
  check ((lease_owner is null) = (lease_expires_at is null))
);
create index calendar_visit_syncs_due_idx on public.calendar_visit_syncs (due_at);

alter table public.calendar_visit_events enable row level security;
alter table public.calendar_visit_syncs enable row level security;
revoke all on public.calendar_visit_events, public.calendar_visit_syncs from public, anon, authenticated;
grant select, insert, update, delete on public.calendar_visit_events, public.calendar_visit_syncs to service_role;

-- Whether a task's due date belongs in this person's calendar. The booked time
-- is the appointment (D183), so a booking for them takes the due date's place.
create function public.calendar_shows_due_date(p_task_id uuid, p_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
      select 1 from public.task_assignees a where a.task_id = p_task_id and a.user_id = p_user_id)
    and not exists (
      select 1 from public.tasks t
        join public.task_schedule_blocks b on b.company_id = t.company_id and b.task_id = t.id
       where t.id = p_task_id and b.assignee_id = p_user_id);
$$;

-- Every place that decides whether the due date is mirrored asks it instead.
do $migration$
declare
  v_name text;
  v_body text;
  v_new  text;
begin
  foreach v_name in array array[
    'calendar_enqueue_connection_horizon', 'calendar_enqueue_task_sync', 'calendar_reconcile_number_access',
    'api_complete_calendar_connection', 'api_commit_calendar_outbox_created', 'api_commit_calendar_outbox_sent',
    'api_commit_calendar_outbox_scrubbed', 'api_cancel_calendar_outbox', 'api_apply_calendar_provider_snapshot',
    'api_mark_calendar_event_removed', 'api_resolve_calendar_event_removed', 'api_resolve_calendar_conflict'
  ] loop
    v_body := pg_get_functiondef(('public.' || v_name)::regproc);
    v_new := regexp_replace(
      v_body,
      'exists \(select 1 from public\.task_assignees tas where tas\.task_id = ([a-z_.]+) and tas\.user_id = ([a-z_.]+)\)',
      'public.calendar_shows_due_date(\1, \2)', 'g');
    if v_new = v_body or strpos(v_new, 'public.task_assignees') > 0 then
      raise exception '% no longer has the text this changes', v_name;
    end if;
    execute v_new;
  end loop;
end $migration$;

create function public.calendar_queue_visits(p_company_id uuid, p_user_id uuid default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.calendar_visit_syncs as s (connection_id, company_id)
  select c.id, c.company_id from public.calendar_connections c
   where c.company_id = p_company_id and c.revoked_at is null
     and (p_user_id is null or c.user_id = p_user_id)
   order by c.id
  on conflict (connection_id) do update
    set due_at = least(s.due_at, now()), generation = s.generation + 1, attempts = 0;
$$;

create function public.calendar_booking_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_task   public.tasks%rowtype;
  v_person uuid;
begin
  for v_person in
    select distinct x from unnest(array[
      case when tg_op <> 'INSERT' then old.assignee_id end,
      case when tg_op <> 'DELETE' then new.assignee_id end]) x where x is not null order by x
  loop
    perform public.calendar_queue_visits(coalesce(new.company_id, old.company_id), v_person);
  end loop;

  -- The first booking takes the due date out of the calendar, and the last one
  -- to go puts it back.
  if tg_op <> 'UPDATE' or new.assignee_id is distinct from old.assignee_id then
    select * into v_task from public.tasks where id = coalesce(new.task_id, old.task_id);
    if found then
      perform public.calendar_enqueue_task_sync(v_task);
    end if;
  end if;
  return null;
end $$;
create trigger calendar_booking_changed
after insert or delete or update of assignee_id, starts_at, ends_at on public.task_schedule_blocks
for each row execute function public.calendar_booking_changed();

create function public.calendar_booked_task_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_person uuid;
begin
  for v_person in
    select distinct b.assignee_id from public.task_schedule_blocks b
     where b.company_id = new.company_id and b.task_id = new.id and b.assignee_id is not null order by 1
  loop
    perform public.calendar_queue_visits(new.company_id, v_person);
  end loop;
  return null;
end $$;
create trigger calendar_booked_task_changed
after update on public.tasks for each row
when ((old.title, old.description, old.deleted_at, old.done_at, old.conversation_id, old.assigned_user_id,
       old.addr_street, old.addr_unit, old.addr_city, old.addr_state, old.addr_postal_code)
  is distinct from
      (new.title, new.description, new.deleted_at, new.done_at, new.conversation_id, new.assigned_user_id,
       new.addr_street, new.addr_unit, new.addr_city, new.addr_state, new.addr_postal_code))
execute function public.calendar_booked_task_changed();

create function public.calendar_crew_or_message_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'task_assignees' then
    perform public.calendar_queue_visits(coalesce(new.company_id, old.company_id), coalesce(new.user_id, old.user_id));
  else
    perform public.calendar_queue_visits(new.company_id, b.assignee_id)
       from (select distinct b.assignee_id from public.tasks t
               join public.task_schedule_blocks b on b.company_id = t.company_id and b.task_id = t.id
              where t.message_id = new.id and b.assignee_id is not null order by 1) b;
  end if;
  return null;
end $$;
create trigger calendar_booked_crew_changed
after insert or delete on public.task_assignees
for each row execute function public.calendar_crew_or_message_changed();
create trigger calendar_booked_message_done
after update of done_at on public.messages
for each row when (old.done_at is distinct from new.done_at)
execute function public.calendar_crew_or_message_changed();

-- Who may see a customer's line decides whose calendar the visit stays in.
create function public.calendar_visit_access_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.calendar_queue_visits(coalesce(new.company_id, old.company_id));
  return null;
end $$;
create trigger calendar_visit_access_changed
after insert or update or delete on public.number_access
for each row execute function public.calendar_visit_access_changed();
create trigger calendar_visit_access_changed
after update of role, deactivated_at on public.company_members
for each row when ((old.role, old.deactivated_at) is distinct from (new.role, new.deactivated_at))
execute function public.calendar_visit_access_changed();
create trigger calendar_visit_access_changed
after update of deleted_at on public.conversations
for each row when (old.deleted_at is distinct from new.deleted_at)
execute function public.calendar_visit_access_changed();

-- A new, repaired or leaving connection compares its visits, and so does each
-- regular check, which is how a visit a year away comes into range.
create function public.calendar_connection_visits_due()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'revoked' then
    delete from public.calendar_visit_events where connection_id = new.id;
    delete from public.calendar_visit_syncs where connection_id = new.id;
  else
    perform public.calendar_queue_visits(new.company_id, new.user_id);
  end if;
  return null;
end $$;
create trigger calendar_connection_visits_due
after insert or update of status, last_sync_started_at on public.calendar_connections
for each row execute function public.calendar_connection_visits_due();

-- A leaving connection keeps its credential until its visits are gone too.
do $migration$
declare
  v_body text := pg_get_functiondef('public.calendar_finalize_disconnected_connection(uuid)'::regprocedure);
  v_old  text := '       and o.state in (''queued'', ''leased'')
  ) then';
begin
  if strpos(v_body, v_old) = 0 then
    raise exception 'calendar_finalize_disconnected_connection no longer has the text this changes';
  end if;
  execute replace(v_body, v_old, '       and o.state in (''queued'', ''leased'')
  ) or exists (
    select 1 from public.calendar_visit_events v where v.connection_id = p_connection_id
  ) then');
end $migration$;

create function public.api_claim_calendar_visit_syncs(p_worker_id text, p_limit integer, p_lease_seconds integer)
returns table (connection_id uuid, generation bigint, attempts integer)
language plpgsql security definer set search_path = '' as $$
begin
  if nullif(btrim(p_worker_id), '') is null then
    raise exception 'calendar visit worker id is required';
  end if;
  if p_limit not between 1 and 100 or p_lease_seconds not between 1 and 900 then
    raise exception 'calendar visit claim is out of range';
  end if;
  return query
  with due as (
    select s.connection_id from public.calendar_visit_syncs s
      join public.calendar_connections c on c.id = s.connection_id
     where s.due_at <= now() and c.status in ('active', 'disconnected')
       and (s.lease_expires_at is null or s.lease_expires_at <= now())
     order by s.due_at, s.connection_id
     for update of s skip locked
     limit p_limit
  )
  update public.calendar_visit_syncs s
     set lease_owner = p_worker_id, lease_expires_at = now() + make_interval(secs => p_lease_seconds),
         attempts = s.attempts + 1
    from due where s.connection_id = due.connection_id
  returning s.connection_id, s.generation, s.attempts;
end $$;

-- What a connected calendar still has to be told, soonest visit first.
create function public.api_calendar_visit_changes(p_connection_id uuid, p_limit integer)
returns table (
  action text, event_id uuid, booking_id uuid, task_id uuid, provider_event_id text,
  title text, description text, starts_at timestamptz, ends_at timestamptz,
  addr_street text, addr_unit text, addr_city text, addr_state text, addr_postal_code text, content_hash text
) language sql stable security definer set search_path = '' as $$
  with wanted as (
    select b.id as booking_id, t.id as task_id, t.title, t.description, b.starts_at, b.ends_at,
           t.addr_street, t.addr_unit, t.addr_city, t.addr_state, t.addr_postal_code,
           public.calendar_task_in_sync_window(b.starts_at) as in_window,
           md5(jsonb_build_array(t.title, t.description, extract(epoch from b.starts_at), extract(epoch from b.ends_at), c.selected_calendar_timezone,
             t.addr_street, t.addr_unit, t.addr_city, t.addr_state, t.addr_postal_code)::text) as content_hash
      from public.calendar_connections c
      join public.task_schedule_blocks b on b.company_id = c.company_id and b.assignee_id = c.user_id
      join public.tasks t on t.company_id = b.company_id and t.id = b.task_id
      join public.task_assignees a on a.task_id = t.id and a.user_id = c.user_id
     where c.id = p_connection_id and c.status = 'active' and t.deleted_at is null
       -- Finishing a task clears the visits still to come and keeps the past ones.
       and (public.task_done_at(t) is null or b.starts_at <= now())
       and public.calendar_task_access_allowed(c.user_id, c.company_id, t.conversation_id)
  ), compared as (
    select case
             when e.id is not null and e.provider_event_id is null then 'recover'
             when w.booking_id is null then 'delete'
             when e.id is null then case when w.in_window then 'create' end
             when e.sent_hash is distinct from w.content_hash then case when e.let_go then 'replace' else 'update' end
             when e.changed_there and not e.let_go then 'check'
           end as action,
           e.id as event_id, coalesce(e.booking_id, w.booking_id) as booking_id, coalesce(e.task_id, w.task_id) as task_id,
           e.provider_event_id, w.title, w.description,
           coalesce(w.starts_at, e.starts_at) as starts_at, coalesce(w.ends_at, e.ends_at) as ends_at,
           w.addr_street, w.addr_unit, w.addr_city, w.addr_state, w.addr_postal_code, w.content_hash
      from wanted w
      full join (select * from public.calendar_visit_events v where v.connection_id = p_connection_id) e
        on e.booking_id = w.booking_id
  )
  select * from compared x where x.action is not null
   order by x.starts_at, x.booking_id limit p_limit;
$$;

-- Written before the provider is asked. Null when another pass got there first.
create function public.api_begin_calendar_visit(
  p_connection_id uuid, p_booking_id uuid, p_task_id uuid, p_starts_at timestamptz, p_ends_at timestamptz
) returns uuid language sql security definer set search_path = '' as $$
  insert into public.calendar_visit_events (company_id, connection_id, booking_id, task_id, starts_at, ends_at)
  select c.company_id, c.id, p_booking_id, p_task_id, p_starts_at, p_ends_at
    from public.calendar_connections c where c.id = p_connection_id and c.status = 'active'
  on conflict (connection_id, booking_id) do nothing
  returning id;
$$;

create function public.api_record_calendar_visit(
  p_event_id uuid, p_provider_event_id text, p_provider_version text, p_content_hash text,
  p_starts_at timestamptz, p_ends_at timestamptz, p_let_go boolean default false
) returns void language sql security definer set search_path = '' as $$
  update public.calendar_visit_events
     set provider_event_id = p_provider_event_id, provider_version = p_provider_version,
         sent_hash = p_content_hash, starts_at = p_starts_at, ends_at = p_ends_at,
         changed_there = false, let_go = p_let_go
   where id = p_event_id;
$$;

-- p_left_behind: customer details stayed in a calendar that no longer has a
-- right to them, which its owner is told (D137).
create function public.api_forget_calendar_visit(p_event_id uuid, p_left_behind boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_connection_id uuid;
begin
  delete from public.calendar_visit_events where id = p_event_id returning connection_id into v_connection_id;
  if p_left_behind then
    update public.calendar_connections set remote_cleanup_unconfirmed = true
     where id = v_connection_id and disconnect_cleanup_action = 'scrub';
  end if;
end $$;

create function public.api_finish_calendar_visit_sync(
  p_connection_id uuid, p_worker_id text, p_generation bigint, p_more boolean,
  p_retry_seconds integer default null, p_error_code text default null
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_retry_seconds is null and not p_more then
    delete from public.calendar_visit_syncs
     where connection_id = p_connection_id and lease_owner = p_worker_id and generation = p_generation;
  end if;
  update public.calendar_visit_syncs
     set lease_owner = null, lease_expires_at = null,
         attempts = case when p_retry_seconds is null then 0 else attempts end,
         due_at = now() + make_interval(secs => coalesce(p_retry_seconds, 0)),
         last_error_code = left(p_error_code, 100)
   where connection_id = p_connection_id and lease_owner = p_worker_id;
  perform public.calendar_finalize_disconnected_connection(p_connection_id);
end $$;

-- p_notices: [{"id": provider event id, "version": text or null, "removed": boolean}]
create function public.api_note_calendar_visit_changes(p_connection_id uuid, p_notices jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  update public.calendar_visit_events e set changed_there = true
    from jsonb_to_recordset(p_notices) as n(id text, version text, removed boolean)
   where e.connection_id = p_connection_id and e.provider_event_id = n.id and not e.let_go
     and (n.removed or n.version is distinct from e.provider_version);
  get diagnostics v_count = row_count;
  if v_count > 0 then
    perform public.calendar_queue_visits(c.company_id, c.user_id)
       from public.calendar_connections c where c.id = p_connection_id;
  end if;
  return v_count;
end $$;

do $grants$
declare
  v_function regprocedure;
begin
  for v_function in
    select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
       and p.proname in (
         'calendar_shows_due_date', 'calendar_queue_visits', 'calendar_booking_changed', 'calendar_booked_task_changed',
         'calendar_crew_or_message_changed', 'calendar_visit_access_changed', 'calendar_connection_visits_due',
         'api_claim_calendar_visit_syncs', 'api_calendar_visit_changes', 'api_begin_calendar_visit',
         'api_record_calendar_visit', 'api_forget_calendar_visit', 'api_finish_calendar_visit_sync',
         'api_note_calendar_visit_changes')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', v_function);
    execute format('grant execute on function %s to service_role', v_function);
  end loop;
end $grants$;

-- Calendars connected before today: the due dates of booked tasks leave, and
-- their visits arrive.
do $backfill$
declare
  v_task public.tasks%rowtype;
begin
  for v_task in
    select t.* from public.tasks t
     where t.id in (
       select b.task_id from public.task_schedule_blocks b
         join public.calendar_connections c
           on c.company_id = b.company_id and c.user_id = b.assignee_id and c.revoked_at is null)
  loop
    perform public.calendar_enqueue_task_sync(v_task);
  end loop;
end $backfill$;
insert into public.calendar_visit_syncs (connection_id, company_id)
select id, company_id from public.calendar_connections where revoked_at is null;
