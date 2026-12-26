-- The Planner knew that a task repeats but not how often, so somebody who
-- pressed a visit had to open its task to find out.

create function pg_temp.reword(p_name regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_body text := pg_get_functiondef(p_name);
begin
  if strpos(v_body, p_old) = 0 then raise exception '% no longer has the text this changes', p_name; end if;
  execute replace(v_body, p_old, p_new);
end $$;

select pg_temp.reword(
  'public.api_dispatch_read(uuid,uuid,date,integer,uuid)',
  $old$          and later.deleted_at is null and public.task_done_at(later) is null))) as repeats,
$old$,
  $new$          and later.deleted_at is null and public.task_done_at(later) is null))) as repeats,
      (select to_jsonb(rule) from (
        select s.id, s.kind, s.unit, s.every, s.weekdays, s.month_day, s.nth, s.nth_weekday,
          s.ends_kind, s.ends_on, s.ends_after, s.paused, s.remind_customer, s.stopped_at
        from public.task_series s where s.id = t.series_id) rule) as series,
$new$);

-- Every migration can run in one session, where this would still be there for the next.
drop function pg_temp.reword(regprocedure, text, text);
