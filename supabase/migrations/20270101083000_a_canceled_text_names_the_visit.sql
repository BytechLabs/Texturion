-- "Your appointment was canceled." didn't say which one, and a customer can have several.
do $migration$
declare
  v_function text := pg_get_functiondef('public.queue_booking_correction()'::regprocedure);
  v_line text := E'    v_body := case when v_french then ''Votre rendez-vous a été annulé.'' else ''Your appointment was canceled.'' end;\n';
begin
  if strpos(v_function, v_line) = 0 then
    raise exception 'queue_booking_correction no longer has the line this replaces';
  end if;
  execute replace(v_function, v_line, $part$    v_new_time := public.appointment_words(v_told_at, v_told_on, v_last.clock_timezone, v_french);
    v_body := case when v_french then 'Votre rendez-vous' || coalesce(' du ' || v_new_time, '') || ' a été annulé.'
      else 'Your appointment' || coalesce(' on ' || v_new_time, '') || ' was canceled.' end;
$part$);
end $migration$;
