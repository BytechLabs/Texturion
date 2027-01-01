-- A visit on the Planner said when and what, but not whose house it was.

create function pg_temp.reword(p_name regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_body text := pg_get_functiondef(p_name);
begin
  if strpos(v_body, p_old) = 0 then raise exception '% no longer has the text this changes', p_name; end if;
  execute replace(v_body, p_old, p_new);
end $$;

select pg_temp.reword(
  'public.api_dispatch_read(uuid,uuid,date,integer,uuid)',
  $old$      public.dispatch_address(t) as address, t.lat,$old$,
  $new$      public.dispatch_address(t) as address, nullif(btrim(t.addr_street), '') as street,
      (select nullif(btrim(k.name), '') from public.contacts k
        where k.company_id = w.id and k.id = c.contact_id and c.deleted_at is null and c.purged_at is null) as customer,
      t.lat,$new$);

-- Every migration can run in one session, where this would still be there for the next.
drop function pg_temp.reword(regprocedure, text, text);
