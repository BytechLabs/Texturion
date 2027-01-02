-- Our own sign-in (20261231233000): what auth_server may do, and what the sign_in
-- functions refuse when they are asked wrongly. What they do when asked rightly is
-- tested through the server (apps/api/e2e/sign-in.e2e.ts).
-- psql-runnable: every test is a DO block that RAISEs EXCEPTION on failure.

\set ON_ERROR_STOP on

begin;

-- SI-1. The role has no rights of its own, can become nobody else, and nobody can
--       become it.
do $$
declare
  r pg_roles;
begin
  select * into strict r from pg_roles where rolname = 'auth_server';
  if r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication or r.rolinherit then
    raise exception 'SI-1 FAILED: auth_server has rights of its own';
  end if;
  -- With tables of its own it could stand in for a type name the functions use.
  if has_database_privilege('auth_server', current_database(), 'temp, create') then
    raise exception 'SI-1 FAILED: auth_server can make things of its own';
  end if;
  if exists (select 1 from pg_auth_members where member = 'auth_server'::regrole) then
    raise exception 'SI-1 FAILED: auth_server can become somebody else';
  end if;
  raise notice 'SI-1 PASSED: auth_server is nobody but itself';
end $$;

-- SI-2. It can read and write no table, view or sequence of ours, anywhere.
do $$
declare
  v_found text;
begin
  select string_agg(c.oid::regclass::text, ', ') into v_found
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg_toast%'
    and c.relkind in ('r', 'p', 'v', 'm', 'f')
    and has_schema_privilege('auth_server', n.oid, 'usage')
    and has_table_privilege('auth_server', c.oid, 'select, insert, update, delete, truncate')
    and c.relname not in ('pg_stat_statements', 'pg_stat_statements_info');
  if v_found is not null then
    raise exception 'SI-2 FAILED: auth_server reaches %', v_found;
  end if;
  raise notice 'SI-2 PASSED: auth_server reaches no table';
end $$;

-- SI-3. In sign_in it runs what the server asks for and none of the helpers. Nobody
--       else runs any of it, and every function is pinned to an empty search path.
do $$
declare
  v_helpers text;
  v_others text;
  v_open text;
begin
  select string_agg(proname, ', ' order by proname) into v_helpers
  from pg_proc where pronamespace = 'sign_in'::regnamespace
    and not has_function_privilege('auth_server', oid, 'execute');
  if v_helpers is distinct from 'add_identity, add_person, confirm, drop_factor, factor_proved, has_second_factor, is_banned, keep_code, keep_used_link, may_finish, one_at_a_time, open_session, passkeys_of, person, remember_place, signed_in, use_challenge' then
    raise exception 'SI-3 FAILED: auth_server is kept from %', v_helpers;
  end if;
  select string_agg(p.proname || ' by ' || r.rolname, ', ') into v_others
  from pg_proc p cross join (select unnest(array['anon', 'authenticated', 'service_role']) as rolname) r
  where p.pronamespace = 'sign_in'::regnamespace and has_function_privilege(r.rolname, p.oid, 'execute');
  if v_others is not null then
    raise exception 'SI-3 FAILED: somebody else can run %', v_others;
  end if;
  select string_agg(proname, ', ') into v_open
  from pg_proc where pronamespace = 'sign_in'::regnamespace
    and proconfig is distinct from array['search_path=""'];
  if v_open is not null then
    raise exception 'SI-3 FAILED: no fixed search path on %', v_open;
  end if;
  raise notice 'SI-3 PASSED: only auth_server runs sign_in, and only what the server asks for';
end $$;

-- SI-4. Its tables are closed to the roles behind the API as well.
do $$
declare
  v_found text;
begin
  select string_agg(c.relname || ' by ' || r.rolname, ', ') into v_found
  from pg_class c cross join (select unnest(array['anon', 'authenticated', 'service_role', 'api_server']) as rolname) r
  where c.relnamespace = 'sign_in'::regnamespace and c.relkind = 'r'
    and has_table_privilege(r.rolname, c.oid, 'select, insert, update, delete');
  if v_found is not null then
    raise exception 'SI-4 FAILED: % is open', v_found;
  end if;
  raise notice 'SI-4 PASSED: the sign_in tables are closed';
end $$;

create temp table people (name text primary key, id uuid not null) on commit drop;

-- Two people with a session each. Ann's is two days old.
do $$
declare
  v_ann uuid := sign_in.add_person('ann@sign-in.test', '{}', true, false);
  v_bo  uuid := sign_in.add_person('bo@sign-in.test', '{}', true, false);
