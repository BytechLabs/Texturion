-- Who For You lists: customers who need an answer, and nobody else.
-- Assertion suite for supabase/migrations/20261123130000_for_you_lists_who_needs_an_answer.sql.
--
--   NA-1  a reply takes the customer off the list; what they say next brings them back
--   NA-2  reactions, notes and automatic texts are nobody's last word
--   NA-3  calls count: a missed one asks for an answer, an answered one is one
--   NA-4  "Waiting on them" takes a customer off until they text or call again
--   NA-5  an unread conversation stays, whoever spoke last
--   NA-6  a late task lists the conversation for its assignee's teammates only
--   NA-7  a new lead with neither a text nor a call is listed
--   NA-8  the totals are the rows, and nobody is listed twice
--
-- Run: psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/for_you_needs_answer.test.sql
-- One transaction, rolled back.
\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email)
values ('bb130000-0000-4000-8000-000000000001', 'needs-answer-mine@test.local'),
       ('bb130000-0000-4000-8000-000000000002', 'needs-answer-mate@test.local');
insert into public.companies
  (id, name, owner_user_id, country, us_texting_enabled, requested_area_code, aup_accepted_at,
   subscription_status, current_period_start)
values ('bb130000-0000-4000-8000-000000000010', 'Needs Answer Co',
        'bb130000-0000-4000-8000-000000000001', 'US', false, '415', now(), 'active',
        date_trunc('month', now()));
insert into public.company_members (company_id, user_id, role)
values ('bb130000-0000-4000-8000-000000000010', 'bb130000-0000-4000-8000-000000000001', 'owner'),
       ('bb130000-0000-4000-8000-000000000010', 'bb130000-0000-4000-8000-000000000002', 'member');
insert into public.phone_numbers (id, company_id, status, number_e164, provisioning_key, country)
values ('bb130000-0000-4000-8000-000000000020', 'bb130000-0000-4000-8000-000000000010',
        'active', '+14155550160', 'needs-answer-key', 'US');
insert into public.contacts (id, company_id, phone_e164, consent_source, name)
values ('bb130000-0000-4000-8000-000000000031', 'bb130000-0000-4000-8000-000000000010',
        '+14155550161', 'inbound_sms', 'Mine'),
       ('bb130000-0000-4000-8000-000000000032', 'bb130000-0000-4000-8000-000000000010',
        '+14155550162', 'inbound_sms', 'Unclaimed');
insert into public.conversations
  (id, company_id, contact_id, phone_number_id, status, assigned_user_id)
values ('bb130000-0000-4000-8000-000000000041', 'bb130000-0000-4000-8000-000000000010',
        'bb130000-0000-4000-8000-000000000031', 'bb130000-0000-4000-8000-000000000020',
        'open', 'bb130000-0000-4000-8000-000000000001'),
       ('bb130000-0000-4000-8000-000000000042', 'bb130000-0000-4000-8000-000000000010',
        'bb130000-0000-4000-8000-000000000032', 'bb130000-0000-4000-8000-000000000020',
        'open', null);

create function pg_temp.texts(p_conv text, p_direction text, p_minutes_ago int,
  p_automated boolean default false, p_reaction_to uuid default null)
returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into public.messages
    (company_id, conversation_id, direction, body, status, sent_by_user_id, automated,
     reaction_to_message_id, reaction_emoji, segments, created_at)
  values ('bb130000-0000-4000-8000-000000000010', p_conv::uuid, p_direction::public.message_direction,
          'hello',
          (case p_direction when 'inbound' then 'received' when 'outbound' then 'sent' end)::public.message_status,
          case when p_direction <> 'inbound' then 'bb130000-0000-4000-8000-000000000001'::uuid end,
          p_automated, p_reaction_to, case when p_reaction_to is not null then '👍' end,
          1, now() - make_interval(mins => p_minutes_ago))
  returning id into v_id;
  return v_id;
end $$;

