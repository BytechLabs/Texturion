-- What a customer owes, and money that didn't come through the link (D228).
--
-- A payment request was only ever a card link: with cash in hand, somebody
-- cancelled it or left it to run out. Now a request can be marked paid by hand,
-- and an amount can be written down without a link at all.

alter table public.payment_requests
  -- An amount written down by hand has no account behind it until there is a link.
  alter column stripe_account_id drop not null,
  -- Null on a paid row from before this column means it was paid by card.
  add column paid_by text check (paid_by in ('card', 'cash', 'cheque', 'transfer', 'other')),
  add column reminded_at timestamptz;

comment on column public.payment_requests.paid_by is
  'D228: how the money came. Card is written by the payment webhook, the rest by whoever took the money.';

-- The list of who owes: every request not settled, oldest first.
create index payment_requests_owed_idx
  on public.payment_requests (company_id, created_at)
  where status in ('requested', 'expired');

-- Marking one paid by hand can be taken back. A card payment can't.
create or replace function public.payment_requests_transition_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status and not (
       (old.status = 'requested' and new.status in ('paid', 'cancelled', 'expired'))
    or (old.status = 'paid' and new.status in ('requested'))
    or (old.status = 'cancelled' and new.status in ('paid'))
    or (old.status = 'expired' and new.status in ('requested', 'paid', 'cancelled'))
  ) then
    raise exception 'payment request % cannot go from % to %', old.id, old.status, new.status
      using errcode = 'check_violation';
  end if;
  if old.status = 'paid' and new.status = 'requested' and coalesce(old.paid_by, 'card') = 'card' then
    raise exception 'payment request % was paid by card and cannot be reopened', old.id
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

-- Only a link runs out. An amount written down is owed until it is settled.
create or replace function public.expire_payment_requests(p_limit int default 500)
returns int
language sql
security definer
set search_path = ''
as $$
  with due as (
    select id from public.payment_requests
     where status = 'requested'
       and expires_at <= now()
       and stripe_payment_link_id is not null
     order by expires_at
     limit p_limit
  ), moved as (
    update public.payment_requests p
       set status = 'expired', updated_at = now()
      from due
     where p.id = due.id
    returning p.id
  )
  select count(*)::int from moved;
$$;

-- A card payment on a request somebody already marked paid by hand is real
-- money, so it is recorded over the hand-made mark and the crew is told.
create or replace function public.api_mark_payment_request_paid(
  p_payment_link_id text,
  p_account         text,
  p_session         text,
  p_payment_intent  text,
  p_charge          text,
  p_amount_received int
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.payment_requests%rowtype;
begin
  select * into v_row
    from public.payment_requests
   where stripe_payment_link_id = p_payment_link_id
     and stripe_account_id = p_account
   limit 1;

  if v_row.id is null then
    return jsonb_build_object('outcome', 'unknown');
  end if;

  if v_row.paid_at is not null and coalesce(v_row.paid_by, 'card') = 'card' then
    return jsonb_build_object(
      'outcome', 'already_paid',
      'payment_request_id', v_row.id,
      'company_id', v_row.company_id,
      'conversation_id', v_row.conversation_id);
  end if;

  update public.payment_requests
     set status = 'paid',
         paid_at = now(),
         paid_by = 'card',
         amount_received_cents = p_amount_received,
         stripe_checkout_session_id = coalesce(p_session, stripe_checkout_session_id),
         stripe_payment_intent_id = coalesce(p_payment_intent, stripe_payment_intent_id),
         stripe_charge_id = coalesce(p_charge, stripe_charge_id),
         updated_at = now()
   where id = v_row.id
     and (paid_at is null or paid_by <> 'card')
  returning * into v_row;

  if v_row.id is null then
    return jsonb_build_object('outcome', 'already_paid');
  end if;

  return jsonb_build_object(
    'outcome', 'paid',
    'payment_request_id', v_row.id,
    'company_id', v_row.company_id,
    'conversation_id', v_row.conversation_id,
    'contact_id', v_row.contact_id,
    'amount_cents', v_row.amount_cents,
    'currency', v_row.currency,
    'description', v_row.description,
    'public_link_id', v_row.public_link_id);
end $$;

-- "The customer paid the payment request" is for the card. A hand-made mark is
-- recorded by the route that made it, with who made it.
drop trigger state_audit_payments_request_status_changed on public.payment_requests;
create trigger state_audit_payments_request_status_changed
  after update of status on public.payment_requests
  for each row
  when (old.status is distinct from new.status and (new.status <> 'paid' or new.paid_by is not distinct from 'card'))
  execute function public.state_transition_audit('payments.request_status_changed', 'payment_request', 'status', 'id', 'company_id', 'paid,expired');

alter function public.state_transition_expected(text, text, text) rename to state_transition_expected_before_money_owed;

create function public.state_transition_expected(p_machine text, p_from text, p_to text)
returns boolean
language sql immutable set search_path = '' as $$
  select public.state_transition_expected_before_money_owed(p_machine, p_from, p_to) or exists (
    select 1 from (values
      ('payment_request', null::text, 'paid'),
      ('payment_request', 'paid', 'requested'),
      ('payment_request', 'expired', 'requested'),
      ('payment_request', 'expired', 'cancelled')
    ) e(machine, from_state, to_state)
    where e.machine = p_machine and e.from_state is not distinct from p_from and e.to_state = p_to
  );
$$;

revoke execute on function public.state_transition_expected(text, text, text) from public, anon, authenticated;
