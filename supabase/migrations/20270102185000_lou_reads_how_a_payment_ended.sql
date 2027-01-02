-- Lou reads how a payment ended (D324).
--
-- Before Lou shows a card for "this money is still owed after all", it has to
-- know what the app would do with that press: take the payment back, refuse
-- it, or remove a payment that was only written down for a quote. Two columns
-- decide that, and lou_reader could read neither (20270101100000):
--
--   cancelled_by  who said it is no longer owed. The app sends it with every
--                 payment already. Empty means its text never went out, and
--                 such a payment is not taken back.
--   quote_id      the quote it was written down for. The same people open
--                 both records, and the app works out from this link what is
--                 left to bill for a quote.
--
-- The rows stay fenced to one workspace by the policy that is already there.
set lock_timeout = '5s';

grant select (cancelled_by, quote_id) on public.payment_requests to lou_reader;

reset lock_timeout;