begin
  insert into people values
    ('ann', v_ann), ('bo', v_bo),
    ('ann session', (sign_in.open_session(v_ann, 'password', '', '') ->> 'session_id')::uuid),
    ('bo session', (sign_in.open_session(v_bo, 'password', '', '') ->> 'session_id')::uuid);
  update auth.sessions set created_at = created_at - interval '2 days' where user_id = v_ann;
end $$;

-- SI-5. A session only ever speaks for its own person.
do $$
declare
  ann uuid := (select id from people where name = 'ann');
  bos uuid := (select id from people where name = 'bo session');
  v_answers text[];
begin
  v_answers := array[
    sign_in.session(ann, bos) ->> 'outcome',
    sign_in.own_password(ann, bos),
    sign_in.change_details(ann, bos, '{"x": 1}') ->> 'outcome',
    sign_in.change_password(ann, bos, 'x', null, 3600, 5, 'here') ->> 'outcome',
    sign_in.change_email(ann, bos, 'new@sign-in.test', 'a', 'b', 600, 60) ->> 'outcome',
    sign_in.code_for_password(ann, bos, 'a', 'b', 600, 60) ->> 'outcome',
    sign_in.add_factor(ann, bos, gen_random_uuid(), 'x', 'x', 4) ->> 'outcome'
  ];
  if v_answers is distinct from array['gone', null, 'gone', 'gone', 'gone', 'gone', 'gone'] then
    raise exception 'SI-5 FAILED: %', v_answers;
  end if;
  raise notice 'SI-5 PASSED: a session speaks for nobody else';
end $$;

-- SI-6. Whoever signed in with the password changes it only with a code, and five wrong
--       codes are the end of it.
do $$
declare
  ann uuid := (select id from people where name = 'ann');
  s uuid := (select id from people where name = 'ann session');
  v_outcome text;
begin
  update auth.sessions set created_at = now() where id = s;
  v_outcome := sign_in.change_password(ann, s, 'hash', null, 3600, 5, 'here') ->> 'outcome';
  if v_outcome is distinct from 'needs_code' then
    raise exception 'SI-6 FAILED: without a code it said %', v_outcome;
  end if;
  perform sign_in.code_for_password(ann, s, 'right', 'token', 600, 60);
  for n in 1..5 loop
    v_outcome := sign_in.change_password(ann, s, 'hash', 'wrong', 3600, 5, 'here') ->> 'outcome';
    if v_outcome is distinct from 'wrong_code' then
      raise exception 'SI-6 FAILED: a wrong code said %', v_outcome;
    end if;
  end loop;
  v_outcome := sign_in.change_password(ann, s, 'hash', 'right', 3600, 5, 'here') ->> 'outcome';
  if v_outcome is distinct from 'wrong_code' or (select encrypted_password from auth.users where id = ann) is distinct from '' then
    raise exception 'SI-6 FAILED: the code still worked after five wrong ones';
  end if;
  raise notice 'SI-6 PASSED: five wrong codes and it is over';
end $$;

-- SI-7. A reset code sent to an address the person has since left changes nothing.
do $$
declare
  bo uuid := (select id from people where name = 'bo');
  s uuid := (select id from people where name = 'bo session');
  v_outcome text;
begin
  perform sign_in.new_code('bo@sign-in.test', 'recovery', 'code', 'recovery token', 600, 60);
  perform sign_in.change_email(bo, s, 'bo.new@sign-in.test', 'old', 'new', 600, 60);
  if sign_in.use_code('email_change', null, null, 'old', 5, null, '', '') ->> 'outcome' is distinct from 'half'
     or sign_in.use_code('email_change', null, null, 'new', 5, null, '', '') ->> 'outcome' is distinct from 'changed' then
    raise exception 'SI-7 FAILED: the address did not change';
  end if;
  v_outcome := sign_in.use_code('recovery', null, null, 'recovery token', 5, null, '', '') ->> 'outcome';
  if v_outcome is distinct from 'expired' then
    raise exception 'SI-7 FAILED: the old address could still reset the password: %', v_outcome;
  end if;
  raise notice 'SI-7 PASSED: the old address has no say any more';
end $$;

-- SI-8. A link for one thing is no use for another.
do $$
declare
  v_outcome text;
begin
  perform sign_in.invite('cy@sign-in.test', '{}', 'invitation', 600);
  foreach v_outcome in array array['signup', 'recovery', 'email_change', 'reauthentication'] loop
    if sign_in.use_code(v_outcome, null, null, 'invitation', 5, null, '', '') ->> 'outcome' is distinct from 'expired' then
      raise exception 'SI-8 FAILED: an invitation worked as %', v_outcome;
    end if;
  end loop;
  if sign_in.use_code('invite', null, null, 'invitation', 5, null, '', '') ->> 'outcome' is distinct from 'ok' then
    raise exception 'SI-8 FAILED: the invitation stopped working';
  end if;
  raise notice 'SI-8 PASSED: a link does what it was sent for';
