-- One connection may use only part of the contact form's daily limit, so the
-- form stays open for everybody else.
--
-- `p_ip` now arrives as the caller's network: an IPv4 address, or the /64 of
-- an IPv6 address, which is what one household or office is given.

drop function if exists public.api_claim_contact_message(text, text, text, text, text, int, text);

create function public.api_claim_contact_message(
  p_name    text,
  p_email   text,
  p_company text,
  p_message text,
  p_ip      text,
  p_cap     int,
  p_kind    text default 'general',
  p_ip_cap  int default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today   int;
  v_from_ip int;
  v_id      uuid;
begin
  if p_cap is null or p_cap < 1 then
    raise exception 'api_claim_contact_message: p_cap must be >= 1';
  end if;
  if p_kind not in ('general', 'abuse') then
    raise exception 'api_claim_contact_message: unknown kind %', p_kind;
  end if;

  -- Locked per KIND, so a burst of sales enquiries does not serialise behind
  -- itself and delay a report, and neither counter can race its own re-count.
  perform pg_advisory_xact_lock(hashtext('contact_messages_daily:' || p_kind));

  select count(*), count(*) filter (where ip = p_ip) into v_today, v_from_ip
    from public.contact_messages
   where created_at >= date_trunc('day', now())
     and kind = p_kind;
  if v_today >= p_cap or v_from_ip >= p_ip_cap then
    return jsonb_build_object('allowed', false);
  end if;

  insert into public.contact_messages (name, email, company, message, ip, kind)
  values (p_name, p_email, p_company, p_message, p_ip, p_kind)
  returning id into v_id;

  return jsonb_build_object('allowed', true, 'id', v_id);
end $$;

revoke execute on function
  public.api_claim_contact_message(text, text, text, text, text, int, text, int)
  from public, anon, authenticated;
grant execute on function
  public.api_claim_contact_message(text, text, text, text, text, int, text, int)
  to service_role;
