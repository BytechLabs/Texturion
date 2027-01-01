-- A conversation that comes back from the Trash says how many scheduled texts came too
-- late. A text nobody had sent yet is not one of them: it was only offered (D317).
--
-- Apart from 20270101083500, because 20270102020000 writes the whole function again.

do $migration$
declare
  v_def text := pg_get_functiondef('public.api_restore_trash(uuid,uuid,text,uuid,uuid[])'::regprocedure);
  v_old text := $a$(select count(*) from canceled s where s.origin <> 'reminder'
$a$;
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'api_restore_trash does not hold the expected line once';
  end if;
  execute replace(v_def, v_old, $b$(select count(*) from canceled s where s.origin <> 'reminder' and not s.needs_yes
$b$);
end $migration$;
