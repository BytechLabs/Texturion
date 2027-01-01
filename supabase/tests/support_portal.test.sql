-- [D337] Support locks a workspace and gives it back to the person it belongs to
-- (supabase/migrations/20270102150000_support_can_give_an_account_back.sql).
--
-- A made-up workspace was taken over four days ago: somebody got into the owner's sign-in,
-- changed its address and password, and let a helper in.
--
-- psql-runnable: every test is a DO block that RAISEs EXCEPTION on failure. One transaction,
-- rolled back. 'd337' id prefix.

\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email, email_confirmed_at, created_at, encrypted_password) values
  ('d3370000-0000-4000-8000-00000000000a','owner@d337.local', now(), now() - interval '90 days', 'theirs'),
  ('d3370000-0000-4000-8000-00000000000b','admin@d337.local', now(), now() - interval '90 days', 'hers'),
  ('d3370000-0000-4000-8000-00000000000c','crew@d337.local', now(), now() - interval '90 days', 'his'),
  ('d3370000-0000-4000-8000-00000000000d','helper@d337.local', now(), now() - interval '4 days', 'bad');
insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at, created_at)
values ('d3370000-0000-4000-8000-000000000001','Cedar Plumbing',
        'd3370000-0000-4000-8000-00000000000a','US','415', now(), now() - interval '90 days');
insert into public.company_members (id, company_id, user_id, role, created_at) values
  ('d3370000-0000-4000-8000-0000000000a1','d3370000-0000-4000-8000-000000000001','d3370000-0000-4000-8000-00000000000a','owner', now() - interval '90 days'),
  ('d3370000-0000-4000-8000-0000000000b1','d3370000-0000-4000-8000-000000000001','d3370000-0000-4000-8000-00000000000b','admin', now() - interval '90 days'),
  ('d3370000-0000-4000-8000-0000000000c1','d3370000-0000-4000-8000-000000000001','d3370000-0000-4000-8000-00000000000c','member', now() - interval '90 days'),
  ('d3370000-0000-4000-8000-0000000000d1','d3370000-0000-4000-8000-000000000001','d3370000-0000-4000-8000-00000000000d','admin', now() - interval '3 days');
update public.workspace_leaders set since = now() - interval '90 days'
 where user_id in ('d3370000-0000-4000-8000-00000000000a', 'd3370000-0000-4000-8000-00000000000b');
update public.workspace_leaders set since = now() - interval '3 days'
 where user_id = 'd3370000-0000-4000-8000-00000000000d';
update auth.users set email = 'thief@d337.local', encrypted_password = 'bad' where id = 'd3370000-0000-4000-8000-00000000000a';
update public.former_sign_in_emails set replaced_at = now() - interval '4 days' + interval '10 minutes'
 where user_id = 'd3370000-0000-4000-8000-00000000000a';
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at, secret) values
  ('d3370000-0000-4000-8000-0000000000f1','d3370000-0000-4000-8000-00000000000a','totp','verified', now() - interval '3 days', now(), 'sealed thief'),
  ('d3370000-0000-4000-8000-0000000000f2','d3370000-0000-4000-8000-00000000000b','totp','verified', now() - interval '60 days', now(), 'sealed admin');
insert into auth.sessions (id, user_id, created_at, aal, factor_id) values
  ('d3370000-0000-4000-8000-0000000000e1','d3370000-0000-4000-8000-00000000000a', now() - interval '1 day', 'aal2', 'd3370000-0000-4000-8000-0000000000f1'),
  ('d3370000-0000-4000-8000-0000000000e2','d3370000-0000-4000-8000-00000000000b', now() - interval '1 day', 'aal2', 'd3370000-0000-4000-8000-0000000000f2'),
  ('d3370000-0000-4000-8000-0000000000e3','d3370000-0000-4000-8000-00000000000b', now() - interval '1 day', 'aal1', null),
  ('d3370000-0000-4000-8000-0000000000e4','d3370000-0000-4000-8000-00000000000d', now() - interval '1 day', 'aal1', null);
insert into public.api_keys (id, company_id, name, token_prefix, token_hash, scopes, created_by, created_at) values
  ('d3370000-0000-4000-8000-0000000000c5','d3370000-0000-4000-8000-000000000001','old','lnx_sample0',repeat('a',64),'{contacts:read}','d3370000-0000-4000-8000-00000000000a', now() - interval '60 days'),
  ('d3370000-0000-4000-8000-0000000000c6','d3370000-0000-4000-8000-000000000001','new','lnx_sample1',repeat('b',64),'{contacts:read}','d3370000-0000-4000-8000-00000000000a', now() - interval '2 days');
insert into public.member_telephony_credentials (company_id, user_id, telnyx_credential_id, sip_username)
values ('d3370000-0000-4000-8000-000000000001','d3370000-0000-4000-8000-00000000000d','d337-line','d337-sip');

insert into support.portal (key_hash) values (encode(extensions.digest('d337-portal', 'sha256'), 'hex'));
insert into support.staff (email) values ('helga@d337.local');
insert into support.passkeys (id, staff_email, public_key) values ('d337-key', 'helga@d337.local', 'none');
insert into support.sessions (token_hash, staff_email, passkey_id) values ('d337-in', 'helga@d337.local', 'd337-key');

create function pg_temp.expect(p_got text, p_want text, p_what text) returns void
language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception '% : got %, wanted %', p_what, p_got, p_want; end if;
end $$;
-- What a refusal says, or 'did it'. What it did is taken back when `p_keep` is false.
create function pg_temp.says(p_sql text, p_keep boolean default false) returns text
language plpgsql as $$
begin
  begin
    execute p_sql;
    if p_keep then return 'did it'; end if;
    raise exception 'did it' using errcode = 'TT001';
  exception when sqlstate 'TT001' then return 'did it';
    when others then return sqlerrm;
  end;
end $$;
create function pg_temp.req() returns support.requests language sql as $$
  select q from support.requests q where q.company_id = 'd3370000-0000-4000-8000-000000000001' order by q.state = 'open' desc, q.created_at desc, q.id limit 1
$$;
create function pg_temp.r() returns uuid language sql as $$ select (pg_temp.req()).id $$;
-- The server does everything that waits. Keeps the token of each link.
create temp table sent (template text, email text, token_hash text, details jsonb);
create function pg_temp.serve() returns void language plpgsql as $$
declare w jsonb;
begin
  for w in select x from jsonb_array_elements(public.api_support_work(100)) x loop
    insert into sent values (w->>'template', w->>'to',
      encode(extensions.digest(w->>'token', 'sha256'), 'hex'), w);
    perform public.api_support_work_done((w->>'id')::bigint);
  end loop;
end $$;
create function pg_temp.link(p_template text, p_email text) returns text language sql as $$
  select token_hash from sent where template = p_template and email is not distinct from p_email order by (details->>'id')::bigint desc limit 1
$$;
create function pg_temp.opens(p_user text, p_session text) returns text language sql as $$
  select case when a->'signed_out_of' ? 'd3370000-0000-4000-8000-000000000001' then 'signed out' else coalesce(a->'member'->>'role', 'nobody') end
    from public.api_authorize_request(('d3370000-0000-4000-8000-00000000000' || p_user)::uuid,
      ('d3370000-0000-4000-8000-0000000000' || p_session)::uuid, 'd3370000-0000-4000-8000-000000000001') a
$$;

-- SP-1. The portal reaches no table, and nobody but the portal runs what it runs.
do $$
declare
  v_found text;
  r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role', 'restore_job', 'support_portal'] loop
    select string_agg(c.relname, ', ') into v_found from pg_class c
     where c.relnamespace in ('support'::regnamespace, 'restore'::regnamespace) and c.relkind in ('r', 'v')
       and has_table_privilege(r, c.oid, 'select, insert, update, delete');
    if v_found is not null then raise exception 'SP-1: % reaches %', r, v_found; end if;
    select string_agg(p.proname, ', ' order by p.proname) into v_found from pg_proc p
     where p.pronamespace = 'support'::regnamespace and has_schema_privilege(r, 'support', 'usage')
       and has_function_privilege(r, p.oid, 'execute');
    perform pg_temp.expect(v_found, case when r = 'support_portal' then
      'add_passkey, approve, ask, challenge, changes, clear_objection, company, correct, drop_request, erased_by_owner, find, '
      || 'give_back, lock, passkey, preview, record_answer, record_proof, request, send_link, sign_in, sign_out, take_back, use_old_values, waiting, workspace_name'
      end, 'SP-1: ' || r);
  end loop;
  select string_agg(c.oid::regclass::text, ', ') into v_found from pg_class c
   where c.relnamespace in ('public'::regnamespace, 'auth'::regnamespace, 'sign_in'::regnamespace) and c.relkind in ('r', 'v', 'p')
     and has_table_privilege('support_portal', c.oid, 'select, insert, update, delete');
  if v_found is not null then raise exception 'SP-1: support_portal reaches %', v_found; end if;
  select string_agg(p.proname, ', ') into v_found from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosecdef and has_function_privilege('support_portal', p.oid, 'execute');
  if v_found is not null then raise exception 'SP-1: support_portal runs %', v_found; end if;
  foreach r in array array['anon', 'authenticated'] loop
    select string_agg(p.proname, ', ') into v_found from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname like '%support%' and has_function_privilege(r, p.oid, 'execute');
    if v_found is not null then raise exception 'SP-1: % runs %', r, v_found; end if;
  end loop;
  -- Every function the portal runs asks who it is first, except the ones for signing in.
  select string_agg(p.proname, ', ') into v_found from pg_proc p
   where p.pronamespace = 'support'::regnamespace and has_function_privilege('support_portal', p.oid, 'execute')
     and p.proname not in ('challenge', 'add_passkey', 'passkey', 'sign_in', 'sign_out')
     and p.prosrc !~ 'support\.who\(p_session';
  if v_found is not null then raise exception 'SP-1: % doesn''t ask who it is', v_found; end if;
end $$;

-- SP-2. Signing in: a challenge counts once, a copied passkey doesn't work, and a session ends.
do $$
declare
  v_fresh text;
