-- "Still no reply" waits for opening time, by the business's hours even when the
-- line it is about has hours of its own.
do $migration$
declare
  v_function regprocedure := (
    select p.oid::regprocedure from pg_catalog.pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname = 'api_due_lead_chases');
  v_body text := pg_get_functiondef(v_function);
  v_change text[];
begin
  foreach v_change slice 1 in array array[
    array['co.timezone,', $$coalesce(nullif(btrim(line.timezone), ''), co.timezone),$$],
    array['co.business_hours,', 'coalesce(line.business_hours, co.business_hours),'],
    array[E'co.business_hours_exceptions\n',
          E'coalesce(line.business_hours_exceptions, co.business_hours_exceptions)\n'],
    array['join public.companies co on co.id = c.company_id',
          E'join public.companies co on co.id = c.company_id\n      left join public.phone_numbers line on line.id = c.phone_number_id']
  ]
  loop
    if position(v_change[1] in v_body) = 0 then
      raise exception '% is not the one this changes', v_function;
    end if;
    v_body := replace(v_body, v_change[1], v_change[2]);
  end loop;
  execute v_body;
end $migration$;
