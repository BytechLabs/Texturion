\set ON_ERROR_STOP on
begin;

-- D301: the front desk asks somebody new the owner's questions, one at a time.
create function pg_temp.hear(p_company uuid, p_conversation uuid, p_body text, p_leave boolean default false, p_asks boolean default false)
returns boolean language plpgsql as $$
declare
  v_message uuid;
begin
  insert into public.messages(company_id, conversation_id, direction, body, status, segments, created_at)
  values (p_company, p_conversation, 'inbound', p_body, 'received', 1, now()) returning id into v_message;
  return public.front_desk_hear(p_company, p_conversation, v_message,
    (select contact_phone_e164 from public.conversations where id = p_conversation), p_leave, p_asks, true);
end $$;

create function pg_temp.ask(p_company uuid, p_position integer, p_kind text, p_phone text default '+14165550148') returns jsonb language sql as $$
  select public.claim_front_desk_text(p_company, r.id, r.heard_at, now(), p_position, p_kind, 'What''s the address?', 1)
    from public.front_desk_runs r where r.company_id = p_company and r.phone_e164 = p_phone order by r.started_at desc, r.ended_at desc nulls first limit 1;
$$;

-- Everything so far happened a while ago.
create function pg_temp.later(p_company uuid, p_by interval default '2 minutes') returns void language sql as $$
  update public.messages set created_at = created_at - p_by where company_id = p_company;
  update public.front_desk_runs set started_at = started_at - p_by, heard_at = heard_at - p_by, due_at = due_at - p_by,
    asked_at = asked_at - p_by, first_asked_at = first_asked_at - p_by, ended_at = ended_at - p_by where company_id = p_company;
$$;

do $$
declare
  owner_id uuid := gen_random_uuid();
  company uuid := gen_random_uuid();
  other uuid := gen_random_uuid();
  line uuid;
  second_line uuid;
  contact uuid := gen_random_uuid();
  conversation uuid := gen_random_uuid();
  second uuid := gen_random_uuid();
  run public.front_desk_runs;
  result jsonb;
  n integer;
  phone text;
  one uuid;
  why text;
