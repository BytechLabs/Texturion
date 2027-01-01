-- [D337] Somebody writes to support and says what isn't true, or support got it wrong
-- (supabase/migrations/20270102150000_support_can_give_an_account_back.sql).
--
-- A made-up workspace that nobody broke into. Its owner has used one address for a month.
--
-- psql-runnable: every test is a DO block that RAISEs EXCEPTION on failure. One transaction,
-- rolled back, and each test starts from the same workspace. 'd33b' id prefix.

\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email, email_confirmed_at, created_at, encrypted_password) values
  ('d33b0000-0000-4000-8000-00000000000a','before@d33b.local', now(), now() - interval '80 days', 'theirs'),
  ('d33b0000-0000-4000-8000-00000000000b','admin@d33b.local', now(), now() - interval '80 days', 'hers'),
  ('d33b0000-0000-4000-8000-00000000000c','crew@d33b.local', now(), now() - interval '80 days', 'his'),
  ('d33b0000-0000-4000-8000-00000000000d','buyer@d33b.local', now(), now() - interval '80 days', 'bought');
insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at, created_at)
values ('d33b0000-0000-4000-8000-000000000001','Birch Roofing','d33b0000-0000-4000-8000-00000000000a','US','415', now(), now() - interval '80 days');
insert into public.company_members (id, company_id, user_id, role, created_at) values
  ('d33b0000-0000-4000-8000-0000000000a1','d33b0000-0000-4000-8000-000000000001','d33b0000-0000-4000-8000-00000000000a','owner', now() - interval '80 days'),
  ('d33b0000-0000-4000-8000-0000000000b1','d33b0000-0000-4000-8000-000000000001','d33b0000-0000-4000-8000-00000000000b','admin', now() - interval '80 days'),
  ('d33b0000-0000-4000-8000-0000000000c1','d33b0000-0000-4000-8000-000000000001','d33b0000-0000-4000-8000-00000000000c','member', now() - interval '80 days');
update public.workspace_leaders set since = now() - interval '80 days' where company_id = 'd33b0000-0000-4000-8000-000000000001';
update auth.users set email = 'owner@d33b.local' where id = 'd33b0000-0000-4000-8000-00000000000a';
update public.former_sign_in_emails set replaced_at = now() - interval '30 days' where user_id = 'd33b0000-0000-4000-8000-00000000000a';

insert into support.staff (email) values ('helga@d33b.local');
insert into support.passkeys (id, staff_email, public_key) values ('d33b-key', 'helga@d33b.local', 'none');
insert into support.sessions (token_hash, staff_email, passkey_id) values ('d33b-in', 'helga@d33b.local', 'd33b-key');

create function pg_temp.expect(p_got text, p_want text, p_what text) returns void
language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception '% : got %, wanted %', p_what, p_got, p_want; end if;
end $$;
create function pg_temp.says(p_sql text) returns text
language plpgsql as $$
begin
  execute p_sql;
  return 'did it';
exception when others then return sqlerrm;
end $$;
create function pg_temp.req() returns support.requests language sql as $$
  select q from support.requests q where q.company_id = 'd33b0000-0000-4000-8000-000000000001' order by q.state = 'open' desc limit 1
$$;
create function pg_temp.r() returns uuid language sql as $$ select (pg_temp.req()).id $$;
create function pg_temp.ask(p_ago interval, p_new text) returns uuid language sql as $$
  select support.ask('d33b-in', 'd33b0000-0000-4000-8000-000000000001', 'd33b0000-0000-4000-8000-00000000000a', 'liar@d33b.local', p_new, now() - p_ago, 'They wrote')
$$;
create function pg_temp.correct(p_ago interval, p_taken uuid[], p_new text) returns text language sql as $$
  select pg_temp.says(format('select support.correct(''d33b-in'', pg_temp.r(), %L, %L, %L, false, ''More'')', now() - p_ago, p_taken, p_new))
$$;
create function pg_temp.proofs(variadic p_kinds text[]) returns void language sql as $$
  insert into support.proofs (request_id, kind, recorded_by) select pg_temp.r(), k, case when k in ('card', 'number') then 'helga@d33b.local' end from unnest(p_kinds) k
