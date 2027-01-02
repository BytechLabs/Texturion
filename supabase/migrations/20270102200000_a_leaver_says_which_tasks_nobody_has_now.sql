-- A task with somebody else on its crew is not left behind when one of them goes, so the two are counted apart.
-- Changed in place, so the rest of it stays as it is today.
do $$
declare
  f constant regprocedure := 'public.hand_over_work'::regproc::oid::regprocedure;
  v_text constant text := pg_get_functiondef(f);
  v_was constant text := '''tasks'', cardinality(v_moved),';
begin
  if (length(v_text) - length(replace(v_text, v_was, ''))) / length(v_was) <> 1 then
    raise exception '% does not hold the expected line once', f;
  end if;
  execute replace(v_text, v_was, v_was || E'\n    ''tasks_nobody_has'', (select count(*) from unnest(v_moved) m'
    || E'\n      where not exists (select 1 from public.task_assignees a where a.task_id = m)),');
end $$;
