-- Which workspaces a sign-in opens, for alerts and for an admin signing a member
-- out, and what the API knows about a newly added authenticator.

\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email) values
  ('51000000-0000-4000-8000-00000000000a', 'signin-owner@test.local'),
  ('51000000-0000-4000-8000-00000000000b', 'signin-tech@test.local');

insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at) values
  ('51000000-0000-4000-8000-0000000000c1', 'First Co', '51000000-0000-4000-8000-00000000000a', 'CA', '416', now()),
  ('51000000-0000-4000-8000-0000000000c2', 'Second Co', '51000000-0000-4000-8000-00000000000a', 'CA', '416', now());

insert into public.company_members (id, company_id, user_id, role) values
  ('51000000-0000-4000-8000-0000000000e1', '51000000-0000-4000-8000-0000000000c1', '51000000-0000-4000-8000-00000000000a', 'owner'),
  ('51000000-0000-4000-8000-0000000000e2', '51000000-0000-4000-8000-0000000000c1', '51000000-0000-4000-8000-00000000000b', 'member'),
  ('51000000-0000-4000-8000-0000000000e3', '51000000-0000-4000-8000-0000000000c2', '51000000-0000-4000-8000-00000000000b', 'member');

insert into auth.sessions (id, user_id, created_at, updated_at, aal) values
  ('51000000-0000-4000-8000-0000000000d1', '51000000-0000-4000-8000-00000000000b', now() - interval '2 days', now(), 'aal1');
insert into public.user_sessions (session_id, user_id, client) values
  ('51000000-0000-4000-8000-0000000000d1', '51000000-0000-4000-8000-00000000000b', 'android');
insert into public.device_push_tokens (user_id, platform, token, session_id) values
  ('51000000-0000-4000-8000-00000000000b', 'android', 'signin-phone', '51000000-0000-4000-8000-0000000000d1'),
  ('51000000-0000-4000-8000-00000000000b', 'android', 'signin-no-session', null);
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, session_id) values
  ('51000000-0000-4000-8000-00000000000b', 'https://push.test/signin', 'p', 'a', '51000000-0000-4000-8000-0000000000d1');

/** The workspaces whose alerts reach the phone, with the browser held to the same answer. */
create or replace function pg_temp.reached() returns text language plpgsql as $$
declare v_phone text; v_browser text;
begin
  select coalesce(string_agg(right(w::text, 2), ',' order by w), '') into v_phone
    from public.device_push_tokens d, unnest(d.push_workspaces) w where d.token = 'signin-phone';
  select coalesce(string_agg(right(w::text, 2), ',' order by w), '') into v_browser
    from public.push_subscriptions p, unnest(p.push_workspaces) w
   where p.endpoint = 'https://push.test/signin';
  if v_phone is distinct from v_browser then
    raise exception 'phone and browser disagree: % and %', v_phone, v_browser;
  end if;
  return v_phone;
end $$;

-- ---------------------------------------------------------------------------
-- SI-1. Alerts follow the sign-in.
-- ---------------------------------------------------------------------------
do $$
declare
  v_tech uuid := '51000000-0000-4000-8000-00000000000b';
  v_phone uuid := '51000000-0000-4000-8000-0000000000d1';
  v_factor uuid := '51000000-0000-4000-8000-0000000000f1';
begin
  if pg_temp.reached() is distinct from 'c1,c2' then
    raise exception 'SI-1 FAILED: an ordinary sign-in gets %', pg_temp.reached();
  end if;
  if exists (select 1 from public.device_push_tokens d
              where d.token = 'signin-no-session'
                and d.push_workspaces @> array['51000000-0000-4000-8000-0000000000c1'::uuid]) then
    raise exception 'SI-1 FAILED: a phone with no sign-in behind it gets alerts';
  end if;

  insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at)
  values (v_factor, v_tech, 'totp', 'verified', now(), now());
  if pg_temp.reached() is distinct from '' then
    raise exception 'SI-1 FAILED: alerts arrive before the second step: %', pg_temp.reached();
  end if;
  -- The phone registered before the second step. Finishing it is enough.
  update auth.sessions set aal = 'aal2' where id = v_phone;
  if pg_temp.reached() is distinct from 'c1,c2' then
    raise exception 'SI-1 FAILED: finishing the second step did not start alerts: %', pg_temp.reached();
  end if;
  delete from auth.mfa_factors where id = v_factor;
  update auth.sessions set aal = 'aal1' where id = v_phone;

  update public.companies
     set mfa_required_at = now() - interval '20 days', mfa_grace_until = now() - interval '1 day'
   where id = '51000000-0000-4000-8000-0000000000c1';
  if pg_temp.reached() is distinct from 'c2' then
    raise exception 'SI-1 FAILED: the workspace rule was not applied: %', pg_temp.reached();
  end if;
  update public.companies set mfa_required_at = null, mfa_grace_until = null
   where id = '51000000-0000-4000-8000-0000000000c1';

  update public.user_sessions set revoked_at = now(), revoke_reason = 'self' where session_id = v_phone;
  if pg_temp.reached() is distinct from '' then
    raise exception 'SI-1 FAILED: a signed-out phone gets alerts';
  end if;
  update public.user_sessions set revoked_at = null, revoke_reason = null where session_id = v_phone;

  delete from auth.sessions where id = v_phone;
  if pg_temp.reached() is distinct from '' then
    raise exception 'SI-1 FAILED: a session ended by a password change gets alerts';
  end if;
  insert into auth.sessions (id, user_id, created_at, updated_at, aal)
  values (v_phone, v_tech, now() - interval '2 days', now(), 'aal1');
  raise notice 'SI-1 PASSED: alerts follow the sign-in';