end $$;

-- SI-9. A factor that was never finished doesn't stand in for the one that was, and a
--       refresh token from before the proof is over at once.
do $$
declare
  bo uuid := (select id from people where name = 'bo');
  s uuid := (select id from people where name = 'bo session');
  v_real uuid := gen_random_uuid();
  v_half uuid := gen_random_uuid();
  v_challenge uuid;
  v_outcome text;
begin
  insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at, secret) values
    (v_real, bo, 'totp', 'verified', now(), now(), 'x'), (v_half, bo, 'totp', 'unverified', now(), now(), 'x');
  v_challenge := (sign_in.challenge(bo, s, v_half) ->> 'id')::uuid;
  v_outcome := sign_in.prove_factor(bo, s, v_half, v_challenge, 1, 'here') ->> 'outcome';
  if v_outcome is distinct from 'none' then
    raise exception 'SI-9 FAILED: an unfinished factor said %', v_outcome;
  end if;
  v_challenge := (sign_in.challenge(bo, s, v_real) ->> 'id')::uuid;
  v_outcome := sign_in.prove_factor(bo, s, v_real, v_challenge, 1, 'here') ->> 'outcome';
  if v_outcome is distinct from 'ok' then
    raise exception 'SI-9 FAILED: the real factor said %', v_outcome;
  end if;
  v_outcome := sign_in.refresh(s, 0, 2592000, 10, '', '') ->> 'outcome';
  if v_outcome is distinct from 'gone' then
    raise exception 'SI-9 FAILED: a token from before the proof said %', v_outcome;
  end if;
  if sign_in.refresh(s, 1, 2592000, 10, '', '') ->> 'aal' is distinct from 'aal2' then
    raise exception 'SI-9 FAILED: the token from after it did not work';
  end if;
  raise notice 'SI-9 PASSED: only the real factor counts, and only from then on';
end $$;

-- SI-10. Somebody whose account is closed or banned is out everywhere.
do $$
declare
  ann uuid := (select id from people where name = 'ann');
  s uuid := (select id from people where name = 'ann session');
  v_answers text[];
begin
  update auth.users set banned_until = now() + interval '1 day' where id = ann;
  v_answers := array[
    sign_in.refresh(s, 0, 2592000, 10, '', '') ->> 'outcome',
    sign_in.session(ann, s) ->> 'outcome',
    sign_in.new_code('ann@sign-in.test', 'recovery', 'c', 't', 600, 60) ->> 'outcome',
    sign_in.with_password(ann, '', 'here', '', '') ->> 'outcome',
    sign_in.from_provider('google', 'ann at google', 'ann@sign-in.test', '{}') ->> 'outcome'
  ];
  if v_answers is distinct from array['banned', 'gone', 'none', 'refused', 'banned'] then
    raise exception 'SI-10 FAILED: %', v_answers;
  end if;
  raise notice 'SI-10 PASSED: a ban is a ban everywhere';
end $$;

-- SI-11. An address two people sign up with has no password, however far apart they are,
--        and asking for the code again doesn't bring one back.
do $$
declare
  v_answer jsonb;
begin
  perform sign_in.sign_up('di@sign-in.test', 'hers', null, '{}', 'c1', 't1', 600, 60);
  update sign_in.codes set created_at = now() - interval '1 hour', expires_at = now() - interval '50 minutes'
  where email = 'di@sign-in.test';
  perform sign_in.sign_up('di@sign-in.test', 'a stranger''s', null, '{}', 'c2', 't2', 600, 60);
  update sign_in.codes set created_at = now() - interval '2 minutes' where email = 'di@sign-in.test';
  perform sign_in.new_code('di@sign-in.test', 'signup', 'c3', 't3', 600, 60);
  v_answer := sign_in.use_code('signup', 'di@sign-in.test', 'c3', null, 5, 'here', '', '');
  if v_answer ->> 'outcome' is distinct from 'ok' or v_answer #>> '{person,has_password}' is distinct from 'false' then
    raise exception 'SI-11 FAILED: %', v_answer;
  end if;
  raise notice 'SI-11 PASSED: a password nobody can place counts for nobody';
end $$;

-- SI-12. A new password keeps the place it was chosen in, forgets the others, and calls
--        off a change of address.
do $$
declare
  v_user uuid := sign_in.add_person('ed@sign-in.test', '{}', true, false);
  s uuid;
  v_places text;
