-- "Open" is what needs somebody now, and it is what both phone apps start on. A
-- first text, and a customer who writes again after their conversation was closed,
-- gets the status "new", so neither was in it.
-- "Select all" acts on the filter, so it has to mean the same as the list.
do $migration$
declare
  v_function regprocedure;
  v_body text;
  v_old constant text := 'c.status = p_status::public.conversation_status';
begin
  foreach v_function in array array(
    select p.oid::regprocedure
      from pg_catalog.pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname in ('api_list_conversations', 'api_bulk_conversations'))
  loop
    v_body := pg_get_functiondef(v_function);
    if position(v_old in v_body) = 0 then
      raise exception '% is not the one this changes', v_function;
    end if;
    execute replace(v_body, v_old,
      '(' || v_old || $$ or (p_status = 'open' and c.status = 'new'))$$);
  end loop;
end $migration$;
