-- A hosted number that is not live yet is named by the number asked for.
-- 20261225120000 is the body this starts from.
create or replace function public.audit_target_name(
  p_company_id uuid,
  p_type       text,
  p_id         text,
  p_after      jsonb
) returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- Handing over ownership and exporting one customer are recorded against the
  -- workspace, with the person they concern in the details.
  v_member text := coalesce(
    p_after ->> 'to_member_id', p_after ->> 'backup_member_id', p_after ->> 'owner_member_id'
  );
  v_type text := case
    when v_member is not null then 'member'
    when p_after ->> 'contact_id' is not null then 'contact'
    else p_type
  end;
  v_key  text := coalesce(v_member, p_after ->> 'contact_id', p_id);
  v_id   uuid;
  v_contact uuid;
  v_name text;
begin
  -- A carrier reports an opt-out by phone number.
  if v_type = 'contact' and v_key like '+%' then
    select coalesce(nullif(btrim(c.name), ''), c.phone_e164) into v_name
      from public.contacts c
     where c.company_id = p_company_id and c.phone_e164 = v_key;
    return coalesce(v_name, v_key);
  end if;
  if v_key is null or v_key !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    return null;
  end if;
  v_id := v_key::uuid;

  case v_type
    when 'member' then
      select p.display_name into v_name
        from public.company_members m join public.profiles p on p.user_id = m.user_id
       where m.id = v_id and m.company_id = p_company_id;
    when 'invite' then
      select i.email::text into v_name from public.invites i
       where i.id = v_id and i.company_id = p_company_id;
    when 'phone_number' then
      select coalesce(n.number_e164, n.requested_number_e164) into v_name from public.phone_numbers n
       where n.id = v_id and n.company_id = p_company_id;
    when 'port' then
      select r.phone_e164 into v_name from public.port_requests r
       where r.id = v_id and r.company_id = p_company_id;
    when 'text_enablement' then
      select o.phone_e164 into v_name from public.text_enablement_orders o
       where o.id = v_id and o.company_id = p_company_id;
    when 'task' then
      select t.title into v_name from public.tasks t
       where t.id = v_id and t.company_id = p_company_id;
    when 'calendar_connection' then
      select p.display_name into v_name
        from public.calendar_connections k join public.profiles p on p.user_id = k.user_id
       where k.id = v_id and k.company_id = p_company_id;
    when 'contact' then
      v_contact := v_id;
    when 'conversation' then
      select v.contact_id into v_contact from public.conversations v
       where v.id = v_id and v.company_id = p_company_id;
    when 'message' then
      select v.contact_id into v_contact
        from public.messages m join public.conversations v on v.id = m.conversation_id
       where m.id = v_id and v.company_id = p_company_id;
    when 'call', 'voicemail' then
      select coalesce(c.contact_id, v.contact_id) into v_contact
        from public.calls c left join public.conversations v on v.id = c.conversation_id
       where c.id = v_id and c.company_id = p_company_id;
    when 'quote' then
      select q.contact_id into v_contact from public.quotes q
       where q.id = v_id and q.company_id = p_company_id;
    when 'payment_request' then
      select r.contact_id into v_contact from public.payment_requests r
       where r.id = v_id and r.company_id = p_company_id;
    else
      return null;
  end case;

  if v_contact is not null then
    select coalesce(nullif(btrim(c.name), ''), c.phone_e164) into v_name
      from public.contacts c
     where c.id = v_contact and c.company_id = p_company_id;
  end if;
  return nullif(btrim(v_name), '');
end $$;

revoke execute on function public.audit_target_name(uuid, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.audit_target_name(uuid, text, text, jsonb) to service_role;
