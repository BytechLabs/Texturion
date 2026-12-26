-- A webhook signing secret is stored sealed, or as the plain text an older row still
-- has, and never as both, neither, or half of a sealed value.
\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email) values
  ('b8b8b8b8-b8b8-4b8b-8b8b-b8b8b8b8b8b8', 'sealed-hooks@example.com');
insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at)
values ('b8b8b8b8-b8b8-4b8b-8b8b-b8b800000001', 'Sealed Hooks Co',
        'b8b8b8b8-b8b8-4b8b-8b8b-b8b8b8b8b8b8', 'US', '415', now());

do $$
declare
  v_company uuid := 'b8b8b8b8-b8b8-4b8b-8b8b-b8b800000001';
  v_bad     text;
  v_stored  boolean;
begin
  insert into public.webhook_endpoints (company_id, url, events, secret)
  values (v_company, 'https://example.com/plain', array['message.received'], 'whsec_plain');
  insert into public.webhook_endpoints (company_id, url, events, secret_ciphertext, secret_iv, secret_key_version)
  values (v_company, 'https://example.com/sealed', array['message.received'], 'cipher', 'iv', 'v1');

  foreach v_bad in array array[
    $q$null, null, null, null$q$,
    $q$'whsec_plain', 'cipher', 'iv', 'v1'$q$,
    $q$null, 'cipher', 'iv', null$q$,
    $q$'whsec_plain', 'cipher', null, null$q$
  ] loop
    v_stored := false;
    begin
      execute format(
        'insert into public.webhook_endpoints
           (company_id, url, events, secret, secret_ciphertext, secret_iv, secret_key_version)
         values (%L, %L, array[''message.received''], %s)',
        v_company, 'https://example.com/bad', v_bad);
      v_stored := true;
    exception when check_violation then
      null;
    end;
    if v_stored is distinct from false then
      raise exception 'WHS-1 FAILED: stored a secret as (%)', v_bad;
    end if;
  end loop;
  raise notice 'WHS-1 PASSED: one form of the secret per endpoint';
end $$;

do $$
declare
  v_company uuid := 'b8b8b8b8-b8b8-4b8b-8b8b-b8b800000001';
  v_plain   uuid;
  v_sealed  uuid;
  v_count   int;
begin
  insert into public.webhook_deliveries (company_id, endpoint_id, event_type, payload)
  select v_company, id, 'message.received', '{}' from public.webhook_endpoints where company_id = v_company;
  select id into v_plain from public.webhook_endpoints where company_id = v_company and secret is not null;
  select id into v_sealed from public.webhook_endpoints where company_id = v_company and secret is null;

  -- The claim an older server makes: only what it can sign, and the rest is left as it was.
  select count(*) filter (where endpoint_id = v_plain) - count(*) filter (where endpoint_id = v_sealed)
    into v_count from public.api_claim_webhook_deliveries(100);
  if v_count is distinct from 1 or exists (
    select 1 from public.webhook_deliveries
     where endpoint_id = v_sealed and (status is distinct from 'pending' or attempts is distinct from 0)
  ) then
    raise exception 'WHS-2 FAILED: a delivery with a sealed secret was handed to a server that cannot sign it';
  end if;
  if (select count(*) from public.api_claim_webhook_deliveries(100, true) c where c.endpoint_id = v_sealed)
     is distinct from 1 then
    raise exception 'WHS-2 FAILED: the waiting delivery was not claimed';
  end if;
  raise notice 'WHS-2 PASSED: a sealed secret waits for a server that opens it';
end $$;

do $$
declare
  v_company  uuid := 'b8b8b8b8-b8b8-4b8b-8b8b-b8b800000001';
  v_reason   text := 'webhooks.urlError.otherPort';
  v_endpoint uuid;
begin
  select id into v_endpoint from public.webhook_endpoints where company_id = v_company and secret is not null;
  if not public.api_stop_webhook_endpoint(v_endpoint, v_reason)
     or public.api_stop_webhook_endpoint(v_endpoint, v_reason) then
    raise exception 'WHS-3 FAILED: an address is stopped once';
  end if;
  if not exists (
    select 1 from public.webhook_endpoints
     where id = v_endpoint and not active and disabled_at is not null and disabled_reason = v_reason
  ) or (
    select count(*) from public.audit_log a
      join public.webhook_disable_emails e on e.audit_id = a.id and e.company_id = v_company
     where a.company_id = v_company and a.action = 'webhook.endpoint_disabled'
       and a.target_id = v_endpoint::text and a.after ->> 'reason' = v_reason
  ) is distinct from 1 then
    raise exception 'WHS-3 FAILED: the workspace was not told why';
  end if;
  raise notice 'WHS-3 PASSED: a refused address stops and says why';
end $$;

rollback;
