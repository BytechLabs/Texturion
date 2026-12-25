-- Texting on a number that stays with another carrier: the number belongs to a
-- workspace once the carrier confirms the order, the same way a transferred
-- number already does. Until then the row holds its place in the plan with
-- `number_e164` empty and remembers what was asked for in
-- `requested_number_e164`.
--
-- An order nobody confirms now ends. `expires_at` is when, and
-- `ownership_verified_at` is the confirmation that stops the clock.

alter table public.phone_numbers
  add column requested_number_e164 text;

comment on column public.phone_numbers.requested_number_e164 is
  'The number a hosted row is waiting for. number_e164 is filled when the carrier completes the order.';

alter table public.text_enablement_orders
  add column ownership_verified_at timestamptz,
  add column expires_at timestamptz default now() + interval '7 days';

-- Orders already open keep going. Whether their owner confirmed the number was
-- never stored, so each gets a fresh 30 days rather than the 7 a new one has.
update public.text_enablement_orders
   set expires_at = now() + interval '30 days';

update public.phone_numbers
   set requested_number_e164 = number_e164,
       number_e164 = null
 where source = 'hosted'
   and status = 'provisioning'
   and number_e164 is not null;

-- The number becomes the row's own in the same write that makes it live. If it
-- went into service for somebody else in the meantime, the unique index on
-- number_e164 refuses that write.
create or replace function public.phone_numbers_hosted_goes_live()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.number_e164 := new.requested_number_e164;
  return new;
end $$;

create trigger phone_numbers_hosted_goes_live
  before update of status on public.phone_numbers
  for each row
  when (new.source = 'hosted' and new.status = 'active' and new.number_e164 is null)
  execute function public.phone_numbers_hosted_goes_live();

revoke execute on function public.phone_numbers_hosted_goes_live()
  from public, anon, authenticated;

create index text_enablement_orders_open_phone_idx
  on public.text_enablement_orders (phone_e164)
  where status in ('pending', 'action-required', 'failed');

-- Orders that have run out: past their date, or, when `p_phone_e164` names a
-- number another workspace is asking for, still without papers or a
-- confirmation a day after they started. New orders without papers are the ones
-- whose date is seven days from their start.
create or replace function public.lapsed_text_enablement_orders(
  p_phone_e164 text default null,
  p_company_id uuid default null
) returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select o.id
    from public.text_enablement_orders o
   where o.status in ('pending', 'action-required', 'failed')
     and o.ownership_verified_at is null
     and (p_phone_e164 is null or o.phone_e164 = p_phone_e164)
     and (
       o.expires_at <= now()
       or (
         p_phone_e164 is not null
         and o.company_id is distinct from p_company_id
         and o.created_at <= now() - interval '1 day'
         and o.expires_at <= o.created_at + interval '7 days'
       )
     )
   order by o.expires_at
   limit 50;
$$;

revoke execute on function public.lapsed_text_enablement_orders(text, uuid)
  from public, anon, authenticated;
grant execute on function public.lapsed_text_enablement_orders(text, uuid)
  to service_role;