$$;
-- Everything that waits is sent, and everybody had the time to object.
create temp table sent (template text, email text, token_hash text);
create function pg_temp.serve() returns void language plpgsql as $$
declare w jsonb;
begin
  for w in select x from jsonb_array_elements(public.api_support_work(100)) x loop
    insert into sent values (w->>'template', w->>'to', encode(extensions.digest(w->>'token', 'sha256'), 'hex'));
    perform public.api_support_work_done((w->>'id')::bigint);
  end loop;
  update support.requests set told_at = now() - interval '73 hours', new_email_read_at = now() where id = pg_temp.r() and told_at is not null;
end $$;
create function pg_temp.objects(p_email text) returns text language sql as $$
  select public.api_support_object((select token_hash from sent where email = p_email and token_hash is not null and template <> 'given_back' limit 1))::text
$$;
create function pg_temp.clears() returns text language sql as $$
  select pg_temp.says(format('select support.clear_objection(''d33b-in'', %L, ''Trust me'')', (select id from support.objections where request_id = pg_temp.r() and cleared_at is null limit 1)))
$$;
create function pg_temp.alone() returns text language sql as $$
  select 'This came from somebody who ran it before. It takes a third proof, or somebody else in support'::text
$$;
create function pg_temp.signs_in(p_user text) returns text language sql as $$
  select u.email || ' ' || sign_in.is_banned(u)::text from auth.users u where u.id = ('d33b0000-0000-4000-8000-00000000000' || p_user)::uuid
$$;
savepoint birch;

-- WH-1. The day somebody types in has to be one that we can look back to.
do $$
begin
  perform pg_temp.expect(pg_temp.says($q$select pg_temp.ask('85 days', null)$q$), 'They didn''t run this workspace before that day', 'WH-1 before their account');
  perform pg_temp.expect(pg_temp.says($q$select pg_temp.ask('400 days', null)$q$), 'They didn''t run this workspace before that day', 'WH-1 long ago');
  update auth.users set created_at = now() - interval '200 days' where id = 'd33b0000-0000-4000-8000-00000000000a';
  update public.companies set created_at = now() - interval '200 days' where id = 'd33b0000-0000-4000-8000-000000000001';
  update public.workspace_leaders set since = now() - interval '200 days' where company_id = 'd33b0000-0000-4000-8000-000000000001';
  perform pg_temp.expect(pg_temp.says($q$select pg_temp.ask('91 days', null)$q$), 'We can look back 90 days at most', 'WH-1 no copy of that day');
  perform pg_temp.ask('2 days', null);
  perform pg_temp.expect(pg_temp.says($q$select support.correct('d33b-in', pg_temp.r(), '-infinity', null, null, false, 'Longer ago')$q$), 'They didn''t run this workspace before that day', 'WH-1 no day at all');
end $$;
rollback to birch;

-- WH-2. The owner's no counts, whatever day somebody types in: one of us can't set it aside.
do $$
begin
  -- Back to the address they gave up a month ago.
  perform pg_temp.ask('31 days', null);
  perform pg_temp.expect((pg_temp.req()).settled::text, '{owner@d33b.local}', 'WH-2 in use for a month');
  perform pg_temp.proofs('email', 'number');
  update support.proofs set strong = kind = 'email';
  perform support.lock('d33b-in', pg_temp.r(), 'Proved');
  perform pg_temp.serve();
  perform pg_temp.expect(pg_temp.objects('owner@d33b.local'), 'true', 'WH-2 says no');
  perform pg_temp.expect(pg_temp.clears(), pg_temp.alone(), 'WH-2 one alone');
  -- A colleague who vouches isn't the person, so that is no third proof for this.
  delete from support.proofs;
  perform pg_temp.proofs('colleague', 'number', 'card');
  perform pg_temp.expect(pg_temp.clears(), pg_temp.alone(), 'WH-2 with a colleague''s word');
  perform pg_temp.proofs('email');
  perform pg_temp.expect(pg_temp.clears(), 'did it', 'WH-2 with their own');
  -- Then everybody has the time to object again, and nothing spares it.
  update support.proofs set strong = true where kind in ('email', 'colleague');
  perform pg_temp.expect(support.proved(pg_temp.req())::text || coalesce(support.free_at(pg_temp.req())::text, ' waits'), 'false waits', 'WH-2 the time starts over');
