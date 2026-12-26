-- A connected calendar edits tasks for its member, so it stops when the member
-- may no longer edit tasks. A role change that takes editing away disconnects
-- the calendar, and every change read from a calendar checks the role again.

create or replace function public.calendar_member_access_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_number_id uuid;
  v_connection_id uuid;
begin
  if new.role is not distinct from old.role
     and new.deactivated_at is not distinct from old.deactivated_at then
    return null;
  end if;

  -- Role precedence and active membership are inputs to member_number_level.
  -- Re-evaluate every number: unruled numbers are open for an active member
  -- but become hidden on deactivation, while ruled numbers can flip on role.
  for v_number_id in
    select pn.id from public.phone_numbers pn
     where pn.company_id = new.company_id
  loop
    perform public.calendar_reconcile_number_access(
      new.company_id, v_number_id
    );
  end loop;

  if (old.deactivated_at is null and new.deactivated_at is not null)
     or (new.role is distinct from old.role
         and not public.calendar_member_may_edit(new.company_id, new.user_id)) then
    select c.id into v_connection_id
      from public.calendar_connections c
     where c.company_id = new.company_id and c.user_id = new.user_id
       and c.revoked_at is null
     for update;
    if found then
      -- Someone who may still read the inbox keeps no more than an ordinary
      -- disconnect leaves. Anyone else also loses the copied task text.
      perform public.calendar_begin_connection_disconnect(
        v_connection_id,
        case when new.deactivated_at is null and new.role = 'read_only'
             then 'unlink' else 'scrub' end
      );
    end if;
  end if;
  return null;
end $$;

create or replace function public.calendar_sync_mutation_lease_outcome(
  p_company_id        uuid,
  p_connection_id     uuid,
  p_task_id           uuid,
  p_worker_id         text,
  p_pull_generation   bigint,
  p_outbox_id         uuid,
  p_outbox_generation bigint
) returns text
language plpgsql
set search_path = ''
as $$
declare
  v_connection public.calendar_connections%rowtype;
  v_outbox     public.calendar_outbox%rowtype;
begin
  -- Every mutation takes the connection serialization row first.  Outbox
  -- proof then follows connection -> link -> task -> outbox, matching attention
  -- resolution and avoiding a revoke/worker lock inversion.
  select * into v_connection
    from public.calendar_connections
   where id = p_connection_id and company_id = p_company_id
   for update;
  if not found or v_connection.status <> 'active'
     or v_connection.revoked_at is not null
     or not public.calendar_member_may_edit(
       v_connection.company_id, v_connection.user_id
     ) then
    return 'disconnected';
  end if;

  if p_pull_generation is null then
    if p_outbox_id is null or p_outbox_generation is null then
      return 'invalid_lease_proof';
    end if;
    perform 1
      from public.task_calendar_links
     where company_id = p_company_id
       and connection_id = p_connection_id
       and task_id = p_task_id
     for update;
    perform 1
      from public.tasks
     where company_id = p_company_id and id = p_task_id
     for update;
    select * into v_outbox
      from public.calendar_outbox
     where id = p_outbox_id
       and company_id = p_company_id
       and connection_id = p_connection_id
       and task_id = p_task_id
     for update;
    if not found
       or v_outbox.state <> 'leased'
       or v_outbox.lease_owner is distinct from p_worker_id
       or v_outbox.lease_expires_at is null
       or v_outbox.lease_expires_at <= now() then
      return 'lease_lost';
    end if;
    if v_outbox.generation is distinct from p_outbox_generation then
      return 'superseded';
    end if;
    return 'current';
  end if;
  if p_outbox_id is not null or p_outbox_generation is not null then
    return 'invalid_lease_proof';
  end if;
  if v_connection.pull_lease_owner is distinct from p_worker_id
     or v_connection.pull_lease_expires_at is null
     or v_connection.pull_lease_expires_at <= now() then
    return 'lease_lost';
  end if;
  if v_connection.pull_generation is distinct from p_pull_generation then
    return 'superseded';
  end if;
  return 'current';
end $$;

-- Calendars whose member lost editing before this release.
select public.calendar_begin_connection_disconnect(
         c.id, case when m.role = 'read_only' then 'unlink' else 'scrub' end
       )
  from public.calendar_connections c
  join public.company_members m
    on m.company_id = c.company_id and m.user_id = c.user_id
 where c.revoked_at is null
   and c.status <> 'disconnected'
   and m.deactivated_at is null
   and not public.calendar_member_may_edit(c.company_id, c.user_id);
