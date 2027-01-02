-- Lou reads how a dispute ended (D267).
--
-- Lou says beside a payment that the customer's bank is asking about it. Since
-- D365 the app also records how that ended, and no longer shows a payment the
-- business won back as disputed. Lou read only the day the dispute was opened
-- (20270101100000), so it would have called a payment disputed that is settled,
-- and said nothing of one where the money is gone. Two columns say it:
--
--   dispute_outcome    won: the business keeps the money. lost: the customer
--                      does. Empty while the bank decides.
--   dispute_answer_by  until when the bank takes the business's answer.
--
-- The app sends both with every payment, to everybody who sees the payment.
-- Which dispute at Stripe it is stays unread, and so does the day the bank
-- decided, which nothing Lou says needs.
--
-- The rows stay fenced to one workspace by the policy that is already there.
set lock_timeout = '5s';

grant select (dispute_outcome, dispute_answer_by) on public.payment_requests to lou_reader;

reset lock_timeout;
