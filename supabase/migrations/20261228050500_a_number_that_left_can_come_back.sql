-- A number that moved to another provider is no longer in service here, so its
-- old row must not stop it being transferred back in.
drop index public.phone_numbers_e164_uq;
create unique index phone_numbers_e164_uq on public.phone_numbers (number_e164)
  where status not in ('released', 'ported_out');
