-- One connection may use only part of a workspace's daily website codes, and
-- the claim that takes the last code says whether anybody finished today, so
-- the owner can be told once.
--
-- `p_ip` now arrives as the caller's network: an IPv4 address, or the /64 of
-- an IPv6 address.

drop function if exists public.api_claim_widget_verification(uuid, text, text, text, int, int, int, int);

create function public.api_claim_widget_verification(
  p_company_id      uuid,
  p_phone           text,
  p_code_hash       text,
  p_ip              text,
  p_ttl_seconds     int,
  p_company_cap     int,
  p_number_cap      int,
  p_resend_seconds  int,
  p_ip_cap          int default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recent   timestamptz;
  v_company  int;
  v_from_ip  int;
  v_verified int;
  v_number   int;
  v_id       uuid;
begin
  if p_ttl_seconds is null or p_ttl_seconds < 30 then
    raise exception 'api_claim_widget_verification: p_ttl_seconds must be >= 30';
  end if;

  -- A widget key outlives the workspace it belongs to: the embed stays in
  -- somebody's page source.
  if not exists (
    select 1 from public.companies
     where id = p_company_id
       and deleted_at is null
  ) then
    return jsonb_build_object('allowed', false, 'reason', 'unknown_company');
  end if;

  -- #581: two locks, always in this order. The company counters need the first
  -- and the per-number counter, which spans companies, needs the second.
  perform pg_advisory_xact_lock(hashtext('widget_verifications:' || p_company_id::text));
  perform pg_advisory_xact_lock(hashtext('widget_verifications_number:' || p_phone));

  select max(created_at) into v_recent
    from public.widget_verifications
   where company_id = p_company_id
     and phone_e164 = p_phone;
  if v_recent is not null
     and v_recent > now() - make_interval(secs => greatest(p_resend_seconds, 0)) then
    return jsonb_build_object('allowed', false, 'reason', 'too_soon');
  end if;

  select count(*), count(*) filter (where ip = p_ip), count(verified_at)
    into v_company, v_from_ip, v_verified
    from public.widget_verifications
   where company_id = p_company_id
     and created_at >= date_trunc('day', now());
  if v_company >= p_company_cap then
    return jsonb_build_object('allowed', false, 'reason', 'company_cap');
  end if;
  if v_from_ip >= p_ip_cap then
    return jsonb_build_object('allowed', false, 'reason', 'ip_cap');
  end if;

  select count(*) into v_number
    from public.widget_verifications
   where phone_e164 = p_phone
     and created_at >= date_trunc('day', now());
  if v_number >= p_number_cap then
    return jsonb_build_object('allowed', false, 'reason', 'number_cap');
  end if;

  insert into public.widget_verifications
    (company_id, phone_e164, code_hash, expires_at, ip)
  values
    (p_company_id, p_phone, p_code_hash,
     now() + make_interval(secs => p_ttl_seconds), p_ip)
  returning id into v_id;

  return jsonb_build_object(
    'allowed', true,
    'id', v_id,
    'spent_unverified', v_company + 1 = p_company_cap and v_verified = 0);
end $$;

revoke execute on function public.api_claim_widget_verification(
  uuid, text, text, text, int, int, int, int, int)
  from public, anon, authenticated;
grant execute on function public.api_claim_widget_verification(
  uuid, text, text, text, int, int, int, int, int)
  to service_role;