end $$;

-- ---------------------------------------------------------------------------
-- SI-2. An admin signs a member out of their own workspace and no other.
-- ---------------------------------------------------------------------------
insert into public.member_telephony_credentials (company_id, user_id, telnyx_credential_id, sip_username) values
  ('51000000-0000-4000-8000-0000000000c1', '51000000-0000-4000-8000-00000000000b', 'cred-first', 'first'),
  ('51000000-0000-4000-8000-0000000000c2', '51000000-0000-4000-8000-00000000000b', 'cred-second', 'second');

do $$
declare
  v_first uuid := '51000000-0000-4000-8000-0000000000c1';
  v_second uuid := '51000000-0000-4000-8000-0000000000c2';
  v_tech uuid := '51000000-0000-4000-8000-00000000000b';
  v_phone uuid := '51000000-0000-4000-8000-0000000000d1';
  v_again uuid := '51000000-0000-4000-8000-0000000000d2';
  v jsonb;
begin
  v := public.api_sign_member_out(v_first, '51000000-0000-4000-8000-0000000000e2');
  if v ->> 'outcome' is distinct from 'signed_out'
     or v ->> 'sessions' is distinct from '1' or v ->> 'devices' is distinct from '2'
     or v -> 'voice_credentials' is distinct from '["cred-first"]'::jsonb then
    raise exception 'SI-2 FAILED: unexpected answer: %', v;
  end if;
  v := public.api_sign_member_out(v_first, '51000000-0000-4000-8000-0000000000e2');
  if v ->> 'sessions' is distinct from '0' or v ->> 'devices' is distinct from '0' then
    raise exception 'SI-2 FAILED: a second press counted sign-ins already ended: %', v;
  end if;
  if not exists (select 1 from auth.sessions where id = v_phone)
     or not exists (select 1 from public.member_telephony_credentials where company_id = v_second) then
    raise exception 'SI-2 FAILED: the other workspace lost something';
  end if;

  v := public.api_authorize_request(v_tech, v_phone, v_first);
  if v -> 'signed_out_of' is distinct from jsonb_build_array(v_first)
     or v ->> 'session_revoked' is distinct from 'false' then
    raise exception 'SI-2 FAILED: the request check does not know: %', v;
  end if;
  if pg_temp.reached() is distinct from 'c2' then
    raise exception 'SI-2 FAILED: alerts reach %', pg_temp.reached();
  end if;

  insert into auth.sessions (id, user_id, created_at, updated_at)
  values (v_again, v_tech, clock_timestamp() + interval '1 second', now());
  v := public.api_authorize_request(v_tech, v_again, v_first);
  if v -> 'signed_out_of' is distinct from '[]'::jsonb then
    raise exception 'SI-2 FAILED: signing in again did not open the workspace: %', v;
  end if;

  -- A former member is nobody this workspace can sign out.
  update public.company_members set deactivated_at = now(), signed_out_before = null
   where id = '51000000-0000-4000-8000-0000000000e2';
  v := public.api_sign_member_out(v_first, '51000000-0000-4000-8000-0000000000e2');
  if v ->> 'outcome' is distinct from 'not_found' then
    raise exception 'SI-2 FAILED: a former member was signed out: %', v;
  end if;
  -- Nor is a member of another workspace.
  v := public.api_sign_member_out(v_first, '51000000-0000-4000-8000-0000000000e3');
  if v ->> 'outcome' is distinct from 'not_found' then
    raise exception 'SI-2 FAILED: another workspace''s member was signed out: %', v;
  end if;
  -- Their one remaining workspace: the caller ends the sign-ins outright.
  v := public.api_sign_member_out(v_second, '51000000-0000-4000-8000-0000000000e3');
  if v ->> 'outcome' is distinct from 'only_workspace' then
    raise exception 'SI-2 FAILED: the only workspace was not recognised: %', v;
  end if;
  raise notice 'SI-2 PASSED: an admin signs a member out of one workspace';
