-- [D303] A refused email waits for its next try — assertion suite for
-- supabase/migrations/20261231235500_a_refused_email_waits_for_its_next_try.sql.
--
-- psql-runnable: every test is a DO block that RAISEs EXCEPTION on failure.
-- One transaction, rolled back.

\set ON_ERROR_STOP on

begin;

delete from public.waiting_emails;

do $$
declare
  due uuid;
  claimed integer;
  waits interval;
begin
  insert into public.waiting_emails (message) values ('{"subject":"we-1"}') returning id into due;
  select count(*) into claimed from public.api_claim_waiting_emails(50);
  if claimed is distinct from 0 then
    raise exception 'WE-1 FAILED: an email was tried again before its time';
  end if;

  update public.waiting_emails set next_try_at = now() where id = due;
  select count(*) into claimed from public.api_claim_waiting_emails(50) c
   where c.id = due and c.message ->> 'subject' = 'we-1';
  if claimed is distinct from 1 then
    raise exception 'WE-1 FAILED: an email whose turn it is was not handed out';
  end if;
  select count(*) into claimed from public.api_claim_waiting_emails(50);
  if claimed is distinct from 0 then
    raise exception 'WE-1 FAILED: the same email was handed out twice';
  end if;

  update public.waiting_emails set next_try_at = now(), tries = 40 where id = due;
  perform public.api_claim_waiting_emails(50);
  select next_try_at - now() into waits from public.waiting_emails where id = due;
  if waits is distinct from interval '4 hours' then
    raise exception 'WE-1 FAILED: the wait grew to %', waits;
  end if;
  raise notice 'WE-1 PASSED: each email is tried in its turn, one attempt at a time';
end $$;

do $$
begin
  insert into public.waiting_emails (message, next_try_at, created_at)
  values ('{"subject":"we-2"}', now(), now() - interval '73 hours');
  perform public.api_claim_waiting_emails(50);
  if exists (select 1 from public.waiting_emails where message ->> 'subject' = 'we-2') then
    raise exception 'WE-2 FAILED: an email from more than three days ago is still kept';
  end if;
  raise notice 'WE-2 PASSED: nothing is kept for more than three days';
end $$;

do $$
begin
  if has_table_privilege('authenticated', 'public.waiting_emails', 'select')
     or has_table_privilege('anon', 'public.waiting_emails', 'select')
     or has_function_privilege('authenticated', 'public.api_claim_waiting_emails(integer)', 'execute')
     or has_function_privilege('anon', 'public.api_claim_waiting_emails(integer)', 'execute') then
    raise exception 'WE-3 FAILED: somebody who is signed in can read waiting emails';
  end if;
  raise notice 'WE-3 PASSED: only the server sees them';
end $$;

rollback;
