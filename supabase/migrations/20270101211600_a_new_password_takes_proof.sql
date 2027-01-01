-- A new password, and the start of a move to another email address, take the proof of who is
-- asking that a second step takes (20270101210500).
--
-- An app from before this knows one way to give it: the code that change_password reads
-- itself. That code goes to the same address, so it still counts where the email is asked for.

set lock_timeout = '5s';

-- p_fresh is how long the emailed code or link somebody signed in with is proof enough. It is
-- longer than for anything else, because choosing a new password is what that email was for.
create or replace function sign_in.change_password(
  p_user uuid, p_session uuid, p_password text, p_code text, p_fresh int, p_most_tries int, p_place text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s auth.sessions;
  c sign_in.codes;
  v_missing text;
begin
  perform 1 from auth.users where id = p_user for update;
  select * into s from auth.sessions where id = p_session and user_id = p_user;
  if s.id is null then
    return jsonb_build_object('outcome', 'gone');
  end if;
  if s.aal is distinct from 'aal2' and sign_in.has_second_factor(p_user) then
    return jsonb_build_object('outcome', 'needs_second_factor');
  end if;
  v_missing := public.api_missing_proof(p_user, p_session);
  if v_missing = 'authenticator' then
    return jsonb_build_object('outcome', 'needs_proof', 'missing', v_missing);
  end if;
  -- From here on only the emailed code can be missing. The one they came with is that code.
  if v_missing is not null and not exists (
    select 1 from sign_in.sessions
    where session_id = p_session and (proofs ->> 'otp')::bigint > extract(epoch from now()) - p_fresh
  ) then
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
  -- The other sign-ins are over, and what they got wrong no longer counts against the owner.
  delete from public.sign_in_proofs where user_id = p_user and session_id <> p_session;
  update public.sign_in_proofs set wrong = 0, wrong_since = null where user_id = p_user;
  return jsonb_build_object('outcome', 'ok', 'person', sign_in.person(p_user));
end $$;

-- Both addresses have to agree before the account moves from one to the other, which is the
-- proof by email. Somebody with an authenticator gives its code before the links go out.
create or replace function sign_in.change_email(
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
  if public.api_missing_proof(p_user, p_session) = 'authenticator' then
    return jsonb_build_object('outcome', 'needs_proof', 'missing', 'authenticator');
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

-- The hour is over once it is over: ten new guesses, not one.
create or replace function public.api_mfa_consume_recovery_code(
  p_user_id uuid,
  p_hash    text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Ten wrong guesses buys an hour. Low enough to make grinding pointless,
  -- high enough that a person working through a drawer of old printouts is
  -- not locked out of their own business.
  c_max_failures constant int := 10;
  c_lockout constant interval := interval '1 hour';
  v_locked timestamptz;
  v_id uuid;
begin
  select locked_until into v_locked
    from public.mfa_recovery_attempts where user_id = p_user_id for update;
  if v_locked is not null and v_locked > now() then
    return jsonb_build_object('outcome', 'locked', 'until', v_locked);
  end if;

  update public.mfa_recovery_codes
     set used_at = now()
   where user_id = p_user_id
     and code_hash = p_hash
     and used_at is null
  returning id into v_id;

  if v_id is null then
    insert into public.mfa_recovery_attempts as a (user_id, failures, first_at)
    values (p_user_id, 1, now())
    on conflict (user_id) do update
      set failures = case when a.locked_until <= now() then 1 else a.failures + 1 end,
          first_at = case when a.locked_until <= now() then now() else a.first_at end,
          locked_until = case
            when a.locked_until > now() then a.locked_until
            when a.locked_until is null and a.failures + 1 >= c_max_failures then now() + c_lockout
          end;
    return jsonb_build_object('outcome', 'no_match');
  end if;

  delete from public.mfa_recovery_attempts where user_id = p_user_id;
  return jsonb_build_object(
    'outcome', 'ok',
    'remaining', (select count(*) from public.mfa_recovery_codes
                   where user_id = p_user_id and used_at is null)
  );
end $$;
