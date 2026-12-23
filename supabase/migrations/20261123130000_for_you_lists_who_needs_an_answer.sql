-- For you lists the customers who need an answer.
--
-- "Waiting on you" held every open conversation assigned to a member, including
-- the ones they had answered and the ones marked "Waiting on them", and it put
-- those above unread customers. "Unassigned" kept a conversation until somebody
-- took it, answered or not, so a person working alone never saw it empty. And
-- every unread conversation was listed twice, once under each heading.
--
-- A conversation is now on the list while the customer had the last word (a text
-- or a missed call), while it is unread, or while a teammate's task on it is
-- late. Answering takes it off. The next text or missed call puts it back.

-- ---------------------------------------------------------------------------
-- Who had the last word, kept beside the stored unread state (#698) because the
-- same message triggers already write that row. Notes, reactions and automatic
-- texts are nobody's last word.
-- ---------------------------------------------------------------------------

alter table public.conversation_unread_basis
  add column customer_said_at timestamptz,
  add column crew_said_at timestamptz;

comment on column public.conversation_unread_basis.customer_said_at is
  'The newest undeleted text from the customer, reactions left out.';
comment on column public.conversation_unread_basis.crew_said_at is
  'The newest undeleted text somebody on the team sent, automatic ones left out.';

create function public.unread_basis_add(p_message public.messages)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.conversation_unread_basis as b
    (conversation_id, company_id, latest_at, latest_by, other_at,
     customer_said_at, crew_said_at)
  values (p_message.conversation_id, p_message.company_id, p_message.created_at,
          p_message.sent_by_user_id, null,
          case when p_message.direction = 'inbound' and p_message.reaction_to_message_id is null
               then p_message.created_at end,
          case when p_message.direction = 'outbound' and not p_message.automated
               then p_message.created_at end)
  on conflict (conversation_id) do update set
    latest_at = greatest(excluded.latest_at, b.latest_at),
    latest_by = case when excluded.latest_at >= b.latest_at then excluded.latest_by else b.latest_by end,
    other_at = case
      -- The new message is the newest: the old newest becomes "somebody else's"
      -- when the sender changed, and stays what it was when it did not.
      when excluded.latest_at >= b.latest_at then
        case when excluded.latest_by is distinct from b.latest_by
             then b.latest_at else b.other_at end
      -- An older message only matters if it is by someone other than the newest
      -- sender and newer than the other we already hold.
      when excluded.latest_by is distinct from b.latest_by
           and excluded.latest_at > coalesce(b.other_at, '-infinity'::timestamptz)
        then excluded.latest_at
      else b.other_at
    end,
    customer_said_at = greatest(excluded.customer_said_at, b.customer_said_at),
    crew_said_at = greatest(excluded.crew_said_at, b.crew_said_at);
$$;

create or replace function public.unread_basis_refresh(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company uuid;
  v_at      timestamptz;
  v_by      uuid;
  v_other   timestamptz;
begin
  select c.company_id into v_company
    from public.conversations c where c.id = p_conversation_id;
  if not found then
    return;                  -- the conversation is going; the cascade has the row
  end if;

  -- The lock first. A message inserted by a transaction that has not committed
  -- holds this row, so we wait for it and the reads below see it; one that
  -- arrives after waits for us and folds itself in over what we write.
  insert into public.conversation_unread_basis as b
    (conversation_id, company_id, latest_at, latest_by, other_at)
  values (p_conversation_id, v_company, '-infinity'::timestamptz, null, null)
  on conflict (conversation_id) do update set company_id = excluded.company_id;

  select m.created_at, m.sent_by_user_id into v_at, v_by
    from public.messages m
   where m.conversation_id = p_conversation_id and m.deleted_at is null
   order by m.created_at desc
   limit 1;
  if not found then
    delete from public.conversation_unread_basis
     where conversation_id = p_conversation_id;
    return;
  end if;

  select m.created_at into v_other
    from public.messages m
   where m.conversation_id = p_conversation_id and m.deleted_at is null
     and m.sent_by_user_id is distinct from v_by
   order by m.created_at desc
   limit 1;

  update public.conversation_unread_basis
     set latest_at = v_at, latest_by = v_by, other_at = v_other,
         customer_said_at = (
           select m.created_at from public.messages m
            where m.conversation_id = p_conversation_id and m.deleted_at is null
              and m.direction = 'inbound' and m.reaction_to_message_id is null
            order by m.created_at desc limit 1),
         crew_said_at = (
           select m.created_at from public.messages m
            where m.conversation_id = p_conversation_id and m.deleted_at is null
              and m.direction = 'outbound' and not m.automated
            order by m.created_at desc limit 1)
   where conversation_id = p_conversation_id;
end;
$$;

-- Could taking this message away change the state? Only if it is as new as one
-- of the timestamps kept.
create or replace function public.unread_basis_may_change(
  p_conversation_id uuid,
  p_at timestamptz
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.conversation_unread_basis b
     where b.conversation_id = p_conversation_id
       and (p_at >= coalesce(b.other_at, b.latest_at)
         or p_at in (b.customer_said_at, b.crew_said_at)));
$$;

create or replace function public.messages_unread_basis_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.unread_basis_add(new);
  return null;
end;
$$;

create or replace function public.messages_unread_basis_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.conversation_id is distinct from new.conversation_id then
    perform public.unread_basis_refresh(old.conversation_id);
    perform public.unread_basis_refresh(new.conversation_id);
  elsif old.deleted_at is not null and new.deleted_at is null then
    -- Restored: it is a message again, folded in like an arriving one.
    perform public.unread_basis_add(new);
  elsif old.deleted_at is null and new.deleted_at is not null then
    if public.unread_basis_may_change(old.conversation_id, old.created_at) then
      perform public.unread_basis_refresh(old.conversation_id);
    end if;
  elsif new.deleted_at is null then
    -- Still undeleted, but its sender or its time moved.
    perform public.unread_basis_refresh(new.conversation_id);
  end if;
  return null;
end;
$$;

drop function public.unread_basis_add(uuid, uuid, timestamptz, uuid);

revoke all on function public.unread_basis_add(public.messages) from public, anon, authenticated;

update public.conversation_unread_basis b
   set customer_said_at = said.customer_at,
       crew_said_at = said.crew_at
  from (
    select m.conversation_id,
           max(m.created_at) filter (
             where m.direction = 'inbound' and m.reaction_to_message_id is null) as customer_at,
           max(m.created_at) filter (
             where m.direction = 'outbound' and not m.automated) as crew_at
      from public.messages m
     where m.deleted_at is null
     group by m.conversation_id
  ) said
 where said.conversation_id = b.conversation_id;

-- The newest call in a conversation, without sorting its calls. Read once per
-- open conversation below.
create index calls_last_word_idx
  on public.calls (conversation_id, (coalesce(answered_at, started_at)) desc)
  where conversation_id is not null and deleted_at is null;

create or replace function public.api_for_you_by_line(p_company_id uuid, p_user_id uuid, p_now timestamp with time zone, p_limit integer, p_hidden_number_ids uuid[], p_phone_number_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
-- #698: plpgsql, not sql, so the plan is kept between calls. A SQL function is
-- planned again on every call, and this query's planning was a third of its time.
begin
  return (

  with
  selected_line as (
    select id from public.phone_numbers
    where id = p_phone_number_id and company_id = p_company_id and status = 'active'
      and (p_hidden_number_ids is null or not (id = any(p_hidden_number_ids)))
  ),
  conv as (
    select c.id, c.status, c.contact_id, c.assigned_user_id, c.last_message_at,
           c.unread_mine
    -- #698: two branches, mine and unassigned, so each is an exact index
    -- condition.
    from (
      -- #698: the stored unread state, looked up by primary key for each of the
      -- member's own rows (a correlated probe, so its cost follows the member's
      -- conversations and never the size of the table). A row somebody else owns
      -- never uses the answer, so it is not read.
      select k.id, k.status, k.contact_id, k.assigned_user_id,
             k.last_message_at, k.phone_number_id,
             coalesce((
             select case when b.latest_by is distinct from p_user_id
                         then b.latest_at else b.other_at end
                    > coalesce(r.last_read_at, '-infinity'::timestamptz)
               from public.conversation_unread_basis b
               left join public.conversation_reads r
                 on r.conversation_id = b.conversation_id and r.user_id = p_user_id
              where b.conversation_id = k.id), false) as unread_mine
        from public.conversations k
       where k.company_id = p_company_id
         and k.is_spam = false
         and k.closed_at is null
         and k.assigned_user_id = p_user_id
      union all
      select k.id, k.status, k.contact_id, k.assigned_user_id,
             k.last_message_at, k.phone_number_id,
             false as unread_mine
        from public.conversations k
       where k.company_id = p_company_id
         and k.is_spam = false
         and k.closed_at is null
         and k.assigned_user_id is null
    ) c
    where
      -- #106: conversation sections still hide conversations on hidden numbers.
      (p_hidden_number_ids is null
           or c.phone_number_id is null
           or not (c.phone_number_id = any(p_hidden_number_ids)))
      and (p_phone_number_id is null or c.phone_number_id = (select id from selected_line))
      -- #293: a thread I deferred is not work waiting on me TODAY. The focus
      -- queue is the surface that tells a crew what needs them, and a queue
      -- where half the items are not actionable today trains people to stop
      -- trusting the count — alert fatigue (#244) arriving through a different
      -- door. One anti-join in the CTE every section reads from, so
      -- waiting_on_you, unread and triage cannot disagree about it.
      --
      -- Scoped to p_user_id, so a colleague's deferral neither hides the thread
      -- from me nor lands on my queue. Computed from `until`, so a thread whose
      -- moment has passed is back with nothing needing to run first.
      and not exists (
        select 1
          from public.conversation_snoozes s
         where s.conversation_id = c.id
           and s.user_id = p_user_id
           and s.until > now())
  ),
  -- #293: follow-up reminders that have COME DUE. `until <= now()` is the
  -- whole mechanism — the same computed expiry the deferral uses, read from
  -- the other side. Nothing runs to fire one, so nothing can run late.
  --
  -- "If they haven't replied" needs no clause here at all: the inbound trigger
  -- deletes the row the moment a customer texts, so a reminder that survives to
  -- its due time is BY CONSTRUCTION one they never answered.
  due_follow_ups as (
    select s.conversation_id, s.until, s.note
    from public.conversation_snoozes s
    where s.company_id = p_company_id
      and s.user_id = p_user_id
      and s.kind = 'follow_up'
      and s.until <= now()
      and (p_phone_number_id is null or exists (
        select 1 from public.conversations c
        where c.id = s.conversation_id and c.company_id = p_company_id
          and c.deleted_at is null
          and c.phone_number_id = (select id from selected_line)
      ))
  ),
  follow_ups as (
    -- Unread is read for the rows that survive. It is shown here and never
    -- filtered or sorted on, so it belongs after the limit.
    select p.*, coalesce((
             select case when b.latest_by is distinct from p_user_id
                         then b.latest_at else b.other_at end
                    > coalesce(r.last_read_at, '-infinity'::timestamptz)
               from public.conversation_unread_basis b
               left join public.conversation_reads r
                 on r.conversation_id = b.conversation_id and r.user_id = p_user_id
              where b.conversation_id = p.conversation_id), false) as unread
    from (
      select f.conversation_id, f.until, f.note,
             c.status, c.contact_id, c.last_message_at
      from due_follow_ups f
      join conv c on c.id = f.conversation_id
      order by f.until asc, f.conversation_id asc
      limit greatest(p_limit, 0)
    ) p
  ),
  -- A teammate's late task on a conversation. This member's own late task is
  -- already in my_tasks, and listing its conversation too would count it twice.
  conv_overdue_task as (
    select distinct t.conversation_id
    from public.tasks t
    where t.company_id = p_company_id
      and not exists (
        select 1 from public.task_assignees mine
         where mine.task_id = t.id and mine.user_id = p_user_id)
      and t.deleted_at is null
      and public.task_done_at(t) is null
      and (p_phone_number_id is null or t.source_line_id = (select id from selected_line))
      and t.due_at is not null
      and t.due_at < p_now
  ),
  -- The one place that decides whether a conversation needs this member: they
  -- have not read it, the customer had the last word, or a teammate's task on it
  -- is late.
  -- Every section and total below reads this, so they cannot disagree.
  needs_me as (
    select c.*, late.conversation_id is not null as has_overdue_task
    from conv c
    left join conv_overdue_task late
      on late.conversation_id = c.id and c.assigned_user_id = p_user_id
    left join lateral (
      select b.customer_said_at, b.crew_said_at
        from public.conversation_unread_basis b
       where b.conversation_id = c.id
       limit 1
    ) said on true
    left join lateral (
      select coalesce(k.answered_at, k.started_at) as at, k.outcome <> 'answered'
               and k.direction = 'inbound' as missed
        from public.calls k
       where k.conversation_id = c.id
         and k.deleted_at is null
         and ((k.direction = 'inbound' and k.outcome in ('answered', 'missed', 'voicemail'))
           or (k.direction = 'outbound' and k.answered_by_user_id is not null
               and (k.outcome = 'answered' or k.forward_seconds >= 10)))
       order by coalesce(k.answered_at, k.started_at) desc
       limit 1
    ) call on true
    cross join lateral (
      select greatest(said.customer_said_at, case when call.missed then call.at end) as customer_at,
             greatest(said.crew_said_at, case when not call.missed then call.at end) as crew_at
    ) last
    where c.unread_mine
       or late.conversation_id is not null
       -- "Waiting on them" was pressed after whatever the customer had said: a
       -- new text or missed call takes the mark off.
       or (c.status <> 'waiting' and last.customer_at > coalesce(last.crew_at, '-infinity'))
       -- A new lead with neither a text nor a call yet.
       or (c.status = 'new' and last.customer_at is null and last.crew_at is null)
  ),
  conv_totals as (
    select
      count(*) filter (where n.assigned_user_id = p_user_id) as waiting_on_you,
      count(*) filter (where n.assigned_user_id is null)     as triage_conversations,
      count(*)                                               as distinct_conversations
    from needs_me n
  ),
  waiting_on_you as (
    select n.id, n.status, n.contact_id, n.assigned_user_id,
           n.last_message_at, n.unread_mine as unread, n.has_overdue_task,
           case
             when n.has_overdue_task then 0
             when n.unread_mine      then 1
             else 2
           end as urgency
    from needs_me n
    where n.assigned_user_id = p_user_id
    order by urgency asc, n.last_message_at desc, n.id desc
    limit greatest(p_limit, 0)
  ),
  -- #107: my_tasks is GLOBAL — no hidden-number filter (title + ids only).
  -- #306: split into an unlimited base and a limited presentation slice, so
  -- the total and the rows are the same query answered twice rather than two
  -- predicates that can drift.
  my_tasks_all as (
    -- #417: the task stays (it is this member's own work, and #107 keeps tasks
    -- global), but the TITLE is redacted when its conversation sits on a number
    -- this member is denied — the default title is the customer's message.
    select t.id,
           case
             when p_hidden_number_ids is not null
              and exists (
                    select 1 from public.conversations hc
                     where hc.id = t.conversation_id
                       and hc.phone_number_id = any(p_hidden_number_ids))
             then 'Task on a number you don''t have access to'
             else t.title
           end as title,
           t.conversation_id, t.message_id,
           t.assigned_user_id, t.due_at, t.created_at,
           exists (
             select 1 from public.task_calendar_links l
              where l.company_id = t.company_id and l.task_id = t.id
                and l.link_state in ('event_removed', 'refused')
           ) as calendar_hold,
           (t.due_at is not null and t.due_at < p_now) as overdue
    from public.tasks t
    where t.company_id = p_company_id
      and t.deleted_at is null
      and exists (select 1 from public.task_assignees tas where tas.task_id = t.id and tas.user_id = p_user_id and tas.company_id = p_company_id)
      and public.task_done_at(t) is null
      and (p_phone_number_id is null or t.source_line_id = (select id from selected_line))
  ),
  my_tasks as (
    select * from my_tasks_all
    order by overdue desc, due_at asc nulls last, created_at asc, id asc
    limit greatest(p_limit, 0)
  ),
  triage_convs as (
    -- THE ONE THAT MATTERED: unclaimed work is the whole workspace, and its
    -- unread flag is shown rather than filtered on, so it waits for the limit.
    select p.*, coalesce((
             select case when b.latest_by is distinct from p_user_id
                         then b.latest_at else b.other_at end
                    > coalesce(r.last_read_at, '-infinity'::timestamptz)
               from public.conversation_unread_basis b
               left join public.conversation_reads r
                 on r.conversation_id = b.conversation_id and r.user_id = p_user_id
              where b.conversation_id = p.id), false) as unread
    from (
    select c.id, c.status, c.contact_id, c.last_message_at
    from needs_me c
    -- #106: the hidden-number filter is already in `conv`, so a restricted
    -- member sees unclaimed work only on numbers they can access.
    where c.assigned_user_id is null
    order by c.last_message_at desc, c.id desc
    limit greatest(p_limit, 0)
    ) p
  ),
  -- #416: every member reads this and a member can be restricted, so it needs
  -- the hidden-number filter.
  triage_tasks_all as (
    select t.id, t.title, t.conversation_id, t.message_id,
           t.due_at, t.created_at,
           (t.due_at is not null and t.due_at < p_now) as overdue
    from public.tasks t
    where t.company_id = p_company_id
      and t.deleted_at is null
      and t.assigned_user_id is null
      and public.task_done_at(t) is null
      and (p_phone_number_id is null or t.source_line_id = (select id from selected_line))
      -- #106: unclaimed work on a number this member is denied is not theirs
      -- to claim, so it is hidden outright. (Their OWN assigned task keeps its
      -- row with a redacted title — #417 — because hiding somebody's own job
      -- from them helps nobody. Unclaimed work they cannot act on is noise.)
      and (p_hidden_number_ids is null or not exists (
             select 1 from public.conversations hc
              where hc.id = t.conversation_id
                and hc.phone_number_id = any(p_hidden_number_ids)))
  ),
  triage_tasks as (
    select * from triage_tasks_all
    order by overdue desc, due_at asc nulls last, created_at asc, id asc
    limit greatest(p_limit, 0)
  ),
  text_alerts as (
    select c.id as conversation_id, c.contact_id, c.contact_phone_e164,
           a.kind, a.occurred_at
      from public.conversations c
      cross join lateral (values
        ('opt_out_hint', c.opt_out_hint_at),
        ('text_failed', c.last_outbound_failed_at)
      ) as a(kind, occurred_at)
     where c.company_id = p_company_id and c.deleted_at is null and not c.is_spam
       and (c.opt_out_hint_at is not null or c.last_outbound_failed_at is not null)
       and a.occurred_at is not null
       and (p_hidden_number_ids is null or c.phone_number_id is null
            or not (c.phone_number_id = any(p_hidden_number_ids)))
      and (p_phone_number_id is null or c.phone_number_id = (select id from selected_line))
       and (
         (a.kind = 'opt_out_hint'
          and (c.assigned_user_id is null or c.assigned_user_id = p_user_id)
          and exists (
            select 1 from public.company_members cm
             where cm.company_id = p_company_id and cm.user_id = p_user_id
               and cm.deactivated_at is null and cm.role <> 'read_only'
          ))
         or
         (a.kind = 'text_failed'
          and not exists (
            select 1 from public.conversation_reads r
             where r.conversation_id = c.id and r.user_id = p_user_id
               and r.last_read_at >= a.occurred_at
          )
          and exists (
            select 1 from public.messages m
             where m.company_id = p_company_id and m.conversation_id = c.id
               and m.direction = 'outbound' and m.status = 'failed'
               and m.sent_by_user_id = p_user_id and m.automated = false
               and m.updated_at >= a.occurred_at and m.deleted_at is null
          ))
       )
  ),
  text_alerts_page as (
    select * from text_alerts
     order by kind, occurred_at desc, conversation_id
     limit greatest(p_limit, 0)
  ),
  contact_map as (
    select ct.id,
           jsonb_build_object('id', ct.id, 'name', ct.name,
                              'phone_e164', ct.phone_e164) as j
    from public.contacts ct
    where ct.company_id = p_company_id
      and ct.id in (
        select contact_id from follow_ups
        union
        select contact_id from waiting_on_you
        union select contact_id from triage_convs)
  )
  select jsonb_build_object(
    'text_alerts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'conversation_id', a.conversation_id, 'kind', a.kind,
        'contact', jsonb_build_object('id', ct.id, 'name', ct.name,
                                     'phone_e164', a.contact_phone_e164))
        order by a.kind, a.occurred_at desc, a.conversation_id)
        from text_alerts_page a
        join public.contacts ct on ct.id = a.contact_id and ct.company_id = p_company_id
    ), '[]'::jsonb),
    'waiting_on_you', coalesce((
      select jsonb_agg(jsonb_build_object(
               'conversation_id', w.id, 'status', w.status,
               'contact', cm.j, 'assigned_user_id', w.assigned_user_id,
               'last_message_at', w.last_message_at, 'unread', w.unread,
               'has_overdue_task', w.has_overdue_task, 'urgency', w.urgency)
               order by w.urgency asc, w.last_message_at desc, w.id desc)
      from waiting_on_you w left join contact_map cm on cm.id = w.contact_id),
      '[]'::jsonb),
    'my_tasks', coalesce((
      select jsonb_agg(jsonb_build_object(
               'task_id', t.id, 'title', t.title,
               'conversation_id', t.conversation_id, 'message_id', t.message_id,
               'assigned_user_id', t.assigned_user_id, 'due_at', t.due_at,
               'overdue', t.overdue, 'calendar_hold', t.calendar_hold)
               order by t.overdue desc, t.due_at asc nulls last, t.created_at asc, t.id asc)
      from my_tasks t), '[]'::jsonb),
    -- Always empty: an unread conversation is in waiting_on_you. The key stays
    -- because the phone apps already installed expect it.
    'unread', '[]'::jsonb,
    -- #293: "a quote with no answer is the most valuable thing in the business
    -- to be reminded about". Its own section rather than folded into
    -- waiting_on_you, because the reason differs and the reason is the point —
    -- this is not "you have not answered them", it is "they have not answered
    -- you, and you asked to be told".
    'follow_ups', coalesce((
      select jsonb_agg(jsonb_build_object(
               'conversation_id', f.conversation_id, 'status', f.status,
               'contact', cm.j, 'last_message_at', f.last_message_at,
               'unread', f.unread, 'due_at', f.until, 'note', f.note)
               order by f.until asc, f.conversation_id asc)
      from follow_ups f left join contact_map cm on cm.id = f.contact_id),
      '[]'::jsonb),
    'triage', jsonb_build_object(
      'conversations', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'conversation_id', tc.id, 'status', tc.status, 'contact', cm.j,
                 'last_message_at', tc.last_message_at, 'unread', tc.unread)
                 order by tc.last_message_at desc, tc.id desc)
        from triage_convs tc left join contact_map cm on cm.id = tc.contact_id),
        '[]'::jsonb),
      'tasks', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'task_id', t.id, 'title', t.title,
                 'conversation_id', t.conversation_id, 'message_id', t.message_id,
                 'due_at', t.due_at, 'overdue', t.overdue)
                 order by t.overdue desc, t.due_at asc nulls last, t.created_at asc, t.id asc)
        from triage_tasks t), '[]'::jsonb)
    ),
    -- #306: what each section ACTUALLY holds, independent of the 20 returned.
    -- `distinct_work` is the headline number and is the only one a client
    -- should render as "N things need you" — the per-section totals overlap.
    'totals', (
      select jsonb_build_object(
        'waiting_on_you', ct.waiting_on_you,
        'my_tasks', (select count(*) from my_tasks_all),
        'unread', 0,
        'triage_conversations', ct.triage_conversations,
        'triage_tasks', (select count(*) from triage_tasks_all),
        'follow_ups', (select count(*) from due_follow_ups),
        'distinct_work',
          ct.distinct_conversations
          + (select count(distinct a.conversation_id) from text_alerts a
              where not exists (
                select 1 from needs_me n where n.id = a.conversation_id
              ) and not exists (
                select 1 from due_follow_ups f where f.conversation_id = a.conversation_id
              ))
          + (select count(*) from my_tasks_all)
          + (select count(*) from triage_tasks_all)
          -- Only the ones no other lens already counted: a due follow-up on a
          -- thread that is also unread and assigned to me is ONE thing needing
          -- me, and `distinct_work` is the number a client renders as "N things
          -- need you".
          + (select count(*) from due_follow_ups f
              where not exists (
                select 1 from needs_me n where n.id = f.conversation_id)))
      from conv_totals ct)
  )
  );