end $$;

-- ---------------------------------------------------------------------------
-- SI-3. When an authenticator was added, compared with this sign-in.
-- ---------------------------------------------------------------------------
do $$
declare
  v_owner uuid := '51000000-0000-4000-8000-00000000000a';
  v_session uuid := '51000000-0000-4000-8000-0000000000d3';
begin
  insert into auth.sessions (id, user_id, created_at, updated_at)
  values (v_session, v_owner, now() - interval '1 hour', now());
  if public.second_factor_timing(v_owner, v_session) is distinct from 'none' then
    raise exception 'SI-3 FAILED: no authenticator should read as none';
  end if;

  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
  values ('51000000-0000-4000-8000-0000000000f2', v_owner, 'new', 'totp', 'verified', now(), now());
  if public.second_factor_timing(v_owner, v_session) is distinct from 'during' then
    raise exception 'SI-3 FAILED: one added during this sign-in was not recognised';
  end if;

  -- Setting it up started long ago, and nobody has seen it working until now.
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
  values ('51000000-0000-4000-8000-0000000000f3', v_owner, 'old', 'totp', 'verified', now() - interval '1 year', now());
  if public.second_factor_timing(v_owner, v_session) is distinct from 'during' then
    raise exception 'SI-3 FAILED: one finished during this sign-in was taken for an old one';
  end if;
  insert into public.second_factor_notices (factor_id, seen_at, claimed_at)
  values ('51000000-0000-4000-8000-0000000000f3', now() - interval '1 year', now());

  update auth.sessions set factor_id = '51000000-0000-4000-8000-0000000000f2' where id = v_session;
  if public.second_factor_timing(v_owner, v_session) is distinct from 'both' then
    raise exception 'SI-3 FAILED: using the new one of two should read as both';
  end if;
  update auth.sessions set factor_id = '51000000-0000-4000-8000-0000000000f3' where id = v_session;
  if public.second_factor_timing(v_owner, v_session) is distinct from 'before' then
    raise exception 'SI-3 FAILED: using the old one of two should read as before';
  end if;

  -- There before this sign-in began, but not for a week yet.
  update public.second_factor_notices set seen_at = now() - interval '6 days'
   where factor_id = '51000000-0000-4000-8000-0000000000f3';
  if public.second_factor_timing(v_owner, v_session) is distinct from 'during' then
    raise exception 'SI-3 FAILED: one of six days old was taken for an old one';
  end if;
  update public.second_factor_notices set seen_at = now() - interval '8 days'
   where factor_id = '51000000-0000-4000-8000-0000000000f3';

  delete from auth.mfa_factors where id = '51000000-0000-4000-8000-0000000000f2';
  if public.second_factor_timing(v_owner, v_session) is distinct from 'before' then
    raise exception 'SI-3 FAILED: an old one alone should read as before';
  end if;
  -- As left behind when the authenticator it used last is taken away.
  update auth.sessions set aal = 'aal1', factor_id = null where id = v_session;
  if public.second_factor_timing(v_owner, v_session) is distinct from 'both' then
    raise exception 'SI-3 FAILED: an old one that was not used last should read as both';
  end if;
  raise notice 'SI-3 PASSED: a new authenticator is told apart from an old one';
end $$;

-- ---------------------------------------------------------------------------
-- SI-4. The owner of a new authenticator is told once, and again after a failed send.
-- ---------------------------------------------------------------------------
do $$
declare
  v_factor uuid := '51000000-0000-4000-8000-0000000000f3';
  v_email text;
  v_seen timestamptz;
begin
  delete from public.second_factor_notices where factor_id = v_factor;
  select n.email into v_email from public.claim_second_factor_notices(1000) n where n.factor_id = v_factor;
  if v_email is distinct from 'signin-owner@test.local' then
    raise exception 'SI-4 FAILED: the new authenticator was not claimed: %', v_email;
  end if;
  if exists (select 1 from public.claim_second_factor_notices(1000)) then
    raise exception 'SI-4 FAILED: somebody is told twice';
  end if;
  update public.second_factor_notices set seen_at = now() - interval '1 hour' where factor_id = v_factor;
  perform public.release_second_factor_notice(v_factor);
  if not exists (select 1 from public.claim_second_factor_notices(1000) n where n.factor_id = v_factor) then
    raise exception 'SI-4 FAILED: a failed send is never retried';
  end if;
  select seen_at into v_seen from public.second_factor_notices where factor_id = v_factor;
  if v_seen is distinct from now() - interval '1 hour' then
    raise exception 'SI-4 FAILED: a retry forgot when the authenticator was first seen';
  end if;
  update public.second_factor_notices set seen_at = now() - interval '2 days' where factor_id = v_factor;
  perform public.release_second_factor_notice(v_factor);
  if exists (select 1 from public.claim_second_factor_notices(1000)) then
    raise exception 'SI-4 FAILED: an address that keeps refusing is written to forever';
  end if;
  delete from auth.mfa_factors where id = v_factor;
  perform public.claim_second_factor_notices(1000);
  if exists (select 1 from public.second_factor_notices where factor_id = v_factor) then
    raise exception 'SI-4 FAILED: a removed authenticator is still remembered';
  end if;
  raise notice 'SI-4 PASSED: a new authenticator is announced once';
