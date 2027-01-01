-- A deleted task comes back from the Trash again.
--
-- 20270101082000 taught api_restore_trash about tasks. 20270102020000 wrote the
-- whole function again from a text that was older than that, so the Trash showed
-- the task and "Restore" refused it.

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

select pg_temp.reword(
  'public.api_restore_trash(uuid,uuid,text,uuid,uuid[])',
  $old$    return public.restore_trashed_file(p_company_id, p_id, p_hidden_number_ids);
$old$,
  $new$    return public.restore_trashed_file(p_company_id, p_id, p_hidden_number_ids);
  elsif p_kind = 'task' then
    return public.restore_trashed_task(p_company_id, p_user_id, p_id, p_hidden_number_ids);
$new$);

drop function pg_temp.reword(regprocedure, text, text);
