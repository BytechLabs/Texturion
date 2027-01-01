\set ON_ERROR_STOP on
begin;

-- D290: a quote reminds the customer by itself, until they get in touch.
do $$
declare
  owner_id uuid := gen_random_uuid();
  company uuid := gen_random_uuid();
  line uuid;
  contact uuid := gen_random_uuid();
  conversation uuid := gen_random_uuid();
  due uuid := gen_random_uuid();
  coming uuid := gen_random_uuid();
  answered uuid := gen_random_uuid();
  lapsed uuid := gen_random_uuid();
  claimed uuid[];
  sent jsonb;
  lost uuid;
begin
  insert into auth.users(id, email) values (owner_id, 'reminder-owner@example.test');
  insert into public.companies(id, name, owner_user_id, country, requested_area_code, aup_accepted_at, subscription_status, plan)
  values (company, 'Quote reminders', owner_id, 'CA', '416', now(), 'active', 'starter');
  insert into public.company_members(company_id, user_id, role) values (company, owner_id, 'owner');
  insert into public.phone_numbers(company_id, country, status, provisioning_key) values (company, 'CA', 'active', gen_random_uuid()::text) returning id into line;
  insert into public.contacts(id, company_id, phone_e164) values (contact, company, '+14165550148');
  insert into public.conversations(id, company_id, contact_id, contact_phone_e164, phone_number_id)
  values (conversation, company, contact, '+14165550148', line);
  insert into public.quotes(id, company_id, conversation_id, contact_id, amount_cents, currency, description, status, sent_at, expires_at, created_by, auto_remind, next_reminder_at)
  values
    (due, company, conversation, contact, 45000, 'cad', 'Due', 'sent', now() - interval '3 days', now() + interval '11 days', owner_id, true, now() - interval '1 minute'),
    (coming, company, conversation, contact, 45000, 'cad', 'Coming', 'viewed', now(), now() + interval '14 days', owner_id, true, now() + interval '3 days'),
    (answered, company, conversation, contact, 45000, 'cad', 'Answered', 'accepted', now() - interval '3 days', now() + interval '11 days', owner_id, true, now() - interval '1 minute'),
    (lapsed, company, conversation, contact, 45000, 'cad', 'Lapsed', 'sent', now() - interval '20 days', now() - interval '6 days', owner_id, true, now() - interval '13 days');

  select array_agg(id) into claimed from public.api_claim_due_quote_reminders(now(), 50, 1800);
  if claimed is distinct from array[due] then raise exception 'The wrong reminders are due: %', claimed; end if;
  if exists (select 1 from public.api_claim_due_quote_reminders(now(), 50, 1800))
  then raise exception 'Two runs took the same reminder'; end if;
  if not exists (select 1 from public.api_claim_due_quote_reminders(now() + interval '31 minutes', 50, 1800))
  then raise exception 'A reminder that came to nothing was never tried again'; end if;

  sent := public.api_gate_public_link_send(company, conversation, owner_id, 'Still open', 'quote-reminder:1', 1, '[{"token_hash": "none", "purpose": "quote_view"}]', 'quote_reminder');

  if (sent #>> '{message,automated}', sent #>> '{message,automation}') is distinct from ('true', 'quote_reminder')
  then raise exception 'The text does not say it went out by itself: %', sent; end if;
  sent := public.gate_outbound_send(company, conversation, owner_id, 'Hello', 'by-hand', 1);
  if (sent #>> '{message,automated}', sent #>> '{message,automation}') is distinct from ('false', null)
  then raise exception 'A text somebody wrote says it went out by itself: %', sent; end if;
  if (select next_reminder_at from public.quotes where id = coming) is null
  then raise exception 'Our own text stopped the reminders'; end if;

  insert into public.messages(company_id, conversation_id, direction, body, status, segments)
  values (company, conversation, 'inbound', 'Let me think about it', 'received', 1);
  if exists (select 1 from public.quotes where conversation_id = conversation and next_reminder_at is not null)
  then raise exception 'A customer who wrote is still reminded'; end if;

  update public.quotes set next_reminder_at = now() + interval '3 days' where id = coming;
  insert into public.calls(call_session_id, company_id, conversation_id, contact_id, phone_number_id, caller_e164, direction, outcome, started_at)
  values ('reminder-call', company, conversation, contact, line, '+14165550148', 'inbound', 'missed', now());
  if (select next_reminder_at from public.quotes where id = coming) is not null
  then raise exception 'A customer who called is still reminded'; end if;

  -- D276: the text that carried the quote, or the last reminder about it, never arrived.
  foreach lost in array array[(sent #>> '{message,id}')::uuid, gen_random_uuid()] loop
    if not exists (select 1 from public.messages where id = lost) then
      insert into public.messages(id, company_id, conversation_id, direction, body, status, segments, sent_by_user_id)
      values (lost, company, conversation, 'outbound', 'Still open', 'sent', 1, owner_id);
      update public.quotes set message_id = null, reminder_message_id = lost where id = coming;
    else
      update public.quotes set message_id = lost, reminder_message_id = null where id = coming;
    end if;
    update public.quotes set next_reminder_at = now() + interval '3 days' where id in (coming, due);
    update public.messages set status = 'failed' where id = lost;
    if (select next_reminder_at from public.quotes where id = coming) is not null
    then raise exception 'A quote whose text never arrived still sends reminders by itself'; end if;
    if (select next_reminder_at from public.quotes where id = due) is null
    then raise exception 'A lost text stopped the reminders of another quote'; end if;
  end loop;
end $$;

-- A batch keeps to its size when a table that was nearly empty at the database's last look fills up
-- (a_batch_keeps_to_its_size.test.sql says why).
delete from public.quotes;
create function pg_temp.due_quotes(p_from integer, p_to integer) returns void
language sql as $$
  insert into public.quotes (company_id, conversation_id, contact_id, amount_cents, currency, description, status, sent_at, expires_at, auto_remind, next_reminder_at)
  select c.company_id, c.id, c.contact_id, 45000, 'cad', 'Batch', 'sent', now() - interval '3 days', now() + interval '11 days', true, now() - (50 - n) * interval '1 minute'
    from generate_series(p_from, p_to) n
    cross join (select * from public.conversations order by created_at desc, id limit 1) c;
$$;
select pg_temp.due_quotes(1, 1);
analyze public.quotes;
select pg_temp.due_quotes(2, 41);
do $$
declare
  v_claimed integer;
begin
  perform public.api_claim_due_quote_reminders(now(), 10, 300);
  select count(*) into v_claimed from public.quotes where reminding_at is not null;
  if v_claimed is distinct from 10 then
    raise exception 'A batch of 10 quote reminders took % of 41', v_claimed;
  end if;
end $$;

rollback;