begin
  update auth.users set encrypted_password = 'old' where id = v_user;
  perform sign_in.with_password(v_user, 'old', 'there', '', '');
  s := (sign_in.with_password(v_user, 'old', 'here', '', '') ->> 'session_id')::uuid;
  perform sign_in.remember_place(v_user, 'here', true);
  perform sign_in.change_email(v_user, s, 'ed.new@sign-in.test', 'ed old', 'ed new', 600, 60);
  perform public.api_prove_sign_in(v_user, s, public.api_issue_proof_code(v_user, s));
  if sign_in.change_password(v_user, s, 'new', null, 3600, 5, 'here') ->> 'outcome' is distinct from 'ok' then
    raise exception 'SI-12 FAILED: the password did not change';
  end if;
  select string_agg(place || ' ' || proved, ', ') into v_places from sign_in.places where user_id = v_user;
  if v_places is distinct from 'here true' or sign_in.email_asked_for('ed new') is not null
     or sign_in.became_of_link('ed new') is not null
     or exists (select 1 from sign_in.codes where user_id = v_user) then
    raise exception 'SI-12 FAILED: places %, or a code is left', v_places;
  end if;
  raise notice 'SI-12 PASSED: only the place it was chosen in is still known';
end $$;

-- SI-13. A refresh token from long ago ends the session, however soon it comes.
do $$
declare
  v_user uuid := sign_in.add_person('flo@sign-in.test', '{}', true, false);
  s uuid := (sign_in.open_session(v_user, 'password', '', '') ->> 'session_id')::uuid;
begin
  for n in 0..4 loop
    perform sign_in.refresh(s, n, 2592000, 10, '', '');
  end loop;
  if sign_in.refresh(s, 2, 2592000, 10, '', '') ->> 'outcome' is distinct from 'ok'
     or sign_in.refresh(s, 1, 2592000, 10, '', '') ->> 'outcome' is distinct from 'copied' then
    raise exception 'SI-13 FAILED: an old token opened the session';
  end if;
  raise notice 'SI-13 PASSED: an old token ends the session';
end $$;

-- SI-14. A used link is forgotten with the account and when its time is over.
do $$
declare
  v_user uuid := sign_in.add_person('gus@sign-in.test', '{}', true, false);
  s uuid := (sign_in.open_session(v_user, 'password', '', '') ->> 'session_id')::uuid;
begin
  perform sign_in.change_email(v_user, s, 'gus.new@sign-in.test', 'gus old', 'gus new', 600, 60);
  perform sign_in.use_code('email_change', null, null, 'gus new', 5, null, '', '');
  if sign_in.became_of_link('gus new') is distinct from 'half' then
    raise exception 'SI-14 FAILED: a used link says %', sign_in.became_of_link('gus new');
  end if;
  update sign_in.used_links set expires_at = now() - interval '1 second' where user_id = v_user;
  if sign_in.became_of_link('gus new') is not null then
    raise exception 'SI-14 FAILED: an old link still says something';
  end if;
  delete from auth.users where id = v_user;
  if exists (select 1 from sign_in.used_links where user_id = v_user) then
    raise exception 'SI-14 FAILED: a link outlived its account';
  end if;
  raise notice 'SI-14 PASSED: a used link is forgotten in time';
end $$;

-- SI-15. A second step is added and removed only with proof of who is asking. One proof
--        is for one new authenticator and its recovery codes.
do $$
declare
  v_user uuid := sign_in.add_person('hal@sign-in.test', '{}', true, false);
  s uuid := (sign_in.open_session(v_user, 'password', '', '') ->> 'session_id')::uuid;
  v_by_code uuid := (sign_in.open_session(v_user, 'otp', '', '') ->> 'session_id')::uuid;
  v_first uuid := gen_random_uuid();
  v_answer jsonb;
