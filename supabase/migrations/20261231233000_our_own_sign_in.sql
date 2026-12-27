-- Everything our own sign-in asks the database, as functions.
--
-- The people, their devices and their second factors stay in the auth tables. The
-- part of the server that signs people in has a database sign-in of its own,
-- auth_server, which can read no table at all. It can run these functions and
-- nothing else. The codes, links and passwords it hands over are made with a secret
-- the database never sees.
--
-- Nothing uses this until the server has a way in as auth_server.

create schema if not exists sign_in;
revoke all on schema sign_in from public;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'auth_server') then
    create role auth_server nologin noinherit nobypassrls;
  end if;
end $$;
alter role auth_server set search_path = '';
alter role auth_server set timezone = 'UTC';
alter role auth_server set statement_timeout = '8s';
alter role auth_server connection limit 20;

-- ---------------------------------------------------------------------------
-- What the auth tables have no room for. Codes and tokens are kept as hashes.
-- ---------------------------------------------------------------------------

-- What a session's refresh token has to be, and how its owner proved themselves.
create table sign_in.sessions (
  session_id uuid primary key references auth.sessions (id) on delete cascade,
  counter    bigint not null default 0,
  -- Refresh tokens from before this one are over, however recent.
  oldest     bigint not null default 0,
  -- How, and when in seconds: {"password": 1767225600, "totp": 1767225630}.
  proofs     jsonb  not null default '{}'
);

create table sign_in.codes (
  user_id       uuid not null references auth.users (id) on delete cascade,
  kind          text not null check (kind in
    ('signup', 'invite', 'recovery', 'reauthentication', 'email_change_old', 'email_change_new')),
  -- Where it was sent. It proves that address and no other.
  email         text not null,
  code_hash     text,
  token_hash    text not null unique,
  -- A sign-up's password counts only once the code sent for that sign-up is used.
  password_hash text,
  tries         int not null default 0,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null,
  primary key (user_id, kind)
);
create index codes_email_idx on sign_in.codes (email, kind);

-- A sign-in at Google, from leaving our server to the app collecting the session.
create table sign_in.trips (
  id          uuid primary key default gen_random_uuid(),
  provider    text not null,
  state_hash  text unique,
  challenge   text not null,
  redirect_to text not null,
  user_id     uuid references auth.users (id) on delete cascade,
  code_hash   text unique,
  created_at  timestamptz not null default now()
);