begin
  perform pg_temp.expect(pg_temp.says($q$select support.challenge('nobody@d337.local', 'c0')$q$), 'You don''t work in support', 'SP-2 a stranger');
  perform pg_temp.expect(support.challenge('Helga@d337.local', 'c1')::text, '{d337-key}', 'SP-2 her passkeys');
  perform pg_temp.expect(pg_temp.says($q$select support.sign_in('helga@d337.local', 'c1', 'd337-key', 5, 's1', 'd337-portal')$q$, true), 'did it', 'SP-2 in');
  perform pg_temp.expect(pg_temp.says($q$select support.sign_in('helga@d337.local', 'c1', 'd337-key', 6, 's2', 'd337-portal')$q$), 'That took too long. Try again', 'SP-2 the same challenge');
  perform support.challenge('helga@d337.local', 'c2');
  perform pg_temp.expect(pg_temp.says($q$select support.sign_in('helga@d337.local', 'c2', 'd337-key', 5, 's2', 'd337-portal')$q$), 'This passkey doesn''t work here', 'SP-2 a copied key');
  perform pg_temp.expect(pg_temp.says($q$select support.sign_in('helga@d337.local', 'c2', 'other', 9, 's2', 'd337-portal')$q$), 'This passkey doesn''t work here', 'SP-2 another key');
  perform pg_temp.expect(pg_temp.says($q$select support.challenge('helga@d337.local', 'c3', 'no-link')$q$), 'This link has expired. Ask for a new one', 'SP-2 no link');
  insert into support.passkey_links (token_hash, staff_email) values ('d337-link', 'helga@d337.local');
  perform support.challenge('helga@d337.local', 'c4', 'd337-link');
  perform pg_temp.expect(pg_temp.says($q$select support.sign_in('helga@d337.local', 'c4', 'd337-key', 9, 's2', 'd337-portal')$q$), 'That took too long. Try again', 'SP-2 a challenge for adding');
  perform pg_temp.expect(pg_temp.says($q$select support.add_passkey('helga@d337.local', null, 'c2', 'mine', 'k', 0)$q$), 'This link has expired. Ask for a new one', 'SP-2 adding without a link');
  perform pg_temp.expect(pg_temp.says($q$select support.add_passkey('helga@d337.local', 'd337-link', 'c4', 'second', 'k', 0)$q$, true), 'did it', 'SP-2 adding');
  perform pg_temp.expect(pg_temp.says($q$select support.challenge('helga@d337.local', 'c5', 'd337-link')$q$), 'This link has expired. Ask for a new one', 'SP-2 the link again');

  perform pg_temp.expect(support.who('s1'), 'helga@d337.local', 'SP-2 who');
  update support.sessions set seen_at = now() - interval '31 minutes' where token_hash = 's1';
  perform pg_temp.expect(pg_temp.says($q$select support.who('s1')$q$), 'Sign in again', 'SP-2 half an hour');
  update support.sessions set seen_at = now(), started_at = now() - interval '8 hours 1 minute' where token_hash = 's1';
  perform pg_temp.expect(pg_temp.says($q$select support.who('s1')$q$), 'Sign in again', 'SP-2 eight hours');
  perform pg_temp.expect(pg_temp.says($q$select support.find('s1', 'Cedar')$q$), 'Sign in again', 'SP-2 doing something');
  -- A page that loads itself again is no use of it, and the big steps want the passkey again.
  update support.sessions set seen_at = now() - interval '29 minutes', started_at = now() - interval '29 minutes' where token_hash = 's1';
  perform support.who('s1', 'look');
  perform pg_temp.expect((select (seen_at < now())::text from support.sessions where token_hash = 's1'), 'true', 'SP-2 looking');
  perform pg_temp.expect(pg_temp.says($q$select support.who('s1', 'fresh')$q$), 'Sign in again', 'SP-2 a quarter of an hour');
  select string_agg(p.proname, ', ' order by p.proname) into v_fresh from pg_proc p
   where p.pronamespace = 'support'::regnamespace and p.prosrc ~ 'support\.who\(p_session, ''fresh''\)';
  perform pg_temp.expect(v_fresh, 'approve, clear_objection, correct, drop_request, give_back, lock, take_back', 'SP-2 the big steps');
  perform support.challenge('helga@d337.local', 'c6');
  perform pg_temp.expect(pg_temp.says($q$select support.sign_in('helga@d337.local', 'c6', 'd337-key', 99999, 's3', 'd337-portal')$q$), 'This passkey doesn''t work here', 'SP-2 a counter that jumps');
  perform pg_temp.expect(pg_temp.says(replace($q$select support.sign_in('helga@d337.local', 'c6', 'd337-key', 6, 's3', 'x')$q$, '''x''', 'null')), 'The portal isn''t set up', 'SP-2 no key');
  perform pg_temp.expect(pg_temp.says($q$select support.sign_in('helga@d337.local', 'c6', 'd337-key', 6, 's3', 'another')$q$), 'The portal isn''t set up', 'SP-2 another key');
  -- One that never counted doesn't start to, so nobody can count it past its owner.
  perform support.sign_in('helga@d337.local', 'c6', 'second', 0, 's3', 'd337-portal');
  perform support.challenge('helga@d337.local', 'c7');
  perform pg_temp.expect(pg_temp.says($q$select support.sign_in('helga@d337.local', 'c7', 'second', 1, 's4', 'd337-portal')$q$), 'This passkey doesn''t work here', 'SP-2 starts to count');
  perform support.sign_out('s1');
  update support.staff set left_at = now() where email = 'helga@d337.local';
  perform pg_temp.expect(pg_temp.says($q$select support.who('d337-in')$q$), 'Sign in again', 'SP-2 who left');
  update support.staff set left_at = null where email = 'helga@d337.local';
end $$;

-- SP-3. Nobody changes the log, and every step gives a reason.
do $$
begin
  perform pg_temp.expect(pg_temp.says('update support.log set reason = ''x'''), 'support: the log can''t be changed', 'SP-3 change');
  perform pg_temp.expect(pg_temp.says('delete from support.log'), 'support: the log can''t be changed', 'SP-3 delete');
  perform pg_temp.expect(pg_temp.says('truncate support.log'), 'support: the log can''t be changed', 'SP-3 empty');
  insert into support.log (at, staff_email, action) values (now() - interval '2 years 1 day', 'helga@d337.local', 'searched');
  perform public.api_prune_not_me();
  perform pg_temp.expect((select count(*)::text from support.log l where l.at < now() - interval '1 year'), '0', 'SP-3 two years');
  perform pg_temp.expect(pg_temp.says($q$select support.company('d337-in', 'd3370000-0000-4000-8000-000000000001', ' ')$q$), 'Say why', 'SP-3 no reason');
  perform pg_temp.expect(pg_temp.says($q$select support.changes('d337-in', 'd3370000-0000-4000-8000-000000000001')$q$), 'Open the workspace first', 'SP-3 not opened');
end $$;

-- SP-4. Finding it by its name, the owner's old address or a number. Looking is in the
--       workspace's own log, and shows nothing a customer wrote.
do $$
declare
  v jsonb;
begin
  insert into public.phone_numbers (company_id, number_e164, status, country, provisioning_key) values ('d3370000-0000-4000-8000-000000000001', '+14155550137', 'active', 'US', 'd337');
  perform pg_temp.expect((select string_agg(f.name, ',') from support.find('d337-in', 'cedar') f), 'Cedar Plumbing', 'SP-4 name');
  perform pg_temp.expect((select string_agg(f.name, ',') from support.find('d337-in', 'OWNER@d337.local') f), 'Cedar Plumbing', 'SP-4 old address');
  perform pg_temp.expect((select string_agg(f.name, ',') from support.find('d337-in', '(415) 555-0137') f), 'Cedar Plumbing', 'SP-4 number');
  v := support.company('d337-in', 'd3370000-0000-4000-8000-000000000001', 'A call from the owner');
  perform pg_temp.expect(jsonb_array_length(v->'team')::text, '4', 'SP-4 team');
  perform pg_temp.expect((select count(*)::text from public.audit_log a where a.company_id = 'd3370000-0000-4000-8000-000000000001' and a.action = 'support.looked_at'), '0', 'SP-4 not in their log yet');
  perform pg_temp.expect(pg_temp.says($q$do $z$ begin
    update support.untold set at = now() - interval '4 days';
    perform public.api_prune_not_me();
    perform pg_temp.expect((select string_agg(((after->>'looked_at')::timestamptz = now() - interval '4 days')::text, ',') from public.audit_log
      where company_id = 'd3370000-0000-4000-8000-000000000001' and action = 'support.looked_at'), 'true', 'SP-4 their log, days later');
  end $z$ $q$), 'did it', 'SP-4 nobody asked for it');
  insert into public.audit_log (company_id, action, target_type, before, after)
  values ('d3370000-0000-4000-8000-000000000001', 'member.role_changed', 'member', '{"role": "member", "name": "Jo"}', '{"role": "admin", "count": 3, "phone": "+14155550100"}');
  perform pg_temp.expect((select c.before::text || c.after::text from support.changes('d337-in', 'd3370000-0000-4000-8000-000000000001') c
    where c.action = 'member.role_changed'), '{"role": "member"}{"role": "admin", "count": 3}', 'SP-4 what changed, without names or numbers');
  perform pg_temp.expect(support.workspace_name('d337-in', 'd3370000-0000-4000-8000-000000000001'), 'Cedar Plumbing', 'SP-4 its name');
end $$;

-- SP-5. Asking. Only for somebody who ran it before. Until it is locked, only the addresses from
--       before hear of it, and nothing of it is erased.
do $$
declare
  v_ask text := $q$select support.ask('d337-in', 'd3370000-0000-4000-8000-000000000001', %L, 'owner@d337.local', %L, now() - interval '4 days', 'Wrote to us')$q$;
