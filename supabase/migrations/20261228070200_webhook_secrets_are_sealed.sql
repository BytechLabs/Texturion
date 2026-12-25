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

-- A server that says nothing about sealed secrets, such as the one running while this
-- is applied, is given only the deliveries it can sign. The others wait for one that does.
drop function public.api_claim_webhook_deliveries(int);
create function public.api_claim_webhook_deliveries(
  p_limit int default 50,
  p_opens_sealed boolean default false
)
returns setof public.webhook_deliveries
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_limit is null or p_limit <= 0 or p_limit > 500 then
    raise exception 'api_claim_webhook_deliveries: p_limit must be between 1 and 500';
  end if;

  return query
  with ranked as (
    select d.id, d.next_attempt_at,
           row_number() over (partition by d.endpoint_id order by d.next_attempt_at, d.id) as position
      from public.webhook_deliveries d
     where d.status in ('pending', 'delivering') and d.next_attempt_at <= now()
       and (p_opens_sealed or exists (
         select 1 from public.webhook_endpoints e where e.id = d.endpoint_id and e.secret is not null
       ))
  ), due as (
    select d.id
      from ranked r
      join public.webhook_deliveries d on d.id = r.id
     where r.position <= 10
       and d.status in ('pending', 'delivering') and d.next_attempt_at <= now()
     order by r.next_attempt_at, d.id
     limit p_limit
     for update of d skip locked
  )
  update public.webhook_deliveries d
     set status = 'delivering',
         attempts = d.attempts + 1,
         next_attempt_at = now() + interval '15 minutes'
    from due
   where d.id = due.id
  returning d.*;
end $$;

revoke execute on function public.api_claim_webhook_deliveries(int, boolean)
  from public, anon, authenticated;
grant execute on function public.api_claim_webhook_deliveries(int, boolean) to service_role;