create function pg_temp.calls(p_conv text, p_direction text, p_outcome text, p_minutes_ago int)
returns void language sql as $$
  insert into public.calls
    (company_id, call_session_id, caller_e164, phone_number_id, conversation_id, direction,
     outcome, forward_seconds, answered_by_user_id, started_at, answered_at)
  values ('bb130000-0000-4000-8000-000000000010', 'needs-answer-' || gen_random_uuid(),
          '+14155550161', 'bb130000-0000-4000-8000-000000000020', p_conv::uuid, p_direction, p_outcome,
          case when p_outcome = 'answered' then 60 else 0 end,
          case when p_outcome = 'answered' then 'bb130000-0000-4000-8000-000000000001'::uuid end,
          now() - make_interval(mins => p_minutes_ago),
          case when p_outcome = 'answered' then now() - make_interval(mins => p_minutes_ago) end);
$$;

create function pg_temp.reads(p_conv text)
returns void language sql as $$
  insert into public.conversation_reads (conversation_id, user_id, last_read_at)
  values (p_conv::uuid, 'bb130000-0000-4000-8000-000000000001', now())
  on conflict (conversation_id, user_id) do update set last_read_at = excluded.last_read_at;
$$;

-- Whose names For You lists for a member: their own first, then the unclaimed.
create function pg_temp.listed(p_user text default 'bb130000-0000-4000-8000-000000000001')
returns text language sql as $$
  select coalesce(string_agg(row_->'contact'->>'name', ', ' order by row_->'contact'->>'name'), 'nobody')
    from public.api_for_you('bb130000-0000-4000-8000-000000000010', p_user::uuid, now()) q,
         jsonb_array_elements(q->'waiting_on_you' || (q->'triage'->'conversations')) row_;
$$;

create function pg_temp.expect(p_test text, p_expected text)
returns void language plpgsql as $$
begin
  if pg_temp.listed() is distinct from p_expected then
    raise exception '% FAILED: For You lists %, expected %', p_test, pg_temp.listed(), p_expected;
  end if;
end $$;

\set mine '''bb130000-0000-4000-8000-000000000041'''
\set unclaimed '''bb130000-0000-4000-8000-000000000042'''

-- NA-1
select pg_temp.texts(:mine, 'inbound', 60), pg_temp.texts(:unclaimed, 'inbound', 60), pg_temp.reads(:mine);
select pg_temp.expect('NA-1 both asked', 'Mine, Unclaimed');
select pg_temp.texts(:mine, 'outbound', 50), pg_temp.texts(:unclaimed, 'outbound', 50);
select pg_temp.expect('NA-1 both answered', 'nobody');
select pg_temp.texts(:mine, 'inbound', 40), pg_temp.texts(:unclaimed, 'inbound', 40);
select pg_temp.expect('NA-1 both asked again', 'Mine, Unclaimed');
do $$ begin raise notice 'NA-1 PASSED: a reply takes them off, their next text brings them back'; end $$;

-- NA-2
select pg_temp.texts(:mine, 'note', 35), pg_temp.texts(:unclaimed, 'outbound', 35, true);
select pg_temp.expect('NA-2 a note and an automatic text are not answers', 'Mine, Unclaimed');
select pg_temp.texts(:mine, 'inbound', 29, false, pg_temp.texts(:mine, 'outbound', 30)),
       pg_temp.texts(:unclaimed, 'inbound', 29, false, pg_temp.texts(:unclaimed, 'outbound', 30));
select pg_temp.reads(:mine);
select pg_temp.expect('NA-2 a thumbs up is not a question', 'nobody');
do $$ begin raise notice 'NA-2 PASSED: reactions, notes and automatic texts are nobody''s last word'; end $$;

-- NA-3
select pg_temp.calls(:mine, 'inbound', 'missed', 25), pg_temp.calls(:unclaimed, 'inbound', 'voicemail', 25);
select pg_temp.expect('NA-3 a missed call and a voicemail', 'Mine, Unclaimed');
select pg_temp.calls(:mine, 'inbound', 'answered', 24), pg_temp.calls(:unclaimed, 'outbound', 'missed', 24);
select pg_temp.expect('NA-3 answered, and called back with no reply', 'Unclaimed');
select pg_temp.calls(:unclaimed, 'outbound', 'answered', 23);
select pg_temp.expect('NA-3 called back and spoken to', 'nobody');
do $$ begin raise notice 'NA-3 PASSED: calls ask and answer like texts do'; end $$;

