-- Confirmation codes call or text a number, so sending them is counted three
-- ways: per order, per number across every order for it, and per workspace per
-- day. Codes typed back in are counted per order and per number.

alter table public.text_enablement_orders
  add column code_sends_on    date,
  add column code_sends_today int not null default 0,
  add column code_checks      int not null default 0;

create or replace function public.claim_text_enablement_code_send(
  p_order_id   uuid,
  p_company_id uuid,
  p_order_cap  int,
  p_number_cap int,
  p_daily_cap  int
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today  date := (now() at time zone 'utc')::date;
  v_phone  text;
  v_order  int;
  v_number int;
  v_day    int;
begin
  -- One claim at a time per workspace, so two requests cannot both read the
  -- last free unit.
  perform 1 from public.companies where id = p_company_id for update;

  select phone_e164, verification_requests into v_phone, v_order
    from public.text_enablement_orders
   where id = p_order_id and company_id = p_company_id;
  if not found then
    return false;
  end if;

  select coalesce(sum(verification_requests) filter (where phone_e164 = v_phone), 0),
         coalesce(sum(code_sends_today) filter (where code_sends_on = v_today), 0)
    into v_number, v_day
    from public.text_enablement_orders
   where company_id = p_company_id;

  if v_order >= p_order_cap or v_number >= p_number_cap or v_day >= p_daily_cap then
    return false;
  end if;

  update public.text_enablement_orders
     set verification_requests = verification_requests + 1,
         code_sends_today =
           case when code_sends_on = v_today then code_sends_today + 1 else 1 end,
         code_sends_on = v_today
   where id = p_order_id;
  return true;
end $$;

create or replace function public.claim_text_enablement_code_check(
  p_order_id   uuid,
  p_company_id uuid,
  p_order_cap  int,
  p_number_cap int
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone  text;
  v_order  int;
  v_number int;
begin
  perform 1 from public.companies where id = p_company_id for update;

  select phone_e164, code_checks into v_phone, v_order
    from public.text_enablement_orders
   where id = p_order_id and company_id = p_company_id;
  if not found then
    return false;
  end if;

  select coalesce(sum(code_checks), 0) into v_number
    from public.text_enablement_orders
   where company_id = p_company_id and phone_e164 = v_phone;

  if v_order >= p_order_cap or v_number >= p_number_cap then
    return false;
  end if;

  update public.text_enablement_orders
     set code_checks = code_checks + 1
   where id = p_order_id;
  return true;
end $$;

revoke execute on function
  public.claim_text_enablement_code_send(uuid, uuid, int, int, int)
  from public, anon, authenticated;
grant execute on function
  public.claim_text_enablement_code_send(uuid, uuid, int, int, int)
  to service_role;

revoke execute on function
  public.claim_text_enablement_code_check(uuid, uuid, int, int)
  from public, anon, authenticated;
grant execute on function
  public.claim_text_enablement_code_check(uuid, uuid, int, int)
  to service_role;