begin
  insert into auth.users(id, email) values (owner_id, 'desk-owner@example.test');
  insert into public.companies(id, name, owner_user_id, country, requested_area_code, aup_accepted_at, subscription_status, plan)
  values (company, 'Front desk', owner_id, 'CA', '416', now(), 'active', 'starter'), (other, 'Another', owner_id, 'CA', '416', now(), 'active', 'pro');
  insert into public.company_members(company_id, user_id, role) values (company, owner_id, 'owner');
  insert into public.phone_numbers(company_id, country, status, provisioning_key, number_e164)
  values (company, 'CA', 'active', gen_random_uuid()::text, '+14165550100') returning id into line;
  insert into public.phone_numbers(company_id, country, status, provisioning_key, number_e164)
  values (company, 'CA', 'active', gen_random_uuid()::text, '+14165550101') returning id into second_line;
  insert into public.contacts(id, company_id, phone_e164) values (contact, company, '+14165550148');
  insert into public.conversations(id, company_id, contact_id, contact_phone_e164, phone_number_id)
  values (conversation, company, contact, '+14165550148', line), (second, company, contact, '+14165550148', second_line);

  if (select front_desk_enabled from public.companies where id = company) or pg_temp.hear(company, conversation, 'Hi')
  then raise exception 'It is on before anybody turned it on'; end if;
  update public.companies set front_desk_enabled = true where id = company;

  -- Who is not somebody new, or not somebody at all.
  if pg_temp.hear(company, conversation, 'URGENT', true) then raise exception 'It asked in an emergency'; end if;
  insert into public.blocked_senders(company_id, phone_e164) values (company, '+14165550148');
  if pg_temp.hear(company, conversation, 'Hi') then raise exception 'It asked a blocked sender'; end if;
  delete from public.blocked_senders where company_id = company;
  insert into public.opt_outs(company_id, phone_e164, source) values (company, '+14165550148', 'stop_keyword');
  if pg_temp.hear(company, conversation, 'Hi') then raise exception 'It asked somebody who opted out'; end if;
  delete from public.opt_outs where company_id = company;
  update public.conversations set opt_out_hint_at = now() where id = second;
  if pg_temp.hear(company, conversation, 'Hi') then raise exception 'It asked somebody who said please stop on another line'; end if;
  update public.conversations set opt_out_hint_at = null where id = second;
  insert into public.messages(company_id, conversation_id, direction, body, status, segments, sent_by_user_id, created_at)
  values (company, second, 'outbound', 'See you Friday', 'delivered', 1, owner_id, now() - interval '20 days') returning id into one;
  if pg_temp.hear(company, conversation, 'Hi') then raise exception 'It asked somebody a teammate wrote to on another line'; end if;
  update public.messages set automated = true, automation = 'job_rating' where id = one;
  if pg_temp.hear(company, conversation, '5') then raise exception 'It asked somebody who was asked for a rating'; end if;
  update public.messages set automation = 'missed_call_text' where id = one;
  insert into public.tasks(company_id, conversation_id, contact_id, title, created_by_user_id, number)
  values (company, second, contact, 'Shower valve', owner_id, 1);
  if pg_temp.hear(company, conversation, 'Hi') then raise exception 'It asked somebody with an open task'; end if;
  update public.tasks set deleted_at = now() where company_id = company;
  update public.contacts set phone_e164 = '+14165550101' where id = contact;
  update public.conversations set contact_phone_e164 = '+14165550101' where id = conversation;
  if pg_temp.hear(company, conversation, 'Hi') then raise exception 'It asked one of our own numbers'; end if;
  update public.contacts set phone_e164 = '+14165550148' where id = contact;
  update public.conversations set contact_phone_e164 = '+14165550148' where id = conversation;
  if exists (select 1 from public.front_desk_runs) then raise exception 'Something started a round'; end if;

  -- One round, one question at a time, and only after they stopped typing.
  if not pg_temp.hear(company, conversation, 'My shower valve is leaking') then raise exception 'Somebody new is not asked anything'; end if;
  if pg_temp.hear(company, second, 'Same on your other line') then raise exception 'Two lines ask the same person'; end if;
  if exists (select 1 from public.api_claim_due_front_desk(50)) then raise exception 'It asked before they stopped typing'; end if;
  perform pg_temp.later(company);
  if (select count(*) from public.api_claim_due_front_desk(50)) is distinct from 1 or exists (select 1 from public.api_claim_due_front_desk(50))
  then raise exception 'One question was handed to nobody or to two runs'; end if;
  select * into run from public.front_desk_runs;
  perform pg_temp.hear(company, conversation, 'since Friday');
  result := public.claim_front_desk_text(company, run.id, run.heard_at, now(), 1, 'address', 'What''s the address?', 1);
  if result ->> 'skipped' is distinct from 'changed' then raise exception 'It asked over what they were writing: %', result; end if;
  if public.claim_front_desk_text(other, run.id, run.heard_at, now(), 1, 'address', 'Hi', 1) ->> 'skipped' is distinct from 'changed'
  then raise exception 'Another workspace wrote in this one'; end if;
  result := pg_temp.ask(company, 1, 'address');
  if (result #>> '{message,automation}', result #>> '{message,automated}') is distinct from ('front_desk', 'true')
  then raise exception 'The question does not say who asked: %', result; end if;
  if pg_temp.ask(company, 1, 'address') ->> 'skipped' is distinct from 'changed' then raise exception 'The same question went twice'; end if;
  if public.claim_auto_reply(company, conversation, 'We are closed', 1, 10800) ->> 'skipped' is distinct from 'throttled'
  then raise exception 'The away reply came after a question'; end if;
  update public.messages set status = 'failed' where company_id = company and automation = 'front_desk';
  select id into one from public.messages where company_id = company and automation = 'front_desk';
  if public.claim_message_retry(company, one, 900) ->> 'error' is distinct from 'front_desk' then raise exception 'A question can be sent again'; end if;
  update public.messages set status = 'sent' where id = one;

  -- An answer fills in what is empty, and says who said it.
  perform pg_temp.later(company);
  if not pg_temp.hear(company, conversation, '12 Elm St') then raise exception 'An answer ended it'; end if;
  if not public.front_desk_learn(company, run.id, 'address', '12 Elm St') or public.front_desk_learn(company, run.id, 'address', '99 Oak Ave')
    or public.front_desk_learn(other, run.id, 'name', 'Dana') or public.front_desk_learn(company, run.id, 'notes', 'Dana')
  then raise exception 'What they said was not saved, or replaced something'; end if;
  if (select address from public.contacts where id = contact) is distinct from '12 Elm St'
    or (select name from public.contacts where id = contact) is not null
  then raise exception 'What they said is not on the contact'; end if;
  if (select array_agg(actor_type || ':' || (payload ->> 'field')) from public.record_activity where record_id = contact and kind = 'edited' and payload ->> 'to' = '12 Elm St')
    is distinct from array['customer:address'] then raise exception 'The history does not say that the customer said it'; end if;

  -- Three questions and one thank you.
  perform pg_temp.later(company);
  if pg_temp.ask(company, 2, 'photo') ? 'skipped' then raise exception 'No second question'; end if;
  perform pg_temp.later(company);
  perform pg_temp.hear(company, conversation, 'No photo');
  if pg_temp.ask(company, 3, 'name') ? 'skipped' then raise exception 'No third question'; end if;
  perform pg_temp.later(company);
  perform pg_temp.hear(company, conversation, 'Dana');
  if pg_temp.ask(company, 3, null) ? 'skipped' then raise exception 'No thank you'; end if;
  if (select (asked, ended_because) from public.front_desk_runs where id = run.id) is distinct from (3::smallint, 'done'::text)
    or (select count(*) from public.messages where company_id = company and automation = 'front_desk') is distinct from 4
  then raise exception 'It did not end after the thank you'; end if;
  if pg_temp.hear(company, conversation, 'Thanks') or pg_temp.hear(company, second, 'Hi') then raise exception 'It started over'; end if;

  -- A deleted conversation or a merged contact doesn't start it over either.
  delete from public.messages where conversation_id = conversation;
  if pg_temp.hear(company, conversation, 'Hello again') then raise exception 'It forgot who it asked'; end if;
  perform pg_temp.later(company, '31 days');

  -- A person always wins, and so does anything they ask back.
  for n in 1..8 loop
    delete from public.messages where company_id = company;
    delete from public.front_desk_runs where company_id = company;
    update public.contacts set address = null where id = contact;
    if not pg_temp.hear(company, conversation, 'Hi') then raise exception 'Case % did not start', n; end if;
    perform pg_temp.later(company);
    if n = 1 then
      insert into public.messages(company_id, conversation_id, direction, body, status, segments, sent_by_user_id) values (company, second, 'outbound', 'On it', 'sent', 1, owner_id);
      why := 'person';
    elsif n = 2 then
      insert into public.calls(call_session_id, company_id, conversation_id, contact_id, phone_number_id, caller_e164, direction, outcome, started_at, answered_at, answered_by_user_id)
      values ('desk-call', company, conversation, contact, line, '+14165550148', 'inbound', 'answered', now(), now(), owner_id);
      why := 'person';
    elsif n = 3 then update public.conversations set status = 'closed', closed_at = now() where id = conversation; why := 'closed';
    elsif n = 4 then update public.companies set front_desk_enabled = false where id = company; why := 'off';
    elsif n = 5 then insert into public.opt_outs(company_id, phone_e164, source) values (company, '+14165550148', 'stop_keyword'); why := 'opted_out';
    elsif n = 6 then update public.phone_numbers set status = 'suspended' where id = line; why := 'number';
    elsif n = 7 then update public.companies set paused_at = now() where id = company; why := 'paused';
    else update public.conversations set is_spam = true where id = conversation; why := 'spam';
    end if;
    result := pg_temp.ask(company, 1, 'address');
    if result ->> 'skipped' is distinct from why or exists (select 1 from public.messages where company_id = company and automation = 'front_desk')
      or (select ended_at from public.front_desk_runs where company_id = company) is null
    then raise exception 'Case % still asked: %', n, result; end if;
    delete from public.calls where company_id = company;
    delete from public.opt_outs where company_id = company;
    update public.conversations set status = 'open', closed_at = null, is_spam = false where id = conversation;
    update public.companies set front_desk_enabled = true, paused_at = null where id = company;
    update public.phone_numbers set status = 'active' where id = line;
  end loop;

  -- Late is not at all. Before the first question a question is what they came with, and after it is for a person.
  delete from public.messages where company_id = company;
  delete from public.front_desk_runs where company_id = company;
  perform pg_temp.hear(company, conversation, 'Hi');
  select * into run from public.front_desk_runs where company_id = company;
  if public.claim_front_desk_text(company, run.id, run.heard_at, now() - interval '16 minutes', 1, 'address', 'Hi', 1) ->> 'skipped' is distinct from 'late'
  then raise exception 'A late question went out'; end if;
  delete from public.front_desk_runs where company_id = company;
  if not pg_temp.hear(company, conversation, 'Are you open?', false, true) then raise exception 'A first question back stopped it'; end if;
  if not pg_temp.hear(company, conversation, 'Hello?', false, true) or pg_temp.ask(company, 1, 'address') ? 'skipped' then raise exception 'It never asked'; end if;
  if pg_temp.hear(company, conversation, 'How much?', false, true) or pg_temp.ask(company, 2, 'photo') ->> 'skipped' is distinct from 'changed'
  then raise exception 'It went on after a question back'; end if;
  delete from public.front_desk_runs where company_id = company;
  delete from public.messages where company_id = company;
  perform pg_temp.hear(company, conversation, 'Hi');
  perform pg_temp.ask(company, 1, 'address');
  perform pg_temp.later(company, '25 hours');
  if pg_temp.hear(company, conversation, '12 Elm St') then raise exception 'It went on after a day'; end if;

  -- Ten new customers a day, and the owner is told once.
  delete from public.messages where company_id = company;
  for n in 1..12 loop
    phone := '+141655502' || lpad(n::text, 2, '0');
    insert into public.contacts(company_id, phone_e164) values (company, phone) returning id into one;
    insert into public.conversations(company_id, contact_id, contact_phone_e164, phone_number_id) values (company, one, phone, line) returning id into second;
    if n = 1 then delete from public.front_desk_runs where company_id = company; end if;
    if not pg_temp.hear(company, second, 'Hi') then raise exception 'Customer % is not new', n; end if;
    result := pg_temp.ask(company, 1, 'address', phone);
    if (n <= 10) is distinct from (result ? 'message') or n = 11 and result is distinct from '{"skipped": "full", "tell": true}'::jsonb
      or n = 12 and result is distinct from '{"skipped": "full", "tell": false}'::jsonb
    then raise exception 'Customer %: %', n, result; end if;
  end loop;
  -- The ones it started with are never left half way.
  if pg_temp.ask(company, 2, 'photo', '+14165550201') ? 'skipped' then raise exception 'The limit left somebody half way'; end if;

  -- It leaves the crew room to write.
  delete from public.front_desk_runs where company_id = company;
  insert into public.messages(company_id, conversation_id, direction, body, status, segments, sent_by_user_id, created_at)
  select company, conversation, 'outbound', 'Hi', 'delivered', 1, owner_id, now() - interval '30 minutes' from generate_series(1, 113);
  if not pg_temp.hear(company, second, 'Hi') or pg_temp.ask(company, 1, 'address', '+14165550212') ? 'skipped' then raise exception 'It stopped too early'; end if;
  delete from public.front_desk_runs where company_id = company;
  delete from public.messages where conversation_id = second;
  insert into public.messages(company_id, conversation_id, direction, body, status, segments, sent_by_user_id, created_at)
  values (company, conversation, 'outbound', 'Hi', 'delivered', 5, owner_id, now() - interval '30 minutes');
  if not pg_temp.hear(company, second, 'Hi') or pg_temp.ask(company, 1, 'address', '+14165550212') ->> 'skipped' is distinct from 'full'
  then raise exception 'It used the texts the crew needs this hour'; end if;
  delete from public.front_desk_runs where company_id = company;
  insert into public.messages(company_id, conversation_id, direction, body, status, segments, sent_by_user_id)
  values (company, conversation, 'outbound', 'Hi', 'sent', 1201, owner_id);
  update public.messages set created_at = now() - interval '2 hours' where company_id = company and conversation_id = conversation and direction = 'outbound';
  if not pg_temp.hear(company, second, 'Hi') or pg_temp.ask(company, 1, 'address', '+14165550212') ->> 'skipped' is distinct from 'full'
  then raise exception 'It used the texts the crew needs this month'; end if;

  -- Nothing is asked while support has the workspace closed, and a round that runs ends.
  update public.messages set created_at = now() - interval '40 days' where company_id = company;
  delete from public.front_desk_runs where company_id = company;
  if not pg_temp.hear(company, second, 'Hi') then raise exception 'It no longer starts'; end if;
  update public.companies set locked_at = now() where id = company;
  if pg_temp.hear(company, second, 'Ana') then raise exception 'It went on in a closed workspace'; end if;
  if exists (select 1 from public.front_desk_runs where company_id = company and ended_at is null) then raise exception 'The round did not end'; end if;
  delete from public.front_desk_runs where company_id = company;
  if pg_temp.hear(company, second, 'Hi') then raise exception 'It started in a closed workspace'; end if;
  update public.companies set locked_at = null where id = company;
  if not pg_temp.hear(company, second, 'Hi') then raise exception 'It did not come back'; end if;

  -- After a month nothing of it is left.
  update public.front_desk_runs set started_at = now() - interval '32 days';
  perform public.api_claim_due_front_desk(50);
  if exists (select 1 from public.front_desk_runs) then raise exception 'It keeps numbers for longer than it needs them'; end if;
end $$;

do $$
declare
  role_name text;
begin
  foreach role_name in array array['anon', 'authenticated'] loop
    if has_table_privilege(role_name, 'public.front_desk_runs', 'select')
      or has_function_privilege(role_name, 'public.claim_front_desk_text(uuid, uuid, timestamptz, timestamptz, integer, text, text, integer)', 'execute')
      or has_function_privilege(role_name, 'public.front_desk_hear(uuid, uuid, uuid, text, boolean, boolean, boolean)', 'execute')
      or has_function_privilege(role_name, 'public.front_desk_learn(uuid, uuid, text, text)', 'execute')
    then raise exception '% can reach the front desk', role_name; end if;
  end loop;
end $$;

rollback;
