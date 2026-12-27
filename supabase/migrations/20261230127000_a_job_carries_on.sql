-- A job that ran for days last week mostly goes on this week, with the same crew at the
-- same hours. The Planner has to know which ones did: how many days each task was booked
-- for in the week before the days it shows.

do $migration$
declare
  v_name constant text := 'public.api_dispatch_read(uuid,uuid,date,integer,uuid)';
  v_old constant text := ' as next_visit_starts';
  v_body text := pg_get_functiondef(v_name::regprocedure);
begin
  if strpos(v_body, v_old) = 0 then
    raise exception '% no longer has the text this changes', v_name;
  end if;
  execute replace(v_body, v_old, v_old
    || E',\n      (select count(distinct (b.starts_at at time zone w.timezone)::date) from public.task_schedule_blocks b\n'
    || E'        where b.company_id = w.id and b.task_id = t.id and b.assignee_id is not null\n'
    || E'          and b.starts_at >= w.range_start - interval ''7 days'' and b.starts_at < w.range_start) as days_before');
end $migration$;