begin
  v_answer := sign_in.add_factor(v_user, s, v_first, 'first', 'x', 4);
  if v_answer is distinct from '{"outcome": "needs_proof", "missing": "email"}' then
    raise exception 'SI-15 FAILED: a password alone said %', v_answer;
  end if;
  if public.api_missing_proof(v_user, v_by_code) is not null then
    raise exception 'SI-15 FAILED: the code they just signed in with did not count';
  end if;
  update sign_in.sessions set proofs = proofs || jsonb_build_object('otp', extract(epoch from now())::bigint - 660)
  where session_id = v_by_code;
  if public.api_missing_proof(v_user, v_by_code) is distinct from 'email' then
    raise exception 'SI-15 FAILED: a code from eleven minutes ago counted';
  end if;
  if public.api_missing_proof(v_user, null) is distinct from 'email'
     or public.api_missing_proof(v_user, gen_random_uuid()) is distinct from 'email' then
    raise exception 'SI-15 FAILED: no sign-in, or an unknown one, counted as proof';
  end if;

  perform public.api_prove_sign_in(v_user, s, public.api_issue_proof_code(v_user, s));
  if sign_in.add_factor(v_user, s, v_first, 'first', 'x', 4) ->> 'outcome' is distinct from 'ok' then
    raise exception 'SI-15 FAILED: the code from the email was not enough';
  end if;
  update auth.mfa_factors set created_at = now() - interval '61 minutes' where id = v_first;
  if sign_in.prove_factor(v_user, s, v_first, (sign_in.challenge(v_user, s, v_first) ->> 'id')::uuid, 1, '')
       ->> 'outcome' is distinct from 'none' then
    raise exception 'SI-15 FAILED: one that was left unfinished an hour ago was finished';
  end if;
  update auth.mfa_factors set created_at = now() where id = v_first;
  if sign_in.prove_factor(v_user, v_by_code, v_first, (sign_in.challenge(v_user, v_by_code, v_first) ->> 'id')::uuid, 1, '')
       ->> 'outcome' is distinct from 'none' then
    raise exception 'SI-15 FAILED: another sign-in finished it';
  end if;
  if sign_in.prove_factor(v_user, s, v_first, (sign_in.challenge(v_user, s, v_first) ->> 'id')::uuid, 1, '')
       ->> 'outcome' is distinct from 'ok' then
    raise exception 'SI-15 FAILED: a new one could not be finished';
  end if;

  if public.api_missing_proof(v_user, s, true) is not null then
    raise exception 'SI-15 FAILED: its recovery codes took a proof of their own';
  end if;
  v_answer := sign_in.add_factor(v_user, s, gen_random_uuid(), 'second', 'x', 4);
  if v_answer is distinct from '{"outcome": "needs_proof", "missing": "email"}' then
    raise exception 'SI-15 FAILED: one proof was good for a second authenticator: %', v_answer;
  end if;
  v_answer := sign_in.remove_factor(v_user, s, v_first);
  if v_answer is distinct from '{"outcome": "needs_proof", "missing": "email"}'
     or not exists (select 1 from auth.mfa_factors where id = v_first) then
    raise exception 'SI-15 FAILED: a new one was removed by whoever added it: %', v_answer;
  end if;
  update sign_in.sessions set proofs = proofs || jsonb_build_object('otp', extract(epoch from now())::bigint)
  where session_id = s;
  if public.api_missing_proof(v_user, s) is distinct from 'email' then
    raise exception 'SI-15 FAILED: the code they signed in with was good for more than the first';
  end if;
  update auth.mfa_factors set created_at = now() - interval '11 minutes' where id = v_first;
  if public.api_missing_proof(v_user, s, true) is distinct from 'email' then
    raise exception 'SI-15 FAILED: recovery codes took no proof long after';
  end if;
  -- The sign-in it was set up in may stay open for months.
  update sign_in.sessions set proofs = proofs || jsonb_build_object('totp', extract(epoch from now())::bigint - 660)
  where session_id = s;
  perform public.api_prove_sign_in(v_user, s, public.api_issue_proof_code(v_user, s));
  if public.api_missing_proof(v_user, s) is distinct from 'authenticator' then
    raise exception 'SI-15 FAILED: the email alone was enough where it was set up';
  end if;
  raise notice 'SI-15 PASSED: a second step takes proof';
end $$;

-- SI-16. Whoever has an authenticator from before gives its code, and the one from the
--        email is not enough.
do $$
declare
  v_user uuid := sign_in.add_person('ida@sign-in.test', '{}', true, false);
  s uuid := (sign_in.open_session(v_user, 'password', '', '') ->> 'session_id')::uuid;
  v_old uuid := gen_random_uuid();
  v_half uuid := gen_random_uuid();
  v_answer jsonb;
