-- Search and the reports read only what they need, and answer what they always answered.
--
--   YW-1  customers: the quick way finds who contact_matches_search() says yes to
--   YW-2  tasks: the quick way finds what the words, the number and the address say
--   YW-3  both ways go through their own indexes, so the words in the index and in the
--         function can't drift apart without this saying so
--   YW-4  a report about a time counts a customer from before it as returning
--   YW-5  the trash says how many texts a conversation had and which task a text made
--
-- Run: psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/years_of_work_stay_quick.test.sql
\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email) values ('c0183000-0000-4000-8000-000000000001', 'years@test.local');
insert into public.companies
  (id, name, owner_user_id, country, us_texting_enabled, requested_area_code, aup_accepted_at,
   subscription_status, current_period_start, timezone)
values ('c0183000-0000-4000-8000-000000000010', 'Years Co', 'c0183000-0000-4000-8000-000000000001',
        'CA', false, '416', now(), 'active', date_trunc('month', now()), 'America/Toronto'),
       ('c0183000-0000-4000-8000-000000000011', 'Next Door Co', 'c0183000-0000-4000-8000-000000000001',
        'CA', false, '416', now(), 'active', date_trunc('month', now()), 'America/Toronto');
insert into public.company_members (company_id, user_id, role)
values ('c0183000-0000-4000-8000-000000000010', 'c0183000-0000-4000-8000-000000000001', 'owner');
insert into public.phone_numbers (id, company_id, status, number_e164, provisioning_key, country)
values ('c0183000-0000-4000-8000-000000000020', 'c0183000-0000-4000-8000-000000000010',
        'active', '+14165550183', 'years-key', 'CA');

