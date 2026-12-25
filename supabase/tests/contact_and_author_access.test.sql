-- One notice an hour for bulk contact work, the contact list on visible lines, and
-- scheduled texts that need their author. One transaction, rolled back.

\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email) values
  ('ca100000-0000-4000-8000-00000000000a', 'access-owner@test.local'),
  ('ca100000-0000-4000-8000-00000000000b', 'access-author@test.local'),
  ('ca100000-0000-4000-8000-00000000000c', 'access-mate@test.local');
insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at,
   subscription_status, plan)
values ('ca100000-0000-4000-8000-0000000000c1', 'Access Co',
        'ca100000-0000-4000-8000-00000000000a', 'US', '415', now(), 'active', 'starter');
insert into public.company_members (company_id, user_id, role) values
  ('ca100000-0000-4000-8000-0000000000c1', 'ca100000-0000-4000-8000-00000000000a', 'owner'),
  ('ca100000-0000-4000-8000-0000000000c1', 'ca100000-0000-4000-8000-00000000000b', 'member'),
  ('ca100000-0000-4000-8000-0000000000c1', 'ca100000-0000-4000-8000-00000000000c', 'member');
insert into public.phone_numbers
  (id, company_id, provisioning_key, country, number_e164, status)
values ('ca100000-0000-4000-8000-0000000000f1', 'ca100000-0000-4000-8000-0000000000c1',
        'access-1', 'US', '+12125557401', 'active'),
       ('ca100000-0000-4000-8000-0000000000f2', 'ca100000-0000-4000-8000-0000000000c1',
        'access-2', 'US', '+12125557402', 'active');
insert into public.contacts (id, company_id, phone_e164, name, created_at)
values ('ca100000-0000-4000-8000-0000000000d1', 'ca100000-0000-4000-8000-0000000000c1',
        '+12125559401', 'Ada', now() - interval '3 days'),
       ('ca100000-0000-4000-8000-0000000000d2', 'ca100000-0000-4000-8000-0000000000c1',
        '+12125559402', 'Bea', now() - interval '2 days'),
       ('ca100000-0000-4000-8000-0000000000d3', 'ca100000-0000-4000-8000-0000000000c1',
        '+12125559403', null, now() - interval '1 day');
insert into public.conversations
  (id, company_id, contact_id, phone_number_id, status, last_message_at)
values
  ('ca100000-0000-4000-8000-0000000000e1', 'ca100000-0000-4000-8000-0000000000c1',
   'ca100000-0000-4000-8000-0000000000d1', 'ca100000-0000-4000-8000-0000000000f1', 'open', now() - interval '5 hours'),
  ('ca100000-0000-4000-8000-0000000000e2', 'ca100000-0000-4000-8000-0000000000c1',
   'ca100000-0000-4000-8000-0000000000d1', 'ca100000-0000-4000-8000-0000000000f2', 'open', now()),
  ('ca100000-0000-4000-8000-0000000000e3', 'ca100000-0000-4000-8000-0000000000c1',
   'ca100000-0000-4000-8000-0000000000d2', 'ca100000-0000-4000-8000-0000000000f1', 'open', now() - interval '1 hour');

-- CA-1. The notice: small exports add up, one email an hour, the rest is carried over.
do $$
declare
  co uuid := 'ca100000-0000-4000-8000-0000000000c1';
  who uuid := 'ca100000-0000-4000-8000-00000000000b';
  r jsonb;
begin
  r := public.claim_bulk_contact_notice(co, who, 'exported', 10, 25);
  if (r ->> 'send')::boolean then raise exception 'CA-1 FAILED: ten rows sent an email'; end if;
  perform public.claim_bulk_contact_notice(co, who, 'exported', 10, 25);
  r := public.claim_bulk_contact_notice(co, who, 'exported', 10, 25);
  if r is distinct from '{"send": true, "count": 30, "actions": 3}'::jsonb then
    raise exception 'CA-1 FAILED: three small exports did not add up: %', r;
  end if;
  r := public.claim_bulk_contact_notice(co, who, 'exported', 400, 25);
  if (r ->> 'send')::boolean then raise exception 'CA-1 FAILED: a second email inside the hour'; end if;
  -- Another kind, and another person, have their own hour.
  if not (public.claim_bulk_contact_notice(co, who, 'bulk_deleted', 40, 25) ->> 'send')::boolean
     or not (public.claim_bulk_contact_notice(co, 'ca100000-0000-4000-8000-00000000000c', 'exported', 40, 25) ->> 'send')::boolean then
    raise exception 'CA-1 FAILED: one notice silenced an unrelated one';
  end if;
  update public.bulk_contact_notices set last_sent_at = now() - interval '61 minutes'
   where actor_user_id = who and event = 'exported';
  r := public.claim_bulk_contact_notice(co, who, 'exported', 5, 25);
  if r is distinct from '{"send": true, "count": 405, "actions": 2}'::jsonb then
    raise exception 'CA-1 FAILED: the hour was not carried over: %', r;
  end if;
  -- Small exports a day apart do not add up.
  perform public.claim_bulk_contact_notice(co, who, 'exported', 20, 25);
  update public.bulk_contact_notices
     set last_sent_at = null, counting_since = now() - interval '25 hours'
   where actor_user_id = who and event = 'exported';
  if (public.claim_bulk_contact_notice(co, who, 'exported', 20, 25) ->> 'send')::boolean then
    raise exception 'CA-1 FAILED: exports a day apart were added up';
  end if;
  raise notice 'CA-1 PASSED: one notice an hour';
