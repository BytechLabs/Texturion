-- Each run of the due and overdue reminder jobs serves every workspace in turn.
--
-- The jobs send a bounded batch per run. This picks that batch: only tasks
-- whose due time is inside the window the caller asks for, at most
-- p_per_company from one workspace, and every workspace's most urgent task
-- before anybody's second.

create index if not exists tasks_due_notice_company_idx
  on public.tasks (company_id, due_at)
  where due_notified_at is null
    and due_at is not null
    and deleted_at is null;

create index if not exists tasks_overdue_company_idx
  on public.tasks (company_id, due_at)
  where overdue_notified_at is null
    and due_at is not null
    and deleted_at is null;

create or replace function public.api_due_task_notices(
  p_kind        text,
  p_due_from    timestamptz,
  p_due_to      timestamptz,
  p_per_company integer,
  p_limit       integer
) returns table (
  id               uuid,
  company_id       uuid,
  conversation_id  uuid,
  title            text,
  due_at           timestamptz,
  assigned_user_id uuid
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_per_company < 1 or p_limit < 1 or p_limit > 1000 then
    raise exception 'task notice limits must be positive (at most 1000 per run)';
  end if;

  if p_kind = 'due' then
    return query
    select n.id, n.company_id, n.conversation_id, n.title, n.due_at, n.assigned_user_id
      from public.companies c
      cross join lateral (
        select t.id, t.company_id, t.conversation_id, t.title, t.due_at, t.assigned_user_id,
               row_number() over (order by t.due_at, t.id) as turn
          from public.tasks t
         where t.company_id = c.id
           and t.due_at between p_due_from and p_due_to
           and t.due_notified_at is null
           and t.deleted_at is null
           and t.assigned_user_id is not null
           and public.task_done_at(t) is null
         order by t.due_at, t.id
         limit p_per_company
      ) n
     where c.deleted_at is null
     order by n.turn, n.due_at, n.id
     limit p_limit;
  elsif p_kind = 'overdue' then
    return query
    select n.id, n.company_id, n.conversation_id, n.title, n.due_at, n.assigned_user_id
      from public.companies c
      cross join lateral (
        select t.id, t.company_id, t.conversation_id, t.title, t.due_at, t.assigned_user_id,
               row_number() over (order by t.due_at, t.id) as turn
          from public.tasks t
         where t.company_id = c.id
           and t.due_at between p_due_from and p_due_to
           and t.overdue_notified_at is null
           and t.deleted_at is null
           and t.assigned_user_id is not null
           and public.task_done_at(t) is null
         order by t.due_at, t.id
         limit p_per_company
      ) n
     where c.deleted_at is null
     order by n.turn, n.due_at, n.id
     limit p_limit;
  else
    raise exception 'unknown task notice kind %', p_kind;
  end if;
end $$;

revoke execute on function public.api_due_task_notices(text, timestamptz, timestamptz, integer, integer)
  from public, anon, authenticated;
grant execute on function public.api_due_task_notices(text, timestamptz, timestamptz, integer, integer)
  to service_role;