end $$;

-- ---------------------------------------------------------------------------
-- SI-5. A sign-in Supabase Auth ended loses its alerts and its phone line, once.
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('51000000-0000-4000-8000-00000000000c', 'signin-other@test.local');
insert into auth.sessions (id, user_id, created_at, updated_at) values
  ('51000000-0000-4000-8000-0000000000d5', '51000000-0000-4000-8000-00000000000c', now(), now()),
  ('51000000-0000-4000-8000-0000000000d6', '51000000-0000-4000-8000-00000000000c', now(), now());
insert into public.user_sessions (session_id, user_id, client) values
  ('51000000-0000-4000-8000-0000000000d5', '51000000-0000-4000-8000-00000000000c', 'ios'),
  ('51000000-0000-4000-8000-0000000000d6', '51000000-0000-4000-8000-00000000000c', 'web');
insert into public.device_push_tokens (user_id, platform, token, session_id) values
  ('51000000-0000-4000-8000-00000000000c', 'ios', 'signin-ended', '51000000-0000-4000-8000-0000000000d5'),
  ('51000000-0000-4000-8000-00000000000c', 'ios', 'signin-kept', '51000000-0000-4000-8000-0000000000d6');
insert into public.member_telephony_credentials (company_id, user_id, telnyx_credential_id, sip_username) values
  ('51000000-0000-4000-8000-0000000000c1', '51000000-0000-4000-8000-00000000000c', 'cred-shared', 'shared'),
  ('51000000-0000-4000-8000-0000000000c1', '51000000-0000-4000-8000-00000000000a', 'cred-bystander', 'bystander');

do $$
declare
  v_other uuid := '51000000-0000-4000-8000-00000000000c';
  v_ended uuid := '51000000-0000-4000-8000-0000000000d5';
  v jsonb;
begin
  v := public.api_close_ended_sessions();
  if v ->> 'sessions' is distinct from '0' or v -> 'voice_credentials' is distinct from '[]'::jsonb then
    raise exception 'SI-5 FAILED: a live sign-in was closed: %', v;
  end if;

  delete from auth.sessions where id = v_ended;
  v := public.api_close_ended_sessions();
  if v ->> 'sessions' is distinct from '1'
     or v -> 'voice_credentials' is distinct from '["cred-shared"]'::jsonb then
    raise exception 'SI-5 FAILED: unexpected answer: %', v;
  end if;
  if exists (select 1 from public.device_push_tokens where token = 'signin-ended')
     or not exists (select 1 from public.device_push_tokens where token = 'signin-kept') then
    raise exception 'SI-5 FAILED: the wrong phone lost its alerts';
  end if;
  if (select revoked_at from public.user_sessions where session_id = v_ended) is null then
    raise exception 'SI-5 FAILED: the ended sign-in still looks open';
  end if;

  -- The person's other device has a new line by now, and keeps it.
  insert into public.member_telephony_credentials (company_id, user_id, telnyx_credential_id, sip_username)
  values ('51000000-0000-4000-8000-0000000000c1', v_other, 'cred-again', 'again');
  v := public.api_close_ended_sessions();
  if v -> 'voice_credentials' is distinct from '[]'::jsonb then
    raise exception 'SI-5 FAILED: a line was taken twice: %', v;
  end if;

  -- A device last heard from before the line was made never had it.
  insert into public.user_sessions (session_id, user_id, client, last_seen_at)
  values ('51000000-0000-4000-8000-0000000000d7', v_other, 'ios', now() - interval '3 days');
  v := public.api_close_ended_sessions();
  if v ->> 'sessions' is distinct from '1' or v -> 'voice_credentials' is distinct from '[]'::jsonb then
    raise exception 'SI-5 FAILED: an old device took a newer line with it: %', v;
  end if;
  raise notice 'SI-5 PASSED: an ended sign-in leaves nothing behind';
end $$;

rollback;
