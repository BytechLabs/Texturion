-- Calendar sync claims a bounded batch per run. Each claim now takes every
-- workspace's oldest waiting row before anybody's second, so a workspace with a
-- long queue waits on its own queue and nobody else's.

create or replace function public.api_claim_due_calendar_pulls(
  p_worker_id     text,
  p_limit         integer default 25,
  p_lease_seconds integer default 120
) returns setof public.calendar_connections
language plpgsql
security definer
set search_path = ''
as $$
begin
  if nullif(btrim(p_worker_id), '') is null then
    raise exception 'calendar pull worker id is required';
  end if;
  if p_limit < 1 or p_limit > 100 then
    raise exception 'calendar pull claim limit must be 1..100';
  end if;
  if p_lease_seconds < 1 or p_lease_seconds > 900 then
    raise exception 'calendar pull lease must be 1..900 seconds';
  end if;

  return query
  with waiting as (
    select c.id,
           row_number() over (partition by c.company_id order by c.sync_due_at, c.id) as turn
      from public.calendar_connections c
      join public.companies co on co.id = c.company_id
     where c.status = 'active'
       and c.revoked_at is null
       and co.deleted_at is null
       and exists (
         select 1 from public.company_members m
          where m.company_id = c.company_id and m.user_id = c.user_id
            and m.deactivated_at is null
       )
       and c.sync_due_at is not null
       and c.sync_due_at <= now()
       and (c.pull_lease_expires_at is null or c.pull_lease_expires_at <= now())
  ), candidates as (
    select c.id
      from public.calendar_connections c
      join waiting w on w.id = c.id
     where c.status = 'active'
       and c.revoked_at is null
       and c.sync_due_at <= now()
       and (c.pull_lease_expires_at is null or c.pull_lease_expires_at <= now())
     order by w.turn, c.sync_due_at, c.id
     for update of c skip locked
     limit p_limit
  )
  update public.calendar_connections c
     set pull_lease_owner = p_worker_id,
         pull_lease_expires_at = now() + make_interval(secs => p_lease_seconds),
         pull_full_sync = (
           c.last_full_sync_at is null or c.full_sync_due_at <= now()
         ),
         last_sync_started_at = now()
    from candidates q
   where c.id = q.id
  returning c.*;
end $$;

create or replace function public.api_claim_calendar_outbox(
  p_worker_id     text,
  p_limit         integer default 25,
  p_lease_seconds integer default 120
) returns setof public.calendar_outbox
language plpgsql
security definer
set search_path = ''
as $$
begin
  if nullif(btrim(p_worker_id), '') is null then
    raise exception 'calendar outbox worker id is required';
  end if;
  if p_limit < 1 or p_limit > 100 then
    raise exception 'calendar outbox claim limit must be 1..100';
  end if;
  if p_lease_seconds < 1 or p_lease_seconds > 900 then
    raise exception 'calendar outbox lease must be 1..900 seconds';
  end if;

  return query
  with waiting as (
    select o.id,
           row_number() over (
             partition by o.company_id order by o.available_at, o.created_at, o.id
           ) as turn
      from public.calendar_outbox o
      join public.calendar_connections c on c.id = o.connection_id
      join public.companies co on co.id = c.company_id
     where c.revoked_at is null
       and (
         (
           c.status = 'active'
           and co.deleted_at is null
           and exists (
             select 1 from public.company_members m
              where m.company_id = c.company_id and m.user_id = c.user_id
                and m.deactivated_at is null
           )
         )
         or (
           c.status = 'disconnected'
           and (
             o.action = c.disconnect_cleanup_action
             or o.provider_effect_ambiguous
           )
         )
       )
       and o.available_at <= now()
       and (
         o.state = 'queued'
         or (o.state = 'leased' and o.lease_expires_at <= now())
       )
  ), candidates as (
    select o.id
      from public.calendar_outbox o
      join waiting w on w.id = o.id
      join public.calendar_connections c on c.id = o.connection_id
     where c.revoked_at is null
       and (
         c.status = 'active'
         or (
           c.status = 'disconnected'
           and (
             o.action = c.disconnect_cleanup_action
             or o.provider_effect_ambiguous
           )
         )
       )
       and o.available_at <= now()
       and (
         o.state = 'queued'
         or (o.state = 'leased' and o.lease_expires_at <= now())
       )
     order by w.turn, o.available_at, o.created_at, o.id
     for update of c, o skip locked
     limit p_limit
  )
  update public.calendar_outbox o
     set state = 'leased',
         lease_owner = p_worker_id,
         lease_expires_at = now() + make_interval(secs => p_lease_seconds),
         attempts = o.attempts + 1,
         lease_generation = o.lease_generation + 1
    from candidates q
   where o.id = q.id
  returning o.*;
