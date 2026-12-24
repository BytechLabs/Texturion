-- When somebody leaves the crew, the visits they were booked on go with their work.
--
-- Their bookings stayed behind on a person who no longer shows in Planner, so a
-- customer who had been told a day was expecting nobody. A booking always needs a
-- person, so with nobody named to take over it goes to the owner.
--
-- Work that reopens after they left no longer points back at them either.

-- Bookings that are over still count, whoever was on them. Without them, the visit
-- would look like it starts later than the customer was told.
create or replace function public.task_visit_start(p_company_id uuid, p_task_id uuid) returns timestamptz
language sql stable set search_path = '' as $$
  with booked as (
    select b.starts_at, b.ends_at,
      b.starts_at >= lag(b.starts_at) over (order by b.starts_at) + interval '4 days' as after_gap
    from public.task_schedule_blocks b
    where b.company_id = p_company_id and b.task_id = p_task_id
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

create function public.hand_over_bookings(p_company_id uuid, p_from uuid, p_to uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_to uuid := coalesce(p_to, (select owner_user_id from public.companies where id = p_company_id));
  v_open uuid[];
  v_moved uuid[];
begin
  select array_agg(distinct b.task_id) into v_open
    from public.task_schedule_blocks b
    join public.tasks t on t.company_id = b.company_id and t.id = b.task_id
   where b.company_id = p_company_id and b.assignee_id = p_from and b.ends_at > now()
     and t.deleted_at is null and public.task_done_at(t) is null;
  if v_open is null then return 0; end if;

  -- Somebody else is already going at that time.
  delete from public.task_schedule_blocks b
   where b.company_id = p_company_id and b.assignee_id = p_from and b.ends_at > now() and b.task_id = any (v_open)
     and exists (
       select 1 from public.task_schedule_blocks o
         join public.company_members cm on cm.company_id = o.company_id and cm.user_id = o.assignee_id
        where o.company_id = b.company_id and o.task_id = b.task_id and o.assignee_id <> p_from
          and cm.deactivated_at is null and o.starts_at <= b.starts_at and o.ends_at > b.starts_at
          and (p_to is null or o.assignee_id = p_to)
     );

  with moved as (
    update public.task_schedule_blocks b set assignee_id = v_to
     where b.company_id = p_company_id and b.assignee_id = p_from and b.ends_at > now() and b.task_id = any (v_open)
    returning b.task_id
  )
  select array_agg(task_id) into v_moved from moved;
  insert into public.task_assignees (company_id, task_id, user_id)
    select distinct p_company_id, task_id, v_to from unnest(v_moved) task_id
    on conflict do nothing;
  perform public.refresh_task_visits(p_company_id, v_open, null);
  return coalesce(cardinality(v_moved), 0);
end;
$$;

revoke execute on function public.hand_over_bookings(uuid, uuid, uuid) from public, anon, authenticated;

-- A closed conversation and a finished task keep who handled them, until they reopen.
create function public.release_reopened_conversation() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (
    select 1 from public.company_members cm where cm.company_id = new.company_id
      and cm.user_id = new.assigned_user_id and cm.deactivated_at is null
  ) then
    new.assigned_user_id := null;
  end if;
  return new;
end;
$$;

create trigger conversations_release_reopened before update of closed_at on public.conversations for each row
  when (old.closed_at is not null and new.closed_at is null and new.assigned_user_id is not null)
  execute function public.release_reopened_conversation();

create function public.release_reopened_tasks() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.task_assignees a using public.tasks t
   where t.company_id = new.company_id and new.id in (t.id, t.message_id) and a.task_id = t.id
     and not exists (
       select 1 from public.company_members cm where cm.company_id = a.company_id
         and cm.user_id = a.user_id and cm.deactivated_at is null
     );
  return null;
end;
$$;

create trigger tasks_release_reopened after update of done_at on public.tasks for each row
  when (old.done_at is not null and new.done_at is null) execute function public.release_reopened_tasks();
create trigger messages_release_reopened_tasks after update of done_at on public.messages for each row
  when (old.done_at is not null and new.done_at is null) execute function public.release_reopened_tasks();

revoke execute on function public.release_reopened_conversation(), public.release_reopened_tasks()
  from public, anon, authenticated;

do $migration$
declare
  v_edit record;
  v_body text;
begin
  for v_edit in select * from (values
    ('public.offboard_member(uuid,uuid,uuid)', $old$'tasks', v_tasks$old$,
      $new$'tasks', v_tasks,
    'bookings', public.hand_over_bookings(p_company_id, v_user_id, p_reassign_to)$new$),
    ('public.api_member_holdings(uuid,uuid)', $old$    'tasks', ($old$,
      $new$    'bookings', (
      select count(*) from public.task_schedule_blocks b
        join public.tasks t on t.company_id = b.company_id and t.id = b.task_id
       where b.company_id = p_company_id and b.assignee_id = p_user_id and b.ends_at > now()
         and t.deleted_at is null and public.task_done_at(t) is null
    ),
    'tasks', ($new$)
  ) as edits(name, old_text, new_text)
  loop
    v_body := pg_get_functiondef(v_edit.name::regprocedure);
    if strpos(v_body, v_edit.old_text) = 0 then
      raise exception '% no longer has the text this changes', v_edit.name;
    end if;
    execute replace(v_body, v_edit.old_text, v_edit.new_text);
  end loop;
end $migration$;

-- Whatever people who already left were still holding.
select public.offboard_member(m.company_id, m.id) from public.company_members m
 where m.deactivated_at is not null and m.role <> 'owner';
