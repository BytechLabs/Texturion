-- The audit log said "Sam removed a member" without saying who, because a row keeps
-- only an id. The name is looked up when the log is read, so erasing a customer still
-- erases their name from it.

create function public.audit_target_name(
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
      select n.number_e164 into v_name from public.phone_numbers n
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

drop function public.api_list_audit_log(
  uuid, int, uuid, text, timestamptz, timestamptz, timestamptz, uuid
);

create function public.api_list_audit_log(
  p_company_id uuid,
  p_limit      int,
  p_actor      uuid default null,
  p_action     text default null,
  p_since      timestamptz default null,
  p_until      timestamptz default null,
  p_cursor_ts  timestamptz default null,
  p_cursor_id  uuid default null,
  p_actions    text[] default null
) returns table (
  id            uuid,
  actor_user_id uuid,
  actor_name    text,
  actor_ip      text,
  action        text,
  target_type   text,
  target_id     text,
  before        jsonb,
  after         jsonb,
  occurred_at   timestamptz,
  target_name   text
)
language sql
stable
security definer
set search_path = ''
as $$
  -- The page is cut first, so names are looked up only for the rows returned.
  with page as (
    select a.*
      from public.audit_log a
     where a.company_id = p_company_id
       and (p_actor   is null or a.actor_user_id = p_actor)
       and (p_action  is null or a.action = p_action)
       and (p_actions is null or a.action = any (p_actions))
       and (p_since   is null or a.occurred_at >= p_since)
       and (p_until   is null or a.occurred_at <  p_until)
       and (
         p_cursor_ts is null
         or a.occurred_at < p_cursor_ts
         or (a.occurred_at = p_cursor_ts and a.id < p_cursor_id)
       )
     order by a.occurred_at desc, a.id desc
     limit p_limit
  )
  select page.id,
         page.actor_user_id,
         p.display_name,
         page.actor_ip,
         page.action,
         page.target_type,
         page.target_id,
         page.before,
         page.after,
         page.occurred_at,
         public.audit_target_name(p_company_id, page.target_type, page.target_id, page.after)
    from page
    left join public.profiles p on p.user_id = page.actor_user_id
   order by page.occurred_at desc, page.id desc;
$$;

revoke execute on function public.api_list_audit_log(
  uuid, int, uuid, text, timestamptz, timestamptz, timestamptz, uuid, text[]
) from public, anon, authenticated;
grant execute on function public.api_list_audit_log(
  uuid, int, uuid, text, timestamptz, timestamptz, timestamptz, uuid, text[]
) to service_role;
