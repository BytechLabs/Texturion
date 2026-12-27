-- [D266] Alerts stop at a number a day — assertion suite for
-- supabase/migrations/20261229180000_alerts_stop_at_a_number_a_day.sql.
--
-- psql-runnable: every test is a DO block that RAISEs EXCEPTION on failure.
-- One transaction, rolled back.

\set ON_ERROR_STOP on

begin;

delete from public.alert_email_days;
insert into public.alert_email_days (day, emails)
values ((now() at time zone 'utc')::date - 1, 4000);

do $$
begin
  if public.api_count_alert_emails(3) is distinct from 3 then
    raise exception 'AE-1 FAILED: a new day did not start from zero';
  end if;
  if public.api_count_alert_emails(2) is distinct from 5 then
    raise exception 'AE-1 FAILED: the day was not added up';
  end if;
  if (select count(*) from public.alert_email_days) is distinct from 1 then
    raise exception 'AE-1 FAILED: the day before was kept';
  end if;
  raise notice 'AE-1 PASSED: one number for one day';
end $$;

do $$
begin
  if has_table_privilege('authenticated', 'public.alert_email_days', 'select')
     or has_table_privilege('anon', 'public.alert_email_days', 'select')
     or has_function_privilege('authenticated', 'public.api_count_alert_emails(integer)', 'execute')
     or has_function_privilege('anon', 'public.api_count_alert_emails(integer)', 'execute') then
    raise exception 'AE-2 FAILED: a signed-in or anonymous client can reach the number';
  end if;
  raise notice 'AE-2 PASSED: only the server counts alerts';
end $$;

rollback;
