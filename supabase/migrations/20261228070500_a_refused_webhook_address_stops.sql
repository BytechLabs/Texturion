-- Turns off a webhook whose address the rules no longer allow, and tells the workspace
-- the way a persistent outage does: an audit row, the notification that reads it, and an
-- email. `p_reason` is the catalogue key the apps show on the connection.
create function public.api_stop_webhook_endpoint(p_endpoint_id uuid, p_reason text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company uuid;
  v_url     text;
  v_audit   uuid;
begin
  if coalesce(p_reason, '') = '' then
    raise exception 'api_stop_webhook_endpoint: p_reason is required';
  end if;

  update public.webhook_endpoints
     set active = false, disabled_at = now(), disabled_reason = p_reason
   where id = p_endpoint_id and active
  returning company_id, url into v_company, v_url;
  if not found then return false; end if;

  insert into public.audit_log (company_id, action, target_type, target_id, before, after)
  values (v_company, 'webhook.endpoint_disabled', 'webhook_endpoint', p_endpoint_id::text,
          jsonb_build_object('active', true),
          jsonb_build_object('active', false, 'url', v_url, 'reason', p_reason))
  returning id into v_audit;

  insert into public.webhook_disable_emails (audit_id, company_id) values (v_audit, v_company);
  return true;
end $$;

revoke execute on function public.api_stop_webhook_endpoint(uuid, text)
  from public, anon, authenticated;
grant execute on function public.api_stop_webhook_endpoint(uuid, text) to service_role;