end;
$function$;

create or replace function public.update_lead_response_clock_from_call()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  response_at timestamptz := coalesce(new.answered_at, new.started_at);
begin
  if new.conversation_id is null or new.deleted_at is not null then
    return new;
  end if;

  if (new.direction = 'inbound' and new.outcome = 'answered')
     or (new.direction = 'outbound' and new.answered_by_user_id is not null
         and (new.outcome = 'answered' or new.forward_seconds >= 10)) then
    update public.conversations
       set awaiting_reply_since = null, chase_level = 0
     where company_id = new.company_id and id = new.conversation_id
       and awaiting_reply_since <= response_at;
    return new;
  end if;

  if new.direction = 'inbound' and new.outcome in ('missed', 'voicemail') then
    if tg_op = 'UPDATE' and old.conversation_id = new.conversation_id
       and old.outcome in ('missed', 'voicemail') then
      return new;
    end if;

    -- The customer got in touch again, so nobody is waiting on them any more:
    -- the same step a new text takes (thread_inbound_message).
    update public.conversations
       set status = 'open'
     where company_id = new.company_id and id = new.conversation_id
       and status = 'waiting' and deleted_at is null and not is_spam;

    update public.conversations c
       set awaiting_reply_since = new.started_at, chase_level = 0
     where c.company_id = new.company_id and c.id = new.conversation_id
       and c.status = 'new' and c.deleted_at is null and c.closed_at is null
       and not c.is_spam and c.awaiting_reply_since is null
       and not exists (
         select 1 from public.messages m
          where m.company_id = new.company_id and m.conversation_id = c.id
            and m.direction = 'outbound' and not m.automated and m.deleted_at is null
            and m.created_at >= new.started_at
       )
       and not exists (
         select 1 from public.calls k
          where k.company_id = new.company_id and k.conversation_id = c.id
            and k.id <> new.id and k.deleted_at is null
            and coalesce(k.answered_at, k.started_at) >= new.started_at
            and (
              (k.direction = 'inbound' and k.outcome = 'answered')
              or (k.direction = 'outbound' and k.answered_by_user_id is not null
                  and (k.outcome = 'answered' or k.forward_seconds >= 10))
            )
       );
  end if;

  return new;
end $function$;