end $$;

create or replace function public.api_claim_calendar_reminder_replans(
  p_worker_id     text,
  p_limit         integer default 25,
  p_lease_seconds integer default 120
) returns setof public.calendar_reminder_replans
language plpgsql
security definer
set search_path = ''
as $$
begin
  if nullif(btrim(p_worker_id), '') is null then
    raise exception 'calendar reminder-replan worker id is required';
  end if;
  if p_limit < 1 or p_limit > 100 then
    raise exception 'calendar reminder-replan claim limit must be 1..100';
  end if;
  if p_lease_seconds < 1 or p_lease_seconds > 900 then
    raise exception 'calendar reminder-replan lease must be 1..900 seconds';
  end if;
  return query
  with waiting as (
    select r.id,
           row_number() over (
             partition by r.company_id order by r.available_at, r.created_at, r.id
           ) as turn
      from public.calendar_reminder_replans r
      join public.companies co on co.id = r.company_id
     where co.deleted_at is null
       and r.available_at <= now()
       and (
         r.state = 'queued'
         or (r.state = 'leased' and r.lease_expires_at <= now())
       )
  ), candidates as (
    select r.id
      from public.calendar_reminder_replans r
      join waiting w on w.id = r.id
     where r.available_at <= now()
       and (
         r.state = 'queued'
         or (r.state = 'leased' and r.lease_expires_at <= now())
       )
     order by w.turn, r.available_at, r.created_at, r.id
     for update of r skip locked
     limit p_limit
  )
  update public.calendar_reminder_replans r
     set state = 'leased',
         lease_owner = p_worker_id,
         lease_expires_at = now() + make_interval(secs => p_lease_seconds),
         attempts = r.attempts + 1
    from candidates q
   where r.id = q.id
  returning r.*;
end $$;

-- One lookup for a whole page of provider changes.
create or replace function public.api_calendar_links_for_events(
  p_company_id    uuid,
  p_connection_id uuid,
  p_instance_ids  text[]
) returns setof public.task_calendar_links
language sql
stable
security definer
set search_path = ''
as $$
  select l.*
    from public.task_calendar_links l
   where l.company_id = p_company_id
     and l.connection_id = p_connection_id
     and l.provider_instance_id = any (p_instance_ids)
     and l.link_state <> 'unlinked';
$$;

revoke execute on function public.api_calendar_links_for_events(uuid, uuid, text[])
  from public, anon, authenticated;
grant execute on function public.api_calendar_links_for_events(uuid, uuid, text[])
  to service_role;

-- One call for a whole delivery of provider notices.
create or replace function public.api_request_calendar_pulls(
  p_provider text,
  p_requests jsonb
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request jsonb;
  v_queued  integer := 0;
begin
  if jsonb_typeof(p_requests) is distinct from 'array'
     or jsonb_array_length(p_requests) not between 1 and 100 then
    raise exception 'calendar pull requests must be an array of 1..100';
  end if;
  -- In id order, so two deliveries naming the same subscriptions cannot
  -- deadlock on their rows.
  for v_request in
    select r from jsonb_array_elements(p_requests) r
     order by r->>'subscription_id', r->>'client_state_hash'
  loop
    if public.api_request_calendar_pull(
         p_provider,
         v_request->>'subscription_id',
         v_request->>'resource_id',
         v_request->>'client_state_hash'
       )->>'outcome' = 'queued' then
      v_queued := v_queued + 1;
    end if;
  end loop;
  return jsonb_build_object(
    'requested', jsonb_array_length(p_requests), 'queued', v_queued
  );
end $$;

revoke execute on function public.api_request_calendar_pulls(text, jsonb)
  from public, anon, authenticated;
grant execute on function public.api_request_calendar_pulls(text, jsonb)
  to service_role;
