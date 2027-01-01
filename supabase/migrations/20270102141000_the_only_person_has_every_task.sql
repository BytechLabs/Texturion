-- Somebody who works alone has every task (D336). A task made from a text, and a repeat whose person left, belonged to
-- nobody until it was given away. In a workspace of one person it is theirs from the start, so the reminder before it, the
-- overdue alert, the daily summary and their calendar count it.
create function public.only_member(p_company_id uuid)
returns uuid language sql stable set search_path to '' as $$
  select case when count(*) = 1 then (array_agg(m.user_id))[1] end
    from (select cm.user_id from public.company_members cm
           where cm.company_id = p_company_id and cm.deactivated_at is null limit 2) m
$$;

/* What is open and nobody's goes to the only person there is. */
create function public.give_open_tasks_to_the_only_member(p_company_id uuid)
returns void language plpgsql security definer set search_path to '' as $$
declare
  v_only uuid := public.only_member(p_company_id);
  v_task uuid;
  v_before text := coalesce(current_setting('loonext.task_assignees_quiet', true), '');
begin
  if v_only is null then return; end if;
  perform set_config('loonext.task_assignees_quiet', 'on', true);
  for v_task in
    select t.id from public.tasks t
     where t.company_id = p_company_id and t.deleted_at is null and public.task_done_at(t) is null
       and not exists (select 1 from public.task_assignees a where a.task_id = t.id)
     order by t.id
       for update
  loop
    perform public.task_set_assignees(v_task, array[v_only], v_only);
  end loop;
  perform set_config('loonext.task_assignees_quiet', v_before, true);
  perform public.move_bookings(p_company_id, (
    select coalesce(array_agg(distinct b.task_id), '{}')
      from public.task_schedule_blocks b
      join public.tasks t on t.company_id = b.company_id and t.id = b.task_id
     where b.company_id = p_company_id and b.assignee_id is null and b.ends_at > now()
       and t.deleted_at is null and public.task_done_at(t) is null), '{}', v_only);
end $$;

/* At the end of the save: whoever removes somebody may still be giving their work away. */
create function public.company_member_left()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  perform public.give_open_tasks_to_the_only_member(old.company_id);
  return null;
end $$;

create constraint trigger the_last_one_gets_the_work
  after update of deactivated_at on public.company_members
  deferrable initially deferred
  for each row when (old.deactivated_at is null and new.deactivated_at is not null)
  execute function public.company_member_left();

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.only_member(uuid)', 'public.give_open_tasks_to_the_only_member(uuid)', 'public.company_member_left()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

create function pg_temp.reword(p_function regprocedure, p_old text, p_new text)
returns void language plpgsql as $$
declare
  v_text text := pg_get_functiondef(p_function);
begin
  if (length(v_text) - length(replace(v_text, p_old, ''))) / length(p_old) <> 1 then
    raise exception '% does not hold the expected line once', p_function;
  end if;
  execute replace(v_text, p_old, p_new);
end $$;

select pg_temp.reword((select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'create_task'),
  $old$         else '{}'::uuid[] end);
$old$,
  $new$         else '{}'::uuid[] end);
  if cardinality(v_assignees) = 0 then
    v_assignees := public.task_assignee_list(array[public.only_member(p_company_id)]);
  end if;
$new$);

select pg_temp.reword((select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'task_series_spawn'),
  $old$cm.company_id = s.company_id and cm.user_id = x.u and cm.deactivated_at is null);
$old$,
  $new$cm.company_id = s.company_id and cm.user_id = x.u and cm.deactivated_at is null);
  if cardinality(v_assignees) = 0 then
    v_assignees := public.task_assignee_list(array[public.only_member(s.company_id)]);
  end if;
$new$);

-- Taking back a yes takes the task it made, when nobody has done anything with it (D270). That it is the only person's
-- says nothing. A task made from a text says on the text that it's done.
select pg_temp.reword('public.api_undo_quote_acceptance(uuid, uuid, uuid)',
  'from public.task_assignees a where a.task_id = t.id)',
  'from public.task_assignees a where a.task_id = t.id
      and a.user_id is distinct from public.only_member(p_company_id))');
select pg_temp.reword('public.api_undo_quote_acceptance(uuid, uuid, uuid)',
  't.deleted_at is null and t.done_at is null',
  't.deleted_at is null and public.task_done_at(t) is null');

drop function pg_temp.reword(regprocedure, text, text);

select public.give_open_tasks_to_the_only_member(c.id) from public.companies c where public.only_member(c.id) is not null;
