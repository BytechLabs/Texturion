\set ON_ERROR_STOP on
begin;

-- D282: a quote with several prices is one offer until the customer picks a price.
do $$
declare
  owner_id uuid := gen_random_uuid();
  company uuid := gen_random_uuid();
  line uuid;
  contact uuid := gen_random_uuid();
  conversation uuid := gen_random_uuid();
  offer uuid := gen_random_uuid();
  plain uuid := gen_random_uuid();
  prices jsonb := '[{"name": "One coat", "amount_cents": 180000}, {"name": "Two coats", "amount_cents": 240000}]';
  q public.quotes%rowtype;
  told jsonb;
  bad jsonb;
begin
  insert into auth.users(id, email) values (owner_id, 'options-owner@example.test');
  insert into public.companies(id, name, owner_user_id, country, requested_area_code, aup_accepted_at)
  values (company, 'Quote options', owner_id, 'CA', '416', now());
  insert into public.company_members(company_id, user_id, role) values (company, owner_id, 'owner');
  insert into public.phone_numbers(company_id, country, status, provisioning_key) values (company, 'CA', 'active', gen_random_uuid()::text) returning id into line;
  insert into public.contacts(id, company_id, phone_e164) values (contact, company, '+14165550148');
  insert into public.conversations(id, company_id, contact_id, contact_phone_e164, phone_number_id)
  values (conversation, company, contact, '+14165550148', line);

  foreach bad in array array[
    '[]', '[{"name": "Only one", "amount_cents": 100}]',
    '[{"name": "A", "amount_cents": 1}, {"name": "B", "amount_cents": 1}, {"name": "C", "amount_cents": 1}, {"name": "D", "amount_cents": 1}]',
    '[{"name": " ", "amount_cents": 100}, {"name": "B", "amount_cents": 100}]',
    '[{"name": "A", "amount_cents": 0}, {"name": "B", "amount_cents": 100}]',
    '[{"name": "A", "amount_cents": 10.5}, {"name": "B", "amount_cents": 100}]',
    '[{"name": "A", "amount_cents": "100"}, {"name": "B", "amount_cents": 100}]',
    '[{"name": "A"}, {"name": "B", "amount_cents": 100}]',
    '{"name": "A", "amount_cents": 100}', '"A"', 'null'
  ]::jsonb[] loop
    if public.quote_options_are_whole(bad) then raise exception 'These are not prices to pick from: %', bad; end if;
  end loop;

  insert into public.quotes(id, company_id, conversation_id, contact_id, amount_cents, currency, description, status, expires_at, created_by, options)
  values (offer, company, conversation, contact, 180000, 'cad', 'Paint the hall', 'draft', now() + interval '14 days', owner_id, prices),
         (plain, company, conversation, contact, 45000, 'cad', 'Paint the door', 'draft', now() + interval '14 days', owner_id, null);
  update public.quotes set status = 'sent', sent_at = now() where id in (offer, plain);
  perform public.api_mint_public_link(repeat('b', 64), company, 'quote_view', 'quote', offer, now() + interval '14 days', null, owner_id);

  if public.api_record_quote_decision(company, offer, 'accepted', owner_id, null, null, null, null)
  then raise exception 'A yes that names no price was taken'; end if;
  if public.api_record_quote_decision(company, offer, 'accepted', owner_id, null, null, null, null, 2::smallint)
    or public.api_record_quote_decision(company, offer, 'accepted', owner_id, null, null, null, null, (-1)::smallint)
  then raise exception 'A price that is not on offer was taken'; end if;
  if public.api_record_quote_decision(company, plain, 'accepted', owner_id, null, null, null, null, 0::smallint)
  then raise exception 'A quote with one price took a choice'; end if;

  if not public.api_record_quote_decision(company, offer, 'accepted', owner_id, null, null, null, null, 1::smallint)
  then raise exception 'The second price was refused'; end if;
  select * into q from public.quotes where id = offer;
  if (q.status, q.amount_cents, q.description, q.chosen_option) is distinct from ('accepted', 240000::bigint, 'Paint the hall: Two coats', 1::smallint)
  then raise exception 'The quote is not the price they chose: %', q; end if;
  select e.payload into told from public.conversation_events e
  where e.conversation_id = conversation and e.type = 'quote_accepted';
  if (told ->> 'amount_cents', told ->> 'description') is distinct from ('240000', 'Paint the hall: Two coats')
  then raise exception 'The history names another price: %', told; end if;

  if not public.api_undo_quote_acceptance(company, offer, owner_id) then raise exception 'The yes could not be taken back'; end if;
  select * into q from public.quotes where id = offer;
  if (q.status, q.amount_cents, q.description, q.chosen_option, q.options) is distinct from ('sent', 180000::bigint, 'Paint the hall', null::smallint, prices)
  then raise exception 'Not every price is on offer again: %', q; end if;

  if not public.api_record_quote_decision(company, offer, 'declined', owner_id, null, null, 'Too much', null)
  then raise exception 'A no to all of them was refused'; end if;
  select * into q from public.quotes where id = offer;
  if (q.amount_cents, q.description) is distinct from (180000::bigint, 'Paint the hall')
  then raise exception 'A no changed the quote: %', q; end if;
  select e.payload into told from public.conversation_events e
  where e.conversation_id = conversation and e.type = 'quote_declined';
  if (told ->> 'amount_cents', told ->> 'highest_cents') is distinct from ('180000', '240000')
  then raise exception 'The history does not say which prices they said no to: %', told; end if;

  perform public.erase_purged_conversation_content(company, conversation);
  if exists (select 1 from public.quotes where conversation_id = conversation and (options is not null or description <> 'Removed'))
  then raise exception 'What was offered is still there after it was erased'; end if;
end $$;

rollback;
