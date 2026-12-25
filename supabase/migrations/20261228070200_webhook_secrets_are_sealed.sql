-- The Worker encrypts a webhook signing secret before it is stored. Postgres never
-- holds the key, so rows written earlier are sealed by the delivery job
-- (apps/api/src/webhooks/signing-secret.ts). `secret` stays for those rows, and for a
-- deployment that has no encryption key yet.
alter table public.webhook_endpoints
  alter column secret drop not null,
  add column secret_ciphertext text,
  add column secret_iv text,
  add column secret_key_version text,
  add constraint webhook_endpoints_one_secret_ck check (
    num_nonnulls(secret_ciphertext, secret_iv, secret_key_version) = case when secret is null then 3 else 0 end
  );

-- A delivery keeps the receiver's status code and nothing the receiver wrote.
update public.webhook_deliveries
   set last_error = 'HTTP ' || response_status
 where last_error like 'HTTP %: %'
   and response_status is not null;
