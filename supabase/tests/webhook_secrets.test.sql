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
    if v_stored then
      raise exception 'WHS-1 FAILED: stored a secret as (%)', v_bad;
    end if;
  end loop;
  raise notice 'WHS-1 PASSED: one form of the secret per endpoint';
end $$;

rollback;
