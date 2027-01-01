-- Adding, removing or renewing a second step takes proof of who is asking: what this
-- sign-in has to show first, and nothing changes until it did.
--
-- The rule is the one of 20270101210000. An authenticator somebody already had is the only
-- proof that counts for them, one added since needs the code from the email as well, and
-- everybody else gives that code. Signing in with a code from an email is that code, for
-- the first authenticator.

set lock_timeout = '5s';

-- What is still missing: 'authenticator', 'email', or null. p_after_adding is for the
-- recovery codes that follow a new authenticator, since adding it took the proof.
create function public.api_missing_proof(
  p_user_id      uuid,
  p_session_id   uuid,
  p_after_adding boolean default false
) returns text
language sql
stable
security definer
set search_path = ''
as $$
  with this as (
    select public.second_factor_timing(p_user_id, p_session_id) as timing,
           greatest((o.proofs ->> 'totp')::bigint, (o.proofs ->> 'mfa/webauthn')::bigint)
             > extract(epoch from now()) - 600 as factor_is_fresh,
           (o.proofs ->> 'otp')::bigint > extract(epoch from now()) - 600 as came_by_email,
           f.created_at > now() - interval '10 minutes' as just_added
      from (select 1) one
      left join auth.sessions s on s.id = p_session_id and s.user_id = p_user_id
      left join sign_in.sessions o on o.session_id = s.id
      left join auth.mfa_factors f
        on f.id = s.factor_id and f.user_id = p_user_id and f.status = 'verified'
  )
  select case
           when timing <> 'none' and factor_is_fresh is not true then 'authenticator'
           when timing = 'before' then null
           when timing = 'none' and came_by_email then null
           when public.api_sign_in_proved(p_user_id, p_session_id) then null
           when p_after_adding and just_added then null
           else 'email'
         end
    from this
$$;

comment on function public.api_missing_proof(uuid, uuid, boolean) is
  'What this sign-in still has to prove before a second step changes: authenticator, email, or null for nothing.';

revoke all on function public.api_missing_proof(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.api_missing_proof(uuid, uuid, boolean) to service_role;

-- Which sign-in started setting one up. Only that one finishes it, and it ends with it.
create table sign_in.setups (
  factor_id  uuid primary key references auth.mfa_factors (id) on delete cascade,
  session_id uuid not null references auth.sessions (id) on delete cascade
);
create index setups_session_id_idx on sign_in.setups (session_id);
alter table sign_in.setups enable row level security;
revoke all on sign_in.setups from public, anon, authenticated, service_role;

create or replace function sign_in.drop_factor(p_user uuid, p_factor uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
begin
  delete from auth.mfa_factors where id = p_factor and user_id = p_user returning status::text into v_status;
  update sign_in.sessions o set proofs = proofs - 'totp'
  from auth.sessions s where s.id = o.session_id and s.user_id = p_user and s.factor_id = p_factor;
  update auth.sessions set aal = 'aal1', factor_id = null, updated_at = now()
  where user_id = p_user and factor_id = p_factor;
  -- A proof is for one change. Turning two-factor off takes them all away, so it ends with the
  -- last, and a setup it allowed ends with it.
  if v_status = 'verified' and not sign_in.has_second_factor(p_user) then
    update public.sign_in_proofs set proved_at = null where user_id = p_user;
    delete from auth.mfa_factors where user_id = p_user and status = 'unverified';
  end if;
end $$;

create or replace function sign_in.add_factor(
  p_user uuid, p_session uuid, p_factor uuid, p_name text, p_secret text, p_most int
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_aal text;
  v_missing text;
begin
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
  values (p_factor, p_user, p_name, 'totp', 'unverified', now(), now(), p_secret);
  insert into sign_in.setups (factor_id, session_id) values (p_factor, p_session);
  return jsonb_build_object('outcome', 'ok');
end $$;

create or replace function sign_in.remove_factor(p_user uuid, p_session uuid, p_factor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_aal text;
  v_status text;
  v_missing text;
begin
  perform 1 from auth.users where id = p_user for update;
  select coalesce(aal::text, 'aal1') into v_aal from auth.sessions where id = p_session and user_id = p_user;
  select status::text into v_status from auth.mfa_factors where id = p_factor and user_id = p_user;
  if v_aal is null or v_status is null then
    return jsonb_build_object('outcome', 'none');
  end if;
  if v_status = 'verified' then
    if v_aal <> 'aal2' then
      return jsonb_build_object('outcome', 'needs_second_factor');
    end if;
    v_missing := public.api_missing_proof(p_user, p_session);
    if v_missing is not null then
      return jsonb_build_object('outcome', 'needs_proof', 'missing', v_missing);
    end if;
  end if;
  perform sign_in.drop_factor(p_user, p_factor);
  return jsonb_build_object('outcome', 'ok');
end $$;

create or replace function sign_in.prove_factor(
  p_user uuid, p_session uuid, p_factor uuid, p_challenge uuid, p_step bigint, p_place text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  f auth.mfa_factors;
  v_rows int;
begin
  perform 1 from auth.users where id = p_user for update;
  select * into f from auth.mfa_factors where id = p_factor and user_id = p_user for update;
  if f.id is null or not exists (select 1 from auth.sessions where id = p_session and user_id = p_user) then
    return jsonb_build_object('outcome', 'none');
  end if;
  -- A factor that was never finished can't stand in for one that was. It is finished soon
  -- after its owner proved who they are, by the same sign-in, or not at all.
  if f.status <> 'verified' and (
    f.created_at < now() - interval '1 hour'
    or not exists (select 1 from sign_in.setups where factor_id = p_factor and session_id = p_session)
    or (sign_in.has_second_factor(p_user)
        and (select aal is distinct from 'aal2' from auth.sessions where id = p_session))
  ) then
    return jsonb_build_object('outcome', 'none');
  end if;
  delete from sign_in.challenges
  where id = p_challenge and factor_id = p_factor and session_id = p_session
    and created_at > now() - interval '5 minutes';
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return jsonb_build_object('outcome', 'expired');
  end if;
  insert into sign_in.used_steps as t (factor_id, step) values (p_factor, p_step)
  on conflict (factor_id) do update set step = excluded.step where t.step < excluded.step;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return jsonb_build_object('outcome', 'used');
  end if;
  update auth.mfa_factors set
    status = 'verified', updated_at = now(), last_challenged_at = clock_timestamp()
  where id = p_factor;
  update auth.sessions set aal = 'aal2', factor_id = p_factor, updated_at = now(),
    refreshed_at = now() at time zone 'UTC'
  where id = p_session;
  perform sign_in.remember_place(p_user, p_place, true);
  -- A refresh token from before the second factor must not open what comes after it.
  update sign_in.sessions set
    counter = counter + 1, oldest = counter + 1,
    proofs = proofs || jsonb_build_object('totp', extract(epoch from now())::bigint)
  where session_id = p_session;
  -- Whoever got in with one factor alone is out, and half-made factors are gone.
  delete from auth.sessions where user_id = p_user and id <> p_session and aal is distinct from 'aal2';
  delete from auth.mfa_factors where user_id = p_user and status = 'unverified';
  if f.status <> 'verified' then
    -- The proof was for adding this one.
    update public.sign_in_proofs set proved_at = null where user_id = p_user;
  end if;
  return sign_in.signed_in(p_session) || jsonb_build_object('first_time', f.status <> 'verified');
end $$;