end $$;
rollback to birch;

-- WH-3. Somebody who sold the workspace asks for it back: whoever has it for a week counts.
do $$
begin
  insert into public.company_members (company_id, user_id, role) values ('d33b0000-0000-4000-8000-000000000001', 'd33b0000-0000-4000-8000-00000000000d', 'admin');
  update public.companies set owner_user_id = 'd33b0000-0000-4000-8000-00000000000d' where id = 'd33b0000-0000-4000-8000-000000000001';
  update public.workspace_leaders set since = now() - interval '8 days' where user_id = 'd33b0000-0000-4000-8000-00000000000d';
  perform pg_temp.ask('10 days', null);
  perform pg_temp.expect((pg_temp.req()).settled::text, '{buyer@d33b.local,owner@d33b.local}', 'WH-3 the one who has it');
  perform pg_temp.proofs('email', 'colleague');
  update support.proofs set strong = true;
  perform pg_temp.expect(support.proved(pg_temp.req())::text, 'false', 'WH-3 nobody skips the wait');
  -- The seller is who they say, and that doesn't make it theirs: the buyer's no stands.
  delete from support.proofs;
  perform pg_temp.proofs('email', 'second_step');
  update support.proofs set strong = true;
  perform support.lock('d33b-in', pg_temp.r(), 'Proved');
  perform pg_temp.serve();
  perform pg_temp.expect(pg_temp.objects('buyer@d33b.local'), 'true', 'WH-3 the buyer says no');
  perform pg_temp.expect(pg_temp.clears(), pg_temp.alone(), 'WH-3 one alone');
  update support.objections set cleared_at = now();
  perform public.apply_ownership('d33b0000-0000-4000-8000-000000000001', 'd33b0000-0000-4000-8000-00000000000a');
  update support.requests set told_at = now() - interval '73 hours';
  perform support.give_back('d33b-in', pg_temp.r(), 'The records are back');
  delete from sent;
  perform pg_temp.serve();
  perform pg_temp.expect((select count(*)::text from sent where template = 'given_back_told' and email = 'buyer@d33b.local' and token_hash is not null), '1', 'WH-3 and they can stop it');
  update public.companies set owner_user_id = 'd33b0000-0000-4000-8000-00000000000d' where id = 'd33b0000-0000-4000-8000-000000000001';
  -- An owner since this week may be whoever got in.
  update support.requests set state = 'dropped';
  update public.workspace_leaders set since = now() - interval '6 days', stopped_at = null where user_id = 'd33b0000-0000-4000-8000-00000000000d';
  perform pg_temp.ask('10 days', null);
  perform pg_temp.expect((pg_temp.req()).settled::text, '{owner@d33b.local}', 'WH-3 since this week');
end $$;
rollback to birch;