begin
  insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at, secret)
  values (v_old, v_user, 'totp', 'verified', now() - interval '30 days', now(), 'x');
  insert into public.second_factor_notices (factor_id, seen_at)
  values (v_old, now() - interval '30 days');
  perform public.api_prove_sign_in(v_user, s, public.api_issue_proof_code(v_user, s));
  if public.api_missing_proof(v_user, s) is distinct from 'authenticator' then
    raise exception 'SI-16 FAILED: the email stood in for the authenticator';
  end if;
  perform sign_in.prove_factor(v_user, s, v_old, (sign_in.challenge(v_user, s, v_old) ->> 'id')::uuid, 1, '');
  update sign_in.sessions set proofs = proofs || jsonb_build_object('totp', extract(epoch from now())::bigint - 660)
  where session_id = s;
  v_answer := sign_in.remove_factor(v_user, s, v_old);
  if v_answer is distinct from '{"outcome": "needs_proof", "missing": "authenticator"}'
     or not exists (select 1 from auth.mfa_factors where id = v_old) then
    raise exception 'SI-16 FAILED: a code from eleven minutes ago said %', v_answer;
  end if;
  perform sign_in.prove_factor(v_user, s, v_old, (sign_in.challenge(v_user, s, v_old) ->> 'id')::uuid, 2, '');
  if sign_in.add_factor(v_user, s, v_half, 'half', 'x', 4) ->> 'outcome' is distinct from 'ok' then
    raise exception 'SI-16 FAILED: a second one could not be started';
  end if;
  perform public.api_mfa_set_recovery_codes(v_user, array['left over']);
  if sign_in.remove_factor(v_user, s, v_old) ->> 'outcome' is distinct from 'ok' then
    raise exception 'SI-16 FAILED: its own code did not remove it';
  end if;
  if public.api_mfa_recovery_remaining(v_user) is distinct from 0 then
    raise exception 'SI-16 FAILED: a recovery code outlived turning two-factor off';
  end if;
  if exists (select 1 from auth.mfa_factors where id = v_half) then
    raise exception 'SI-16 FAILED: a setup outlived turning two-factor off';
  end if;
  if public.api_missing_proof(v_user, s) is distinct from 'email' then
    raise exception 'SI-16 FAILED: a proof outlived the last authenticator';
  end if;
  raise notice 'SI-16 PASSED: an authenticator is changed with an authenticator';
end $$;

-- SI-17. A new password or address takes an authenticator's code from whoever has one, and
--        the link that signed somebody in to choose a password is enough for an hour.
do $$
declare
  v_user uuid := sign_in.add_person('jon@sign-in.test', '{}', true, false);
  v_other uuid := (sign_in.open_session(v_user, 'password', '', '') ->> 'session_id')::uuid;
  s uuid := (sign_in.open_session(v_user, 'otp', '', '') ->> 'session_id')::uuid;
  v_factor uuid := gen_random_uuid();
  v_answers jsonb[];
begin
  perform public.api_issue_proof_code(v_user, v_other);
  perform public.api_prove_sign_in(v_user, v_other, 'wrong');
  perform public.api_issue_proof_code(v_user, s);
  perform public.api_prove_sign_in(v_user, s, 'wrong');

  update sign_in.sessions set proofs = jsonb_build_object('otp', extract(epoch from now())::bigint - 3601)
  where session_id = s;
  if sign_in.change_password(v_user, s, 'new', null, 3600, 5, 'here') ->> 'outcome' is distinct from 'needs_code' then
    raise exception 'SI-17 FAILED: a link from over an hour ago was enough';
  end if;
  update sign_in.sessions set proofs = jsonb_build_object('otp', extract(epoch from now())::bigint - 3000)
  where session_id = s;
  if public.api_missing_proof(v_user, s) is distinct from 'email'
     or sign_in.change_password(v_user, s, 'new', null, 3600, 5, 'here') ->> 'outcome' is distinct from 'ok' then
    raise exception 'SI-17 FAILED: the link they came with was not enough for a password, or was for more';
  end if;
  if exists (select 1 from public.sign_in_proofs where user_id = v_user and (session_id <> s or wrong > 0)) then
    raise exception 'SI-17 FAILED: wrong codes from before still count';
  end if;

  insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at, secret)
  values (v_factor, v_user, 'totp', 'verified', now() - interval '30 days', now(), 'x');
  insert into public.second_factor_notices (factor_id, seen_at) values (v_factor, now() - interval '30 days');
  perform sign_in.prove_factor(v_user, s, v_factor, (sign_in.challenge(v_user, s, v_factor) ->> 'id')::uuid, 1, '');
  update sign_in.sessions
  set proofs = jsonb_build_object('otp', extract(epoch from now())::bigint, 'totp', extract(epoch from now())::bigint - 660)
  where session_id = s;
  perform public.api_prove_sign_in(v_user, s, public.api_issue_proof_code(v_user, s));
  perform sign_in.code_for_password(v_user, s, 'code', 'jon token', 600, 60);
  v_answers := array[
    sign_in.change_password(v_user, s, 'newer', 'code', 3600, 5, 'here'),
    sign_in.change_email(v_user, s, 'jon.new@sign-in.test', 'jon old', 'jon new', 600, 60)
  ];
  if v_answers is distinct from array_fill('{"outcome": "needs_proof", "missing": "authenticator"}'::jsonb, array[2]) then
    raise exception 'SI-17 FAILED: an email stood in for the authenticator: %', v_answers;
  end if;
  perform sign_in.prove_factor(v_user, s, v_factor, (sign_in.challenge(v_user, s, v_factor) ->> 'id')::uuid, 2, '');
  v_answers := array[
    sign_in.change_email(v_user, s, 'jon.new@sign-in.test', 'jon old', 'jon new', 600, 60),
    sign_in.change_password(v_user, s, 'newer', null, 3600, 5, 'here')
  ];
  if v_answers[1] ->> 'outcome' is distinct from 'ok' or v_answers[2] ->> 'outcome' is distinct from 'ok' then
    raise exception 'SI-17 FAILED: its own code was not enough: %', v_answers;
  end if;

  -- An authenticator from this week needs the email beside it, and the link they came with is one.
  update auth.mfa_factors set created_at = now() - interval '3 days' where id = v_factor;
  update public.second_factor_notices set seen_at = now() - interval '3 days' where factor_id = v_factor;
  update public.sign_in_proofs set proved_at = null where session_id = s;
  if public.api_missing_proof(v_user, s) is distinct from 'email'
     or sign_in.change_password(v_user, s, 'newest', null, 3600, 5, 'here') ->> 'outcome' is distinct from 'ok' then
    raise exception 'SI-17 FAILED: a link and a new authenticator together were not enough';
  end if;
  raise notice 'SI-17 PASSED: a new password or address takes proof';
