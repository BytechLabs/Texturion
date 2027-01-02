-- Two things about what comes back out of the Trash.
--
-- A note that was made into a task belongs to it, and lends it its files. Deleting the task
-- lets the note go. Taking that back gave it every note but this one: the task itself was
-- counted as another task made from the same note.
--
-- The history of a task, a conversation and a call said who deleted it, and not who brought
-- it back.
do $migration$
declare
  v_edit record;
  v_def text;
begin
  for v_edit in select * from (values
    ('public.restore_trashed_task(uuid,uuid,uuid,uuid[])',
     'where t.message_id = m.id and t.deleted_at is null);',
     'where t.message_id = m.id and t.id <> p_id and t.deleted_at is null);'),
    ('public.api_restore_trash(uuid,uuid,text,uuid,uuid[])',
     $$  if p_kind = 'file' then$$,
     $$  -- For the history that the triggers write.
  perform set_config('loonext.restored_by', coalesce(p_user_id::text, ''), true);
  if p_kind = 'file' then$$),
    ('public.record_activity_on_task_restore()',
     $$    null, 'system',$$,
     $$    nullif(current_setting('loonext.restored_by', true), '')::uuid, 'system',$$),
    ('public.record_activity_on_trash()',
     $$    case when v_kind = 'deleted' then new.deleted_by_user_id end, 'system',$$,
     $$    case when v_kind = 'deleted' then new.deleted_by_user_id
         else nullif(current_setting('loonext.restored_by', true), '')::uuid end, 'system',$$)
  ) as edits(name, old_text, new_text) loop
    v_def := pg_get_functiondef(v_edit.name::regprocedure);
    if array_length(string_to_array(v_def, v_edit.old_text), 1) is distinct from 2 then
      raise exception '% no longer has, exactly once: %', v_edit.name, v_edit.old_text;
    end if;
    execute replace(v_def, v_edit.old_text, v_edit.new_text);
  end loop;
end $migration$;

-- Those that lost it this way.
update public.messages m
   set task_id = t.id
  from public.tasks t
 where t.message_id = m.id and t.company_id = m.company_id
   and t.deleted_at is null and not t.independent_source
   and m.direction = 'note' and m.task_id is null and m.purged_at is null;
