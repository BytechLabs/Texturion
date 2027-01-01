-- The hourly totals: what each call and file adds to them, and that only the server asks.
\set ON_ERROR_STOP on
begin;

create temp table before as select public.api_ops_snapshot() as s;

insert into auth.users (id, email, raw_user_meta_data)
values ('0b5e0000-0000-4000-8000-0000000000a1', 'owner@ops-snapshot.test',
        '{"display_name":"Owner Name"}'::jsonb);

insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at)
values ('0b5e0000-0000-4000-8000-000000000001', 'Company Name',
        '0b5e0000-0000-4000-8000-0000000000a1', 'CA', '613', now());

insert into public.phone_numbers
  (id, company_id, status, provisioning_key, country, number_e164)
values ('0b5e0000-0000-4000-8000-000000000002', '0b5e0000-0000-4000-8000-000000000001',
        'active', 'ops_snapshot_test_1', 'CA', '+16135550177');

-- ringing   open for five minutes: open
-- runaway   answered three hours ago and still open: open and stuck
-- lost      ended two hours ago, and its outcome never landed: stuck
-- just over ended twenty minutes ago, the sweep has not been by yet: neither
-- finished  over, with its outcome: neither
insert into public.calls
  (id, company_id, phone_number_id, call_session_id, caller_e164, caller_name,
   direction, outcome, state, started_at, answered_at, ended_at, created_at)
values
  ('0b5e0000-0000-4000-8000-0000000000c1', '0b5e0000-0000-4000-8000-000000000001',
   '0b5e0000-0000-4000-8000-000000000002', '0b5e0000-0000-4000-8000-0000000000e1',
   '+16135550188', 'Caller Name', 'inbound', null, 'ringing',
   now() - interval '5 minutes', null, null, now() - interval '5 minutes'),
  ('0b5e0000-0000-4000-8000-0000000000c2', '0b5e0000-0000-4000-8000-000000000001',
   '0b5e0000-0000-4000-8000-000000000002', '0b5e0000-0000-4000-8000-0000000000e2',
   '+16135550188', 'Caller Name', 'outbound', null, 'answered',
   now() - interval '3 hours', now() - interval '3 hours', null, now() - interval '3 hours'),
  ('0b5e0000-0000-4000-8000-0000000000c3', '0b5e0000-0000-4000-8000-000000000001',
   '0b5e0000-0000-4000-8000-000000000002', '0b5e0000-0000-4000-8000-0000000000e3',
   '+16135550188', 'Caller Name', 'inbound', null, 'ended_answered',
   now() - interval '2 hours', now() - interval '119 minutes', null, now() - interval '2 hours'),
  ('0b5e0000-0000-4000-8000-0000000000c5', '0b5e0000-0000-4000-8000-000000000001',
   '0b5e0000-0000-4000-8000-000000000002', '0b5e0000-0000-4000-8000-0000000000e5',
   '+16135550188', 'Caller Name', 'inbound', null, 'ended_answered',
   now() - interval '20 minutes', now() - interval '19 minutes', null, now() - interval '20 minutes'),
  ('0b5e0000-0000-4000-8000-0000000000c4', '0b5e0000-0000-4000-8000-000000000001',
   '0b5e0000-0000-4000-8000-000000000002', '0b5e0000-0000-4000-8000-0000000000e4',
   '+16135550188', 'Caller Name', 'inbound', 'missed', 'ended_missed',
   now() - interval '1 hour', null, now() - interval '59 minutes', now() - interval '1 hour');

insert into storage.objects (bucket_id, name, metadata) values
  ('mms-media', '0b5e0000-0000-4000-8000-000000000001/one', '{"size": 1500}'),
  ('mms-media', '0b5e0000-0000-4000-8000-000000000001/two', '{"size": 2500}'),
  ('mms-media', '0b5e0000-0000-4000-8000-000000000001/no-size', '{}');

do $$
declare
  v_grew jsonb;
begin
  select jsonb_object_agg(a.key, a.value::bigint - (b.s ->> a.key)::bigint) into v_grew
    from before b, jsonb_each_text(public.api_ops_snapshot()) a;
  if v_grew is distinct from '{"files": 3, "file_bytes": 4000, "calls_open": 2, "calls_stuck": 2}'::jsonb then
    raise exception 'The totals grew by %', v_grew;
  end if;
  if has_function_privilege('anon', 'public.api_ops_snapshot()', 'execute')
     or has_function_privilege('authenticated', 'public.api_ops_snapshot()', 'execute')
     or not has_function_privilege('service_role', 'public.api_ops_snapshot()', 'execute') then
    raise exception 'Somebody other than the server can ask for the totals';
  end if;
  if to_regnamespace('ops_metrics') is not null
     or exists (select 1 from pg_roles where rolname = 'posthog_reader') then
    raise exception 'The old sign-in for PostHog is still there';
  end if;
end $$;

rollback;