-- WH-4. Given to the wrong person: the owner hears of it, stops it, and closing the request
--       gives them their sign-in back.
do $$
begin
  perform pg_temp.ask('31 days', 'liar@d33b.local');
  perform pg_temp.proofs('card', 'number');
  perform support.lock('d33b-in', pg_temp.r(), 'They knew the card');
  perform pg_temp.serve();
  perform support.give_back('d33b-in', pg_temp.r(), 'Nobody objected');
  perform pg_temp.expect(pg_temp.signs_in('a'), 'liar@d33b.local false', 'WH-4 the wrong one');
  -- An hour later they added what lets them in again, and handed the workspace to a friend.
  update support.requests set first_given_at = now() - interval '1 hour';
  insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at, secret)
  values ('d33b0000-0000-4000-8000-0000000000f1', 'd33b0000-0000-4000-8000-00000000000a', 'totp', 'verified', now(), now(), 'sealed liar');
  insert into auth.identities (id, user_id, provider_id, provider, identity_data, created_at)
  values ('d33b0000-0000-4000-8000-0000000000f2', 'd33b0000-0000-4000-8000-00000000000a', 'sample', 'google', '{}', now());
  insert into public.api_keys (company_id, name, token_prefix, token_hash, scopes, created_by)
  values ('d33b0000-0000-4000-8000-000000000001', 'new', 'lnx_sample2', repeat('c', 64), '{contacts:read}', 'd33b0000-0000-4000-8000-00000000000a');
  insert into public.company_members (company_id, user_id, role) values ('d33b0000-0000-4000-8000-000000000001', 'd33b0000-0000-4000-8000-00000000000d', 'admin');
  update public.company_members set role = 'admin' where user_id = 'd33b0000-0000-4000-8000-00000000000c';
  perform public.apply_ownership('d33b0000-0000-4000-8000-000000000001', 'd33b0000-0000-4000-8000-00000000000d');
  delete from sent;
  perform pg_temp.serve();
  perform pg_temp.expect((select string_agg(email, ',' order by email) from sent where template = 'given_back_told'), 'admin@d33b.local,before@d33b.local,owner@d33b.local', 'WH-4 who is told');
  perform pg_temp.expect(pg_temp.objects('owner@d33b.local'), 'true', 'WH-4 says no');
  perform pg_temp.expect((pg_temp.req()).state || pg_temp.signs_in('a'), 'openliar@d33b.local true', 'WH-4 locked again');
  delete from sent;
  perform support.drop_request('d33b-in', pg_temp.r(), 'It was the owner who objected');
  perform pg_temp.expect(pg_temp.signs_in('a'), 'owner@d33b.local false', 'WH-4 their sign-in');
  perform pg_temp.expect((select encrypted_password from auth.users where id = 'd33b0000-0000-4000-8000-00000000000a'), '', 'WH-4 and no password');
  perform pg_temp.expect((select count(*)::text from public.former_sign_in_emails where email = 'liar@d33b.local'), '0', 'WH-4 that address never was theirs');
  perform pg_temp.expect(public.workspace_locked('d33b0000-0000-4000-8000-000000000001')::text, 'false', 'WH-4 open');
  perform pg_temp.expect((select (select count(*) from auth.mfa_factors f where f.user_id = c.owner_user_id) || '|' || (select count(*) from auth.identities i where i.user_id = c.owner_user_id)
      || '|' || (select count(*) from public.api_keys k where k.company_id = c.id and k.revoked_at is null) || '|' || right(c.owner_user_id::text, 1)
      from public.companies c where c.id = 'd33b0000-0000-4000-8000-000000000001'), '0|0|0|a', 'WH-4 no way in is left');
  perform pg_temp.expect((select string_agg(right(m.user_id::text, 1) || ':' || m.role || case when m.deactivated_at is null then '' else ' out' end, ',' order by m.user_id)
      from public.company_members m where m.company_id = 'd33b0000-0000-4000-8000-000000000001'), 'a:owner,b:admin,c:member,d:member out', 'WH-4 the team');
  perform pg_temp.serve();
  perform pg_temp.expect((select string_agg(template || ':' || email, ',' order by template, email) from sent where email in ('owner@d33b.local', 'liar@d33b.local')),
    'dropped:liar@d33b.local,given_back:owner@d33b.local', 'WH-4 what they are told');
end $$;
rollback to birch;

-- WH-9. After a wrong hand-over, their no counts as often as before it, and they hear of it.
do $$
begin
  perform pg_temp.ask('31 days', null);
  perform pg_temp.proofs('email', 'card', 'number');
  perform support.lock('d33b-in', pg_temp.r(), 'Proved');
  perform pg_temp.serve();
  perform support.give_back('d33b-in', pg_temp.r(), 'Nobody objected');
  perform pg_temp.expect(pg_temp.signs_in('a'), 'before@d33b.local false', 'WH-9 an address they gave up');
  delete from sent;
  perform pg_temp.serve();
  perform pg_temp.expect(pg_temp.objects('owner@d33b.local'), 'true', 'WH-9 says no');
  delete from sent;
  perform pg_temp.serve();
  perform pg_temp.expect((select count(*)::text from sent where email = 'owner@d33b.local' and template = 'asked' and token_hash is not null), '1', 'WH-9 told again');
  perform pg_temp.expect(pg_temp.clears(), 'did it', 'WH-9 three proofs');
  delete from sent;
  perform pg_temp.serve();
  perform pg_temp.expect(pg_temp.objects('owner@d33b.local'), 'true', 'WH-9 and no again');
end $$;
rollback to birch;

