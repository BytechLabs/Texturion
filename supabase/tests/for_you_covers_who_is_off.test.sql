-- D350: who waits for somebody that is off today is shown to everybody else.
--
--   CO-1  a customer of somebody at work is on nobody else's list, and is once they are off
--   CO-2  the person who is off still has their own list, and isn't told about themselves
--   CO-3  an answer takes the customer off, and a hidden number never shows
--   CO-4  the numbers an installed app adds up stay what they were
--   CO-5  yesterday's and tomorrow's time off change nothing, and two entries are one row
--
-- Run: psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/for_you_covers_who_is_off.test.sql
\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email)
values ('c0350000-0000-4000-8000-000000000001', 'covers-me@test.local'),
       ('c0350000-0000-4000-8000-000000000002', 'covers-sam@test.local');
insert into public.profiles (user_id, display_name)
values ('c0350000-0000-4000-8000-000000000002', 'Sam Rivera')
on conflict (user_id) do update set display_name = excluded.display_name;
insert into public.companies
  (id, name, owner_user_id, country, us_texting_enabled, requested_area_code, aup_accepted_at,
   subscription_status, current_period_start, timezone)
values ('c0350000-0000-4000-8000-000000000010', 'Covers Co', 'c0350000-0000-4000-8000-000000000001',
        'US', false, '415', now(), 'active', date_trunc('month', now()), 'America/Los_Angeles');
insert into public.company_members (company_id, user_id, role)
values ('c0350000-0000-4000-8000-000000000010', 'c0350000-0000-4000-8000-000000000001', 'owner'),
       ('c0350000-0000-4000-8000-000000000010', 'c0350000-0000-4000-8000-000000000002', 'member');
insert into public.phone_numbers (id, company_id, status, number_e164, provisioning_key, country)
values ('c0350000-0000-4000-8000-000000000020', 'c0350000-0000-4000-8000-000000000010',
        'active', '+14155550170', 'covers-key', 'US');
insert into public.contacts (id, company_id, phone_e164, consent_source, name)
values ('c0350000-0000-4000-8000-000000000031', 'c0350000-0000-4000-8000-000000000010',
        '+14155550171', 'inbound_sms', 'Maria');
insert into public.conversations (id, company_id, contact_id, phone_number_id, status, assigned_user_id)
values ('c0350000-0000-4000-8000-000000000041', 'c0350000-0000-4000-8000-000000000010',
        'c0350000-0000-4000-8000-000000000031', 'c0350000-0000-4000-8000-000000000020',
        'open', 'c0350000-0000-4000-8000-000000000002');
insert into public.messages (company_id, conversation_id, direction, body, status, segments, created_at)
values ('c0350000-0000-4000-8000-000000000010', 'c0350000-0000-4000-8000-000000000041',
        'inbound', 'Is somebody coming?', 'received', 1, now() - interval '5 minutes');

create function pg_temp.covers(p_user int default 1, p_hidden uuid[] default null)
returns jsonb language sql as $$
  select public.api_for_you('c0350000-0000-4000-8000-000000000010',
    ('c0350000-0000-4000-8000-00000000000' || p_user)::uuid, now(), 20, p_hidden)
$$;
create function pg_temp.off(p_from int, p_to int)
returns void language sql as $$
  insert into public.member_time_off (company_id, user_id, starts_on, ends_on)
  select 'c0350000-0000-4000-8000-000000000010', 'c0350000-0000-4000-8000-000000000002',
         (now() at time zone 'America/Los_Angeles')::date + p_from,
         (now() at time zone 'America/Los_Angeles')::date + p_to
$$;

do $$
declare v jsonb; v_before jsonb;
begin
  v_before := pg_temp.covers();
  if v_before->'covering' is distinct from '[]'::jsonb then
    raise exception 'CO-1 FAILED: somebody at work has their own customers';
  end if;
  perform pg_temp.off(-3, -1);
  perform pg_temp.off(1, 2);
  if pg_temp.covers()->'covering' is distinct from '[]'::jsonb then
    raise exception 'CO-5 FAILED: only time off today counts';
  end if;
  perform pg_temp.off(0, 0);
  perform pg_temp.off(-1, 1);
  v := pg_temp.covers();
  if jsonb_array_length(v->'covering') is distinct from 1
     or v#>>'{covering,0,contact,name}' is distinct from 'Maria'
     or v#>>'{covering,0,assignee_name}' is distinct from 'Sam Rivera'
     or (v#>>'{covering,0,unread}')::boolean is distinct from true
     or (v#>>'{totals,covering}')::int is distinct from 1 then
    raise exception 'CO-1 FAILED: %', v;
  end if;
  raise notice 'CO-1 PASSED: who waits for somebody off is shown with their name';
  raise notice 'CO-5 PASSED: only today counts, once';

  if (v->'totals') - 'covering' is distinct from (v_before->'totals') - 'covering'
     or v->'triage' is distinct from v_before->'triage' then
    raise exception 'CO-4 FAILED: % became %', v_before->'totals', v->'totals';
  end if;
  raise notice 'CO-4 PASSED: the other lists and totals are untouched';

  v := pg_temp.covers(2);
  if v->'covering' is distinct from '[]'::jsonb or jsonb_array_length(v->'waiting_on_you') is distinct from 1 then
    raise exception 'CO-2 FAILED: %', v;
  end if;
  raise notice 'CO-2 PASSED: their own list is their own';

  if pg_temp.covers(1, array['c0350000-0000-4000-8000-000000000020'::uuid])->'covering' is distinct from '[]'::jsonb then
    raise exception 'CO-3 FAILED: a hidden number shows';
  end if;
  insert into public.messages (company_id, conversation_id, direction, body, status, segments, sent_by_user_id, created_at)
  values ('c0350000-0000-4000-8000-000000000010', 'c0350000-0000-4000-8000-000000000041',
          'outbound', 'At nine.', 'sent', 1, 'c0350000-0000-4000-8000-000000000001', now());
  if pg_temp.covers()->'covering' is distinct from '[]'::jsonb then
    raise exception 'CO-3 FAILED: an answered customer stays';
  end if;
  raise notice 'CO-3 PASSED: answered or hidden is gone';
end $$;

rollback;
