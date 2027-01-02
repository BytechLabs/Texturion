-- Somebody who stops answering customers hands their open work on (D348).
--
-- Taking a person off the team moved their open conversations, tasks and booked visits to
-- somebody else. Making them "View only" or "Bookkeeper" left everything with them. Both
-- move the same work now, so the moving is one function.

-- Whoever takes over works here and may answer customers. Nobody is an answer too: then the crew sees it.
create function public.may_take_over(p_company_id uuid, p_from uuid, p_to uuid) returns boolean
    language sql stable security definer
    set search_path to ''
    as $$
  select p_to is null or (p_to <> p_from and exists (
    select 1 from public.company_members m
     where m.company_id = p_company_id and m.user_id = p_to
       and m.deactivated_at is null
       and m.role in ('owner', 'admin', 'member')));
$$;

create function public.hand_over_work(p_company_id uuid, p_from uuid, p_to uuid) returns jsonb
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_conversations int;
  v_moved uuid[];
begin
  -- Only what somebody would still be working on: a closed conversation and a finished task stay as they were.
  update public.conversations
     set assigned_user_id = p_to
   where company_id = p_company_id and assigned_user_id = p_from and closed_at is null;
  get diagnostics v_conversations = row_count;

  -- They leave every open crew they are on, and the person taking over joins it. Others on
  -- the crew stay. Leaving first keeps a full crew of ten from refusing the hand-over.
  select coalesce(array_agg(t.id), '{}'::uuid[])
    into v_moved
    from public.tasks t
   where t.company_id = p_company_id
     and exists (select 1 from public.task_assignees a where a.task_id = t.id and a.user_id = p_from)
     and t.deleted_at is null
     and public.task_done_at(t) is null;
  delete from public.task_assignees a where a.task_id = any (v_moved) and a.user_id = p_from;
  if p_to is not null then
    insert into public.task_assignees (company_id, task_id, user_id)
    select p_company_id, m, p_to from unnest(v_moved) m
    on conflict do nothing;
  end if;

  return jsonb_build_object(
    'conversations', v_conversations,
    'tasks', cardinality(v_moved),
    'bookings', public.hand_over_bookings(p_company_id, p_from, p_to)
  );
end $$;

create or replace function public.offboard_member(p_company_id uuid, p_member_id uuid, p_reassign_to uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_user_id uuid;
  v_role    text;
  v_deactivated timestamptz;
begin
  select m.user_id, m.role::text, m.deactivated_at
    into v_user_id, v_role, v_deactivated
    from public.company_members m
   where m.company_id = p_company_id and m.id = p_member_id
   for update;

  if v_user_id is null then
    return jsonb_build_object('outcome', 'not_found');
  end if;
  if v_role = 'owner' then
    return jsonb_build_object('outcome', 'owner');
  end if;

  if not public.may_take_over(p_company_id, v_user_id, p_reassign_to) then
    return jsonb_build_object('outcome', 'bad_destination');
  end if;

  if v_deactivated is null then
    update public.company_members
       set deactivated_at = now()
     where company_id = p_company_id and id = p_member_id;
  end if;

  return jsonb_build_object(
    'outcome', case when v_deactivated is null then 'deactivated' else 'already' end,
    'user_id', v_user_id
  ) || public.hand_over_work(p_company_id, v_user_id, p_reassign_to);
end $$;

-- A new role and where the open work goes, in one step: a role that changed with the work left behind is what this ends.
create function public.change_role_and_hand_over(
  p_company_id uuid, p_member_id uuid, p_was public.member_role, p_role public.member_role, p_reassign_to uuid default null
) returns jsonb
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_user_id uuid;
begin
  select m.user_id into v_user_id
    from public.company_members m
   where m.company_id = p_company_id and m.id = p_member_id
     -- Still the role that was read: a handover finishing in between makes this member the owner.
     and m.role = p_was and m.role <> 'owner'
   for update;
  if v_user_id is null then
    return jsonb_build_object('outcome', 'changed');
  end if;
  if not public.may_take_over(p_company_id, v_user_id, p_reassign_to) then
    return jsonb_build_object('outcome', 'bad_destination');
  end if;

  update public.company_members set role = p_role where company_id = p_company_id and id = p_member_id;
  return jsonb_build_object('outcome', 'done') || public.hand_over_work(p_company_id, v_user_id, p_reassign_to);
end $$;

revoke all on function public.may_take_over(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.hand_over_work(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.change_role_and_hand_over(uuid, uuid, public.member_role, public.member_role, uuid) from public, anon, authenticated;
grant execute on function public.change_role_and_hand_over(uuid, uuid, public.member_role, public.member_role, uuid) to service_role;

-- Finished work keeps who did it. When it opens again it is free to take, unless that person still answers customers.
create or replace function public.release_reopened_conversation() returns trigger
    language plpgsql
    set search_path to ''
    as $$
begin
  if not exists (
    select 1 from public.company_members cm where cm.company_id = new.company_id
      and cm.user_id = new.assigned_user_id and cm.deactivated_at is null
      and cm.role in ('owner', 'admin', 'member')
  ) then
    new.assigned_user_id := null;
  end if;
  return new;
end;
$$;

create or replace function public.release_reopened_tasks() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  delete from public.task_assignees a using public.tasks t
   where t.company_id = new.company_id and new.id in (t.id, t.message_id) and a.task_id = t.id
     and not exists (
       select 1 from public.company_members cm where cm.company_id = a.company_id
         and cm.user_id = a.user_id and cm.deactivated_at is null
         and cm.role in ('owner', 'admin', 'member')
     );
  return null;
end;
$$;

-- The planner shows whoever can be sent somewhere, and anybody who still has a visit in these days.
-- Changed in place, so the rest of it stays as it is today.
do $$
declare
  f constant regprocedure := 'public.api_dispatch_read(uuid,uuid,date,integer,uuid)'::regprocedure;
  v_text constant text := pg_get_functiondef(f);
  v_was constant text := 'where cm.company_id = w.id and cm.deactivated_at is null';
begin
  if (length(v_text) - length(replace(v_text, v_was, ''))) / length(v_was) <> 1 then
    raise exception '% does not hold the expected line once', f;
  end if;
  execute replace(v_text, v_was, v_was || E'\n        and (cm.role in (''owner'', ''admin'', ''member'')\n          or exists (select 1 from active_blocks b where b.assignee_id = cm.user_id))');
end $$;
