-- Disconnecting a calendar also gives back the access its owner approved at
-- Google. The connection is final on our side first; this row is what is left to
-- tell Google, and it goes away once Google has been told.
--
-- Google only. Microsoft has no request that ends one app's access for one
-- person, so for Microsoft the stored credential is erased and nothing waits here.

create table public.calendar_grant_revocations (
  connection_id          uuid primary key
    references public.calendar_connections (id) on delete cascade,
  credential_ciphertext  text not null,
  credential_iv          text not null,
  credential_key_version text not null,
  attempts               integer not null default 0 check (attempts >= 0),
  available_at           timestamptz not null default now(),
  lease_owner            text,
  lease_expires_at       timestamptz,
  created_at             timestamptz not null default now(),
  constraint calendar_grant_revocations_lease_ck check (
    (lease_owner is null) = (lease_expires_at is null)
  )
);

create index calendar_grant_revocations_due_idx
  on public.calendar_grant_revocations (available_at);

alter table public.calendar_grant_revocations enable row level security;
revoke all on public.calendar_grant_revocations from public, anon, authenticated;
grant select, insert, update, delete on public.calendar_grant_revocations to service_role;

comment on table public.calendar_grant_revocations is
  'Sealed Google credentials of disconnected calendars, kept only until Google confirms the access is gone or the retries run out.';

create or replace function public.calendar_queue_grant_revocation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.calendar_grant_revocations (
    connection_id, credential_ciphertext, credential_iv, credential_key_version
  ) values (
    old.id, old.credential_ciphertext, old.credential_iv, old.credential_key_version
  )
  on conflict (connection_id) do nothing;
  return null;
end $$;

revoke execute on function public.calendar_queue_grant_revocation()
  from public, anon, authenticated;

-- Google already refused the credential of an abandoned cleanup, so there is no
-- access left to give back.
create trigger calendar_queue_grant_revocation
  after update on public.calendar_connections
  for each row
  when (
    old.revoked_at is null and new.revoked_at is not null
    and old.provider = 'google'
    and old.credential_ciphertext is not null
    and new.last_error_code is distinct from 'cleanup_abandoned_invalid_grant'
  )
  execute function public.calendar_queue_grant_revocation();

create or replace function public.api_claim_calendar_grant_revocations(
  p_worker_id     text,
  p_limit         integer default 25,
  p_lease_seconds integer default 120
) returns table (
  connection_id          uuid,
  company_id             uuid,
  user_id                uuid,
  provider               text,
  credential_ciphertext  text,
  credential_iv          text,
  credential_key_version text,
  attempts               integer
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if nullif(btrim(p_worker_id), '') is null then
    raise exception 'calendar grant revocation worker id is required';
  end if;
  if p_limit < 1 or p_limit > 100 then
    raise exception 'calendar grant revocation claim limit must be 1..100';
  end if;
  if p_lease_seconds < 1 or p_lease_seconds > 900 then
    raise exception 'calendar grant revocation lease must be 1..900 seconds';
  end if;

  -- Google keeps one grant per account, not per connection. While the account is
  -- connected again, here or in another workspace, that connection owns it.
  delete from public.calendar_grant_revocations g
   using public.calendar_connections c, public.calendar_connections live
   where c.id = g.connection_id
     and live.provider = c.provider
     and live.provider_account_id = c.provider_account_id
     and live.revoked_at is null;

  return query
  with candidates as (
    select g.connection_id
      from public.calendar_grant_revocations g
      join public.calendar_connections c on c.id = g.connection_id
     where g.available_at <= now()
       and (g.lease_expires_at is null or g.lease_expires_at <= now())
       -- They are connecting again right now. Wait to see which account.
       and not exists (
         select 1 from public.oauth_states s
          where s.user_id = c.user_id and s.provider = c.provider
            and s.expires_at > now()
       )
     order by g.available_at, g.connection_id
     for update of g skip locked
     limit p_limit
  ), claimed as (
    update public.calendar_grant_revocations g
       set lease_owner = p_worker_id,
           lease_expires_at = now() + make_interval(secs => p_lease_seconds),
           attempts = g.attempts + 1
      from candidates q
     where g.connection_id = q.connection_id
    returning g.*
  )
  select k.connection_id, c.company_id, c.user_id, c.provider,
         k.credential_ciphertext, k.credential_iv, k.credential_key_version,
         k.attempts
    from claimed k
    join public.calendar_connections c on c.id = k.connection_id;
end $$;

revoke execute on function public.api_claim_calendar_grant_revocations(text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.api_claim_calendar_grant_revocations(text, integer, integer)
  to service_role;