end $$;

-- CA-2. The contact list on visible lines: the order and pages match the plain list
--       when nothing is hidden, and activity on a hidden line does not count.
do $$
declare
  co uuid := 'ca100000-0000-4000-8000-0000000000c1';
  ada uuid := 'ca100000-0000-4000-8000-0000000000d1';
  bea uuid := 'ca100000-0000-4000-8000-0000000000d2';
  nil uuid := 'ca100000-0000-4000-8000-0000000000d3';
  hidden uuid[] := array['ca100000-0000-4000-8000-0000000000f2'::uuid];
  sort text;
  want uuid[];
  got uuid[];
  page record;
begin
  foreach sort in array array['name', 'added'] loop
    select array_agg(c.id order by c.n) into want
      from (select x.id, row_number() over () as n from public.api_sorted_contacts(co, sort, 50) x) c;
    got := '{}';
    select * into page from public.api_sorted_contacts_on_visible_lines(co, hidden, sort, 1);
    while page.id is not null loop
      got := got || page.id;
      exit when array_length(got, 1) > 5;
      select * into page from public.api_sorted_contacts_on_visible_lines(
        co, hidden, sort, 1, p_after_id => page.id, p_after_name => page.name,
        p_after_at => page.created_at);
    end loop;
    if got is distinct from want then
      raise exception 'CA-2 FAILED: % pages gave %, want %', sort, got, want;
    end if;
  end loop;

  -- Ada's newest text is on the hidden line, so Bea comes first.
  got := '{}';
  select * into page from public.api_sorted_contacts_on_visible_lines(co, hidden, 'recent', 1);
  while page.id is not null loop
    got := got || page.id;
    exit when array_length(got, 1) > 5;
    select * into page from public.api_sorted_contacts_on_visible_lines(
      co, hidden, 'recent', 1, p_after_id => page.id, p_after_at => page.last_activity_at);
  end loop;
  if got is distinct from array[bea, ada, nil] then
    raise exception 'CA-2 FAILED: recent order was %', got;
  end if;
  if (select c.last_activity_at from public.api_sorted_contacts_on_visible_lines(co, hidden, 'recent', 50) c
       where c.id = ada) is distinct from now() - interval '5 hours' then
    raise exception 'CA-2 FAILED: last activity came from the hidden line';
  end if;
  raise notice 'CA-2 PASSED: the contact list on visible lines';
end $$;

insert into public.scheduled_messages
  (id, company_id, conversation_id, body, send_at, clock_timezone, clock_source, expires_at, created_by)
select id, 'ca100000-0000-4000-8000-0000000000c1', conv, 'See you soon',
       now() + interval '2 days', 'America/New_York', 'company', now() + interval '3 days', who
  from (values
    ('ca100000-0000-4000-8000-000000000301'::uuid, 'ca100000-0000-4000-8000-0000000000e1'::uuid,
     'ca100000-0000-4000-8000-00000000000b'::uuid),
    ('ca100000-0000-4000-8000-000000000302', 'ca100000-0000-4000-8000-0000000000e2',
     'ca100000-0000-4000-8000-00000000000b'),
    ('ca100000-0000-4000-8000-000000000303', 'ca100000-0000-4000-8000-0000000000e1',
     'ca100000-0000-4000-8000-00000000000c')
  ) as t(id, conv, who);

-- CA-3. Nothing is held while every author may text.
do $$
begin
  if public.api_hold_scheduled_texts_without_author(50) is distinct from '[]'::jsonb then
    raise exception 'CA-3 FAILED: a text was held though its author may text';
  end if;
  raise notice 'CA-3 PASSED: authors who may text keep their texts';
