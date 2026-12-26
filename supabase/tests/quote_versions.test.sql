\set ON_ERROR_STOP on
begin;

do $$
declare
  owner_id uuid := gen_random_uuid();
  company uuid := gen_random_uuid();
  line uuid;
  contact uuid := gen_random_uuid();
  conversation uuid := gen_random_uuid();
  first_quote uuid := gen_random_uuid();
  second_quote uuid := gen_random_uuid();
  told record;
begin
  insert into auth.users(id, email) values (owner_id, 'quote-owner@example.test');
  insert into public.companies(id, name, owner_user_id, country, requested_area_code, aup_accepted_at)
  values (company, 'Quote versions', owner_id, 'CA', '416', now());
  insert into public.company_members(company_id, user_id, role) values (company, owner_id, 'owner');
  insert into public.phone_numbers(company_id, country, status, provisioning_key) values (company, 'CA', 'active', gen_random_uuid()::text) returning id into line;
  insert into public.contacts(id, company_id, phone_e164) values (contact, company, '+14165550147');
  insert into public.conversations(id, company_id, contact_id, contact_phone_e164, phone_number_id)
  values (conversation, company, contact, '+14165550147', line);
  insert into public.quotes(id, company_id, conversation_id, contact_id, amount_cents, currency, description, status, expires_at, created_by)
  values (first_quote, company, conversation, contact, 45000, 'cad', 'Paint the hall', 'draft', now() + interval '14 days', owner_id);
  update public.quotes set status = 'sent', sent_at = now() where id = first_quote;
  perform public.api_mint_public_link(repeat('a', 64), company, 'quote_view', 'quote', first_quote, now() + interval '14 days', null, owner_id);

  insert into public.quotes(id, company_id, conversation_id, contact_id, amount_cents, currency, description, status, expires_at, created_by, replaces_quote_id)
  values (second_quote, company, conversation, contact, 50000, 'cad', 'Paint the hall and stairs', 'draft', now() + interval '14 days', owner_id, first_quote);
  if (select status from public.quotes where id = first_quote) is distinct from 'sent'
  then raise exception 'A draft withdrew the quote the customer has'; end if;

  update public.quotes set status = 'sent', sent_at = now() where id = second_quote;
  if (select status from public.quotes where id = first_quote) is distinct from 'withdrawn'
  then raise exception 'The customer holds two live prices'; end if;
  if (select status from public.quotes where id = second_quote) is distinct from 'sent'
  then raise exception 'The new quote was not left open'; end if;

  select e.actor_user_id, e.payload ->> 'description' as description into told
  from public.conversation_events e where e.conversation_id = conversation and e.type = 'quote_withdrawn';
  if (told.actor_user_id, told.description) is distinct from (owner_id, 'Paint the hall')
  then raise exception 'The history does not say which quote was withdrawn: %', told; end if;

  if (public.api_public_quote_withdrawal(repeat('a', 64)) ->> 'replaced') is distinct from 'true'
  then raise exception 'The old link does not say there is a newer quote'; end if;
end $$;

rollback;
