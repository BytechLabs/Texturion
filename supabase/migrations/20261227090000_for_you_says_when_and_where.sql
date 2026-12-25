-- For you says when each task is, where, and for whom.
--
-- It read only exact due times and the reader's own bookings. A task due "on
-- Friday" had no date and was never late, and a visit a teammate is going to
-- looked like a task with nothing planned.

create index tasks_company_due_on_idx on public.tasks (company_id, due_on)
  where deleted_at is null and due_on is not null;

do $migration$
declare
  v_name constant regprocedure := 'public.api_for_you_by_line(uuid,uuid,timestamptz,integer,uuid[],uuid)';
  v_body text := pg_get_functiondef(v_name);
  v_edit record;
begin
  for v_edit in select * from (values
    ($old$  selected_line as ($old$,
     $new$  clock as (
    select c.timezone, (p_now at time zone c.timezone)::date as today
    from public.companies c where c.id = p_company_id
  ),
  selected_line as ($new$),

    -- A teammate's late task.
    ($old$      and t.due_at is not null
      and t.due_at < p_now
  ),$old$,
     $new$      and (t.due_at < p_now or t.due_on < (select today from clock))
  ),$new$),

    -- My tasks. My own visit comes before a teammate's, and a visit still to
    -- come is the task's date whatever its due date says.
    ($old$           t.assigned_user_id, t.due_at, t.created_at,$old$,
     $new$           t.assigned_user_id, t.due_at, t.due_on, t.created_at,$new$),
    ($old$           (t.due_at is not null and t.due_at < p_now) as overdue,
           booking.starts_at as scheduled_at
    from public.tasks t
    left join lateral (
      select b.starts_at from public.task_schedule_blocks b
       where b.company_id = t.company_id and b.task_id = t.id and b.assignee_id = p_user_id
         and b.ends_at > p_now
       order by b.starts_at limit 1
    ) booking on true$old$,
     $new$           coalesce(t.due_at < p_now, t.due_on < clock.today, false) as overdue,
           case when booking.assignee_id = p_user_id then booking.starts_at end as scheduled_at,
           case when booking.assignee_id <> p_user_id then booking.starts_at end as teammate_at,
           booking.assignee_id as going_id,
           coalesce(booking.starts_at, t.due_at, (t.due_on + 1)::timestamp at time zone clock.timezone) as next_at
    from public.tasks t
    cross join clock
    left join lateral (
      select b.starts_at, b.assignee_id
        from public.task_schedule_blocks b
        join public.company_members cm on cm.company_id = b.company_id and cm.user_id = b.assignee_id
       where b.company_id = t.company_id and b.task_id = t.id
         and b.ends_at > p_now and cm.deactivated_at is null
       order by (b.assignee_id = p_user_id) desc, b.starts_at limit 1
    ) booking on true$new$),
    ($old$    select * from my_tasks_all
    order by overdue desc, least(scheduled_at, due_at) asc nulls last, created_at asc, id asc
    limit greatest(p_limit, 0)$old$,
     $new$    select t.*, going.display_name as teammate_name, place.customer, place.address
    from (
      select * from my_tasks_all
      order by next_at asc nulls last, created_at asc, id asc
      limit greatest(p_limit, 0)
    ) t
    left join public.profiles going on going.user_id = t.going_id
    -- Who and where is the customer's, so a number I can't see hides it too.
    left join lateral (
      select coalesce(linked.name, texted.name) as customer, k.addr_street as address
        from public.tasks k
        left join public.conversations hc on hc.id = k.conversation_id
        left join public.contacts linked on linked.id = k.contact_id
        left join public.contacts texted on texted.id = hc.contact_id
       where k.id = t.id
         and (p_hidden_number_ids is null or hc.phone_number_id is null
              or not (hc.phone_number_id = any(p_hidden_number_ids)))
    ) place on true$new$),
    ($old$               'assigned_user_id', t.assigned_user_id, 'due_at', t.due_at,
               'overdue', t.overdue, 'calendar_hold', t.calendar_hold,
               'scheduled_at', t.scheduled_at)
               order by t.overdue desc, least(t.scheduled_at, t.due_at) asc nulls last, t.created_at asc, t.id asc)$old$,
     $new$               'assigned_user_id', t.assigned_user_id, 'due_at', t.due_at, 'due_on', t.due_on,
               'overdue', t.overdue, 'calendar_hold', t.calendar_hold,
               'scheduled_at', t.scheduled_at,
               'teammate_visit', case when t.teammate_at is not null then
                 jsonb_build_object('name', nullif(t.teammate_name, ''), 'starts_at', t.teammate_at) end,
               'customer', t.customer, 'address', t.address)
               order by t.next_at asc nulls last, t.created_at asc, t.id asc)$new$),

    -- Unassigned tasks.
    ($old$           t.due_at, t.created_at,
           (t.due_at is not null and t.due_at < p_now) as overdue,
           booking.starts_at as scheduled_at
    from public.tasks t
    left join lateral ($old$,
     $new$           t.due_at, t.due_on, t.created_at, t.addr_street as address,
           t.contact_id,
           coalesce(t.due_at < p_now, t.due_on < clock.today, false) as overdue,
           booking.starts_at as scheduled_at,
           coalesce(booking.starts_at, t.due_at, (t.due_on + 1)::timestamp at time zone clock.timezone) as next_at
    from public.tasks t
    cross join clock
    left join lateral ($new$),
    ($old$    select * from triage_tasks_all
    order by overdue desc, least(scheduled_at, due_at) asc nulls last, created_at asc, id asc
    limit greatest(p_limit, 0)$old$,
     $new$    select t.*, coalesce(linked.name, texted.name) as customer
    from (
      select * from triage_tasks_all
      order by next_at asc nulls last, created_at asc, id asc
      limit greatest(p_limit, 0)
    ) t
    left join public.conversations hc on hc.id = t.conversation_id
    left join public.contacts linked on linked.id = t.contact_id
    left join public.contacts texted on texted.id = hc.contact_id$new$),
    ($old$                 'due_at', t.due_at, 'overdue', t.overdue, 'scheduled_at', t.scheduled_at)
                 order by t.overdue desc, least(t.scheduled_at, t.due_at) asc nulls last, t.created_at asc, t.id asc)$old$,
     $new$                 'due_at', t.due_at, 'due_on', t.due_on, 'overdue', t.overdue, 'scheduled_at', t.scheduled_at,
                 'customer', t.customer, 'address', t.address)
                 order by t.next_at asc nulls last, t.created_at asc, t.id asc)$new$)
  ) as edits(old_text, new_text)
  loop
    if strpos(v_body, v_edit.old_text) = 0 then
      raise exception 'api_for_you_by_line no longer has: %', v_edit.old_text;
    end if;
    v_body := replace(v_body, v_edit.old_text, v_edit.new_text);
  end loop;
  execute v_body;
end $migration$;