-- NA-4
select pg_temp.texts(:mine, 'inbound', 20), pg_temp.reads(:mine);
update public.conversations set status = 'waiting' where id = :mine;
select pg_temp.expect('NA-4 marked waiting on them', 'nobody');
select pg_temp.calls(:mine, 'inbound', 'missed', 19);
select pg_temp.expect('NA-4 they called again', 'Mine');
do $$ begin
  if (select status from public.conversations where id = 'bb130000-0000-4000-8000-000000000041')
     is distinct from 'open' then
    raise exception 'NA-4 FAILED: a missed call left the conversation marked as waiting on them';
  end if;
  raise notice 'NA-4 PASSED: waiting on them holds until they text or call';
end $$;

-- NA-5
select pg_temp.texts(:mine, 'outbound', 18);
update public.messages set sent_by_user_id = 'bb130000-0000-4000-8000-000000000002'
 where conversation_id = :mine and direction = 'outbound';
update public.conversation_reads set last_read_at = now() - interval '1 day' where conversation_id = :mine;
select pg_temp.expect('NA-5 a teammate answered and I have not looked', 'Mine');
select pg_temp.reads(:mine);
select pg_temp.expect('NA-5 now I have', 'nobody');
do $$ begin raise notice 'NA-5 PASSED: unread stays listed, whoever spoke last'; end $$;

-- NA-6
insert into public.tasks (id, company_id, conversation_id, title, assigned_user_id, due_at, created_by_user_id)
values ('bb130000-0000-4000-8000-000000000051', 'bb130000-0000-4000-8000-000000000010', :mine,
        'Order the part', 'bb130000-0000-4000-8000-000000000001', now() - interval '1 hour',
        'bb130000-0000-4000-8000-000000000001');
select pg_temp.expect('NA-6 my own late task is under My tasks', 'nobody');
delete from public.task_assignees where task_id = 'bb130000-0000-4000-8000-000000000051';
insert into public.task_assignees (company_id, task_id, user_id)
values ('bb130000-0000-4000-8000-000000000010', 'bb130000-0000-4000-8000-000000000051', 'bb130000-0000-4000-8000-000000000002');
select pg_temp.expect('NA-6 a teammate''s late task on my customer', 'Mine');
delete from public.tasks where id = 'bb130000-0000-4000-8000-000000000051';
do $$ begin raise notice 'NA-6 PASSED: a late task lists the conversation once'; end $$;

-- NA-7
insert into public.contacts (id, company_id, phone_e164, consent_source, name)
values ('bb130000-0000-4000-8000-000000000033', 'bb130000-0000-4000-8000-000000000010',
        '+14155550163', 'attested', 'Walk-in');
insert into public.conversations (id, company_id, contact_id, phone_number_id, status)
values ('bb130000-0000-4000-8000-000000000043', 'bb130000-0000-4000-8000-000000000010',
        'bb130000-0000-4000-8000-000000000033', 'bb130000-0000-4000-8000-000000000020', 'new');
select pg_temp.expect('NA-7 a new lead nobody has spoken to', 'Walk-in');
do $$ begin raise notice 'NA-7 PASSED: a new lead with no messages is listed'; end $$;

-- NA-8
select pg_temp.texts(:mine, 'inbound', 5);
do $$
declare
  q jsonb := public.api_for_you('bb130000-0000-4000-8000-000000000010',
                                'bb130000-0000-4000-8000-000000000001', now());
begin
  if q->'unread' is distinct from '[]'::jsonb
     or (q->'totals'->>'waiting_on_you')::int is distinct from jsonb_array_length(q->'waiting_on_you')
     or (q->'totals'->>'triage_conversations')::int is distinct from jsonb_array_length(q->'triage'->'conversations')
     or (q->'totals'->>'distinct_work')::int is distinct from 2 then
    raise exception 'NA-8 FAILED: totals or rows disagree: %', q;
  end if;
  raise notice 'NA-8 PASSED: the totals are the rows, each customer once';
end $$;

rollback;
