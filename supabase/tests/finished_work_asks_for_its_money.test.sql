\set ON_ERROR_STOP on
begin;

-- D338: what a finished, quoted task still has to be asked for.
do $$
declare
  owner_id uuid := gen_random_uuid();
  company uuid := gen_random_uuid();
  other_company uuid := gen_random_uuid();
  line uuid;
  contact uuid := gen_random_uuid();
  conversation uuid := gen_random_uuid();
  carrier uuid;
  offer uuid := gen_random_uuid();
  work uuid;
  asked uuid := gen_random_uuid();
  other_work uuid;
  other_asked uuid := gen_random_uuid();
  left_over record;
begin
  insert into auth.users(id, email) values (owner_id, 'to-bill-owner@example.test');
  insert into public.companies(id, name, owner_user_id, country, requested_area_code, aup_accepted_at)
  values (company, 'To bill', owner_id, 'CA', '416', now()), (other_company, 'Another', owner_id, 'CA', '416', now());
  insert into public.company_members(company_id, user_id, role) values (company, owner_id, 'owner');
  insert into public.phone_numbers(company_id, country, status, provisioning_key) values (company, 'CA', 'active', gen_random_uuid()::text) returning id into line;
  insert into public.contacts(id, company_id, phone_e164) values (contact, company, '+14165550148');
  insert into public.conversations(id, company_id, contact_id, contact_phone_e164, phone_number_id)
  values (conversation, company, contact, '+14165550148', line);
  insert into public.messages(company_id, conversation_id, direction, body, status, sent_by_user_id)
  values (company, conversation, 'outbound', 'The quote', 'delivered', owner_id) returning id into carrier;
  insert into public.quotes(id, company_id, conversation_id, contact_id, amount_cents, currency, description, status, expires_at, created_by, message_id)
  values (offer, company, conversation, contact, 45000, 'cad', 'Replace the blower motor', 'draft', now() + interval '14 days', owner_id, carrier);
  update public.quotes set status = 'sent', sent_at = now() where id = offer;
  perform public.api_mint_public_link(repeat('c', 64), company, 'quote_view', 'quote', offer, now() + interval '14 days', null, owner_id);
  if not public.api_record_quote_decision(company, offer, 'accepted', owner_id, null, null, null, null) then
    raise exception 'The yes was refused'; end if;
  perform public.create_task(p_company_id => company, p_message_id => carrier, p_title => 'Replace the blower motor',
    p_description => null, p_assigned_user_id => null, p_due_at => null, p_actor_user_id => owner_id, p_addr_street => null,
    p_addr_unit => null, p_addr_city => null, p_addr_state => null, p_addr_postal_code => null, p_addr_country => null, p_addr_provenance => null);
  select t.id into strict work from public.tasks t where t.company_id = company and t.message_id = carrier;

  if exists (select 1 from public.api_work_to_bill(company)) then raise exception 'Work nobody finished asks for money'; end if;

  update public.messages set done_at = now(), done_by_user_id = owner_id where id = carrier;
  select * into strict left_over from public.api_work_to_bill(company);
  if (left_over.quote_id, left_over.task_id, left_over.conversation_id, left_over.contact_id, left_over.phone_number_id, left_over.amount_cents, left_over.currency)
     is distinct from (offer, work, conversation, contact, line, 45000::bigint, 'cad') then
    raise exception 'The finished work reads %', left_over; end if;
  if not exists (select 1 from public.api_work_to_bill(company, conversation)) or not exists (select 1 from public.api_work_to_bill(company, null, work))
    or exists (select 1 from public.api_work_to_bill(company, gen_random_uuid())) or exists (select 1 from public.api_work_to_bill(company, null, gen_random_uuid()))
    or exists (select 1 from public.api_work_to_bill(other_company, conversation)) then
    raise exception 'It answers for another conversation, task or workspace'; end if;
  update public.messages set done_at = null, done_by_user_id = null where id = carrier;
  if exists (select 1 from public.api_work_to_bill(company)) then raise exception 'Work that is open again asks for money'; end if;
  update public.messages set done_at = now(), done_by_user_id = owner_id where id = carrier;
  raise notice 'TB-1 PASSED: finished work that was quoted asks for its money';

  -- A deposit leaves the rest.
  insert into public.payment_requests(id, company_id, conversation_id, contact_id, amount_cents, currency, description, expires_at, created_by, quote_id)
  values (asked, company, conversation, contact, 20000, 'cad', 'Deposit', now() + interval '14 days', owner_id, offer);
  select * into strict left_over from public.api_work_to_bill(company);
  if left_over.amount_cents is distinct from 25000 then raise exception 'After the deposit it asks for %', left_over.amount_cents; end if;
  -- A text that never went out asked for nothing. What somebody let go counts.
  update public.payment_requests set status = 'cancelled', cancelled_at = now() where id = asked;
  if (select amount_cents from public.api_work_to_bill(company)) is distinct from 45000 then raise exception 'A request that never went out counts'; end if;
  update public.payment_requests set cancelled_by = owner_id where id = asked;
  if (select amount_cents from public.api_work_to_bill(company)) is distinct from 25000 then raise exception 'An amount somebody let go is asked for again'; end if;
  raise notice 'TB-2 PASSED: a deposit leaves the rest, and what was let go stays let go';

  -- An app from before this says no quote. Asked after the yes, it is for the work they said yes to.
  insert into public.payment_requests(company_id, conversation_id, contact_id, amount_cents, currency, description, expires_at, created_by)
  values (company, conversation, contact, 30000, 'cad', 'The rest, with tax', now() + interval '14 days', owner_id);
  if exists (select 1 from public.api_work_to_bill(company)) then raise exception 'Work that was paid for asks again'; end if;
  delete from public.payment_requests where company_id = company;
  insert into public.payment_requests(company_id, conversation_id, contact_id, amount_cents, currency, description, expires_at, created_by, created_at)
  values (company, conversation, contact, 30000, 'cad', 'The fence last spring', now() + interval '14 days', owner_id, now() - interval '90 days');
  if (select amount_cents from public.api_work_to_bill(company)) is distinct from 45000 then raise exception 'An older payment counts for this work'; end if;
  raise notice 'TB-3 PASSED: a payment that names no quote counts when it came after the yes';

  -- One that names other work is for that work, and one that names this work is for this (D345).
  insert into public.tasks(company_id, conversation_id, title, created_by_user_id) values (company, conversation, 'Clean the ducts', owner_id)
  returning id into other_work;
  insert into public.payment_requests(id, company_id, conversation_id, contact_id, amount_cents, currency, description, expires_at, created_by, task_id)
  values (other_asked, company, conversation, contact, 18000, 'cad', 'Clean the ducts', now() + interval '14 days', owner_id, other_work);
  if (select amount_cents from public.api_work_to_bill(company)) is distinct from 45000 then raise exception 'A payment for other work counts for this work'; end if;
  update public.payment_requests set task_id = work where id = other_asked;
  if (select amount_cents from public.api_work_to_bill(company)) is distinct from 27000 then raise exception 'A payment for this work does not count'; end if;
  delete from public.payment_requests where id = other_asked;
  raise notice 'TB-4 PASSED: a payment that names its task counts for that work only';

  -- Somebody says it is settled. Taking the yes back starts over.
  update public.quotes set settled_at = now() where id = offer;
  if exists (select 1 from public.api_work_to_bill(company)) then raise exception 'Settled work asks again'; end if;
  if not public.api_undo_quote_acceptance(company, offer, owner_id) then raise exception 'The yes could not be taken back'; end if;
  if exists (select 1 from public.tasks where id = work and deleted_at is not null) then raise exception 'Finished work went with the yes'; end if;
  if (select settled_at from public.quotes where id = offer) is not null then raise exception 'A new yes would be settled already'; end if;
  raise notice 'TB-5 PASSED: settled work asks no more';
end $$;
rollback;