-- WH-10. Whoever got in more than a week ago can't keep the owner out, who showed the address and
--        the second step from before.
do $$
begin
  update auth.users set email = 'thief@d33b.local' where id = 'd33b0000-0000-4000-8000-00000000000a';
  delete from public.former_sign_in_emails where user_id = 'd33b0000-0000-4000-8000-00000000000a';
  insert into public.former_sign_in_emails (user_id, email, replaced_at) values ('d33b0000-0000-4000-8000-00000000000a', 'owner@d33b.local', now() - interval '10 days');
  perform pg_temp.ask('11 days', null);
  perform pg_temp.expect((pg_temp.req()).settled::text, '{thief@d33b.local}', 'WH-10 in use for ten days');
  perform pg_temp.proofs('email', 'second_step');
  update support.proofs set strong = true;
  perform support.lock('d33b-in', pg_temp.r(), 'Proved');
  perform pg_temp.serve();
  perform pg_temp.expect(support.proved(pg_temp.req())::text, 'false', 'WH-10 there is time to object');
  perform pg_temp.expect(pg_temp.objects('thief@d33b.local'), 'true', 'WH-10 the thief objects');
  perform pg_temp.expect(pg_temp.clears(), 'did it', 'WH-10 and is set aside');
  delete from sent;
  perform pg_temp.serve();
  perform support.give_back('d33b-in', pg_temp.r(), 'It is them');
  perform pg_temp.serve();
  perform pg_temp.expect((select string_agg(email || (token_hash is not null)::text, ',' order by email) from sent where template = 'given_back_told'), 'admin@d33b.localtrue,thief@d33b.localfalse', 'WH-10 who can stop it');
end $$;
rollback to birch;

-- WH-5. When whoever objects is right, the records come out again.
do $$
declare
  v_run uuid := gen_random_uuid();
begin
  perform pg_temp.ask('2 days', null);
  perform pg_temp.proofs('card', 'number');
  perform support.lock('d33b-in', pg_temp.r(), 'They knew the card');
  insert into restore.runs (id, company_id, back_to, broke_in_at, locked_at, taken_over, state)
  values (v_run, 'd33b0000-0000-4000-8000-000000000001', now() - interval '3 days', now() - interval '2 days', now(), array['d33b0000-0000-4000-8000-00000000000a']::uuid[], 'compared');
  update support.requests set run_id = v_run where id = pg_temp.r();
  set local session_replication_role = replica;
  update restore.runs set state = 'applied', applied_at = now() where id = v_run;
  set local session_replication_role = origin;
  perform pg_temp.serve();
  perform pg_temp.expect(pg_temp.objects('owner@d33b.local'), 'true', 'WH-5 says no');
  perform pg_temp.expect(pg_temp.says(format('select restore.check_asked(%L)', v_run)), format('restore: %s: Somebody objected. Find out who it is first', v_run), 'WH-5 nothing else goes on');
  -- The address they use may still change, the day may not.
  perform pg_temp.expect(pg_temp.correct('3 days', null, null), 'The records came back already. Take that back first', 'WH-5 another day');
  perform pg_temp.expect(pg_temp.says($q$select support.correct('d33b-in', pg_temp.r(), null, null, 'fresh@d33b.local', true, 'Lost it')$q$), 'did it', 'WH-5 another address');
  perform pg_temp.expect((pg_temp.req()).new_email || ((pg_temp.req()).run_id = v_run)::text, 'fresh@d33b.localtrue', 'WH-5 and the records stay');
  perform support.take_back('d33b-in', pg_temp.r(), 'The owner called');
  perform pg_temp.expect(pg_temp.says(format('select restore.check_asked(%L)', v_run)), 'did it', 'WH-5 taking out goes on');
  perform pg_temp.expect(pg_temp.says($q$select support.correct('d33b-in', pg_temp.r(), null, null, null, false, 'Wait')$q$), 'The records came back already. Take that back first', 'WH-5 not meanwhile');
end $$;
rollback to birch;

