-- D365: a card payment that the customer's bank takes back says until when to answer, and how it ended.
alter type public.conversation_event_type add value if not exists 'payment_dispute_won';
alter type public.conversation_event_type add value if not exists 'payment_dispute_lost';

alter table public.payment_requests
  add column stripe_dispute_id text,
  add column dispute_answer_by timestamptz,
  add column dispute_outcome text,
  add column dispute_closed_at timestamptz,
  add constraint payment_requests_dispute_outcome_check check (dispute_outcome in ('won', 'lost'));
comment on column public.payment_requests.stripe_dispute_id is 'The dispute the other three columns are about. A charge can be disputed again after the first one ended.';
comment on column public.payment_requests.dispute_answer_by is 'Until when Stripe takes the business''s answer. Null once it has one, or when it takes none.';
comment on column public.payment_requests.dispute_outcome is 'won: the business keeps the money. lost: the customer does. Null while the bank decides.';
comment on column public.payment_requests.dispute_closed_at is 'When the bank decided.';

-- One event from Stripe about a dispute. Answers 'disputed', 'won' or 'lost' the first time it is so, and 'noop' after
-- that, so a repeated event writes and tells nobody twice. Stripe doesn't promise an order.
create function public.api_mark_payment_request_disputed(
  p_charge text, p_account text, p_dispute text, p_opening boolean,
  p_answer_by timestamptz default null, p_outcome text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.payment_requests%rowtype;
  v_starts boolean;
begin
  select * into v_row from public.payment_requests
   where stripe_charge_id = p_charge and stripe_account_id = p_account
   limit 1 for update;
  if v_row.id is null then
    return jsonb_build_object('outcome', 'unknown');
  end if;

  v_starts := v_row.disputed_at is null
    or (v_row.stripe_dispute_id <> p_dispute and v_row.dispute_outcome is not null);
  if not v_starts and (p_opening or v_row.dispute_outcome is not null
                       or v_row.stripe_dispute_id is distinct from p_dispute) then
    return jsonb_build_object('outcome', 'noop');
  end if;

  update public.payment_requests
     set disputed_at = case when v_starts then now() else disputed_at end,
         stripe_dispute_id = p_dispute,
         dispute_answer_by = case when p_outcome is null then p_answer_by end,
         dispute_outcome = p_outcome,
         dispute_closed_at = case when p_outcome is not null then now() end,
         updated_at = now()
   where id = v_row.id;

  return jsonb_build_object(
    'outcome', coalesce(p_outcome, case when v_starts then 'disputed' else 'noop' end),
    'payment_request_id', v_row.id,
    'company_id', v_row.company_id,
    'conversation_id', v_row.conversation_id,
    'amount_cents', v_row.amount_cents,
    'currency', v_row.currency,
    'description', v_row.description);
end $$;
comment on function public.api_mark_payment_request_disputed(text, text, text, boolean, timestamptz, text) is
  'D365: the only writer of a dispute on a payment. Refuses an event whose connected account is not the one the request was made with.';
revoke all on function public.api_mark_payment_request_disputed(text, text, text, boolean, timestamptz, text) from public, anon, authenticated;
grant execute on function public.api_mark_payment_request_disputed(text, text, text, boolean, timestamptz, text) to service_role;

-- Open pages hear how it ended. Compared as text, since a new value can't be used in the step that adds it.
create or replace trigger conversation_events_payment_broadcast
  after insert on public.conversation_events
  for each row
  when (new.type::text in ('payment_requested', 'payment_paid', 'payment_cancelled', 'payment_refunded', 'payment_disputed',
                           'payment_dispute_won', 'payment_dispute_lost'))
  execute function public.broadcast_payment_change();