begin
  perform pg_temp.expect(pg_temp.says(format(v_ask, 'd3370000-0000-4000-8000-00000000000d', null)), 'They didn''t run this workspace before that day', 'SP-5 the helper');
  perform pg_temp.expect(pg_temp.says(format(v_ask, 'd3370000-0000-4000-8000-00000000000c', null)), 'They didn''t run this workspace before that day', 'SP-5 a plain member');
  perform pg_temp.expect(pg_temp.says(format(v_ask, 'd3370000-0000-4000-8000-00000000000a', 'not an address')), 'That isn''t an email address', 'SP-5 no address');
  update public.workspace_leaders set stopped_at = now() - interval '30 days' where user_id = 'd3370000-0000-4000-8000-00000000000a';
  perform pg_temp.expect(pg_temp.says(format(v_ask, 'd3370000-0000-4000-8000-00000000000a', null)), 'They didn''t run this workspace before that day', 'SP-5 a former owner');
  update public.workspace_leaders set stopped_at = null where user_id = 'd3370000-0000-4000-8000-00000000000a';
  perform pg_temp.expect(pg_temp.says(format(v_ask, 'd3370000-0000-4000-8000-00000000000a', null), true), 'did it', 'SP-5 the owner');
  perform pg_temp.expect(pg_temp.says(format(v_ask, 'd3370000-0000-4000-8000-00000000000a', null)), 'There is a request for this workspace already', 'SP-5 twice');
  perform pg_temp.expect((pg_temp.req()).told_at::text, null, 'SP-5 nobody is told yet');
  perform pg_temp.expect(support.step(pg_temp.req()), 'prove', 'SP-5 what comes next');
  perform pg_temp.serve();
  perform pg_temp.expect((select string_agg(split_part(email, '@', 1), ',' order by email) from sent where template = 'asked'), 'admin,owner', 'SP-5 who is told');
  perform pg_temp.expect((select string_agg(distinct coalesce(details->>'asked_from', 'nobody'), ',') from sent where template = 'asked'), 'owner@d337.local', 'SP-5 who wrote to us');
  perform pg_temp.expect((select count(*)::text from sent where template = 'alert_asked'), '1', 'SP-5 we are told');
  perform pg_temp.expect((pg_temp.req()).told_at::text, null, 'SP-5 the time for objecting starts with the lock');
  perform pg_temp.expect(public.delete_account('d3370000-0000-4000-8000-00000000000a')->>'outcome', 'owner', 'SP-5 deleting the account');
  perform pg_temp.expect((select (s.until > now())::text from public.api_account_stays_until('d3370000-0000-4000-8000-00000000000a') s), 'true', 'SP-5 the account stays');
  perform pg_temp.expect(pg_temp.says($q$do $z$ begin
    update public.companies set deleted_at = now() - interval '40 days', purge_after = now() - interval '1 day' where id = 'd3370000-0000-4000-8000-000000000001';
    perform public.purge_workspace_step('d3370000-0000-4000-8000-000000000001'); end $z$ $q$),
    'purge_workspace_step: d3370000-0000-4000-8000-000000000001 is not past its purge window', 'SP-5 erasing a closed one');
  perform pg_temp.expect(pg_temp.says($q$do $z$ begin
    update public.companies set deleted_at = now() - interval '40 days', purge_after = now() - interval '1 day' where id = 'd3370000-0000-4000-8000-000000000001';
    perform support.drop_request('d337-in', pg_temp.r(), 'A mix-up');
    perform pg_temp.expect((select (c.purge_after = now() + interval '7 days')::text from public.companies c where c.id = 'd3370000-0000-4000-8000-000000000001'), 'true', 'SP-5 a week more');
  end $z$ $q$), 'did it', 'SP-5 given up');
end $$;

-- SP-6. Locking takes one proof, and a proof of somebody's own is never typed in.
do $$
begin
  perform pg_temp.expect(pg_temp.says($q$select support.lock('d337-in', pg_temp.r(), 'Now')$q$), 'One proof is needed first', 'SP-6 none yet');
  perform pg_temp.expect(pg_temp.says($q$select support.record_proof('d337-in', pg_temp.r(), 'email', 'Said so')$q$), 'That proof isn''t made by hand', 'SP-6 typed in');
  perform support.send_link('d337-in', pg_temp.r(), 'email', null, 'To prove it');
  perform pg_temp.serve();
  perform pg_temp.expect((select email from sent where template = 'email'), 'owner@d337.local', 'SP-6 the address from before');
  perform pg_temp.expect(public.api_support_prove_email(pg_temp.link('asked', 'thief@d337.local'))::text, 'false', 'SP-6 another link');
  perform pg_temp.expect(public.api_support_prove_email('nothing')::text, 'false', 'SP-6 no link');
  perform pg_temp.expect(public.api_support_prove_email(pg_temp.link('email', 'owner@d337.local'))::text, 'true', 'SP-6 proved');
  perform pg_temp.expect(pg_temp.opens('b', 'e2'), 'admin', 'SP-6 open until then');
  perform pg_temp.expect((select count(*)::text from public.api_resolve_key(repeat('a',64))), '1', 'SP-6 a key until then');
  insert into public.webhook_endpoints (id, company_id, url, secret, events, created_by)
  values ('d3370000-0000-4000-8000-0000000000d7', 'd3370000-0000-4000-8000-000000000001', 'https://d337.example/hook', 'sample', '{message.received}', 'd3370000-0000-4000-8000-00000000000a');
  insert into public.webhook_deliveries (company_id, endpoint_id, event_type, payload)
  values ('d3370000-0000-4000-8000-000000000001', 'd3370000-0000-4000-8000-0000000000d7', 'message.received', '{}');
  perform pg_temp.expect(pg_temp.says($q$do $z$ begin
    insert into support.log (staff_email, action) select 'helga@d337.local', 'locked' from generate_series(1, 5);
    perform support.lock('d337-in', pg_temp.r(), 'Another one'); end $z$ $q$), 'You locked five workspaces today, and that is the most', 'SP-6 a sixth one');
  perform support.lock('d337-in', pg_temp.r(), 'The owner called');
end $$;

-- SP-7. A locked workspace lets nobody and nothing in, and nothing in it is erased.
do $$
begin
  perform pg_temp.expect(pg_temp.opens('a', 'e1'), 'nobody', 'SP-7 the thief');
  insert into auth.sessions (id, user_id, created_at, aal) values ('d3370000-0000-4000-8000-0000000000e5','d3370000-0000-4000-8000-00000000000c', clock_timestamp(), 'aal1');
  perform pg_temp.expect(pg_temp.opens('c', 'e5'), 'nobody', 'SP-7 a new sign-in');
  perform pg_temp.expect(public.session_workspaces('d3370000-0000-4000-8000-00000000000c', 'd3370000-0000-4000-8000-0000000000e5')::text, '{}', 'SP-7 live updates');
  perform pg_temp.expect((select count(*)::text from public.api_resolve_key(repeat('a',64))), '0', 'SP-7 keys');
  perform pg_temp.expect((select count(*)::text from auth.sessions where user_id = 'd3370000-0000-4000-8000-00000000000a'), '0', 'SP-7 the taken sign-in');
  perform pg_temp.expect((select sign_in.is_banned(u)::text from auth.users u where u.id = 'd3370000-0000-4000-8000-00000000000a'), 'true', 'SP-7 can''t sign in');
  perform pg_temp.expect((select sign_in.is_banned(u)::text from auth.users u where u.id = 'd3370000-0000-4000-8000-00000000000b'), 'false', 'SP-7 the admin can');
  perform pg_temp.expect(public.delete_account('d3370000-0000-4000-8000-00000000000a')->>'outcome', 'owner', 'SP-7 deleting the account');
  perform pg_temp.expect(public.is_on_legal_hold('d3370000-0000-4000-8000-000000000001')::text, 'true', 'SP-7 nothing is erased');
  perform pg_temp.expect(public.changes_stopped('d3370000-0000-4000-8000-000000000001')::text, 'true', 'SP-7 nothing changes');
  perform pg_temp.expect(public.reopen_workspace('d3370000-0000-4000-8000-000000000001')->>'outcome', 'locked', 'SP-7 reopening');
  perform pg_temp.expect((select count(*)::text from public.api_claim_webhook_deliveries(500, true) d where d.company_id = 'd3370000-0000-4000-8000-000000000001'), '0', 'SP-7 what waited to go out');
  set local role service_role;
  perform pg_temp.expect(pg_temp.says($q$update public.companies set locked_at = null where id = 'd3370000-0000-4000-8000-000000000001'$q$), 'only support locks a workspace', 'SP-7 the server');
  reset role;
  delete from sent;
  perform pg_temp.serve();
  perform pg_temp.expect((select string_agg(split_part(email, '@', 1), ',' order by email) from sent where template = 'asked'), 'helper,thief', 'SP-7 the others hear of it now');
  perform pg_temp.expect((select string_agg(distinct coalesce(details->>'asked_from', 'nobody'), ',') from sent where template = 'asked'), 'nobody', 'SP-7 and not who wrote');
  perform pg_temp.expect(((pg_temp.req()).told_at is not null)::text, 'true', 'SP-7 everybody was told');
  perform pg_temp.expect((select count(*)::text from public.audit_log a where a.company_id = 'd3370000-0000-4000-8000-000000000001' and a.action = 'support.looked_at'), '1', 'SP-7 that we looked');
  perform pg_temp.expect((select details->'ids'->>0 from sent where details->>'kind' = 'lines'), 'd337-line', 'SP-7 the phone lines');
  perform pg_temp.expect((select count(*)::text from public.audit_log where company_id = 'd3370000-0000-4000-8000-000000000001' and action = 'support.locked'), '1', 'SP-7 their log');
  perform pg_temp.expect(pg_temp.says($q$do $z$ begin
    update public.companies set deleted_at = now() - interval '40 days', purge_after = now() - interval '1 day' where id = 'd3370000-0000-4000-8000-000000000001';
    perform public.purge_workspace_step('d3370000-0000-4000-8000-000000000001'); end $z$ $q$),
    'purge_workspace_step: d3370000-0000-4000-8000-000000000001 is not past its purge window', 'SP-7 erasing a closed one');
end $$;

-- SP-8. Bringing records back takes the lock, two proofs and nobody objecting. The restore
--       checks that itself.
do $$
declare
  v_run uuid;
