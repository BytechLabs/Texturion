-- Lou reads who is on call (D324).
--
-- Putting somebody on call and taking a shift away are things a person can do,
-- so Lou may propose them. A card has to name the shift it is about, and Lou
-- has to be able to answer "who is on call tonight", and lou_reader could read
-- no shift at all (20270101100000).
--
-- The rota is what the whole crew sees in the app: everybody who may open the
-- inbox is sent each shift that is running or still to come, with who holds
-- it, from when to when, and the number it is for where it is for one number
-- only. Those columns are Lou's now. Who wrote a shift down is not.
--
-- A shift that is over is not sent to anybody, so Lou does not read it either.
-- The rows are fenced to one workspace like every table Lou reads, and a pass
-- that does not say which numbers are hidden from the person reads nothing.
set lock_timeout = '5s';

grant select (id, company_id, user_id, phone_number_id, starts_at, ends_at)
  on public.on_call_shifts to lou_reader;

create policy lou_reads_one_workspace on public.on_call_shifts
  for select to lou_reader
  using (company_id = (select public.lou_company_id()));

create policy lou_reads_as_one_person on public.on_call_shifts
  as restrictive for select to lou_reader
  using (
    (select public.lou_hidden_numbers()) is not null
    and ends_at > now()
  );

reset lock_timeout;