create table sign_in.challenges (
  id         uuid primary key default gen_random_uuid(),
  factor_id  uuid not null references auth.mfa_factors (id) on delete cascade,
  session_id uuid not null references auth.sessions (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index challenges_factor_id_idx on sign_in.challenges (factor_id);
create index challenges_session_id_idx on sign_in.challenges (session_id);

-- The last half minute an authenticator's code was used for, so it works once.
create table sign_in.used_steps (
  factor_id uuid primary key references auth.mfa_factors (id) on delete cascade,
  step      bigint not null
);

-- Where somebody signed in before, hashed. Strangers who use up the tries for an
-- account from elsewhere don't keep its owner out here.
create table sign_in.places (
  user_id uuid not null references auth.users (id) on delete cascade,
  place   text not null,
  -- Whether they proved a second factor there as well.
  proved  boolean not null default false,
  seen_at timestamptz not null default now(),
  primary key (user_id, place)
);
create index places_seen_at_idx on sign_in.places (seen_at);

create table sign_in.tries (
  key        text primary key,
  count      int not null,
  started_at timestamptz not null default now()
);
create index tries_started_at_idx on sign_in.tries (started_at);

alter table sign_in.sessions   enable row level security;
alter table sign_in.codes      enable row level security;
alter table sign_in.trips      enable row level security;
alter table sign_in.challenges enable row level security;
alter table sign_in.used_steps enable row level security;
alter table sign_in.places     enable row level security;
alter table sign_in.tries      enable row level security;

-- ---------------------------------------------------------------------------
-- Shared by the functions below. auth_server can't run these itself.
-- ---------------------------------------------------------------------------

-- One person, in the shape the apps read. No password and no secret is in it.
create function sign_in.person(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
      'id', u.id,
      'aud', 'authenticated',
      'role', 'authenticated',
      'email', coalesce(u.email, ''),
      'phone', '',
      'new_email', nullif(u.email_change, ''),
      'email_confirmed_at', u.email_confirmed_at,
      'confirmed_at', u.confirmed_at,
      'invited_at', u.invited_at,
      'confirmation_sent_at', u.confirmation_sent_at,
      'recovery_sent_at', u.recovery_sent_at,
      'email_change_sent_at', u.email_change_sent_at,
      'last_sign_in_at', u.last_sign_in_at,
      'banned_until', u.banned_until,
      'created_at', u.created_at,
      'updated_at', u.updated_at,
      'is_anonymous', false,
      'factors', (
        select jsonb_agg(jsonb_build_object(
          'id', f.id, 'friendly_name', f.friendly_name, 'factor_type', f.factor_type,
          'status', f.status, 'created_at', f.created_at, 'updated_at', f.updated_at
        ) order by f.created_at)
        from auth.mfa_factors f where f.user_id = u.id
      )
    ))
    || jsonb_build_object(
      'app_metadata', coalesce(u.raw_app_meta_data, '{}'),
      'user_metadata', coalesce(u.raw_user_meta_data, '{}'),
      'has_password', coalesce(u.encrypted_password, '') <> '',
      'identities', coalesce((
        select jsonb_agg(jsonb_build_object(
          'identity_id', i.id, 'id', i.provider_id, 'user_id', i.user_id,
          'identity_data', i.identity_data, 'provider', i.provider, 'email', i.email,
          'last_sign_in_at', i.last_sign_in_at, 'created_at', i.created_at, 'updated_at', i.updated_at
        ) order by i.created_at)
        from auth.identities i where i.user_id = u.id
      ), '[]')
    )
  from auth.users u where u.id = p_user
$$;

create function sign_in.is_banned(u auth.users) returns boolean
language sql stable set search_path = '' as $$
  select u.deleted_at is not null or coalesce(u.banned_until > now(), false)
$$;

create function sign_in.has_second_factor(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.mfa_factors where user_id = p_user and status = 'verified')
$$;

-- What a signed-in device is told about its session.
create function sign_in.signed_in(p_session uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'outcome', 'ok',
    'session_id', s.id,
    'aal', coalesce(s.aal::text, 'aal1'),
    'counter', o.counter,
    'proofs', o.proofs,
    'started_at', extract(epoch from s.created_at)::bigint,
    'person', sign_in.person(s.user_id)
  )
  from auth.sessions s join sign_in.sessions o on o.session_id = s.id
  where s.id = p_session
$$;

create function sign_in.open_session(p_user uuid, p_proof text, p_agent text, p_ip text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_session uuid := gen_random_uuid();
begin
  insert into auth.sessions (id, user_id, created_at, updated_at, aal, user_agent, ip)
  values (v_session, p_user, now(), now(), 'aal1', nullif(left(p_agent, 500), ''), nullif(p_ip, '')::inet);
  insert into sign_in.sessions (session_id, proofs)
  values (v_session, jsonb_build_object(p_proof, extract(epoch from now())::bigint));
  update auth.users set last_sign_in_at = now(), updated_at = now() where id = p_user;
  return sign_in.signed_in(v_session);
end $$;

-- The address is theirs: whatever could have been set up by somebody else first is not.
create function sign_in.confirm(p_user uuid, p_password text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update auth.users set
    email_confirmed_at = coalesce(email_confirmed_at, now()),
    encrypted_password = coalesce(p_password, ''),
    updated_at = now()
  where id = p_user;
  update auth.identities set
    identity_data = identity_data || '{"email_verified": true}', updated_at = now()
  where user_id = p_user and provider = 'email';
  delete from sign_in.codes where user_id = p_user and kind in ('signup', 'invite');
end $$;

create function sign_in.add_identity(p_user uuid, p_provider text, p_subject text, p_data jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into auth.identities
    (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (p_subject, p_user, p_data || jsonb_build_object('sub', p_subject), p_provider, now(), now(), now());
  update auth.users u set raw_app_meta_data = coalesce(u.raw_app_meta_data, '{}') || (
    select jsonb_build_object(
      'provider', (array_agg(i.provider order by i.created_at, i.provider))[1],
      'providers', jsonb_agg(i.provider order by i.created_at, i.provider))
    from auth.identities i where i.user_id = p_user
  ) where u.id = p_user;
end $$;

create function sign_in.add_person(p_email text, p_data jsonb, p_confirmed boolean, p_invited boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := gen_random_uuid();
begin
  insert into auth.users
    (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, invited_at,
     raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    (v_user, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, '',
     case when p_confirmed then now() end, case when p_invited then now() end,
     '{}', coalesce(p_data, '{}'), now(), now());
  return v_user;
end $$;

-- p_proved is whether a second factor was proved there as well.
create function sign_in.remember_place(p_user uuid, p_place text, p_proved boolean) returns void
language sql security definer set search_path = '' as $$
  insert into sign_in.places as p (user_id, place, proved) values (p_user, p_place, p_proved)
  on conflict (user_id, place) do update set proved = p.proved or excluded.proved, seen_at = now()
$$;

-- One thing at a time for one address, so two sign-ups can't both make it.
create function sign_in.one_at_a_time(p_email text) returns void
language sql security definer set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('sign_in:' || p_email, 0))
$$;

-- Puts a code in place of the one before. False when that one is too recent.
create function sign_in.keep_code(
  p_user uuid, p_kind text, p_email text, p_code text, p_token text, p_password text,
  p_lasts int, p_wait int
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from sign_in.codes
    where user_id = p_user and kind = p_kind and created_at > now() - make_interval(secs => p_wait)
  ) then
    return false;
  end if;
  insert into sign_in.codes as c
    (user_id, kind, email, code_hash, token_hash, password_hash, expires_at)
  values (p_user, p_kind, p_email, p_code, p_token, p_password, now() + make_interval(secs => p_lasts))
  on conflict (user_id, kind) do update set
    email = excluded.email, code_hash = excluded.code_hash, token_hash = excluded.token_hash,
    password_hash = excluded.password_hash, tries = 0, created_at = now(), expires_at = excluded.expires_at;
  return true;
end $$;

-- ---------------------------------------------------------------------------
-- What auth_server may run. Every answer has an outcome, and "ok" is the good one.
-- ---------------------------------------------------------------------------

-- Counts one more try at something, and answers how many that makes.
create function sign_in.count_try(p_key text, p_seconds int) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_count int;
begin
  insert into sign_in.tries as t (key, count) values (p_key, 1)
  on conflict (key) do update set
    count = case when t.started_at < now() - make_interval(secs => p_seconds) then 1 else t.count + 1 end,
    started_at = case when t.started_at < now() - make_interval(secs => p_seconds) then now() else t.started_at end
  returning count into v_count;
  -- Now and then, clear what is over.
  if random() < 0.01 then
    delete from sign_in.tries where started_at < now() - interval '1 day';
    delete from sign_in.trips where created_at < now() - interval '1 hour';
    delete from sign_in.challenges where created_at < now() - interval '1 hour';
    delete from sign_in.codes where expires_at < now() - interval '30 days';
    delete from sign_in.places where seen_at < now() - interval '90 days';
  end if;
  return v_count;
end $$;

create function sign_in.forget_tries(p_key text) returns void
language sql security definer set search_path = '' as $$
  delete from sign_in.tries where key = p_key
$$;

-- p_same is the waiting sign-up's password when this is the same one again. When two
-- different ones wait for one code, nobody can tell whose it is, so neither counts
-- and whoever has the code chooses one then.
create function sign_in.sign_up(
  p_email text, p_password text, p_same text, p_data jsonb, p_code text, p_token text, p_lasts int, p_wait int
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u auth.users;
  v_user uuid;
begin
  perform sign_in.one_at_a_time(p_email);
  select * into u from auth.users where email = p_email and not is_sso_user for update;
  if u.email_confirmed_at is not null or sign_in.is_banned(u) then
    return jsonb_build_object('outcome', 'exists');
  end if;
  v_user := coalesce(u.id, sign_in.add_person(p_email, p_data, false, false));
  update sign_in.codes set password_hash = null
  where user_id = v_user and kind = 'signup'
    and (password_hash is null or password_hash is distinct from p_same);
  if not sign_in.keep_code(v_user, 'signup', p_email, p_code, p_token,
       case when found then null else p_password end, p_lasts, p_wait) then
    return jsonb_build_object('outcome', 'wait');
  end if;
  if not exists (select 1 from auth.identities where user_id = v_user and provider = 'email') then
    perform sign_in.add_identity(v_user, 'email', v_user::text,
      jsonb_build_object('email', p_email, 'email_verified', false));
  end if;
  update auth.users set
    raw_user_meta_data = coalesce(p_data, '{}'), confirmation_sent_at = now(), updated_at = now()
  where id = v_user;
  return jsonb_build_object('outcome', 'ok', 'person', sign_in.person(v_user));
end $$;

-- What a typed password is checked against. An unconfirmed sign-up has its password
-- with its code, and may only hear that the address still has to be confirmed.
create function sign_in.password_of(p_email text, p_place text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', u.id,
    'confirmed', u.email_confirmed_at is not null,
    'banned', sign_in.is_banned(u),
    'known_place', exists (select 1 from sign_in.places where user_id = u.id and place = p_place),
    'password', case when u.email_confirmed_at is not null then nullif(u.encrypted_password, '')
      else (select c.password_hash from sign_in.codes c where c.user_id = u.id and c.kind = 'signup') end
  )
  from auth.users u where u.email = p_email and not u.is_sso_user
$$;

-- After the password was right. p_password is the one it was checked against.
create function sign_in.with_password(
  p_user uuid, p_password text, p_place text, p_agent text, p_ip text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u auth.users;
begin
  select * into u from auth.users where id = p_user for update;
  if u.id is null or u.email_confirmed_at is null or sign_in.is_banned(u)
     or u.encrypted_password is distinct from p_password then
    return jsonb_build_object('outcome', 'refused');
  end if;
  perform sign_in.remember_place(p_user, p_place, false);
  return sign_in.open_session(p_user, 'password', p_agent, p_ip);
end $$;

-- A new code for a sign-up or a forgotten password. "none" when nothing is sent.
create function sign_in.new_code(
  p_email text, p_kind text, p_code text, p_token text, p_lasts int, p_wait int
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u auth.users;
  v_password text;
begin
  if p_kind not in ('signup', 'recovery') then
    raise exception 'no such code: %', p_kind;
  end if;
  perform sign_in.one_at_a_time(p_email);
  select * into u from auth.users where email = p_email and not is_sso_user for update;
  if u.id is null or sign_in.is_banned(u) or (p_kind = 'signup' and u.email_confirmed_at is not null) then
    return jsonb_build_object('outcome', 'none');
  end if;
  if p_kind = 'signup' then
    select password_hash into v_password from sign_in.codes where user_id = u.id and kind = 'signup';
  end if;
  if not sign_in.keep_code(u.id, p_kind, p_email, p_code, p_token, v_password, p_lasts, p_wait) then
    return jsonb_build_object('outcome', 'wait');
  end if;
  update auth.users set
    confirmation_sent_at = case when p_kind = 'signup' then now() else confirmation_sent_at end,
    recovery_sent_at = case when p_kind = 'recovery' then now() else recovery_sent_at end
  where id = u.id;
  return jsonb_build_object('outcome', 'ok', 'person', sign_in.person(u.id));
end $$;

-- The email didn't leave, so another can be asked for right away.
create function sign_in.not_sent(p_token text) returns void
language sql security definer set search_path = '' as $$
  update sign_in.codes set created_at = created_at - interval '1 hour' where token_hash = p_token
$$;

-- A code for somebody already signed in, before they change their password.
create function sign_in.code_for_password(
  p_user uuid, p_session uuid, p_code text, p_token text, p_lasts int, p_wait int
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u auth.users;
begin
  select * into u from auth.users where id = p_user for update;
  if not exists (select 1 from auth.sessions where id = p_session and user_id = p_user) then
    return jsonb_build_object('outcome', 'gone');
  end if;
  if not sign_in.keep_code(p_user, 'reauthentication', u.email, p_code, p_token, null, p_lasts, p_wait) then
    return jsonb_build_object('outcome', 'wait');
  end if;
  return jsonb_build_object('outcome', 'ok', 'person', sign_in.person(p_user));
end $$;

-- Makes an account for somebody a workspace invited. The link signs them in.
create function sign_in.invite(p_email text, p_data jsonb, p_token text, p_lasts int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u auth.users;
  v_user uuid;
begin
  perform sign_in.one_at_a_time(p_email);
  select * into u from auth.users where email = p_email and not is_sso_user for update;
  if u.email_confirmed_at is not null or sign_in.is_banned(u) then
    return jsonb_build_object('outcome', 'exists');
  end if;
  v_user := coalesce(u.id, sign_in.add_person(p_email, p_data, false, true));
  perform sign_in.keep_code(v_user, 'invite', p_email, null, p_token, null, p_lasts, 0);
  if not exists (select 1 from auth.identities where user_id = v_user and provider = 'email') then
    perform sign_in.add_identity(v_user, 'email', v_user::text,
      jsonb_build_object('email', p_email, 'email_verified', false));
  end if;
  return jsonb_build_object('outcome', 'ok', 'person', sign_in.person(v_user));
end $$;

-- Spends a code somebody typed (with their address), or the token of a link. p_place is
-- where a code was typed: whoever has it has the mailbox.
create function sign_in.use_code(
  p_kind text, p_email text, p_code text, p_token text, p_most_tries int, p_place text, p_agent text, p_ip text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c sign_in.codes;
  u auth.users;
begin
  if p_kind not in ('signup', 'invite', 'recovery', 'email_change') then
    return jsonb_build_object('outcome', 'expired');
  end if;
  if p_token is not null then
    select * into c from sign_in.codes
    where token_hash = p_token
      and (kind = p_kind or (p_kind = 'email_change' and kind in ('email_change_old', 'email_change_new')));
  else
    -- Only the newest: a code for an address change is never typed.
    select * into c from sign_in.codes where email = p_email and kind = p_kind
    order by created_at desc limit 1;
  end if;
  if c.user_id is null then
    return jsonb_build_object('outcome', 'expired');
  end if;
  -- The person first, as everything else here does, then the code as it is now.
  select * into u from auth.users where id = c.user_id for update;
  select * into c from sign_in.codes
  where user_id = c.user_id and kind = c.kind and token_hash = c.token_hash for update;
  if c.user_id is null or c.expires_at < now() then
    return jsonb_build_object('outcome', 'expired');
  end if;
  if p_token is null and (c.code_hash is null or c.code_hash is distinct from p_code) then
    -- A few wrong ones and the code is over. The link in the same email still works:
    -- anybody can type wrong codes, and nobody can guess a link.
    update sign_in.codes set
      tries = tries + 1, code_hash = case when tries + 1 < p_most_tries then code_hash end
    where user_id = c.user_id and kind = c.kind;
    return jsonb_build_object('outcome', 'expired');
  end if;
  if sign_in.is_banned(u) then
    return jsonb_build_object('outcome', 'banned');
  end if;

  if p_kind = 'email_change' then
    delete from sign_in.codes where user_id = u.id and kind = c.kind;
    if exists (
      select 1 from sign_in.codes where user_id = u.id and kind in ('email_change_old', 'email_change_new')
    ) then
      return jsonb_build_object('outcome', 'half');
    end if;
    perform sign_in.one_at_a_time(u.email_change);
    if coalesce(u.email_change, '') = ''
       or exists (select 1 from auth.users where email = u.email_change and id <> u.id) then
      return jsonb_build_object('outcome', 'expired');
    end if;
    update auth.users set
      email = u.email_change, email_change = '', email_confirmed_at = now(), updated_at = now()
    where id = u.id;
    update auth.identities set
      identity_data = identity_data || jsonb_build_object('email', u.email_change, 'email_verified', true),
      updated_at = now()
    where user_id = u.id and provider = 'email';
    -- Codes that went to the old address are no longer theirs to use.
    delete from sign_in.codes where user_id = u.id;
    return jsonb_build_object(
      'outcome', 'changed', 'old_email', u.email, 'person', sign_in.person(u.id));
  end if;

  delete from sign_in.codes where user_id = u.id and kind = c.kind;
  if u.email_confirmed_at is null then
    perform sign_in.confirm(u.id, case when p_kind = 'signup' then c.password_hash end);
  end if;
  if p_place is not null then
    perform sign_in.remember_place(u.id, p_place, false);
  end if;
  return sign_in.open_session(u.id, 'otp', p_agent, p_ip);
end $$;

-- The next access token. p_counter is the refresh token's place in its session.
create function sign_in.refresh(
  p_session uuid, p_counter bigint, p_idle int, p_overlap int, p_agent text, p_ip text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s auth.sessions;
  u auth.users;
  v_counter bigint;
  v_oldest bigint;
begin
  select * into s from auth.sessions where id = p_session for update;
  select counter, oldest into v_counter, v_oldest from sign_in.sessions where session_id = p_session;
  if v_counter is null or p_counter not between v_oldest and v_counter then
    return jsonb_build_object('outcome', 'gone');
  end if;
  select * into u from auth.users where id = s.user_id;
  if sign_in.is_banned(u) then
    return jsonb_build_object('outcome', 'banned');
  end if;
  if s.not_after < now()
     or coalesce(s.refreshed_at at time zone 'UTC', s.created_at) < now() - make_interval(secs => p_idle) then
    return jsonb_build_object('outcome', 'idle');
  end if;
  if p_counter = v_counter then
    update sign_in.sessions set counter = counter + 1 where session_id = p_session;
  elsif p_counter < v_counter - 3 or (p_counter < v_counter - 1
        and coalesce(s.refreshed_at at time zone 'UTC', s.created_at) < now() - make_interval(secs => p_overlap)) then
    -- An old token, after its turn: somebody has a copy. Nobody keeps the session.
    delete from auth.sessions where id = p_session;
    return jsonb_build_object('outcome', 'copied');
  end if;
  -- Otherwise the app never got the newest one, or asked twice at once. It gets it now.
  update auth.sessions set
    refreshed_at = now() at time zone 'UTC', updated_at = now(),
    user_agent = nullif(left(p_agent, 500), ''), ip = nullif(p_ip, '')::inet
  where id = p_session;
  return sign_in.signed_in(p_session);
end $$;

-- The session behind an access token, or "gone" when it has ended since.
create function sign_in.session(p_user uuid, p_session uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select sign_in.signed_in(s.id)
       || jsonb_build_object('has_second_factor', sign_in.has_second_factor(p_user))
     from auth.sessions s join auth.users u on u.id = s.user_id
     where s.id = p_session and s.user_id = p_user and not sign_in.is_banned(u)),
    '{"outcome": "gone"}')
$$;

create function sign_in.sign_out(p_user uuid, p_session uuid, p_scope text) returns void
language sql security definer set search_path = '' as $$
  delete from auth.sessions
  where user_id = p_user
    and case p_scope when 'local' then id = p_session when 'others' then id <> p_session else true end
$$;

-- The password as it is now, to refuse the same one again.
create function sign_in.own_password(p_user uuid, p_session uuid) returns text
language sql stable security definer set search_path = '' as $$
  select nullif(u.encrypted_password, '') from auth.users u
  where u.id = p_user and exists (select 1 from auth.sessions where id = p_session and user_id = p_user)
$$;

-- A new password ends every other session, and anything else somebody with the old one
-- began. p_fresh is how old a session may be before the code sent to the person's
-- address is needed too. p_place is where they are, the one place still known after it.
create function sign_in.change_password(
  p_user uuid, p_session uuid, p_password text, p_code text, p_fresh int, p_most_tries int, p_place text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s auth.sessions;
  c sign_in.codes;
begin
  perform 1 from auth.users where id = p_user for update;
  select * into s from auth.sessions where id = p_session and user_id = p_user;
  if s.id is null then
    return jsonb_build_object('outcome', 'gone');
  end if;
  if s.aal is distinct from 'aal2' and sign_in.has_second_factor(p_user) then
    return jsonb_build_object('outcome', 'needs_second_factor');
  end if;
  if s.created_at < now() - make_interval(secs => p_fresh) then
    if p_code is null then
      return jsonb_build_object('outcome', 'needs_code');
    end if;
    select * into c from sign_in.codes where user_id = p_user and kind = 'reauthentication';
    if c.user_id is null or c.expires_at < now() or c.code_hash is distinct from p_code then
      update sign_in.codes set
        tries = tries + 1, code_hash = case when tries + 1 < p_most_tries then code_hash end
      where user_id = p_user and kind = 'reauthentication';
      return jsonb_build_object('outcome', 'wrong_code');
    end if;
  end if;
  update auth.users set encrypted_password = p_password, email_change = '', updated_at = now()
  where id = p_user;
  delete from sign_in.codes where user_id = p_user;
  delete from auth.sessions where user_id = p_user and id <> p_session;
  delete from sign_in.places where user_id = p_user and place <> p_place;
  perform sign_in.remember_place(p_user, p_place, s.aal is not distinct from 'aal2');
  return jsonb_build_object('outcome', 'ok', 'person', sign_in.person(p_user));
end $$;

create function sign_in.change_details(p_user uuid, p_session uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from auth.sessions where id = p_session and user_id = p_user) then
    return jsonb_build_object('outcome', 'gone');
  end if;
  -- A null takes a detail away. All of it travels in every token, so it stays small.
  update auth.users set
    raw_user_meta_data = jsonb_strip_nulls(coalesce(raw_user_meta_data, '{}') || p_data), updated_at = now()
  where id = p_user
    and length(jsonb_strip_nulls(coalesce(raw_user_meta_data, '{}') || p_data)::text) <= 8192;
  if not found then
    return jsonb_build_object('outcome', 'too_large');
  end if;
  return jsonb_build_object('outcome', 'ok', 'person', sign_in.person(p_user));
end $$;

-- Both addresses have to agree before the account moves from one to the other.
create function sign_in.change_email(
  p_user uuid, p_session uuid, p_email text, p_token_old text, p_token_new text, p_lasts int, p_wait int
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u auth.users;
  v_aal text;
begin
  select * into u from auth.users where id = p_user for update;
  select coalesce(aal::text, 'aal1') into v_aal from auth.sessions where id = p_session and user_id = p_user;
  if v_aal is null then
    return jsonb_build_object('outcome', 'gone');
  end if;
  if v_aal <> 'aal2' and sign_in.has_second_factor(p_user) then
    return jsonb_build_object('outcome', 'needs_second_factor');
  end if;
  if exists (select 1 from auth.users where email = p_email and id <> p_user) then
    return jsonb_build_object('outcome', 'exists');
  end if;
  if not sign_in.keep_code(p_user, 'email_change_new', p_email, null, p_token_new, null, p_lasts, p_wait) then
    return jsonb_build_object('outcome', 'wait');
  end if;
  perform sign_in.keep_code(p_user, 'email_change_old', u.email, null, p_token_old, null, p_lasts, 0);
  update auth.users set email_change = p_email, email_change_sent_at = now(), updated_at = now()
  where id = p_user;
  return jsonb_build_object('outcome', 'ok', 'person', sign_in.person(p_user));
end $$;

-- The new address a link would confirm, to show before anybody says yes.
create function sign_in.email_asked_for(p_token text) returns text
language sql stable security definer set search_path = '' as $$
  select nullif(u.email_change, '')
  from sign_in.codes c join auth.users u on u.id = c.user_id
  where c.token_hash = p_token and c.kind in ('email_change_old', 'email_change_new') and c.expires_at > now()
$$;

-- ---------------------------------------------------------------------------
-- Second factors
-- ---------------------------------------------------------------------------
create function sign_in.add_factor(
  p_user uuid, p_session uuid, p_factor uuid, p_name text, p_secret text, p_most int
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_aal text;
begin
  perform 1 from auth.users where id = p_user for update;
  select coalesce(aal::text, 'aal1') into v_aal from auth.sessions where id = p_session and user_id = p_user;
  if v_aal is null then
    return jsonb_build_object('outcome', 'gone');
  end if;
  if v_aal <> 'aal2' and sign_in.has_second_factor(p_user) then
    return jsonb_build_object('outcome', 'needs_second_factor');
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
  return jsonb_build_object('outcome', 'ok');
end $$;

-- One factor with what checking it needs.
create function sign_in.factor(
  p_user uuid, p_session uuid, p_factor uuid, p_challenge uuid, p_place text
)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_build_object(
      'outcome', 'ok',
      'type', f.factor_type,
      'secret', f.secret,
      'known_place', exists (
        select 1 from sign_in.places where user_id = p_user and place = p_place and proved),
      'challenged', c.id is not null
    )
    from auth.mfa_factors f
    left join sign_in.challenges c on c.id = p_challenge and c.factor_id = f.id
      and c.session_id = p_session and c.created_at > now() - interval '5 minutes'
    where f.id = p_factor and f.user_id = p_user
      and exists (select 1 from auth.sessions where id = p_session and user_id = p_user)
  ), '{"outcome": "none"}')
$$;

create function sign_in.challenge(p_user uuid, p_session uuid, p_factor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  insert into sign_in.challenges (factor_id, session_id)
  select f.id, s.id from auth.mfa_factors f join auth.sessions s on s.user_id = f.user_id
  where f.id = p_factor and f.user_id = p_user and s.id = p_session
  returning id into v_id;
  return case when v_id is null then jsonb_build_object('outcome', 'none')
    else jsonb_build_object('outcome', 'ok', 'id', v_id) end;
end $$;

-- After an authenticator's code was right. p_step stops it from working twice.
create function sign_in.prove_factor(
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
  -- A factor that was never finished can't stand in for one that was.
  if f.status <> 'verified' and sign_in.has_second_factor(p_user)
     and (select aal is distinct from 'aal2' from auth.sessions where id = p_session) then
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
  return sign_in.signed_in(p_session) || jsonb_build_object('first_time', f.status <> 'verified');
end $$;

create function sign_in.drop_factor(p_user uuid, p_factor uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from auth.mfa_factors where id = p_factor and user_id = p_user;
  update sign_in.sessions o set proofs = proofs - 'totp'
  from auth.sessions s where s.id = o.session_id and s.user_id = p_user and s.factor_id = p_factor;
  update auth.sessions set aal = 'aal1', factor_id = null, updated_at = now()
  where user_id = p_user and factor_id = p_factor;
end $$;

create function sign_in.remove_factor(p_user uuid, p_session uuid, p_factor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_aal text;
  v_status text;
begin
  perform 1 from auth.users where id = p_user for update;
  select coalesce(aal::text, 'aal1') into v_aal from auth.sessions where id = p_session and user_id = p_user;
  select status::text into v_status from auth.mfa_factors where id = p_factor and user_id = p_user;
  if v_aal is null or v_status is null then
    return jsonb_build_object('outcome', 'none');
  end if;
  if v_status = 'verified' and v_aal <> 'aal2' then
    return jsonb_build_object('outcome', 'needs_second_factor');
  end if;
  perform sign_in.drop_factor(p_user, p_factor);
  return jsonb_build_object('outcome', 'ok');
end $$;

-- ---------------------------------------------------------------------------
-- Google
-- ---------------------------------------------------------------------------
create function sign_in.leave_for(p_provider text, p_state text, p_challenge text, p_redirect text)
returns void language sql security definer set search_path = '' as $$
  insert into sign_in.trips (provider, state_hash, challenge, redirect_to)
  values (p_provider, p_state, p_challenge, p_redirect)
$$;

-- Back from the provider. The state works once.
create function sign_in.came_back(p_state text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t sign_in.trips;
begin
  update sign_in.trips set state_hash = null
  where state_hash = p_state and created_at > now() - interval '10 minutes'
  returning * into t;
  return case when t.id is null then jsonb_build_object('outcome', 'none')
    else jsonb_build_object('outcome', 'ok', 'trip', t.id, 'provider', t.provider, 'redirect_to', t.redirect_to) end;
end $$;

-- Whose account this is, making one the first time. The provider vouched for the
-- address, so it may join the account that already has it.
create function sign_in.from_provider(p_provider text, p_subject text, p_email text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u auth.users;
  v_user uuid;
begin
  perform sign_in.one_at_a_time(p_email);
  select user_id into v_user from auth.identities where provider = p_provider and provider_id = p_subject;
  if v_user is not null then
    select * into u from auth.users where id = v_user for update;
    if sign_in.is_banned(u) then
      return jsonb_build_object('outcome', 'banned');
    end if;
    update auth.identities set
      identity_data = p_data || jsonb_build_object('sub', p_subject),
      last_sign_in_at = now(), updated_at = now()
    where provider = p_provider and provider_id = p_subject;
    return jsonb_build_object('outcome', 'ok', 'user_id', v_user);
  end if;

  select * into u from auth.users where email = p_email and not is_sso_user for update;
  if sign_in.is_banned(u) then
    return jsonb_build_object('outcome', 'banned');
  end if;
  if u.id is not null and u.email_confirmed_at is null then
    -- Nobody proved this address before, so nothing set up for it counts.
    perform sign_in.confirm(u.id, null);
    delete from sign_in.codes where user_id = u.id;
    delete from auth.identities where user_id = u.id and provider = 'email';
    update auth.users set raw_user_meta_data = p_data where id = u.id;
  end if;
  v_user := coalesce(u.id, sign_in.add_person(p_email, p_data, true, false));
  perform sign_in.add_identity(v_user, p_provider, p_subject, p_data);
  return jsonb_build_object('outcome', 'ok', 'user_id', v_user, 'joined', u.email_confirmed_at is not null);
end $$;

create function sign_in.finish_trip(p_trip uuid, p_user uuid, p_code text) returns void
language sql security definer set search_path = '' as $$
  update sign_in.trips set user_id = p_user, code_hash = p_code, created_at = now()
  where id = p_trip and state_hash is null and user_id is null
$$;

-- The app that set out collects its session. The code works once, right or wrong.
create function sign_in.collect(p_code text, p_challenge text, p_agent text, p_ip text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t sign_in.trips;
  u auth.users;
begin
  delete from sign_in.trips where code_hash = p_code returning * into t;
  if t.user_id is null or t.created_at < now() - interval '5 minutes' then
    return jsonb_build_object('outcome', 'none');
  end if;
  if t.challenge is distinct from p_challenge then
    return jsonb_build_object('outcome', 'not_theirs');
  end if;
  select * into u from auth.users where id = t.user_id for update;
  if sign_in.is_banned(u) then
    return jsonb_build_object('outcome', 'none');
  end if;
  return sign_in.open_session(t.user_id, 'oauth', p_agent, p_ip);
end $$;

-- ---------------------------------------------------------------------------
-- What the rest of the server asks about a person
-- ---------------------------------------------------------------------------
create function sign_in.look_up(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object('outcome', 'ok', 'person', sign_in.person(id)) from auth.users where id = p_user),
    '{"outcome": "none"}')
$$;

-- Closes an account for good: no address, no way in, nobody signed in.
create function sign_in.close_account(p_user uuid, p_email text, p_until timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  update auth.users set
    email = p_email, email_change = '', phone = null, encrypted_password = '', banned_until = p_until,
    raw_user_meta_data = '{}', raw_app_meta_data = '{}', updated_at = now()
  where id = p_user;
  if not found then
    return jsonb_build_object('outcome', 'none');
  end if;
  delete from auth.identities where user_id = p_user;
  delete from auth.mfa_factors where user_id = p_user;
  delete from auth.sessions where user_id = p_user;
  delete from sign_in.codes where user_id = p_user;
  delete from sign_in.trips where user_id = p_user;
  delete from sign_in.places where user_id = p_user;
  return jsonb_build_object('outcome', 'ok', 'person', sign_in.person(p_user));
end $$;

-- A recovery code, checked by the server, stands in for the factor that was lost.
create function sign_in.take_factor_away(p_user uuid, p_factor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from auth.users where id = p_user for update;
  if not exists (select 1 from auth.mfa_factors where id = p_factor and user_id = p_user) then
    return jsonb_build_object('outcome', 'none');
  end if;
  perform sign_in.drop_factor(p_user, p_factor);
  return jsonb_build_object('outcome', 'ok');
end $$;

-- ---------------------------------------------------------------------------
-- Who may run what
-- ---------------------------------------------------------------------------
revoke all on all tables in schema sign_in from public, anon, authenticated, service_role;
revoke all on all functions in schema sign_in from public, anon, authenticated, service_role;
grant usage on schema sign_in to auth_server;
grant execute on function
  sign_in.count_try, sign_in.forget_tries, sign_in.sign_up, sign_in.password_of, sign_in.with_password,
  sign_in.new_code, sign_in.not_sent, sign_in.email_asked_for, sign_in.code_for_password, sign_in.invite, sign_in.use_code, sign_in.refresh,
  sign_in.session, sign_in.sign_out, sign_in.own_password, sign_in.change_password, sign_in.change_details,
  sign_in.change_email, sign_in.add_factor, sign_in.factor, sign_in.challenge, sign_in.prove_factor,
  sign_in.remove_factor, sign_in.leave_for, sign_in.came_back, sign_in.from_provider, sign_in.finish_trip,
  sign_in.collect, sign_in.look_up, sign_in.close_account, sign_in.take_factor_away
to auth_server;
