-- Undo made the visits of a repeat again from the one on screen. When that one had been
-- changed by itself before, all the later ones became like it, and somebody who was on
-- the task without going was lost. It now puts back what the repeat said.

create function pg_temp.reword(p_name regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_body text := pg_get_functiondef(p_name);
begin
  if strpos(v_body, p_old) = 0 then raise exception '% no longer has the text this changes', p_name; end if;
  execute replace(v_body, p_old, p_new);
end $$;

-- `p_series` is what an earlier answer had as `series`, sent back by Undo.
select pg_temp.reword(
  'public.api_planner_save_repeating(uuid,uuid,jsonb,jsonb,jsonb,jsonb,boolean)',
  $old$p_later boolean DEFAULT false)$old$,
  $new$p_later boolean DEFAULT false, p_series jsonb DEFAULT '[]'::jsonb)$new$);
drop function public.api_planner_save_repeating(uuid, uuid, jsonb, jsonb, jsonb, jsonb, boolean);
revoke execute on function public.api_planner_save_repeating(uuid, uuid, jsonb, jsonb, jsonb, jsonb, boolean, jsonb)
  from public, anon, authenticated;
grant execute on function public.api_planner_save_repeating(uuid, uuid, jsonb, jsonb, jsonb, jsonb, boolean, jsonb)
  to service_role;

select pg_temp.reword(
  'public.api_planner_save_repeating(uuid,uuid,jsonb,jsonb,jsonb,jsonb,boolean,jsonb)',
  $old$  v_new jsonb := '[]';
$old$,
  $new$  v_new jsonb := '[]';
  v_series jsonb := '[]';
  v_back record;
$new$);

select pg_temp.reword(
  'public.api_planner_save_repeating(uuid,uuid,jsonb,jsonb,jsonb,jsonb,boolean,jsonb)',
  $old$    select * into s from public.task_series where id = v_first.series_id for update;
$old$,
  $new$    select * into s from public.task_series where id = v_first.series_id for update;
    select * into v_back from jsonb_to_recordset(p_series) b(id uuid, visits jsonb, assignee_ids uuid[]) where b.id = s.id;
    if found then
      -- Undo names every visit it changes, so only what the repeat itself says is left to put back.
      update public.task_series x
         set visits = v_back.visits, assignee_ids = crew.ids, assigned_user_id = crew.ids[1]
        from (select array(
          select u from unnest(v_back.assignee_ids) with ordinality as went(u, ord)
           where exists (select 1 from public.company_members cm
             where cm.company_id = p_company_id and cm.user_id = u and cm.deactivated_at is null)
           order by ord) as ids) crew
       where x.id = s.id;
      continue;
    end if;
$new$);

select pg_temp.reword(
  'public.api_planner_save_repeating(uuid,uuid,jsonb,jsonb,jsonb,jsonb,boolean,jsonb)',
  $old$    v_was := array($old$,
  $new$    v_series := v_series || jsonb_build_object('id', s.id, 'visits', s.visits, 'assignee_ids', s.assignee_ids);
    v_was := array($new$);

select pg_temp.reword(
  'public.api_planner_save_repeating(uuid,uuid,jsonb,jsonb,jsonb,jsonb,boolean,jsonb)',
  $old$jsonb_build_object('repeated', v_repeated,$old$,
  $new$jsonb_build_object('repeated', v_repeated, 'series', v_series,$new$);

-- "Every month", chosen while booking a task whose earlier repeat had run out, did nothing and said nothing.
select pg_temp.reword(
  'public.api_planner_save_with_repeat(uuid,uuid,jsonb,jsonb,jsonb,jsonb,boolean,jsonb)',
  $old$  if v_result ->> 'outcome' <> 'ok' or v_task.series_id is not null then return v_result; end if;
$old$,
  $new$  if v_result ->> 'outcome' <> 'ok' or exists (
    select 1 from public.task_series s
     where s.id = v_task.series_id and (s.stopped_at is null or exists (
       select 1 from public.tasks later
        where later.series_id = s.id and later.occurrence_no > v_task.occurrence_no
          and later.deleted_at is null and public.task_done_at(later) is null))
  ) then return v_result; end if;
$new$);
select pg_temp.reword(
  'public.api_planner_save_with_repeat(uuid,uuid,jsonb,jsonb,jsonb,jsonb,boolean,jsonb)',
  $old$if v_set ->> 'outcome' <> 'set' then$old$,
  $new$if v_set ->> 'outcome' not in ('set', 'unchanged') then$new$);

-- Deleting work that is due next spring skips that one. The next one was counted from
-- today instead of from that day, because most work has a day and no time.
select pg_temp.reword(
  'public.task_series_on_skip(public.tasks)',
  $old$greatest((coalesce(p_task.due_at, now()) at time zone s.time_zone)::date,$old$,
  $new$greatest(p_task.due_on, (p_task.due_at at time zone s.time_zone)::date,$new$);

-- Each one is agreed on before it is booked. That was forgotten when somebody else was put on all of them.
select pg_temp.reword(
  'public.api_edit_task_series(uuid,uuid,uuid,jsonb)',
  $old$     where id = s.id and visits is not null;$old$,
  $new$     where id = s.id and visits <> '[]';$new$);

drop function pg_temp.reword(regprocedure, text, text);
