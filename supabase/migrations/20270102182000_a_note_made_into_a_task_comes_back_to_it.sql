-- A note that was made into a task belongs to it, and lends it its files. Deleting the task
-- lets the note go. Taking that back gave it every note but this one: the task itself was
-- counted as another task made from the same note.
do $migration$
declare
  v_name constant text := 'public.restore_trashed_task(uuid,uuid,uuid,uuid[])';
  v_def text := pg_get_functiondef(v_name::regprocedure);
  v_old constant text := 'where t.message_id = m.id and t.deleted_at is null);';
begin
  if array_length(string_to_array(v_def, v_old), 1) is distinct from 2 then
    raise exception 'restore_trashed_task no longer has, exactly once: %', v_old;
  end if;
  execute replace(v_def, v_old, 'where t.message_id = m.id and t.id <> p_id and t.deleted_at is null);');
end $migration$;

-- Those that lost it this way.
update public.messages m
   set task_id = t.id
  from public.tasks t
 where t.message_id = m.id and t.company_id = m.company_id
   and t.deleted_at is null and not t.independent_source
   and m.direction = 'note' and m.task_id is null and m.purged_at is null;