begin
  perform pg_temp.expect(pg_temp.says($q$select support.preview('d337-in', pg_temp.r(), now() - interval '5 days', 'Look')$q$), 'Two different proofs are needed', 'SP-8 one proof');
  perform pg_temp.expect(pg_temp.says($q$do $z$ begin
    delete from support.proofs;
    insert into support.proofs (request_id, kind, strong) values (pg_temp.r(), 'colleague', true);
    perform support.record_proof('d337-in', pg_temp.r(), 'number', 'Read the code back');
    perform support.preview('d337-in', pg_temp.r(), now() - interval '5 days', 'Look'); end $z$ $q$),
    'One colleague could have both of these proofs. Another one is needed', 'SP-8 both from one person');
  perform support.record_proof('d337-in', pg_temp.r(), 'card', 'Visa 4242, read the charge back');
  perform pg_temp.expect(support.step(pg_temp.req()), 'look', 'SP-8 what comes next');
  perform pg_temp.expect(pg_temp.says($q$select support.preview('d337-in', pg_temp.r(), now() - interval '1 day', 'Look')$q$), 'Pick a minute from before the trouble', 'SP-8 the wrong minute');
  v_run := support.preview('d337-in', pg_temp.r(), now() - interval '5 days', 'Look');
  perform pg_temp.expect((select r.taken_over::text || (r.locked_at = (pg_temp.req()).locked_at)::text from restore.runs r where r.id = v_run),
    '{d3370000-0000-4000-8000-00000000000a}true', 'SP-8 what the restore is told');
  perform pg_temp.expect(support.step(pg_temp.req()), 'working', 'SP-8 a copy is being read');
  perform pg_temp.expect(pg_temp.says(format('select restore.what_next(%L, ''x'')', v_run)), 'did it', 'SP-8 it may');
  insert into support.objections (request_id, email) values (pg_temp.r(), 'thief@d337.local');
  perform pg_temp.expect(support.step(pg_temp.req()), 'said_no', 'SP-8 what comes first');
  perform pg_temp.expect(pg_temp.says(format('select restore.what_next(%L, ''x'')', v_run)),
    format('restore: %s: Somebody objected. Find out who it is first', v_run), 'SP-8 an objection');
  update support.objections set email = 'admin@d337.local';
  perform pg_temp.expect(support.request('d337-in', pg_temp.r(), false)->>'could_vouch', '[]', 'SP-8 she said no, and isn''t asked');
  update support.objections set made_at = (pg_temp.req()).created_at - interval '1 day';
  perform pg_temp.expect(support.request('d337-in', pg_temp.r(), false)->'could_vouch'->0->>'email', 'admin@d337.local', 'SP-8 her no to an earlier request');
  perform pg_temp.expect((select f.state || f.step || (f.request_id = pg_temp.r())::text from support.find('d337-in', 'cedar') f), 'lockedsaid_notrue', 'SP-8 found with its request');
  delete from support.objections;
  update public.companies set locked_at = null where id = 'd3370000-0000-4000-8000-000000000001';
  perform pg_temp.expect(pg_temp.says(format('select restore.what_next(%L, ''x'')', v_run)),
    format('restore: %s: Lock the account first', v_run), 'SP-8 not locked');
  update public.companies set locked_at = now() where id = 'd3370000-0000-4000-8000-000000000001';
  -- Another minute. The run before is dropped, and nobody asks for that one any more.
  perform support.preview('d337-in', pg_temp.r(), now() - interval '6 days', 'An earlier minute');
  perform pg_temp.expect((select r.state from restore.runs r where r.id = v_run), 'dropped', 'SP-8 the one before');
  perform pg_temp.expect(pg_temp.says(format('select restore.what_next(%L, ''x'')', v_run)), format('restore: %s: Nobody asked for this', v_run), 'SP-8 nobody asked');
end $$;

-- SP-9. Who can spare somebody the wait: a colleague from before, signed in with the second
--       step they had then. Nobody else.
do $$
begin
  perform pg_temp.expect(pg_temp.says($q$select support.send_link('d337-in', pg_temp.r(), 'colleague', 'd3370000-0000-4000-8000-00000000000d', 'Ask')$q$),
    'They didn''t run this workspace a week before the trouble', 'SP-9 the helper');
  perform pg_temp.expect(pg_temp.says($q$select support.send_link('d337-in', pg_temp.r(), 'colleague', 'd3370000-0000-4000-8000-00000000000a', 'Ask')$q$),
    'They didn''t run this workspace a week before the trouble', 'SP-9 themselves');
  perform support.send_link('d337-in', pg_temp.r(), 'colleague', 'd3370000-0000-4000-8000-00000000000b', 'Ask her');
  perform pg_temp.serve();
  perform pg_temp.expect(public.api_support_vouch(pg_temp.link('colleague', 'admin@d337.local'), 'd3370000-0000-4000-8000-00000000000d', 'd3370000-0000-4000-8000-0000000000e4')::text, 'false', 'SP-9 somebody else with her link');
  perform pg_temp.expect(public.api_support_vouch(pg_temp.link('colleague', 'admin@d337.local'), 'd3370000-0000-4000-8000-00000000000b', 'd3370000-0000-4000-8000-0000000000e4')::text, 'false', 'SP-9 somebody else''s sign-in');
  perform pg_temp.expect(pg_temp.says($q$select support.give_back('d337-in', pg_temp.r(), 'Proved')$q$), 'The time for objecting isn''t over yet', 'SP-9 before she says so');
  perform pg_temp.expect(public.api_support_vouch(pg_temp.link('colleague', 'admin@d337.local'), 'd3370000-0000-4000-8000-00000000000b', 'd3370000-0000-4000-8000-0000000000e3')::text, 'true', 'SP-9 without her second step');
  perform pg_temp.expect(support.proved(pg_temp.req())::text, 'false', 'SP-9 that doesn''t spare the wait');
  update auth.mfa_factors set created_at = now() - interval '6 days' where id = 'd3370000-0000-4000-8000-0000000000f2';
  perform public.api_support_vouch(pg_temp.link('colleague', 'admin@d337.local'), 'd3370000-0000-4000-8000-00000000000b', 'd3370000-0000-4000-8000-0000000000e2');
  perform pg_temp.expect(support.proved(pg_temp.req())::text, 'false', 'SP-9 a second step that is new');
  update auth.mfa_factors set created_at = now() - interval '60 days' where id = 'd3370000-0000-4000-8000-0000000000f2';
  perform public.api_support_vouch(pg_temp.link('colleague', 'admin@d337.local'), 'd3370000-0000-4000-8000-00000000000b', 'd3370000-0000-4000-8000-0000000000e2');
  perform pg_temp.expect(support.proved(pg_temp.req())::text, 'true', 'SP-9 with it');
  -- The start says whose turn it is.
  perform pg_temp.expect(pg_temp.says($q$do $z$ begin
    update restore.runs set problem = 'No copy' where id = (pg_temp.req()).run_id;
    perform pg_temp.expect((select w.step || w.locked::text from support.waiting('d337-in') w where w.request_id = pg_temp.r()), 'stoppedtrue', 'SP-9 it stopped');
    update restore.runs set problem = null, state = 'compared', counts = '{}' where id = (pg_temp.req()).run_id;
    perform pg_temp.expect(support.step(pg_temp.req()), 'check', 'SP-9 the numbers are in');
    update restore.runs set state = 'applied', applied_at = now() where id = (pg_temp.req()).run_id;
    perform pg_temp.expect(support.step(pg_temp.req()), 'hand_over', 'SP-9 nobody waits');
    update support.requests set second_step_lost = true where id = pg_temp.r();
    perform pg_temp.expect(support.step(pg_temp.req()), 'waits_time', 'SP-9 people can still say no');
    delete from support.proofs;
    perform pg_temp.expect(support.step(pg_temp.req()), 'waits_proof', 'SP-9 a link is out');
    update support.work set done_at = now(), details = details || '{"failed": true}' where request_id = pg_temp.r() and details->>'to' = 'owner@d337.local';
    perform pg_temp.expect(support.step(pg_temp.req()), 'prove', 'SP-9 nobody will press a link that never arrived');
    insert into support.proofs (request_id, kind, strong) values (pg_temp.r(), 'email', false);
    update public.companies set locked_at = null where id = 'd3370000-0000-4000-8000-000000000001';
    update support.requests set locked_at = null where id = pg_temp.r();
    perform pg_temp.expect(support.step(pg_temp.req()), 'lock', 'SP-9 it isn''t locked');
  end $z$ $q$), 'did it', 'SP-9 whose turn');
  -- Another address, a lost second step or a workspace that was handed over: everybody waits.
  perform pg_temp.expect(pg_temp.says($q$do $z$ begin update support.requests set new_email = 'fresh@d337.local' where id = pg_temp.r();
    perform support.give_back('d337-in', pg_temp.r(), 'Proved'); end $z$ $q$), 'The time for objecting isn''t over yet', 'SP-9 another address');
  perform pg_temp.expect(pg_temp.says($q$do $z$ begin update support.requests set second_step_lost = true where id = pg_temp.r();
    perform support.give_back('d337-in', pg_temp.r(), 'Proved'); end $z$ $q$), 'The time for objecting isn''t over yet', 'SP-9 a lost second step');
  perform pg_temp.expect(pg_temp.says($q$do $z$ begin
    insert into public.ownership_transfers (company_id, kind, from_user_id, to_user_id, initiated_by, ripens_at, expires_at, accepted_at)
    values ('d3370000-0000-4000-8000-000000000001', 'offer', 'd3370000-0000-4000-8000-00000000000a', 'd3370000-0000-4000-8000-00000000000b',
            'd3370000-0000-4000-8000-00000000000a', now() - interval '2 days', now() + interval '2 days', now() - interval '2 days');
    perform support.give_back('d337-in', pg_temp.r(), 'Proved'); end $z$ $q$), 'The time for objecting isn''t over yet', 'SP-9 handed over since');
  perform pg_temp.expect(pg_temp.says($q$do $z$ begin update public.companies set owner_user_id = 'd3370000-0000-4000-8000-00000000000b' where id = 'd3370000-0000-4000-8000-000000000001';
    perform support.give_back('d337-in', pg_temp.r(), 'Proved'); end $z$ $q$), 'Somebody else owns the workspace now. Restore the records first', 'SP-9 another owner');
end $$;

