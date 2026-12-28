-- A blocked caller goes to spam and alerts nobody, but each of their calls still
-- stood in everybody's notifications as a missed call.
do $migration$
declare
  v_body text := pg_get_functiondef(
    'public.notification_feed(uuid,uuid,uuid[],timestamptz)'::regprocedure);
  v_old constant text := $$e.payload->>'outcome' = 'missed'$$;
begin
  if position(v_old in v_body) = 0 then
    raise exception 'notification_feed is not the one this changes';
  end if;
  execute replace(v_body, v_old, v_old || E'\n      and not c.is_spam');
end $migration$;
