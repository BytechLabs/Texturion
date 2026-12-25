-- Everybody booked on a visit hears that it starts soon, and hears once more when
-- it is over and the task isn't done.

alter table public.task_schedule_blocks
  add column start_notified_at timestamptz,
  add column end_notified_at timestamptz;

comment on column public.task_schedule_blocks.start_notified_at is
  'When the person was told this visit starts soon. Cleared when it moves or changes hands.';
comment on column public.task_schedule_blocks.end_notified_at is
  'When the person was asked about a visit that ended with its task still open. Cleared when it moves or changes hands.';

create index task_schedule_blocks_start_notice_idx on public.task_schedule_blocks (starts_at)
  where start_notified_at is null and assignee_id is not null;
create index task_schedule_blocks_end_notice_idx on public.task_schedule_blocks (ends_at)
  where end_notified_at is null and assignee_id is not null;

create function public.rearm_visit_notices() returns trigger
language plpgsql set search_path to '' as $$
begin
  if tg_op = 'UPDATE' and (old.assignee_id, old.starts_at, old.ends_at)
    is not distinct from (new.assignee_id, new.starts_at, new.ends_at) then return new; end if;
  -- Booking somebody this close to the start tells them already.
  new.start_notified_at := case when new.starts_at <= now() + interval '45 minutes' then now() end;
  -- Work written down after it was done needs no question.
  new.end_notified_at := case when new.ends_at <= now() then now() end;
  return new;
end $$;

create trigger task_schedule_blocks_rearm_notices
  before insert or update of assignee_id, starts_at, ends_at on public.task_schedule_blocks
  for each row execute function public.rearm_visit_notices();

-- Stamps what it returns, so two overlapping runs can't both tell somebody.
create function public.claim_visit_notices(p_now timestamptz, p_limit integer default 200)
returns table (kind text, company_id uuid, task_id uuid, user_id uuid, starts_at timestamptz,
  title text, address text, conversation_id uuid, timezone text)
language sql set search_path to '' as $$
  with starting as (
    select b.id from public.task_schedule_blocks b
      join public.tasks t on t.company_id = b.company_id and t.id = b.task_id
      join public.company_members cm on cm.company_id = b.company_id and cm.user_id = b.assignee_id
     where b.start_notified_at is null and b.starts_at > p_now - interval '10 minutes'
       and b.starts_at <= p_now + interval '30 minutes'
       and t.deleted_at is null and public.task_done_at(t) is null and cm.deactivated_at is null
     order by b.starts_at limit p_limit for update of b skip locked
  ), over as (
    select b.id from public.task_schedule_blocks b
      join public.tasks t on t.company_id = b.company_id and t.id = b.task_id
      join public.company_members cm on cm.company_id = b.company_id and cm.user_id = b.assignee_id
     where b.end_notified_at is null and b.ends_at >= p_now - interval '2 hours'
       and b.ends_at <= p_now - interval '15 minutes'
       and t.deleted_at is null and public.task_done_at(t) is null and cm.deactivated_at is null
       -- A task with more visits to come isn't meant to be done yet.
       and not exists (select 1 from public.task_schedule_blocks later
         where later.company_id = b.company_id and later.task_id = b.task_id and later.ends_at > b.ends_at)
       -- The overdue alert asks the same thing.
       and (t.overdue_notified_at is null or t.overdue_notified_at < b.starts_at)
     order by b.ends_at limit p_limit for update of b skip locked
  ), claimed as (
    update public.task_schedule_blocks b
       set start_notified_at = case when b.id in (select s.id from starting s) then p_now else b.start_notified_at end,
           end_notified_at = case when b.id in (select o.id from over o) then p_now else b.end_notified_at end
     where b.id in (select s.id from starting s union select o.id from over o)
    returning b.*
  )
  select case when c.end_notified_at = p_now then 'over' else 'starting' end, c.company_id, c.task_id, c.assignee_id,
    c.starts_at, t.title, public.dispatch_address(t), t.conversation_id, co.timezone
    from claimed c
    join public.tasks t on t.company_id = c.company_id and t.id = c.task_id
    join public.companies co on co.id = c.company_id
   order by c.starts_at, c.task_id, c.assignee_id
$$;

revoke all on function public.claim_visit_notices(timestamptz, integer) from public, anon, authenticated;
grant execute on function public.claim_visit_notices(timestamptz, integer) to service_role;
revoke all on function public.rearm_visit_notices() from public, anon, authenticated;
