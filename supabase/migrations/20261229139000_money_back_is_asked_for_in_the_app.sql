-- The first 30 days can be refunded in full, and that is asked for on the Billing screen.
-- When it was asked, so the request is sent once and the screen can say so.
alter table public.companies
  add column if not exists money_back_asked_at timestamptz;

comment on column public.companies.money_back_asked_at is
  'When the owner asked for the first payment back under the 30-day guarantee. Null means never asked.';
