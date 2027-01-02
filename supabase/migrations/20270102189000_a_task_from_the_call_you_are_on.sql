-- A call got its outcome when it ended, so a task couldn't be made from it while the customer was
-- still saying what they need. One that somebody has answered counts now, from the moment they do.

do $migration$
declare
  v_def text := pg_get_functiondef('public.create_task'::regproc);
  v_new text;
begin
  v_new := replace(v_def,
    E'select k.conversation_id, k.outcome, k.voicemail_path,',
    E'select k.conversation_id, k.outcome, k.answered_at, k.voicemail_path,');
  if v_new = v_def then
    raise exception 'create_task no longer reads the call the way this expects';
  end if;
  v_def := v_new;
  v_new := replace(v_def,
    E'if v_call.outcome is distinct from ''answered''\n',
    E'if v_call.outcome is distinct from ''answered''\n'
      || E'       -- Somebody is on the line: the outcome is written when it ends.\n'
      || E'       and (v_call.outcome is not null or v_call.answered_at is null)\n');
  if v_new = v_def then
    raise exception 'create_task no longer refuses an unanswered call the way this expects';
  end if;
  execute v_new;
end $migration$;
