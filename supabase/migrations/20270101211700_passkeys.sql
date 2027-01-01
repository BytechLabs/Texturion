-- A passkey as a second step (D125, D306), beside the authenticator app.
--
-- The server checks the signature (apps/api/src/sign-in/passkeys.ts). What can only be
-- right once is decided here: a question is answered one time, and a counter only goes up.

set lock_timeout = '5s';

create table sign_in.passkeys (
  factor_id     uuid primary key references auth.mfa_factors (id) on delete cascade,
  -- Both as base64url, as they came. One passkey belongs to one person.
  credential_id text not null unique,
  public_key    text not null,
  -- How often it was used, where it counts. One that goes back is a copy.
  counter       bigint not null default 0,
  -- How a browser can reach it: {internal, hybrid}.
  transports    text[] not null default '{}'
);
alter table sign_in.passkeys enable row level security;

-- What a passkey has to sign. An authenticator app has nothing like it.
alter table sign_in.challenges add column nonce text;

-- ---------------------------------------------------------------------------
-- Shared by the functions below. auth_server can't run these itself.
-- ---------------------------------------------------------------------------

-- A second factor was just proved in this session. The rows of the person and of the
-- factor are locked by whoever calls this.
create function sign_in.factor_proved(
  p_user uuid, p_session uuid, p_factor uuid, p_proof text, p_place text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
begin
  select status::text into v_status from auth.mfa_factors where id = p_factor and user_id = p_user;
  update auth.mfa_factors set
    status = 'verified', updated_at = now(), last_challenged_at = clock_timestamp()
  where id = p_factor and user_id = p_user;
  update auth.sessions set aal = 'aal2', factor_id = p_factor, updated_at = now(),
    refreshed_at = now() at time zone 'UTC'
  where id = p_session and user_id = p_user;
  perform sign_in.remember_place(p_user, p_place, true);
  -- A refresh token from before the second factor must not open what comes after it.
  update sign_in.sessions set
    counter = counter + 1, oldest = counter + 1,
    proofs = proofs || jsonb_build_object(p_proof, extract(epoch from now())::bigint)
  where session_id = p_session;
  -- Whoever got in with one factor alone is out, and half-made factors are gone.
  delete from auth.sessions where user_id = p_user and id <> p_session and aal is distinct from 'aal2';
  delete from auth.mfa_factors where user_id = p_user and status = 'unverified';
  if v_status <> 'verified' then
    -- The proof was for adding this one.
    update public.sign_in_proofs set proved_at = null where user_id = p_user;
  end if;
  return sign_in.signed_in(p_session) || jsonb_build_object('first_time', v_status <> 'verified');
end $$;

-- A factor that was never finished can't stand in for one that was. It is finished soon
-- after its owner proved who they are, by the same sign-in, or not at all. An app has to
-- be found and its square scanned. A passkey is one touch.
create function sign_in.may_finish(p_user uuid, p_session uuid, p_factor uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from sign_in.setups u
    join auth.mfa_factors f on f.id = u.factor_id
    join auth.sessions s on s.id = u.session_id and s.user_id = f.user_id
    where f.id = p_factor and f.user_id = p_user and s.id = p_session
      and f.created_at >= now() - case f.factor_type
        when 'webauthn' then interval '10 minutes' else interval '1 hour' end
      and (s.aal is not distinct from 'aal2' or not sign_in.has_second_factor(p_user))
  )
$$;

-- A question is answered once, within five minutes, in the session that asked for it.
create function sign_in.use_challenge(p_session uuid, p_factor uuid, p_challenge uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from sign_in.challenges
  where id = p_challenge and factor_id = p_factor and session_id = p_session
    and created_at > now() - interval '5 minutes';
  return found;
end $$;

-- ---------------------------------------------------------------------------
-- Changed: either kind of factor
-- ---------------------------------------------------------------------------
drop function sign_in.add_factor(uuid, uuid, uuid, text, text, int);
create function sign_in.add_factor(
  p_user uuid, p_session uuid, p_factor uuid, p_name text, p_secret text, p_most int,
  p_type text default 'totp'
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_aal text;
  v_missing text;
begin
  if p_type not in ('totp', 'webauthn') or (p_type = 'totp') <> (p_secret is not null) then
    raise exception 'an authenticator app has a secret and a passkey has none';
  end if;
  perform 1 from auth.users where id = p_user for update;
  select coalesce(aal::text, 'aal1') into v_aal from auth.sessions where id = p_session and user_id = p_user;
  if v_aal is null then
    return jsonb_build_object('outcome', 'gone');
  end if;
  if v_aal <> 'aal2' and sign_in.has_second_factor(p_user) then
    return jsonb_build_object('outcome', 'needs_second_factor');
  end if;
  v_missing := public.api_missing_proof(p_user, p_session);
  if v_missing is not null then
    return jsonb_build_object('outcome', 'needs_proof', 'missing', v_missing);
  end if;
  delete from auth.mfa_factors
  where user_id = p_user and status = 'unverified' and created_at < now() - interval '5 minutes';
  if exists (
    select 1 from auth.mfa_factors where user_id = p_user and friendly_name = p_name and trim(p_name) <> ''
  ) then
    return jsonb_build_object('outcome', 'same_name');
  end if;
  if (select count(*) from auth.mfa_factors where user_id = p_user) >= p_most then
    return jsonb_build_object('outcome', 'too_many');
  end if;
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
  values (p_factor, p_user, p_name, p_type::auth.factor_type, 'unverified', now(), now(), p_secret);
  insert into sign_in.setups (factor_id, session_id) values (p_factor, p_session);
  return jsonb_build_object('outcome', 'ok');
end $$;

-- Asks for proof. A passkey gets something to sign, and hears which passkeys there are.
drop function sign_in.challenge(uuid, uuid, uuid);
create function sign_in.challenge(p_user uuid, p_session uuid, p_factor uuid, p_nonce text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  f auth.mfa_factors;
  v_id uuid;
begin
  select * into f from auth.mfa_factors where id = p_factor and user_id = p_user;
  insert into sign_in.challenges (factor_id, session_id, nonce)
  select f.id, s.id, case when f.factor_type = 'webauthn' then p_nonce end
  from auth.sessions s where s.id = p_session and s.user_id = f.user_id
  returning id into v_id;
  if v_id is null then
    return jsonb_build_object('outcome', 'none');
  end if;
  return jsonb_build_object(
    'outcome', 'ok', 'id', v_id, 'type', f.factor_type, 'status', f.status,
    'passkeys', sign_in.passkeys_of(p_user)
  );
end $$;

create function sign_in.passkeys_of(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'credential', k.credential_id, 'public_key', k.public_key, 'counter', k.counter, 'transports', k.transports
  ) order by f.created_at), '[]')
  from sign_in.passkeys k join auth.mfa_factors f on f.id = k.factor_id
  where f.user_id = p_user and f.status = 'verified'
$$;

-- After an authenticator's code was right. p_step stops it from working twice.
create or replace function sign_in.prove_factor(
  p_user uuid, p_session uuid, p_factor uuid, p_challenge uuid, p_step bigint, p_place text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  f auth.mfa_factors;
  v_rows int;
begin
  perform 1 from auth.users where id = p_user for update;
  select * into f from auth.mfa_factors
  where id = p_factor and user_id = p_user and factor_type = 'totp' for update;
  if f.id is null or not exists (select 1 from auth.sessions where id = p_session and user_id = p_user) then
    return jsonb_build_object('outcome', 'none');
  end if;
  if f.status <> 'verified' and not sign_in.may_finish(p_user, p_session, p_factor) then
    return jsonb_build_object('outcome', 'none');
  end if;
  if not sign_in.use_challenge(p_session, p_factor, p_challenge) then
    return jsonb_build_object('outcome', 'expired');
  end if;
  insert into sign_in.used_steps as t (factor_id, step) values (p_factor, p_step)
  on conflict (factor_id) do update set step = excluded.step where t.step < excluded.step;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return jsonb_build_object('outcome', 'used');
  end if;
  return sign_in.factor_proved(p_user, p_session, p_factor, 'totp', p_place);
end $$;

-- Without the factor, what it proved is gone too.
create or replace function sign_in.drop_factor(p_user uuid, p_factor uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_proof text;
  v_status text;
begin
  delete from auth.mfa_factors where id = p_factor and user_id = p_user
  returning case factor_type when 'webauthn' then 'mfa/webauthn' else 'totp' end, status::text into v_proof, v_status;
  -- A session that was opened with it is back to one factor.
  update sign_in.sessions o set proofs = proofs - 'totp' - 'mfa/webauthn'
  from auth.sessions s where s.id = o.session_id and s.user_id = p_user and s.factor_id = p_factor;
  -- Any other keeps what a factor it still has proved.
  if v_proof is not null and not exists (
    select 1 from auth.mfa_factors f where f.user_id = p_user and f.status = 'verified'
      and case f.factor_type when 'webauthn' then 'mfa/webauthn' else 'totp' end = v_proof
  ) then
    update sign_in.sessions o set proofs = proofs - v_proof
    from auth.sessions s where s.id = o.session_id and s.user_id = p_user;
  end if;
  update auth.sessions set aal = 'aal1', factor_id = null, updated_at = now()
  where user_id = p_user and factor_id = p_factor;
  -- A proof is for one change. Turning two-factor off takes them all away, so it ends with the
  -- last, and a setup it allowed ends with it.
  if v_status = 'verified' and not sign_in.has_second_factor(p_user) then
    update public.sign_in_proofs set proved_at = null where user_id = p_user;
    delete from auth.mfa_factors where user_id = p_user and status = 'unverified';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- New: a passkey's answer
-- ---------------------------------------------------------------------------

-- What checking the answer needs.
create function sign_in.passkey_asked(p_user uuid, p_session uuid, p_factor uuid, p_challenge uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case when c.nonce is null then jsonb_build_object('outcome', 'expired')
      else jsonb_build_object(
        'outcome', 'ok', 'nonce', c.nonce, 'status', f.status, 'passkeys', sign_in.passkeys_of(p_user)) end
    from auth.mfa_factors f
    left join sign_in.challenges c on c.id = p_challenge and c.factor_id = f.id
      and c.session_id = p_session and c.created_at > now() - interval '5 minutes'
    where f.id = p_factor and f.user_id = p_user and f.factor_type = 'webauthn'
      and exists (select 1 from auth.sessions where id = p_session and user_id = p_user)
  ), '{"outcome": "none"}')
$$;

-- After a new passkey's answer was right: it is on from now on.
create function sign_in.keep_passkey(
  p_user uuid, p_session uuid, p_factor uuid, p_challenge uuid,
  p_credential text, p_public_key text, p_counter bigint, p_transports text, p_place text
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from auth.users where id = p_user for update;
  perform 1 from auth.mfa_factors
  where id = p_factor and user_id = p_user and factor_type = 'webauthn' and status = 'unverified' for update;
  -- Adding one is no way around the factor somebody already has.
  if not found or not sign_in.may_finish(p_user, p_session, p_factor) then
    return jsonb_build_object('outcome', 'none');
  end if;
  if not sign_in.use_challenge(p_session, p_factor, p_challenge) then
    return jsonb_build_object('outcome', 'expired');
  end if;
  insert into sign_in.passkeys (factor_id, credential_id, public_key, counter, transports)
  values (p_factor, p_credential, p_public_key, p_counter, string_to_array(p_transports, ','))
  on conflict (credential_id) do nothing;
  if not found then
    return jsonb_build_object('outcome', 'taken');
  end if;
  return sign_in.factor_proved(p_user, p_session, p_factor, 'mfa/webauthn', p_place);
end $$;

-- After a passkey they have answered right. Any of theirs may answer, whichever is at hand.
create function sign_in.prove_passkey(
  p_user uuid, p_session uuid, p_factor uuid, p_challenge uuid,
  p_credential text, p_counter bigint, p_place text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_used uuid;
begin
  perform 1 from auth.users where id = p_user for update;
  if not exists (select 1 from auth.sessions where id = p_session and user_id = p_user) then
    return jsonb_build_object('outcome', 'none');
  end if;
  select f.id into v_used from sign_in.passkeys k join auth.mfa_factors f on f.id = k.factor_id
  where k.credential_id = p_credential and f.user_id = p_user and f.status = 'verified'
  for update of f;
  if v_used is null then
    return jsonb_build_object('outcome', 'none');
  end if;
  if not sign_in.use_challenge(p_session, p_factor, p_challenge) then
    return jsonb_build_object('outcome', 'expired');
  end if;
  update sign_in.passkeys set counter = p_counter
  where factor_id = v_used and (p_counter > counter or (p_counter = 0 and counter = 0));
  if not found then
    return jsonb_build_object('outcome', 'used');
  end if;
  return sign_in.factor_proved(p_user, p_session, v_used, 'mfa/webauthn', p_place);
end $$;

-- ---------------------------------------------------------------------------
-- Who may run what
-- ---------------------------------------------------------------------------
revoke all on sign_in.passkeys from public, anon, authenticated, service_role;
revoke all on function
  sign_in.factor_proved, sign_in.may_finish, sign_in.use_challenge, sign_in.passkeys_of, sign_in.add_factor, sign_in.challenge,
  sign_in.passkey_asked, sign_in.keep_passkey, sign_in.prove_passkey
from public, anon, authenticated, service_role;
grant execute on function
  sign_in.add_factor, sign_in.challenge, sign_in.passkey_asked, sign_in.keep_passkey, sign_in.prove_passkey
to auth_server;
