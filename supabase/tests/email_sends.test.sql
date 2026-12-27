-- [D266] A retry never sends an email twice — assertion suite for
-- supabase/migrations/20261229170000_a_retry_never_sends_an_email_twice.sql.
--
-- psql-runnable: every test is a DO block that RAISEs EXCEPTION on failure.
-- One transaction, rolled back.

\set ON_ERROR_STOP on

begin;

do $$
begin
  if public.api_claim_email_send('es-1') is not null then
    raise exception 'ES-1 FAILED: the first attempt was not told to send';
  end if;
  if public.api_claim_email_send('es-1') is distinct from '' then
    raise exception 'ES-1 FAILED: a second attempt did not learn that the first is still sending';
  end if;
  perform public.api_finish_email_send('es-1', 'amazon-1');
  if public.api_claim_email_send('es-1') is distinct from 'amazon-1' then
    raise exception 'ES-1 FAILED: a retry did not get the id of the email that went out';
  end if;
  raise notice 'ES-1 PASSED: one attempt sends, the others learn what happened';
end $$;

do $$
begin
  perform public.api_claim_email_send('es-2');
  perform public.api_finish_email_send('es-2', null);
  if public.api_claim_email_send('es-2') is not null then
    raise exception 'ES-2 FAILED: a refused email could not be tried again at once';
  end if;

  update public.email_sends set created_at = now() - interval '61 seconds' where key = 'es-2';
  if public.api_claim_email_send('es-2') is not null then
    raise exception 'ES-2 FAILED: an attempt that never reported back blocks the email for good';
  end if;
  raise notice 'ES-2 PASSED: a refused or lost attempt can be repeated';
end $$;

do $$
begin
  -- A sent email is not repeated after the minute that a lost attempt gets.
  update public.email_sends set created_at = now() - interval '23 hours' where key = 'es-1';
  if public.api_claim_email_send('es-1') is distinct from 'amazon-1' then
    raise exception 'ES-3 FAILED: a sent email was forgotten within the day';
  end if;

  update public.email_sends set created_at = now() - interval '25 hours' where key = 'es-1';
  perform public.api_claim_email_send('es-3');
  if exists (select 1 from public.email_sends where key = 'es-1') then
    raise exception 'ES-3 FAILED: a row older than a day was kept';
  end if;
  raise notice 'ES-3 PASSED: a key counts for a day and is then deleted';
end $$;

do $$
begin
  if has_table_privilege('authenticated', 'public.email_sends', 'select')
     or has_table_privilege('anon', 'public.email_sends', 'select')
     or has_function_privilege('authenticated', 'public.api_claim_email_send(text)', 'execute')
     or has_function_privilege('anon', 'public.api_finish_email_send(text, text)', 'execute') then
    raise exception 'ES-4 FAILED: a signed-in or anonymous client can reach the email claims';
  end if;
  raise notice 'ES-4 PASSED: only the server can claim an email';
end $$;

rollback;
