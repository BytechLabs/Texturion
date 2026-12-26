-- claim_text_enablement_slot no longer writes the requested number into
-- `number_e164` (20260710001000 is the body it starts from). A number is taken
-- when it is in service, and one workspace can ask for a limited number of
-- lines: per day, and over its lifetime for the ones it never confirmed.
drop function public.claim_text_enablement_slot(uuid, text, text, text, int);

create function public.claim_text_enablement_slot(
  p_company_id       uuid,
  p_provisioning_key text,
  p_phone_e164       text,
  p_country          text,
  p_included_numbers int,
  p_daily_numbers    int default 5,
  p_daily_orders     int default 10,
  p_unproven_numbers int default 20
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order     public.text_enablement_orders%rowtype;
  v_number    public.phone_numbers%rowtype;
  v_count     int;
  v_sole_prop boolean;
  v_paid      int;
  v_max       int;
  v_numbers   int;
  v_orders    int;
begin
  if p_provisioning_key is null or length(trim(p_provisioning_key)) = 0 then
    raise exception 'claim_text_enablement_slot: provisioning key is required';
  end if;
  if p_included_numbers is null or p_included_numbers < 1 then
    raise exception 'claim_text_enablement_slot: p_included_numbers must be >= 1';
  end if;
  if p_phone_e164 is null or length(trim(p_phone_e164)) = 0 then
    raise exception 'claim_text_enablement_slot: phone_e164 is required';
  end if;
  if p_country not in ('US', 'CA') then
    raise exception 'claim_text_enablement_slot: country must be US or CA';
  end if;

  select paid_extra_numbers into v_paid
  from public.companies where id = p_company_id for update;
  if not found then
    raise exception 'claim_text_enablement_slot: company % not found', p_company_id;
  end if;
  v_max := p_included_numbers + v_paid;

  select * into v_order
  from public.text_enablement_orders
  where provisioning_key = p_provisioning_key;
  if found then
    if v_order.company_id <> p_company_id then
      raise exception 'claim_text_enablement_slot: provisioning key belongs to another company';
    end if;
    select * into v_number
    from public.phone_numbers where id = v_order.phone_number_id;
    return jsonb_build_object(
      'outcome', 'exists',
      'number', to_jsonb(v_number),
      'order', to_jsonb(v_order));
  end if;

  select count(*) into v_count
  from public.phone_numbers
  where company_id = p_company_id and status <> 'released';

  select exists (
    select 1 from public.messaging_registrations mr
    where mr.company_id = p_company_id
      and mr.kind = 'brand'
      and mr.sole_proprietor
  ) into v_sole_prop;

  if v_sole_prop and v_count >= 1 then
    return jsonb_build_object('outcome', 'sole_prop_cap', 'number', null, 'order', null);
  end if;
  if v_count >= v_max then
    return jsonb_build_object('outcome', 'plan_limit', 'number', null, 'order', null, 'max', v_max);
  end if;

  if exists (
    select 1 from public.phone_numbers
    where number_e164 = p_phone_e164
      and status not in ('released', 'ported_out')
  ) or exists (
    select 1 from public.text_enablement_orders
    where company_id = p_company_id
      and phone_e164 = p_phone_e164
      and status <> 'cancelled'
  ) then
    return jsonb_build_object('outcome', 'number_taken', 'number', null, 'order', null);
  end if;

  select count(*), count(distinct phone_e164) filter (where phone_e164 <> p_phone_e164)
    into v_orders, v_numbers
  from public.text_enablement_orders
  where company_id = p_company_id
    and created_at > now() - interval '1 day';
  if v_orders >= p_daily_orders or v_numbers >= p_daily_numbers then
    return jsonb_build_object('outcome', 'daily_limit', 'number', null, 'order', null);
  end if;

  -- Numbers this workspace asked for and never confirmed, over its lifetime.
  select count(distinct phone_e164) into v_numbers
  from public.text_enablement_orders
  where company_id = p_company_id
    and phone_e164 <> p_phone_e164
    and ownership_verified_at is null
    and completed_at is null;
  if v_numbers >= p_unproven_numbers then
    return jsonb_build_object('outcome', 'lifetime_limit', 'number', null, 'order', null);
  end if;

  insert into public.phone_numbers
    (company_id, status, source, provisioning_key, country, requested_number_e164)
  values
    (p_company_id, 'provisioning', 'hosted', p_provisioning_key, p_country, p_phone_e164)
  returning * into v_number;

  insert into public.text_enablement_orders
    (company_id, phone_number_id, phone_e164, country, provisioning_key, status)
  values
    (p_company_id, v_number.id, p_phone_e164, p_country, p_provisioning_key, 'pending')
  returning * into v_order;

  return jsonb_build_object(
    'outcome', 'created',
    'number', to_jsonb(v_number),
    'order', to_jsonb(v_order));
end $$;

revoke execute on function
  public.claim_text_enablement_slot(uuid, text, text, text, int, int, int, int)
  from public, anon, authenticated;
grant execute on function
  public.claim_text_enablement_slot(uuid, text, text, text, int, int, int, int)
  to service_role;