-- SP-10. Saying that the trouble began earlier starts over what people proved.
do $$
begin
  perform pg_temp.expect(pg_temp.says($q$do $z$ begin
    perform support.correct('d337-in', pg_temp.r(), now() - interval '10 days', array['d3370000-0000-4000-8000-00000000000a']::uuid[], 'Owner@d337.local', false, 'It began earlier');
    perform pg_temp.expect((pg_temp.req()).new_email, null, 'SP-10 their old address is no new one');
    perform pg_temp.expect((select string_agg(kind, ',') from support.proofs where request_id = pg_temp.r()), 'card', 'SP-10 proofs');
    perform pg_temp.expect((pg_temp.req()).run_id::text, null, 'SP-10 the preview');
  end $z$ $q$), 'did it', 'SP-10 earlier');
  perform pg_temp.expect(pg_temp.says($q$do $z$ begin
    perform support.correct('d337-in', pg_temp.r(), (pg_temp.req()).broke_in_at, array['d3370000-0000-4000-8000-00000000000b']::uuid[], 'fresh@d337.local', false, 'Her sign-in too');
    perform pg_temp.expect((select string_agg(kind, ',' order by kind) from support.proofs where request_id = pg_temp.r()), 'card,email', 'SP-10 her word is gone');
    perform pg_temp.expect((pg_temp.req()).told_at::text, null, 'SP-10 time for the new address');
    delete from sent;
    perform pg_temp.serve();
    perform pg_temp.expect((select string_agg(template || ':' || coalesce(split_part(email, '@', 1), 'us'), ',' order by template, email) from sent), 'asked:admin,asked:owner,email:fresh', 'SP-10 who is told');
    perform pg_temp.expect((support.free_at(pg_temp.req()) = now() + interval '72 hours')::text, 'true', 'SP-10 three days');
    perform pg_temp.expect(public.api_support_prove_email(pg_temp.link('email', 'fresh@d337.local'))::text, 'true', 'SP-10 they read it there');
    perform pg_temp.expect(((pg_temp.req()).new_email_read_at is not null)::text, 'true', 'SP-10 noted');
    perform pg_temp.expect(public.api_read_support_link(pg_temp.link('email', 'fresh@d337.local'))->>'second_step', 'false', 'SP-10 and that is all');
    perform pg_temp.expect((select count(*)::text from auth.sessions where user_id = 'd3370000-0000-4000-8000-00000000000b'), '0', 'SP-10 she is out');
    perform pg_temp.expect(((pg_temp.req()).taken_over @> array['d3370000-0000-4000-8000-00000000000a']::uuid[])::text, 'true', 'SP-10 the owner stays in the list');
  end $z$ $q$), 'did it', 'SP-10 another sign-in');
end $$;

-- SP-11. An objection stops everything until a person has looked.
do $$
begin
  perform pg_temp.expect(public.api_support_object(pg_temp.link('email', 'owner@d337.local'))::text, 'false', 'SP-11 another link');
  insert into support.links (token_hash, request_id, kind, email, expires_at) values ('d337-o', pg_temp.r(), 'object', 'thief@d337.local', now() + interval '1 day');
  perform pg_temp.expect(public.api_support_object('d337-o')::text, 'true', 'SP-11 objecting');
  perform public.api_support_object('d337-o');
  perform pg_temp.expect((select count(*)::text from support.objections where request_id = pg_temp.r()), '1', 'SP-11 once');
  perform pg_temp.expect(pg_temp.says($q$select support.give_back('d337-in', pg_temp.r(), 'Proved')$q$), 'Somebody objected. Find out who it is first', 'SP-11 held');
  perform pg_temp.expect(public.api_read_support_link('d337-o')->>'objected', 'true', 'SP-11 the page says so');
  perform support.clear_objection('d337-in', (select id from support.objections where request_id = pg_temp.r()), 'It came from the thief''s address');
  perform public.api_support_object('d337-o');
  perform pg_temp.expect((select count(*)::text from support.objections where request_id = pg_temp.r()), '1', 'SP-11 not again once we looked');
  perform pg_temp.expect(public.api_read_support_link('d337-o')::text, null, 'SP-11 that link is over');
  perform pg_temp.expect(((pg_temp.req()).told_at is not null)::text, 'true', 'SP-11 nobody waits for that');
  -- From somebody who ran it before, one of us can't set it aside without a third proof.
  perform pg_temp.expect(pg_temp.says($q$do $z$ declare v uuid; begin
    delete from support.proofs where kind = 'colleague';
    insert into support.links (token_hash, request_id, kind, email, expires_at) values ('d337-a', pg_temp.r(), 'object', 'admin@d337.local', now() + interval '1 day');
    perform public.api_support_object('d337-a');
    select id into v from support.objections where cleared_at is null;
    perform pg_temp.expect(pg_temp.says(format('select support.clear_objection(''d337-in'', %L, ''Trust me'')', v)),
      'This came from somebody who ran it before. It takes a third proof, or somebody else in support', 'SP-11 alone');
    insert into support.staff (email) values ('omar@d337.local');
    insert into support.passkeys (id, staff_email, public_key) values ('omar', 'omar@d337.local', 'none');
    insert into support.sessions (token_hash, staff_email, passkey_id) values ('omar-in', 'omar@d337.local', 'omar');
    perform pg_temp.expect(pg_temp.says(format('select support.clear_objection(''omar-in'', %L, ''I called her'')', v)), 'did it', 'SP-11 somebody else');
    perform support.record_proof('d337-in', pg_temp.r(), 'number', 'Read the code back');
    perform support.clear_objection('d337-in', v, 'I called her');
    perform pg_temp.expect((pg_temp.req()).told_at::text, null, 'SP-11 the time starts over');
    delete from sent;
    perform pg_temp.serve();
    perform pg_temp.expect((select string_agg(template || ':' || coalesce(email, 'us'), ',' order by template) from sent where template like '%cleared'),
      'alert_cleared:us,alert_cleared:us,objection_cleared:admin@d337.local', 'SP-11 who hears of it');
    perform pg_temp.expect(public.api_support_object(pg_temp.link('objection_cleared', 'admin@d337.local'))::text, 'true', 'SP-11 she says no again');
    perform pg_temp.expect(support.why_not_give_back(pg_temp.req()), 'Somebody objected. Find out who it is first', 'SP-11 and it waits again');
  end $z$ $q$), 'did it', 'SP-11 somebody from before');
  perform pg_temp.expect(pg_temp.says($q$do $z$ begin
    perform pg_temp.expect(public.api_support_object(pg_temp.link('colleague', 'admin@d337.local'))::text, 'true', 'SP-11 a colleague says no');
    perform pg_temp.expect(support.why_not_give_back(pg_temp.req()), 'Somebody objected. Find out who it is first', 'SP-11 and it waits');
  end $z$ $q$), 'did it', 'SP-11 asked and answered no');
end $$;

-- SP-11, without an email. Somebody from before whom no email reaches is asked another way.
create function pg_temp.answer(p_email text, p_answer text, p_reason text default 'I called') returns text language sql as $$
  select pg_temp.says(format('select support.record_answer(''d337-in'', pg_temp.r(), %L, %L, %L)', p_email, p_answer, p_reason));
