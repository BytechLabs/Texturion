-- Somebody who runs late pushes today's visits back (D309). The customer waits by the door, so the text says that
-- they are late and when to expect them, and it doesn't wait the ten minutes a text about another day does.
create function public.late_visit_words(p_business text, p_at timestamptz, p_time_zone text, p_french boolean)
returns text language sql stable set search_path to '' as $$
  select case when p_french
    then p_business || ' a du retard, toutes nos excuses. Votre rendez-vous est maintenant vers ' || to_char(clock, 'FMHH24')
      || ' h' || case when to_char(clock, 'MI') = '00' then '' else ' ' || to_char(clock, 'MI') end
      || '. Répondez à ce texto si ce moment ne vous convient pas.'
    else p_business || ' is running late, sorry. Your appointment is now at about ' || to_char(clock, 'FMHH12:MI AM')
      || '. Reply here if you need a different time.'
  end
  from (select p_at at time zone p_time_zone as clock) at;
$$;
revoke all on function public.late_visit_words(text, timestamptz, text, boolean) from public, anon, authenticated;
grant execute on function public.late_visit_words(text, timestamptz, text, boolean) to service_role;

do $migration$
declare
  v_function text := pg_get_functiondef('public.api_planner_save(uuid,uuid,jsonb,jsonb,jsonb,jsonb)'::regprocedure);
  v_line text := E'  return jsonb_build_object(''outcome'', ''ok'', ''correction'', (\n';
begin
  if strpos(v_function, v_line) = 0 then
    raise exception 'api_planner_save no longer has the line this goes before';
  end if;
  execute replace(v_function, v_line, $part$  -- Whichever text this queued, for a customer who was told a time before or never.
  update public.scheduled_messages s
     set body = public.late_visit_words(co.name, t.visit_at, s.clock_timezone, coalesce(c.locale, co.locale, 'en') like 'fr%'),
         send_at = x.send_at, updated_at = now()
    from jsonb_to_recordset(p_texts) x(task_id uuid, send_at timestamptz, late boolean)
      join public.tasks t on t.company_id = p_company_id and t.id = x.task_id
      join public.companies co on co.id = t.company_id
      join public.conversations cv on cv.company_id = t.company_id and cv.id = t.conversation_id
      left join public.contacts c on c.company_id = cv.company_id and c.id = cv.contact_id
   where x.late and t.id = any(v_task_ids) and x.send_at < t.visit_at and s.company_id = p_company_id
     and s.task_id = t.id and s.origin = 'correction' and s.status = 'pending' and s.created_at = now();

$part$ || v_line);
end $migration$;