end $$;

-- SI-18. Ten wrong recovery codes rest for an hour, and then there are ten again.
do $$
declare
  v_user uuid := sign_in.add_person('kay@sign-in.test', '{}', true, false);
  n int;
begin
  for n in 1..10 loop
    perform public.api_mfa_consume_recovery_code(v_user, 'wrong');
  end loop;
  if public.api_mfa_consume_recovery_code(v_user, 'wrong') ->> 'outcome' is distinct from 'locked' then
    raise exception 'SI-18 FAILED: guessing went on';
  end if;
  update public.mfa_recovery_attempts set locked_until = now() where user_id = v_user;
  for n in 1..9 loop
    perform public.api_mfa_consume_recovery_code(v_user, 'wrong');
  end loop;
  if public.api_mfa_consume_recovery_code(v_user, 'wrong') ->> 'outcome' is distinct from 'no_match'
     or public.api_mfa_consume_recovery_code(v_user, 'wrong') ->> 'outcome' is distinct from 'locked' then
    raise exception 'SI-18 FAILED: the next hour did not have ten guesses';
  end if;
  raise notice 'SI-18 PASSED: a rest from guessing ends';
end $$;

-- SI-19. A passkey is one person's, answers each question once, and one whose counter
--        goes back is a copy. Adding one is no way around the factor somebody has.
do $$
declare
  v_ivy uuid := sign_in.add_person('ivy@sign-in.test', '{}', true, false);
  v_jo uuid := sign_in.add_person('jo@sign-in.test', '{}', true, false);
  s uuid := (sign_in.open_session(v_ivy, 'password', '', '') ->> 'session_id')::uuid;
  j uuid := (sign_in.open_session(v_jo, 'password', '', '') ->> 'session_id')::uuid;
  half uuid;
  k uuid := gen_random_uuid();
  k2 uuid := gen_random_uuid();
  k3 uuid := gen_random_uuid();
  c uuid;
  v_said text[];