-- WH-6. Whoever was ticked by mistake can sign in again, and nobody keeps an address that the
--       thief gave them.
do $$
begin
  perform pg_temp.ask('2 days', null);
  perform pg_temp.proofs('card', 'number');
  perform support.lock('d33b-in', pg_temp.r(), 'They knew the card');
  perform pg_temp.correct('2 days', array['d33b0000-0000-4000-8000-00000000000a', 'd33b0000-0000-4000-8000-00000000000c']::uuid[], null);
  perform pg_temp.expect(pg_temp.signs_in('c'), 'crew@d33b.local true', 'WH-6 out');
  perform pg_temp.correct('2 days', array['d33b0000-0000-4000-8000-00000000000a', 'd33b0000-0000-4000-8000-00000000000b']::uuid[], null);
  perform pg_temp.expect(pg_temp.signs_in('c') || ', ' || pg_temp.signs_in('b'), 'crew@d33b.local false, admin@d33b.local true', 'WH-6 in again');

  update auth.users set email = 'evil@d33b.local' where id = 'd33b0000-0000-4000-8000-00000000000b';
  insert into auth.users (id, email, created_at) values ('d33b0000-0000-4000-8000-00000000000e', 'admin@d33b.local', now());
  perform pg_temp.serve();
  perform pg_temp.expect(pg_temp.says($q$do $z$ begin
    update auth.users set email_confirmed_at = now() where id = 'd33b0000-0000-4000-8000-00000000000e';
    perform support.give_back('d33b-in', pg_temp.r(), 'Nobody objected');
    perform pg_temp.expect(pg_temp.signs_in('b'), 'evil@d33b.local true', 'WH-6 nobody signs in there');
    raise exception 'as it should';
  end $z$ $q$), 'as it should', 'WH-6 somebody has it');
  perform support.give_back('d33b-in', pg_temp.r(), 'Nobody objected');
  perform pg_temp.expect(pg_temp.signs_in('b'), 'admin@d33b.local false', 'WH-6 their own address');
end $$;
rollback to birch;

-- WH-7. Closing a request and asking again doesn't get rid of a no. The one who said it can
--       ask themselves.
do $$
begin
  perform pg_temp.ask('2 days', 'liar@d33b.local');
  perform pg_temp.serve();
  perform pg_temp.expect(pg_temp.objects('owner@d33b.local'), 'true', 'WH-7 says no');
  perform support.drop_request('d33b-in', pg_temp.r(), 'Start over');
  update support.objections set made_at = now() - interval '1 hour';
  perform pg_temp.ask('2 days', 'liar@d33b.local');
  perform pg_temp.expect((select string_agg(o.email || o.is_old::text, ',') from support.objections o where o.request_id = pg_temp.r() and o.cleared_at is null), 'owner@d33b.localtrue', 'WH-7 it still counts');
  delete from sent;
  perform support.send_link('d33b-in', pg_temp.r(), 'email', null, 'They asked');
  perform pg_temp.serve();
  perform pg_temp.expect(public.api_support_prove_email((select token_hash from sent where template = 'email' and email = 'owner@d33b.local'))::text, 'true', 'WH-7 it is them now');
  perform pg_temp.expect((select count(*)::text from support.objections o where o.request_id = pg_temp.r() and o.cleared_at is null), '0', 'WH-7 and that settles it');
end $$;
rollback to birch;

-- WH-8. The files and numbers of a workspace that somebody asks for stay.
do $$
begin
  perform pg_temp.expect(public.api_asked_for(array['d33b0000-0000-4000-8000-000000000001']::uuid[])::text, '{}', 'WH-8 nobody asks');
  perform pg_temp.ask('2 days', null);
  perform pg_temp.expect(public.api_asked_for(array['d33b0000-0000-4000-8000-000000000001', 'd33b0000-0000-4000-8000-000000000009']::uuid[])::text, '{d33b0000-0000-4000-8000-000000000001}', 'WH-8 somebody asks');
  update support.requests set state = 'given_back', given_back_at = now() - interval '6 days';
  perform pg_temp.expect(cardinality(public.api_asked_for(array['d33b0000-0000-4000-8000-000000000001']::uuid[]))::text, '1', 'WH-8 a week to pick a plan');
  update support.requests set given_back_at = now() - interval '8 days';
  perform pg_temp.expect(cardinality(public.api_asked_for(array['d33b0000-0000-4000-8000-000000000001']::uuid[]))::text, '0', 'WH-8 and no longer');
end $$;

rollback;