end $$;

-- CA-4. An author made read-only: their texts are held with the reason, once, and a
--       teammate's are untouched.
do $$
declare
  r jsonb;
begin
  update public.company_members set role = 'read_only'
   where user_id = 'ca100000-0000-4000-8000-00000000000b';
  r := public.api_hold_scheduled_texts_without_author(50);
  if jsonb_array_length(r) is distinct from 2
     or exists (select 1 from jsonb_array_elements(r) x
                 where x ->> 'created_by' is distinct from 'ca100000-0000-4000-8000-00000000000b'
                    or x ->> 'status' is distinct from 'held'
                    or x ->> 'held_reason_key' is distinct from 'domain.scheduledHoldAuthorLostAccess') then
    raise exception 'CA-4 FAILED: %', r;
  end if;
  if public.api_hold_scheduled_texts_without_author(50) is distinct from '[]'::jsonb then
    raise exception 'CA-4 FAILED: a held text was announced twice';
  end if;
  if (select status from public.scheduled_messages where id = 'ca100000-0000-4000-8000-000000000303')
       is distinct from 'pending' then
    raise exception 'CA-4 FAILED: a teammate''s text was held';
  end if;
  raise notice 'CA-4 PASSED: texts without an author are held once';
end $$;

-- CA-5. At send time: held while the author is out, sent when they are back, and sent
--       in the name of a teammate who took it over.
do $$
declare
  mine uuid := 'ca100000-0000-4000-8000-000000000301';
  taken uuid := 'ca100000-0000-4000-8000-000000000302';
  r jsonb;
begin
  r := public.api_fire_scheduled_message(mine, 1);
  if r ->> 'outcome' is distinct from 'held' or r ->> 'reason_key' is distinct from 'author_lost_access'
     or (r ->> 'entered')::boolean then
    raise exception 'CA-5 FAILED: %', r;
  end if;
  update public.scheduled_messages
     set status = 'pending', held_reason = null, held_reason_key = null,
         created_by = 'ca100000-0000-4000-8000-00000000000c'
   where id = taken;
  r := public.api_fire_scheduled_message(taken, 1);
  if r ->> 'outcome' is distinct from 'fired'
     or r -> 'message' ->> 'sent_by_user_id' is distinct from 'ca100000-0000-4000-8000-00000000000c' then
    raise exception 'CA-5 FAILED: a text taken over did not send: %', r;
  end if;
  update public.company_members set role = 'member'
   where user_id = 'ca100000-0000-4000-8000-00000000000b';
  if public.api_fire_scheduled_message(mine, 1) ->> 'outcome' is distinct from 'fired' then
    raise exception 'CA-5 FAILED: a text whose author is back did not send';
  end if;
  raise notice 'CA-5 PASSED: the send checks its author';
end $$;

-- CA-6. Leaving the team, and losing the line, both count; nobody else is affected.
do $$
declare
  co uuid := 'ca100000-0000-4000-8000-0000000000c1';
  who uuid := 'ca100000-0000-4000-8000-00000000000b';
  line uuid := 'ca100000-0000-4000-8000-0000000000f1';
begin
  if not public.member_may_text_from(co, who, line) then
    raise exception 'CA-6 FAILED: an active member may text';
  end if;
  update public.company_members set deactivated_at = now() where user_id = who;
  if public.member_may_text_from(co, who, line) or public.member_may_text_from(co, who, null)
     or not public.member_may_text_from(co, 'ca100000-0000-4000-8000-00000000000c', line) then
    raise exception 'CA-6 FAILED: a member who left may still text';
  end if;
  raise notice 'CA-6 PASSED: leaving the team ends it';
end $$;

-- CA-7. A table keyed by both a membership and its workspace gives the API two ways
-- from one to the other, and then it refuses to read a person's workspaces.
do $$
declare
  extra text;
begin
  select string_agg(distinct k.conrelid::regclass::text, ', ') into extra
    from pg_constraint k
    join pg_constraint m on m.conrelid = k.conrelid and m.contype = 'f'
     and m.confrelid = 'public.company_members'::regclass and m.conkey <@ k.conkey
    join pg_constraint c on c.conrelid = k.conrelid and c.contype = 'f'
     and c.confrelid = 'public.companies'::regclass and c.conkey <@ k.conkey
   where k.contype = 'p';
  if extra is not null then
    raise exception 'CA-7 FAILED: a second way from a membership to its workspace: %', extra;
  end if;
  raise notice 'CA-7 PASSED: one way from a membership to its workspace';
end $$;

rollback;
