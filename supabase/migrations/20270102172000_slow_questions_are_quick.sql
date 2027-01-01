-- Three questions to the database that cost far more than their answers.
--
-- pg_timezone_names reads every time zone file on the disk each time it is asked. The
-- daily summaries asked it every 15 minutes, and every notification asked it once more,
-- only to learn whether one zone is real. The database can simply try that zone.
create function public.real_time_zone(p_zone text)
returns text
language plpgsql
stable
set search_path = ''
as $$
begin
  perform now() at time zone p_zone;
  return p_zone;
exception when invalid_parameter_value then
  return null;
end $$;

comment on function public.real_time_zone(text) is
  'The time zone itself, or null when there is no such zone. Use this, never pg_timezone_names: that reads hundreds of files.';
revoke all on function public.real_time_zone(text) from public, anon, authenticated;
grant execute on function public.real_time_zone(text) to service_role;

do $$
declare
  v_name text;
  v_text text;
  v_new  text;
begin
  foreach v_name in array array[
    'api_due_daily_summaries', 'api_lease_notification_batches', 'schedule_quiet_notification',
    'schedule_held_summary_notification', 'reschedule_held_summary_notifications'
  ] loop
    select pg_get_functiondef(p.oid) into strict v_text
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = v_name;
    v_new := regexp_replace(
      v_text,
      'join pg_catalog\.pg_timezone_names zone on zone\.name = (coalesce\([^()]*\))',
      'join lateral (select public.real_time_zone(\1) as name) zone on zone.name is not null');
    if v_new = v_text or v_new ~ 'pg_timezone_names' then
      raise exception '% does not ask pg_timezone_names the expected way', v_name;
    end if;
    execute v_new;
  end loop;
end $$;

-- The plan for "For you" takes a hundred times longer to make than to run, and each
-- connection made it five times before it kept one.
alter function public.api_for_you_by_line(uuid, uuid, timestamptz, integer, uuid[], uuid)
  set plan_cache_mode = 'force_generic_plan';