$$;
do $$
begin
  perform pg_temp.expect(pg_temp.says($q$do $z$ begin
    delete from support.proofs where kind = 'email';
    insert into support.work (request_id, kind, details, done_at) values
      (pg_temp.r(), 'email', '{"template": "asked", "to": "admin@d337.local", "is_old": true, "failed": true}', now()),
      (pg_temp.r(), 'email', '{"template": "asked", "to": "owner@d337.local", "is_old": true, "failed": true}', now()),
      (pg_temp.r(), 'email', '{"template": "asked", "to": "stranger@d337.local", "failed": true}', now());
    perform pg_temp.expect(support.unasked(pg_temp.req())::text, '{admin@d337.local,owner@d337.local}', 'SP-11 the person''s own old address too, and nobody new');
    insert into support.proofs (request_id, kind, strong, user_id) values (pg_temp.r(), 'email', true, 'd3370000-0000-4000-8000-00000000000a');
    perform pg_temp.expect(support.unasked(pg_temp.req())::text, '{admin@d337.local}', 'SP-11 not once they pressed the link there');
    perform pg_temp.expect(pg_temp.says('select support.give_back(''d337-in'', pg_temp.r(), ''Proved'')'), 'Ask whoever no email reaches first', 'SP-11 before that');
    perform pg_temp.expect(support.request('d337-in', pg_temp.r(), false)->'could_vouch'->0->>'no_email', 'true', 'SP-11 no link arrives there');
    perform pg_temp.expect(pg_temp.answer('stranger@d337.local', 'fine'), 'Nobody has to ask them', 'SP-11 somebody else');
    perform pg_temp.expect(pg_temp.answer('stranger@d337.local', 'no'), 'They didn''t run this workspace before that day', 'SP-11 a no from somebody else');
    perform pg_temp.expect(pg_temp.answer('admin@d337.local', 'fine', ' '), 'Say why', 'SP-11 without what she said');
    perform pg_temp.expect(pg_temp.answer('admin@d337.local', null), 'Pick what they said', 'SP-11 no answer');
    perform pg_temp.serve();
    delete from sent;
    perform support.record_answer('d337-in', pg_temp.r(), 'admin@d337.local', 'not_reached', 'No answer on her phone');
    perform pg_temp.serve();
    perform pg_temp.expect((select string_agg(template, ',') from sent), 'alert_answered', 'SP-11 we hear of it');
    perform pg_temp.expect(support.why_not_give_back(pg_temp.req()), null, 'SP-11 after that');
    -- She calls back.
    perform pg_temp.expect(pg_temp.says('do $y$ begin perform support.record_answer(''d337-in'', pg_temp.r(), ''admin@d337.local'', ''no'', ''She never heard of it'');
      perform pg_temp.expect(support.why_not_give_back(pg_temp.req()), ''Somebody objected. Find out who it is first'', ''SP-11 she says no'');
      perform pg_temp.expect(pg_temp.answer(''admin@d337.local'', ''no''), ''Their no is written down already'', ''SP-11 twice''); end $y$'), 'did it', 'SP-11 a no later');
    -- Another email to her that doesn't arrive, after she was asked.
    insert into support.work (request_id, kind, details, done_at) values (pg_temp.r(), 'email', '{"template": "asked", "to": "admin@d337.local", "is_old": true, "failed": true}', now() + interval '1 minute');
    perform pg_temp.expect(support.unasked(pg_temp.req())::text, '{admin@d337.local}', 'SP-11 asked again');
  end $z$ $q$), 'did it', 'SP-11 whom no email reaches');
  -- It went out, and came back from the other side a little later.
  perform pg_temp.expect(pg_temp.says($q$do $z$ begin
    update support.work set done_at = now() where request_id = pg_temp.r() and done_at is null;
    perform pg_temp.expect(support.unasked(pg_temp.req())::text || support.time_to_object(pg_temp.req())::text, '{}24:00:00', 'SP-11 everybody was told');
    insert into public.email_events (email, event, bounce_type, occurred_at) values ('Admin@d337.local', 'bounced', 'Permanent', now() + interval '1 minute');
    perform pg_temp.expect(support.unasked(pg_temp.req())::text || support.time_to_object(pg_temp.req())::text, '{admin@d337.local}72:00:00', 'SP-11 it bounced');
    delete from public.email_events where email = 'Admin@d337.local';
    insert into public.email_suppressions (email, reason, first_seen_at, last_event_at) values ('admin@d337.local', 'hard_bounce', now(), now());
    perform pg_temp.expect(support.unasked(pg_temp.req())::text, '{admin@d337.local}', 'SP-11 no email goes there');
  end $z$ $q$), 'did it', 'SP-11 an email that came back');
end $$;

-- SP-11, a no on the phone. Whoever reads that person's emails can't take it back.
do $$
declare
  v_ask text := $q$select support.ask('d337-in', 'd3370000-0000-4000-8000-000000000001', 'd3370000-0000-4000-8000-00000000000a', 'owner@d337.local', null, now() - interval '4 days', 'Again')$q$;
begin
  perform pg_temp.expect(pg_temp.says(format($q$do $z$ declare v uuid; begin
    perform pg_temp.expect(pg_temp.answer('owner@d337.local', 'no', 'It was not her'), 'did it', 'SP-11 she calls');
    -- After a no by email from there too, because that could be anybody who reads it.
    insert into support.links (token_hash, request_id, kind, email, expires_at) values ('d337-own', pg_temp.r(), 'object', 'owner@d337.local', now() + interval '1 day');
    perform public.api_support_object('d337-own');
    perform pg_temp.expect((support.request('d337-in', pg_temp.r(), false)->'from_before' ? 'owner@d337.local')::text, 'true', 'SP-11 she can still call');
    perform support.record_answer('d337-in', pg_temp.r(), 'owner@d337.local', 'no', 'It was not her');
    perform pg_temp.expect((select count(*)::text from support.objections where request_id = pg_temp.r() and recorded_by is not null), '1', 'SP-11 and that counts more');
    perform support.drop_request('d337-in', pg_temp.r(), 'Not her');
    execute %L;
    update support.objections set made_at = now() - interval '1 day' where request_id = pg_temp.r();
    perform pg_temp.expect(support.step(pg_temp.req()), 'said_no', 'SP-11 it counts for the next request');
    perform pg_temp.expect(support.request('d337-in', pg_temp.r(), false)->'objections'->0->>'said', 'It was not her', 'SP-11 what she said');
    perform support.send_link('d337-in', pg_temp.r(), 'email', null, 'To prove it');
    perform pg_temp.serve();
    perform pg_temp.expect(public.api_support_prove_email(pg_temp.link('email', 'owner@d337.local'))::text, 'true', 'SP-11 the link is pressed');
    perform pg_temp.expect(support.step(pg_temp.req()), 'said_no', 'SP-11 and her no stays');
    perform support.record_proof('d337-in', pg_temp.r(), 'number', 'Read the code back');
    perform support.record_proof('d337-in', pg_temp.r(), 'card', 'Knew the amount');
    perform pg_temp.expect(support.request('d337-in', pg_temp.r(), false)->'objections'->0->>'why_not_clear',
      'This came from somebody who ran it before. It takes a third proof, or somebody else in support', 'SP-11 that link says nothing against her');
    insert into support.objections (request_id, email, is_old, recorded_by) values (pg_temp.r(), 'thief@d337.local', true, 'helga@d337.local') returning id into v;
    perform pg_temp.expect((support.why_not_clear(pg_temp.req(), (select o from support.objections o where o.id = v), 'helga@d337.local') is null)::text, 'false', 'SP-11 nor against another address of hers');
    delete from support.objections where id = v;
    -- She calls once more, and presses the button in an email too.
    perform support.record_answer('d337-in', pg_temp.r(), 'owner@d337.local', 'no', 'Still not her');
    perform pg_temp.expect((select count(*)::text from support.objections where request_id = pg_temp.r()), '1', 'SP-11 once');
    perform pg_temp.expect(pg_temp.answer('owner@d337.local', 'no'), 'Their no is written down already', 'SP-11 and not twice');
    -- Once one of us settled it, the request before doesn't bring it back.
    update support.requests set created_at = now() - interval '2 days' where state = 'dropped';
    update support.objections set cleared_at = now(), cleared_by = 'helga@d337.local' where request_id = pg_temp.r();
    perform support.drop_request('d337-in', pg_temp.r(), 'Once more');
    update support.requests set created_at = now() - interval '1 day' where state = 'dropped' and created_at = now();
    execute %L;
    perform pg_temp.expect((select count(*)::text from support.objections where request_id = pg_temp.r()), '0', 'SP-11 settled stays settled');
  end $z$ $q$, v_ask, v_ask)), 'did it', 'SP-11 a no on the phone');
  -- One by email from the last request is taken back by that person, and we hear of it.
  perform pg_temp.expect(pg_temp.says(format($q$do $z$ begin
    insert into support.objections (request_id, email, is_old) values (pg_temp.r(), 'owner@d337.local', true);
    perform support.drop_request('d337-in', pg_temp.r(), 'Not her');
    execute %L;
    update support.objections set made_at = now() - interval '1 day' where request_id = pg_temp.r();
    perform support.send_link('d337-in', pg_temp.r(), 'email', null, 'To prove it');
    perform pg_temp.serve();
    perform pg_temp.expect(public.api_read_support_link(pg_temp.link('asked', 'owner@d337.local'))->>'objected', 'false', 'SP-11 nobody stopped this one yet');
    delete from sent where template like 'alert%%';
    perform public.api_support_prove_email(pg_temp.link('email', 'owner@d337.local'));
    perform pg_temp.serve();
    perform pg_temp.expect((select string_agg(template, ',') from sent where template like 'alert%%'), 'alert_cleared', 'SP-11 we hear of it');
    perform pg_temp.expect((select string_agg(action, ',') from support.log where request_id = pg_temp.r() and action = 'no_taken_back'), 'no_taken_back', 'SP-11 and it is written down');
    update support.objections set cleared_at = null where request_id = pg_temp.r();
    perform public.api_support_object(pg_temp.link('asked', 'owner@d337.local'));
    perform pg_temp.expect(public.api_read_support_link(pg_temp.link('asked', 'owner@d337.local'))->>'objected', 'true', 'SP-11 or she says it again');
  end $z$ $q$, v_ask)), 'did it', 'SP-11 a no by email');
  -- Somebody else called in her name. She gets an email, signs in and says yes.
  perform pg_temp.expect(pg_temp.says($q$do $z$ declare v uuid; begin
    delete from support.proofs where kind in ('colleague', 'number', 'card');
    perform pg_temp.serve();
    delete from sent;
    perform support.record_answer('d337-in', pg_temp.r(), 'admin@d337.local', 'no', 'Says she is the admin');
    select id into v from support.objections where request_id = pg_temp.r() and cleared_at is null;
    perform pg_temp.serve();
    perform pg_temp.expect((select string_agg(template || ':' || coalesce(email, 'us'), ',' order by template) from sent), 'alert_objected:us,no_written_down:admin@d337.local', 'SP-11 she hears of it');
    perform pg_temp.expect(support.request('d337-in', pg_temp.r(), false)->'could_vouch'->0->>'email', 'admin@d337.local', 'SP-11 she can be asked');
    insert into support.proofs (request_id, kind, recorded_by) values (pg_temp.r(), 'card', 'helga@d337.local');
    perform pg_temp.expect((pg_temp.says(format('select support.clear_objection(''d337-in'', %L, ''Trust me'')', v)) = 'did it')::text, 'false', 'SP-11 not alone');
    perform support.send_link('d337-in', pg_temp.r(), 'colleague', 'd3370000-0000-4000-8000-00000000000b', 'Ask her');
    perform pg_temp.serve();
    perform pg_temp.expect(public.api_support_vouch(pg_temp.link('colleague', 'admin@d337.local'), 'd3370000-0000-4000-8000-00000000000b', 'd3370000-0000-4000-8000-0000000000e2')::text, 'true', 'SP-11 she says yes');
    perform pg_temp.expect(support.step(pg_temp.req()), 'said_no', 'SP-11 one of us looks');
    -- Unless she says no again after that.
    update support.objections set made_at = now() - interval '2 hours' where id = v;
    perform pg_temp.expect(support.says_no(pg_temp.req(), 'admin@d337.local', false)::text, 'false', 'SP-11 she says yes now');
    insert into support.links (token_hash, request_id, kind, email, expires_at) values ('d337-back', pg_temp.r(), 'object', 'admin@d337.local', now() + interval '1 day');
    perform pg_temp.serve();
    delete from sent;
    perform public.api_support_object('d337-back');
    perform pg_temp.serve();
    perform pg_temp.expect((select string_agg(template, ',') from sent), 'alert_objected', 'SP-11 a new no after that');
    perform pg_temp.expect((select (made_at = now())::text from support.objections where id = v), 'true', 'SP-11 and it counts from then');
    delete from support.proofs where kind in ('card', 'second_step');
    perform pg_temp.expect((support.why_not_clear(pg_temp.req(), (select o from support.objections o where o.id = v), 'helga@d337.local') is null)::text, 'false', 'SP-11 not for one of us alone');
    update support.objections set by_link = false where id = v;
    perform support.clear_objection('d337-in', v, 'She never called');
    -- What was written down for her three times takes nothing from her own links.
    insert into support.objections (request_id, email, is_old, recorded_by, cleared_at) select pg_temp.r(), 'admin@d337.local', true, 'helga@d337.local', now() from generate_series(1, 3);
    perform pg_temp.serve();
    perform pg_temp.expect(public.api_support_object(pg_temp.link('objection_cleared', 'admin@d337.local'))::text, 'true', 'SP-11 her own links still work');
  end $z$ $q$), 'did it', 'SP-11 somebody in her name');
  -- Whom we couldn't reach has a day to call back.
  perform pg_temp.expect(pg_temp.says($q$do $z$ begin
    delete from support.proofs where kind in ('second_step', 'colleague');
    insert into support.proofs (request_id, kind, recorded_by) values (pg_temp.r(), 'card', 'helga@d337.local') on conflict do nothing;
    insert into support.work (request_id, kind, details, done_at) values (pg_temp.r(), 'email', '{"template": "asked", "to": "admin@d337.local", "is_old": true, "failed": true}', now() - interval '80 hours');
    update support.work set done_at = now() - interval '80 hours' where request_id = pg_temp.r();
    update support.requests set told_at = now() - interval '80 hours' where id = pg_temp.r();
    perform support.record_answer('d337-in', pg_temp.r(), 'admin@d337.local', 'fine', 'She knows of it');
    perform pg_temp.expect(support.why_not_give_back(pg_temp.req()), null, 'SP-11 she has nothing against it');
    update support.work set done_at = now() + interval '1 minute' where request_id = pg_temp.r() and details ? 'failed';
    perform support.record_answer('d337-in', pg_temp.r(), 'admin@d337.local', 'not_reached', 'No answer');
    perform pg_temp.expect(support.free_at(pg_temp.req())::text, (now() + interval '24 hours')::text, 'SP-11 a day from then');
  end $z$ $q$), 'did it', 'SP-11 a day to call back');
end $$;

-- SP-12. Giving it back: their old address, no password, and nothing of the thief's left.
do $$
begin
  perform pg_temp.serve();
  delete from sent;
  -- Somebody from the crew was made an admin and the backup owner with the taken sign-in.
  update public.company_members set role = 'admin' where user_id = 'd3370000-0000-4000-8000-00000000000c';
  update public.companies set backup_owner_user_id = 'd3370000-0000-4000-8000-00000000000c' where id = 'd3370000-0000-4000-8000-000000000001';
  -- And somebody signed up with the owner's address and never confirmed it.
  insert into auth.users (id, email, created_at) values ('d3370000-0000-4000-8000-00000000000e', 'owner@d337.local', now());
  insert into support.links (token_hash, request_id, kind, email, expires_at) values ('d337-h', pg_temp.r(), 'object', 'helper@d337.local', now() + interval '50 days');
  perform support.give_back('d337-in', pg_temp.r(), 'Proved');
  perform pg_temp.expect(public.api_support_object('d337-h')::text, 'false', 'SP-12 the helper''s link is over');
  perform pg_temp.expect((select m.role::text || coalesce(c.backup_owner_user_id::text, '') from public.company_members m join public.companies c on c.id = m.company_id
    where m.user_id = 'd3370000-0000-4000-8000-00000000000c'), 'member', 'SP-12 who was raised since');
  perform pg_temp.expect((select u.email || '|' || u.encrypted_password || '|' || sign_in.is_banned(u)::text from auth.users u where u.id = 'd3370000-0000-4000-8000-00000000000a'),
    'owner@d337.local||false', 'SP-12 the sign-in');
  perform pg_temp.expect((select count(*)::text from auth.mfa_factors where user_id = 'd3370000-0000-4000-8000-00000000000a'), '0', 'SP-12 the thief''s authenticator');
  perform pg_temp.expect((select string_agg(user_id::text, ',') from public.company_members where company_id = 'd3370000-0000-4000-8000-000000000001' and deactivated_at is not null),
    'd3370000-0000-4000-8000-00000000000d', 'SP-12 the helper is out');
  perform pg_temp.expect((select string_agg(name, ',') from public.api_keys where company_id = 'd3370000-0000-4000-8000-000000000001' and revoked_at is null), 'old', 'SP-12 the new key');
  perform pg_temp.expect(public.workspace_locked('d3370000-0000-4000-8000-000000000001')::text, 'false', 'SP-12 open again');
  perform pg_temp.expect(support.step(pg_temp.req()), 'given_back', 'SP-12 nothing comes next');
  perform pg_temp.expect(pg_temp.opens('b', 'e2'), 'signed out', 'SP-12 everybody signs in anew');
  perform pg_temp.expect((select string_agg(f.email, ',') from public.former_sign_in_emails f where f.user_id = 'd3370000-0000-4000-8000-00000000000a'), null, 'SP-12 the thief''s address is not theirs');
  perform pg_temp.serve();
  perform pg_temp.expect((select string_agg(template || ':' || coalesce(email, 'us'), ',' order by template, email) from sent),
    'alert_given_back:us,given_back:owner@d337.local,given_back_told:admin@d337.local', 'SP-12 who is told');
  perform pg_temp.expect(pg_temp.says($q$select support.give_back('d337-in', pg_temp.r(), 'Again')$q$), 'This request is closed', 'SP-12 twice');
end $$;

-- SP-13. For a week, whoever was told can still stop it, and the workspace is locked again.
do $$
begin
  perform pg_temp.expect(pg_temp.says($q$do $z$ begin
    update support.requests set given_back_at = now() - interval '8 days' where id = pg_temp.r();
    perform pg_temp.expect(public.api_support_object(pg_temp.link('given_back_told', 'admin@d337.local'))::text, 'false', 'SP-13 too late');
  end $z$ $q$), 'did it', 'SP-13 eight days');
  perform pg_temp.expect(public.api_support_object(pg_temp.link('given_back_told', 'admin@d337.local'))::text, 'true', 'SP-13 objecting');
  perform pg_temp.expect(public.workspace_locked('d3370000-0000-4000-8000-000000000001')::text || (pg_temp.req()).state, 'trueopen', 'SP-13 locked again');
  perform pg_temp.expect((pg_temp.req()).told_at::text, null, 'SP-13 the time starts over');
  perform pg_temp.expect((select sign_in.is_banned(u)::text from auth.users u where u.id = 'd3370000-0000-4000-8000-00000000000a'), 'true', 'SP-13 and out');
end $$;

-- SP-14. Giving a request up opens the workspace for whoever had it, and what was about to be
--        erased waits.
do $$
begin
  update public.companies set deleted_at = now() - interval '29 days', purge_after = now() + interval '1 day' where id = 'd3370000-0000-4000-8000-000000000001';
  perform pg_temp.serve();
  delete from sent;
  perform support.drop_request('d337-in', pg_temp.r(), 'It was a mix-up');
  perform pg_temp.expect(public.workspace_locked('d3370000-0000-4000-8000-000000000001')::text, 'false', 'SP-14 open');
  perform pg_temp.expect((select (c.purge_after >= now() + interval '7 days')::text from public.companies c where c.id = 'd3370000-0000-4000-8000-000000000001'), 'true', 'SP-14 a week at least');
  perform pg_temp.expect((select sign_in.is_banned(u)::text from auth.users u where u.id = 'd3370000-0000-4000-8000-00000000000a'), 'false', 'SP-14 can sign in');
  perform pg_temp.serve();
  perform pg_temp.expect((select string_agg(split_part(email, '@', 1), ',' order by email) from sent where template = 'dropped' and details->>'token' is null), 'admin,crew,helper,owner', 'SP-14 who is told');
end $$;

-- SP-15. The second step the account had before spares the wait as well: each code once, and
--        ten tries.
do $$
declare
  v_link text;
begin
  update public.companies set deleted_at = null, purge_after = null where id = 'd3370000-0000-4000-8000-000000000001';
  insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at, secret)
  values ('d3370000-0000-4000-8000-0000000000f3','d3370000-0000-4000-8000-00000000000a','totp','verified', now() - interval '40 days', now(), 'sealed owner');
  perform support.ask('d337-in', 'd3370000-0000-4000-8000-000000000001', 'd3370000-0000-4000-8000-00000000000a', 'owner@d337.local', null, now() - interval '1 day', 'Again');
  update support.requests set created_at = now() + interval '1 second' where state = 'open';
  perform support.send_link('d337-in', pg_temp.r(), 'email', null, 'To prove it');
  perform pg_temp.serve();
  v_link := pg_temp.link('email', 'owner@d337.local');
  perform pg_temp.expect(public.api_support_second_step(v_link)::text, null, 'SP-15 the address first');
  perform public.api_support_prove_email(v_link);
  perform pg_temp.expect(public.api_read_support_link(v_link)->>'second_step', 'true', 'SP-15 the page asks for it');
  perform pg_temp.expect(public.api_support_second_step(v_link)->>'secret', 'sealed owner', 'SP-15 the old one');
  perform pg_temp.expect(public.api_support_prove_second_step(v_link, 'd3370000-0000-4000-8000-0000000000f1', 7)::text, 'false', 'SP-15 another one');
  insert into sign_in.used_steps (factor_id, step) values ('d3370000-0000-4000-8000-0000000000f3', 7);
  perform pg_temp.expect(public.api_support_prove_second_step(v_link, 'd3370000-0000-4000-8000-0000000000f3', 7)::text, 'false', 'SP-15 a used code');
  perform pg_temp.expect(public.api_support_prove_second_step(v_link, 'd3370000-0000-4000-8000-0000000000f3', 8)::text, 'true', 'SP-15 a fresh one');
  perform pg_temp.expect(support.proved(pg_temp.req())::text, 'true', 'SP-15 no wait');
  for i in 2 .. 10 loop perform public.api_support_second_step(v_link); end loop;
  perform pg_temp.expect(public.api_support_second_step(v_link)::text, null, 'SP-15 ten tries');
end $$;

-- SP-16. An account that was deleted comes back at a new address, after the day.
do $$
begin
  delete from support.objections;
  perform support.drop_request('d337-in', pg_temp.r(), 'Start over');
  update auth.users set email = 'gone@account.invalid', banned_until = now() + interval '100 years', encrypted_password = ''
   where id = 'd3370000-0000-4000-8000-00000000000a';
  perform support.ask('d337-in', 'd3370000-0000-4000-8000-000000000001', 'd3370000-0000-4000-8000-00000000000a', 'fresh@d337.local', 'Fresh@d337.local', now() - interval '1 day', 'Deleted');
  update support.requests set created_at = now() + interval '2 seconds' where state = 'open';
  perform pg_temp.serve();
  perform pg_temp.expect(pg_temp.says($q$select support.send_link('d337-in', pg_temp.r(), 'email', null, 'To prove it')$q$), 'We don''t know their old address any more', 'SP-16 no old address');
  perform support.record_proof('d337-in', pg_temp.r(), 'card', 'Card');
  perform support.record_proof('d337-in', pg_temp.r(), 'number', 'Code');
  perform support.lock('d337-in', pg_temp.r(), 'Lock');
  perform pg_temp.serve();
  perform pg_temp.expect(pg_temp.says($q$select support.give_back('d337-in', pg_temp.r(), 'Done')$q$), 'The time for objecting isn''t over yet', 'SP-16 the wait');
  update support.requests set told_at = now() - interval '24 hours' where state = 'open';
  perform pg_temp.expect(pg_temp.says($q$select support.give_back('d337-in', pg_temp.r(), 'Done')$q$), 'The time for objecting isn''t over yet', 'SP-16 three days for a new address');
  update support.requests set told_at = now() - interval '72 hours' where state = 'open';
  perform pg_temp.expect(pg_temp.says($q$select support.give_back('d337-in', pg_temp.r(), 'Done')$q$), 'They haven''t pressed the link at their new address yet', 'SP-16 the new address');
  perform support.send_link('d337-in', pg_temp.r(), 'new', null, 'It went into the junk folder');
  perform pg_temp.serve();
  perform public.api_support_prove_email(pg_temp.link('email', 'fresh@d337.local'));
  perform pg_temp.expect((select string_agg(kind, ',' order by kind) from support.proofs where request_id = pg_temp.r()), 'card,number', 'SP-16 that is no proof');
  update support.requests set told_at = now() - interval '72 hours' where state = 'open';
  perform pg_temp.expect(pg_temp.says($q$do $z$ begin update auth.users set email = 'fresh@d337.local' where id = 'd3370000-0000-4000-8000-00000000000c';
    perform support.give_back('d337-in', pg_temp.r(), 'Done'); end $z$ $q$), 'That address has another account. They delete that one first, or use another address', 'SP-16 somebody else''s address');
  perform support.give_back('d337-in', pg_temp.r(), 'Done');
  perform pg_temp.expect((select u.email || sign_in.is_banned(u)::text from auth.users u where u.id = 'd3370000-0000-4000-8000-00000000000a'), 'fresh@d337.localfalse', 'SP-16 back');
end $$;

-- SP-17. The files of a restore are on the list at once, so that no sweep deletes what names
--        them, and one that isn't found a day later comes off it.
do $$
declare
  v_co constant text := 'd3370000-0000-4000-8000-000000000001';
  v_run constant uuid := 'd3370000-0000-4000-8000-0000000000aa';
  v_work bigint;
  v_bytes bigint;
  i integer;
begin
  insert into restore.runs (id, company_id, back_to, broke_in_at, locked_at, taken_over, state, approved_at)
  values (v_run, v_co::uuid, now() - interval '3 days', now() - interval '2 days', now() - interval '1 day',
          array['d3370000-0000-4000-8000-00000000000a']::uuid[], 'compared', now());
  update support.requests set run_id = v_run where id = pg_temp.r();
  insert into storage.objects (bucket_id, name, metadata, version) values ('attachments', v_co || '/there.jpg', '{"size": 3}', 'v');
  insert into restore.rows (run_id, table_name, key, put) values
    (v_run, 'attachments', 'a', jsonb_build_object('storage_path', v_co || '/there.jpg', 'preview_path', v_co || '/small.jpg')),
    (v_run, 'message_attachments', 'b', jsonb_build_object('storage_path', 'mms-media/' || v_co || '/m/0')),
    (v_run, 'calls', 'c', jsonb_build_object('voicemail_path', v_co || '/call.mp3')),
    (v_run, 'calls', 'd', jsonb_build_object('voicemail_path', null)),
    (v_run, 'attachments', 'e', null),
    (v_run, 'scheduled_messages', 'f', jsonb_build_object('media', jsonb_build_array(jsonb_build_object('storage_path', v_co || '/later/0'))));
  set local session_replication_role = replica;
  update restore.runs set state = 'applied', applied_at = now() where id = v_run;
  set local session_replication_role = origin;
  perform pg_temp.expect((select string_agg(o.bucket_id || ' ' || split_part(o.name, '/', 2), ', ' order by o.bucket_id collate "C", o.name) from storage.objects o
    where o.metadata is null and starts_with(o.name, v_co)), 'attachments small.jpg, mms-media later, mms-media m, voicemails call.mp3', 'SP-17 on the list');
  select w.id into v_work from support.work w where w.kind = 'files' and w.request_id = pg_temp.r();
  perform pg_temp.expect((select string_agg(x->>'kind', '') from jsonb_array_elements(public.api_support_work(100)) x where (x->>'id')::bigint = v_work), 'files', 'SP-17 handed out');
  perform pg_temp.expect(public.api_support_files(v_work)::text, jsonb_build_object('round', 0, 'company_id', v_co, 'files', jsonb_build_array(
    'attachments/' || v_co || '/small.jpg', 'mms-media/' || v_co || '/later/0', 'mms-media/' || v_co || '/m/0', 'voicemails/' || v_co || '/call.mp3'))::text, 'SP-17 asked for');
  -- A page, then nothing more: the next round starts ten minutes later.
  perform public.api_support_files_seen(v_work, '[]', 'mms-media/' || v_co || '/m/0');
  perform pg_temp.expect(jsonb_array_length(public.api_support_files(v_work)->'files')::text, '1', 'SP-17 the next page');
  perform public.api_support_files_seen(v_work, '[]', null);
  perform pg_temp.expect((select (w.details->>'round') || (w.next_at = now() + interval '10 minutes')::text from support.work w where w.id = v_work), '1true', 'SP-17 the next round');
  select t.stored_bytes into v_bytes from public.stored_files_total t;
  perform public.api_support_files_seen(v_work, jsonb_build_array(
    jsonb_build_object('file', 'mms-media/' || v_co || '/m/0', 'size', 5, 'type', 'image/jpeg'),
    jsonb_build_object('file', 'attachments/' || v_co || '/there.jpg', 'size', 900, 'type', 'image/jpeg'),
    jsonb_build_object('file', 'attachments/other/x', 'size', 900, 'type', 'image/jpeg')), 'x');
  perform pg_temp.expect((select (t.stored_bytes - v_bytes)::text from public.stored_files_total t), '5', 'SP-17 counted once');
  for i in 1 .. 3 loop perform public.api_support_files_seen(v_work, '[]', null); end loop;
  perform pg_temp.expect((select count(*)::text from storage.objects o where starts_with(o.name, v_co)), '2', 'SP-17 the rest comes off');
  perform pg_temp.expect(support.request('d337-in', pg_temp.r(), false)->>'files', '{"done": true, "lost": 3, "found": 1}', 'SP-17 what support sees');
  perform pg_temp.expect((select l.details::text from support.log l where l.action = 'files_back'), '{"lost": 3, "found": 1}', 'SP-17 in the log');
end $$;

-- SP-18. Who works there: a link that counts once, and nothing left of somebody who leaves.
do $$
declare
  v_hash constant text := repeat('ab', 32);
  r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role', 'support_portal', 'restore_job'] loop
    perform pg_temp.expect(has_function_privilege(r, 'public.support_staff_link(text, text)', 'execute')::text
      || has_function_privilege(r, 'public.support_staff_leaves(text)', 'execute')
      || has_function_privilege(r, 'public.support_portal_password(text, text)', 'execute'), 'falsefalsefalse', 'SP-18 ' || r);
  end loop;
  perform public.support_staff_link('Omar@d337.local', v_hash);
  perform support.challenge('omar@d337.local', 'n1', v_hash);
  perform support.add_passkey('omar@d337.local', v_hash, 'n1', 'omar-key', 'none', 0);
  perform pg_temp.expect(pg_temp.says(format('select support.challenge(%L, %L, %L)', 'omar@d337.local', 'n2', v_hash)), 'This link has expired. Ask for a new one', 'SP-18 once');
  perform support.challenge('omar@d337.local', 'n3');
  perform support.sign_in('omar@d337.local', 'n3', 'omar-key', 0, 'omar-in', 'd337-portal');
  perform support.waiting('omar-in');
  perform pg_temp.expect(public.support_staff_leaves('omar@d337.local')::text || public.support_staff_leaves('omar@d337.local'), 'truefalse', 'SP-18 leaves');
  perform pg_temp.expect(pg_temp.says('select support.waiting(''omar-in'')'), 'Sign in again', 'SP-18 is out');
  perform pg_temp.expect(pg_temp.says('select support.challenge(''omar@d337.local'', ''n4'')'), 'You don''t work in support', 'SP-18 stays out');
  -- A password in plain words would end up in a log.
  perform pg_temp.expect(pg_temp.says('select public.support_portal_password(''a plain one'', ''x'')'), 'support: that is no SCRAM-SHA-256 verifier', 'SP-18 plain');
  perform public.support_portal_password('SCRAM-SHA-256$4096:' || encode(decode(repeat('ab', 16), 'hex'), 'base64')
    || '$' || encode(decode(repeat('cd', 32), 'hex'), 'base64') || ':' || encode(decode(repeat('ef', 32), 'hex'), 'base64'), v_hash);
  perform pg_temp.expect((select string_agg(p.key_hash, '') || (select count(*) from support.sessions) from support.portal p), v_hash || '0', 'SP-18 a new password signs everybody out');
  insert into support.sessions (token_hash, staff_email, passkey_id) values ('d337-in', 'helga@d337.local', 'd337-key');
end $$;

-- SP-19. The address from before the trouble stays known when a workspace goes to a new one, an
--        email that can't arrive makes everybody wait longer, and a request is kept long enough.
do $$
declare
  q support.requests := pg_temp.req();
begin
  update support.requests set state = 'dropped' where state = 'open';
  update auth.users set email = 'theirs@d337.local' where id = 'd3370000-0000-4000-8000-00000000000b';
  update public.former_sign_in_emails set replaced_at = now() - interval '20 days' where email = 'admin@d337.local';
  perform support.clean_sign_in('d3370000-0000-4000-8000-00000000000b', 'evil@d337.local', now() - interval '10 days', false);
  perform pg_temp.expect(support.email_at('d3370000-0000-4000-8000-00000000000b', now() - interval '10 days'), 'theirs@d337.local', 'SP-19 the address they had');

  insert into support.work (request_id, kind, details, tries, next_at) values (q.id, 'email', '{"template": "asked", "to": "gone@d337.local", "is_old": true}', 10, now());
  perform public.api_support_work(100);
  perform pg_temp.expect(support.request('d337-in', q.id, false)->>'not_reached', '["gone@d337.local"]', 'SP-19 an email that never arrives');
  perform pg_temp.expect(support.time_to_object(q)::text, '72:00:00', 'SP-19 three days');

  update support.requests set state = 'given_back', created_at = now() - interval '200 days', broke_in_at = now() - interval '201 days', given_back_at = now() - interval '3 days' where id = q.id;
  perform public.api_prune_not_me();
  perform pg_temp.expect((select count(*)::text from support.requests where id = q.id), '1', 'SP-19 given back three days ago');
  update support.requests set given_back_at = now() - interval '98 days' where id = q.id;
  perform public.api_prune_not_me();
  perform pg_temp.expect((select count(*)::text from support.requests where id = q.id), '0', 'SP-19 long over');
end $$;

rollback;
