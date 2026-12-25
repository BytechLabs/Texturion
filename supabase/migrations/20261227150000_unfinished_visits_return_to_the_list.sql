-- Planner lists a task under "To book" again once its last visit is over and
-- nobody has ticked it off, so it needs to know when that visit ends.
do $migration$
declare
  v_name constant regprocedure := 'public.api_dispatch_read(uuid,uuid,date,integer,uuid)'::regprocedure;
  v_old constant text :=
    'where b.company_id = w.id and b.task_id = t.id and cm.deactivated_at is null) as scheduled_count';
  v_body text := pg_get_functiondef(v_name);
begin
  if strpos(v_body, v_old) = 0 then
    raise exception '% no longer has the text this changes', v_name;
  end if;
  execute replace(v_body, v_old, v_old || $new$,
      (select max(b.ends_at) from public.task_schedule_blocks b
        left join public.company_members cm on cm.company_id = b.company_id and cm.user_id = b.assignee_id
        where b.company_id = w.id and b.task_id = t.id and cm.deactivated_at is null) as last_visit_ends$new$);
end $migration$;