begin
  if sign_in.add_factor(v_ivy, s, k, 'Phone', null, 4, 'webauthn') ->> 'outcome' is distinct from 'needs_proof' then
    raise exception 'SI-19 FAILED: a passkey took no proof';
  end if;
  perform public.api_prove_sign_in(v_ivy, s, public.api_issue_proof_code(v_ivy, s));
  perform public.api_prove_sign_in(v_jo, j, public.api_issue_proof_code(v_jo, j));
  perform sign_in.add_factor(v_ivy, s, k, 'Phone', null, 4, 'webauthn');
  c := (sign_in.challenge(v_ivy, s, k, 'nonce') ->> 'id')::uuid;
  update auth.mfa_factors set created_at = now() - interval '10 minutes 1 second' where id = k;
  if sign_in.keep_passkey(v_ivy, s, k, c, 'key', 'pub', 5, 'internal', '') ->> 'outcome' is distinct from 'none' then
    raise exception 'SI-19 FAILED: a passkey was finished too late';
  end if;
  update auth.mfa_factors set created_at = now() - interval '9 minutes' where id = k;
  v_said := array[
    -- Six digits are no passkey, and one that was never finished proves nothing.
    sign_in.prove_factor(v_ivy, s, k, c, 1, '') ->> 'outcome',
    sign_in.prove_passkey(v_ivy, s, k, c, 'key', 1, '') ->> 'outcome',
    -- Somebody else's session reaches neither the question nor the factor.
    sign_in.passkey_asked(v_jo, j, k, c) ->> 'outcome',
    sign_in.keep_passkey(v_jo, j, k, c, 'key', 'pub', 5, 'internal', '') ->> 'outcome',
    sign_in.keep_passkey(v_ivy, s, k, c, 'key', 'pub', 5, 'internal', '') ->> 'outcome',
    sign_in.keep_passkey(v_ivy, s, k, c, 'other', 'pub', 5, 'internal', '') ->> 'outcome'
  ];
  if v_said is distinct from array['none', 'none', 'none', 'none', 'ok', 'none'] then
    raise exception 'SI-19 FAILED: making one said %', v_said;
  end if;

  -- The same passkey for a second person.
  perform sign_in.add_factor(v_jo, j, k2, 'Phone', null, 4, 'webauthn');
  c := (sign_in.challenge(v_jo, j, k2, 'nonce') ->> 'id')::uuid;
  if sign_in.keep_passkey(v_jo, j, k2, c, 'key', 'pub', 5, '', '') ->> 'outcome' is distinct from 'taken' then
    raise exception 'SI-19 FAILED: one passkey opened two accounts';
  end if;

  -- With the password alone: a factor from before can't be finished, the real one can be used.
  half := (sign_in.open_session(v_ivy, 'password', '', '') ->> 'session_id')::uuid;
  if sign_in.add_factor(v_ivy, half, k3, 'Other', null, 4, 'webauthn') ->> 'outcome' is distinct from 'needs_second_factor' then
    raise exception 'SI-19 FAILED: a password alone added a passkey';
  end if;
  perform public.api_prove_sign_in(v_ivy, s, public.api_issue_proof_code(v_ivy, s));
  perform sign_in.add_factor(v_ivy, s, k3, 'Other', null, 4, 'webauthn');
  c := (sign_in.challenge(v_ivy, half, k3, 'nonce') ->> 'id')::uuid;
  if sign_in.keep_passkey(v_ivy, half, k3, c, 'new', 'pub', 0, '', '') ->> 'outcome' is distinct from 'none' then
    raise exception 'SI-19 FAILED: a password alone finished a passkey';
  end if;
  v_said := array[]::text[];
  foreach c in array array[
    (sign_in.challenge(v_ivy, half, k, 'n1') ->> 'id')::uuid, (sign_in.challenge(v_ivy, half, k, 'n2') ->> 'id')::uuid
  ] loop
    -- The counter was 5. Going to 5 again is a copy, and spends the question all the same.
    v_said := v_said || (sign_in.prove_passkey(v_ivy, half, k, c, 'key', 5, '') ->> 'outcome')
      || (sign_in.prove_passkey(v_ivy, half, k, c, 'key', 6, '') ->> 'outcome');
  end loop;
  c := (sign_in.challenge(v_ivy, half, k, 'n3') ->> 'id')::uuid;
  update sign_in.challenges set created_at = now() - interval '5 minutes 1 second' where id = c;
  v_said := v_said || (sign_in.passkey_asked(v_ivy, half, k, c) ->> 'outcome')
    || (sign_in.prove_passkey(v_ivy, half, k, c, 'key', 6, '') ->> 'outcome');
  c := (sign_in.challenge(v_ivy, half, k, 'n4') ->> 'id')::uuid;
  v_said := v_said || (sign_in.prove_passkey(v_ivy, half, k, c, 'key', 6, '') ->> 'outcome');
  if v_said is distinct from array['used', 'expired', 'used', 'expired', 'expired', 'expired', 'ok'] then
    raise exception 'SI-19 FAILED: answering said %', v_said;
  end if;
  if exists (select 1 from sign_in.challenges where factor_id = k3) then
    raise exception 'SI-19 FAILED: the unfinished passkey is still there';
  end if;

  -- Taken off: every session is back to one factor.
  perform public.api_prove_sign_in(v_ivy, half, public.api_issue_proof_code(v_ivy, half));
  perform sign_in.remove_factor(v_ivy, half, k);
  if exists (select 1 from auth.sessions where user_id = v_ivy and aal = 'aal2')
     or exists (select 1 from sign_in.sessions o join auth.sessions a on a.id = o.session_id
                where a.user_id = v_ivy and o.proofs ? 'mfa/webauthn')
     or exists (select 1 from sign_in.passkeys where credential_id = 'key') then
    raise exception 'SI-19 FAILED: something of it stayed';
  end if;
  raise notice 'SI-19 PASSED: a passkey is one person''s and answers once';
end $$;

rollback;