insert into public.contacts (id, company_id, phone_e164, consent_source, name, address, business_name, email, notes)
select ('c0183000-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid,
       ('c0183000-0000-4000-8000-0000000000' || co)::uuid,
       '+1416555' || (1000 + n), 'inbound_sms', name, address, business, email, notes
from (values
  (1, '10', 'Marie Côté',       '12 Rue Saint-Élie, Montréal', null, null, null),
  (2, '10', 'Jean Tremblay',    null, 'Plomberie Lévis', 'jean@example.com', null),
  (3, '10', 'Dana Whitcomb',    '88 Queen St W', null, null, 'Gate code 4417, 100%_ok'),
  (4, '10', null,               null, null, null, 'Key under the pot\back'),
  (5, '11', 'Jean Tremblay',    '88 Queen St W', null, null, 'Gate code 4417'),
  (6, '10', 'Ann Lee',          null, null, null, null)
) v(n, co, name, address, business, email, notes);
insert into public.contact_addresses (company_id, contact_id, label, address)
values ('c0183000-0000-4000-8000-000000000010', 'c0183000-0000-4000-8000-000000000106', 'Cottage', '7 Chemin du Lac');
insert into public.contact_phones (company_id, contact_id, label, phone_e164)
values ('c0183000-0000-4000-8000-000000000010', 'c0183000-0000-4000-8000-000000000106', 'Work', '+15145557777');

insert into public.tasks (id, company_id, created_by_user_id, title, description, addr_street, addr_city, addr_postal_code)
select ('c0183000-0000-4000-8000-0000000002' || lpad(n::text, 2, '0'))::uuid,
       'c0183000-0000-4000-8000-000000000010', 'c0183000-0000-4000-8000-000000000001', title, body, street, city, postal
from (values
  (1, 'Réparer le robinet', '', null, null, null),
  (2, 'Fix the boiler',     'Bring the ladder', '41 Bay St', 'Montréal', 'M5V 2T6'),
  (3, 'Quote for the deck', '', null, null, null)
) v(n, title, body, street, city, postal);

do $$
declare q text; v_quick uuid[]; v_slow uuid[]; v_found integer := 0;
  c constant uuid := 'c0183000-0000-4000-8000-000000000010';
begin
  foreach q in array array['cote', 'Côté', 'tremblay', 'Tremblya', 'saint-elie', 'queen st', 'levis', 'example.com', '4417',
    '100%_ok', 'pot\back', '%', '_', 'chemin', '(514) 555-7777', '+1416555', '1003', 'a', 'an', '', ' ', '''', 'nobody here'] loop
    select array_agg(distinct i order by i) into v_quick from public.contact_ids_matching(c, q) i;
    select array_agg(ct.id order by ct.id) into v_slow from public.contacts ct
      where ct.company_id = c and ct.deleted_at is null and public.contact_matches_search(ct, q);
    if v_quick is distinct from v_slow then
      raise exception 'YW-1 FAILED: "%" finds % and not %', q, v_quick, v_slow;
    end if;
    v_found := v_found + (v_quick is not null)::int;
  end loop;
  if v_found < 15 then raise exception 'YW-1 FAILED: only % of the searches found somebody', v_found; end if;
  raise notice 'YW-1 PASSED: customers are found as before';
end $$;

do $$
declare q text; v_want text; v_got text; v_number integer;
  c constant uuid := 'c0183000-0000-4000-8000-000000000010';
begin
  select number into v_number from public.tasks where id = 'c0183000-0000-4000-8000-000000000203';
  for q, v_want in select * from (values
    ('reparer', '01'), ('boiler', '02'), ('boilr', '02'), ('ladder', '02'), ('bay st', '02'), ('montreal', '02'),
    ('m5v', '02'), ('th', '02,03'), ('qu', '03'), ('T-' || v_number, '03'), ('#' || v_number, '03'), ('nothing like it', null)) v loop
    select string_agg(distinct right(i::text, 2), ',' order by right(i::text, 2)) into v_got
      from public.task_ids_matching(c, q) i;
    if v_got is distinct from v_want then raise exception 'YW-2 FAILED: "%" finds % and not %', q, v_got, v_want; end if;
  end loop;
  if public.api_search_v2(c, 'boiler', 5, 5, 5, 5, 5)#>>'{tasks,0,title}' is distinct from 'Fix the boiler' then
    raise exception 'YW-2 FAILED: the search page doesn''t show the task';
  end if;
  raise notice 'YW-2 PASSED: tasks are found by words, number and address';
end $$;

-- Enough others that an index is worth it.
insert into public.contacts (company_id, phone_e164, consent_source, name)
select 'c0183000-0000-4000-8000-000000000010', '+1647' || (2000000 + n), 'inbound_sms', 'Customer ' || md5(n::text)
from generate_series(1, 3000) n;
insert into public.contact_addresses (company_id, contact_id, label, address)
select company_id, id, 'Home', repeat(md5(phone_e164) || ' ', 12) from public.contacts
where company_id = 'c0183000-0000-4000-8000-000000000010' and phone_e164 like '+1647%';
insert into public.tasks (company_id, created_by_user_id, title)
select 'c0183000-0000-4000-8000-000000000010', 'c0183000-0000-4000-8000-000000000001', md5(n::text)
from generate_series(1, 3000) n;
select gin_clean_pending_list(('public.' || i)::regclass)
from unnest(array['contacts_words_trgm', 'contacts_name_unaccented_trgm', 'contact_addresses_unaccented_trgm', 'tasks_words_trgm']) i;
analyze public.contacts, public.contact_addresses, public.tasks;

select count(*) from public.contact_ids_matching('c0183000-0000-4000-8000-000000000010', 'tremblay');
select count(*) from public.task_ids_matching('c0183000-0000-4000-8000-000000000010', 'boiler');

do $$
declare v_index text;
begin
  foreach v_index in array array['contacts_words_trgm', 'contacts_name_unaccented_trgm',
    'contact_addresses_unaccented_trgm', 'tasks_words_trgm'] loop
    if coalesce(pg_stat_get_xact_numscans(('public.' || v_index)::regclass), 0) = 0 then
      raise exception 'YW-3 FAILED: % is never read, so its words and the search''s differ', v_index;
    end if;
  end loop;
  raise notice 'YW-3 PASSED: each search goes through its index';
end $$;

-- Marie wrote a year ago and again yesterday, from two numbers of ours. Jean is new.
insert into public.conversations (id, company_id, contact_id, phone_number_id, status, closed_at, contact_phone_e164)
values ('c0183000-0000-4000-8000-000000000301', 'c0183000-0000-4000-8000-000000000010',
        'c0183000-0000-4000-8000-000000000101', 'c0183000-0000-4000-8000-000000000020', 'closed', now() - interval '300 days', '+14165551001'),
       ('c0183000-0000-4000-8000-000000000302', 'c0183000-0000-4000-8000-000000000010',
        'c0183000-0000-4000-8000-000000000101', 'c0183000-0000-4000-8000-000000000020', 'open', null, '+14165551001'),
       ('c0183000-0000-4000-8000-000000000303', 'c0183000-0000-4000-8000-000000000010',
        'c0183000-0000-4000-8000-000000000102', 'c0183000-0000-4000-8000-000000000020', 'open', null, '+14165551002');
insert into public.messages (company_id, conversation_id, direction, body, status, segments, created_at)
select 'c0183000-0000-4000-8000-000000000010', ('c0183000-0000-4000-8000-00000000030' || n)::uuid,
       'inbound', 'Hello', 'received', 1, now() - ago
from (values (1, interval '365 days'), (2, interval '1 day'), (3, interval '2 days')) v(n, ago);

do $$
declare v record; v_times jsonb;
  c constant uuid := 'c0183000-0000-4000-8000-000000000010';
begin
  select sum(new_customer) as fresh, sum("returning") as back into v
    from public.api_lead_source_report(c, now() - interval '30 days', now() + interval '1 minute');
  if (v.fresh, v.back) is distinct from (1::numeric, 1::numeric) then
    raise exception 'YW-4 FAILED: % new and % returning', v.fresh, v.back;
  end if;
  v_times := public.api_response_time_stats(c, now() - interval '30 days', now() + interval '1 minute');
  if (v_times->>'leads')::int is distinct from 2 then raise exception 'YW-4 FAILED: % leads', v_times->>'leads'; end if;
  raise notice 'YW-4 PASSED: a customer from before is returning, not new';
end $$;

insert into public.tasks (company_id, created_by_user_id, conversation_id, message_id, title)
select company_id, 'c0183000-0000-4000-8000-000000000001', conversation_id, id, 'Call Jean back'
from public.messages where conversation_id = 'c0183000-0000-4000-8000-000000000303';
update public.messages set deleted_at = now() - interval '1 hour' where conversation_id = 'c0183000-0000-4000-8000-000000000303';
update public.conversations set deleted_at = now() where id = 'c0183000-0000-4000-8000-000000000301';

do $$
declare v jsonb;
begin
  select jsonb_agg(line) into v from public.api_list_trash('c0183000-0000-4000-8000-000000000010', 10) line;
  if jsonb_array_length(v) is distinct from 2
     or v#>>'{0,kind}' is distinct from 'conversation' or (v#>>'{0,message_count}')::int is distinct from 1
     or v#>>'{1,kind}' is distinct from 'message' or v#>>'{1,linked_tasks,0,title}' is distinct from 'Call Jean back' then
    raise exception 'YW-5 FAILED: %', v;
  end if;
  raise notice 'YW-5 PASSED: the trash says what each line held';
end $$;

rollback;
