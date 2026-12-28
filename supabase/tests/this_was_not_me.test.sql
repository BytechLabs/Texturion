-- "This wasn't me" (supabase/migrations/20270102030000_this_was_not_me.sql): who is told
-- about a big change, at which address, and what the button does.
--
-- psql-runnable: every test is a DO block that RAISEs EXCEPTION on failure.
-- One transaction, rolled back.

\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email, email_confirmed_at) values
  ('4e000000-0000-4000-8000-00000000000a','owner@notme.local', now()),
  ('4e000000-0000-4000-8000-00000000000b','admin@notme.local', now()),
  ('4e000000-0000-4000-8000-00000000000c','backup@notme.local', now()),
  ('4e000000-0000-4000-8000-00000000000d','member@notme.local', now()),
  ('4e000000-0000-4000-8000-00000000000e','stranger@notme.local', now());

insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at, created_at)
values ('4e000000-0000-4000-8000-000000000001','Not Me Co',
        '4e000000-0000-4000-8000-00000000000a','US','415', now(), now() - interval '90 days');

insert into public.company_members (company_id, user_id, role) values
  ('4e000000-0000-4000-8000-000000000001','4e000000-0000-4000-8000-00000000000a','owner'),
  ('4e000000-0000-4000-8000-000000000001','4e000000-0000-4000-8000-00000000000b','admin'),
  ('4e000000-0000-4000-8000-000000000001','4e000000-0000-4000-8000-00000000000c','member'),
  ('4e000000-0000-4000-8000-000000000001','4e000000-0000-4000-8000-00000000000d','member');
update public.companies set backup_owner_user_id = '4e000000-0000-4000-8000-00000000000c'
 where id = '4e000000-0000-4000-8000-000000000001';

create function pg_temp.told() returns text language sql as $$
  select coalesce(string_agg(split_part(email, '@', 1), ',' order by email), '')
    from public.api_workspace_leaders('4e000000-0000-4000-8000-000000000001')
$$;
create function pg_temp.expect(p_got text, p_want text, p_what text) returns void
language plpgsql as $$
begin
  if p_got is distinct from p_want then
    raise exception '% : got %, wanted %', p_what, p_got, p_want;
  end if;
end $$;

-- NM-1. Nobody who came to run it this week is told. The owner, an admin and the backup
--       owner from before are, and a plain member isn't.
do $$
begin
  perform pg_temp.expect(pg_temp.told(), '', 'NM-1 everybody is new');
  update public.workspace_leaders set since = now() - interval '30 days'
   where company_id = '4e000000-0000-4000-8000-000000000001';
  perform pg_temp.expect(pg_temp.told(), 'admin,backup,owner', 'NM-1 from before');
end $$;

-- NM-2. Making somebody an admin doesn't put them on the list. Taking the role away, and
--       giving it back, takes nobody off it within a week.
do $$
begin
  update public.company_members set role = 'admin'
   where user_id = '4e000000-0000-4000-8000-00000000000d';
  perform pg_temp.expect(pg_temp.told(), 'admin,backup,owner', 'NM-2 a new admin');
  update public.company_members set role = 'member'
   where user_id = '4e000000-0000-4000-8000-00000000000d';
  update public.company_members set role = 'member'
   where user_id = '4e000000-0000-4000-8000-00000000000b';
  perform pg_temp.expect(pg_temp.told(), 'admin,backup,owner', 'NM-2 an admin no more');
  update public.company_members set role = 'admin'
   where user_id = '4e000000-0000-4000-8000-00000000000b';
  perform pg_temp.expect(pg_temp.told(), 'admin,backup,owner', 'NM-2 an admin again');
  update public.companies set backup_owner_user_id = null
   where id = '4e000000-0000-4000-8000-000000000001';
  update public.companies set backup_owner_user_id = '4e000000-0000-4000-8000-00000000000c'
   where id = '4e000000-0000-4000-8000-000000000001';
  perform pg_temp.expect(pg_temp.told(), 'admin,backup,owner', 'NM-2 the backup owner again');

  update public.company_members set role = 'member'
   where user_id = '4e000000-0000-4000-8000-00000000000b';
  update public.workspace_leaders set stopped_at = now() - interval '8 days'
   where user_id = '4e000000-0000-4000-8000-00000000000b';
  perform pg_temp.expect(pg_temp.told(), 'backup,owner', 'NM-2 a week later');
  -- Coming back after that starts the week again.
  update public.company_members set role = 'admin'
   where user_id = '4e000000-0000-4000-8000-00000000000b';
  perform pg_temp.expect(pg_temp.told(), 'backup,owner', 'NM-2 new again');
end $$;

-- NM-3. The email goes to the address from a week ago, however often it changed since.
do $$
declare v_email text;
begin
  update auth.users set email = 'second@notme.local' where id = '4e000000-0000-4000-8000-00000000000a';
  update public.former_sign_in_emails set replaced_at = now() - interval '2 days'
   where user_id = '4e000000-0000-4000-8000-00000000000a';
  update auth.users set email = 'third@notme.local' where id = '4e000000-0000-4000-8000-00000000000a';
  perform pg_temp.expect(pg_temp.told(), 'backup,owner', 'NM-3 the old address');
  update public.former_sign_in_emails set replaced_at = replaced_at - interval '8 days'
   where user_id = '4e000000-0000-4000-8000-00000000000a';
  perform pg_temp.expect(pg_temp.told(), 'backup,third', 'NM-3 a week later');
end $$;

-- NM-4. Losing the ownership, and even the place on the team, keeps the owner told for a week.
do $$
begin
  perform public.apply_ownership('4e000000-0000-4000-8000-000000000001',
                                 '4e000000-0000-4000-8000-00000000000d');
  update public.company_members set deactivated_at = now()
   where user_id = '4e000000-0000-4000-8000-00000000000a';
  -- apply_ownership ends the backup's nomination too.
  perform pg_temp.expect(pg_temp.told(), 'backup,third', 'NM-4 the owner before');
  update public.workspace_leaders set stopped_at = now() - interval '8 days'
   where stopped_at is not null;
  perform pg_temp.expect(pg_temp.told(), '', 'NM-4 a week later');
  update public.workspace_leaders set stopped_at = now() where stopped_at is not null;
end $$;

-- NM-5. In a workspace of three days, whoever ran it from the start is told.
do $$
begin
  insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at)
  values ('4e000000-0000-4000-8000-000000000002','Young Co',
          '4e000000-0000-4000-8000-00000000000e','US','415', now());
  insert into public.company_members (company_id, user_id, role) values
    ('4e000000-0000-4000-8000-000000000002','4e000000-0000-4000-8000-00000000000e','owner');
  perform pg_temp.expect(
    (select string_agg(email, ',') from public.api_workspace_leaders('4e000000-0000-4000-8000-000000000002')),
    'stranger@notme.local', 'NM-5');
end $$;

-- NM-6. The link is kept only as a hash, works once, stops changes for 72 hours and ends a
--       handover. Pressing again adds no time.
do $$
declare
  v_token text;
  v_hash  text;
  v_view  jsonb;
begin
  insert into public.ownership_transfers
    (company_id, kind, from_user_id, to_user_id, initiated_by, ripens_at, expires_at)
  values ('4e000000-0000-4000-8000-000000000001','offer',
          '4e000000-0000-4000-8000-00000000000d','4e000000-0000-4000-8000-00000000000b',
          '4e000000-0000-4000-8000-00000000000d', now(), now() + interval '7 days');

  select token into strict v_token
    from public.api_link_leaders('4e000000-0000-4000-8000-000000000001',
                                 '4e000000-0000-4000-8000-00000000000d', 'many_deleted', true)
   where email = 'third@notme.local';
  perform pg_temp.expect(length(v_token)::text, '43', 'NM-6 256 bits');
  if exists (select 1 from public.not_me_links where token_hash = v_token) then
    raise exception 'NM-6: the link itself was stored';
  end if;
  if exists (select 1 from public.api_link_leaders('4e000000-0000-4000-8000-000000000001',
               '4e000000-0000-4000-8000-00000000000d', 'many_deleted', true)) then
    raise exception 'NM-6: told twice in a day';
  end if;

  v_hash := encode(extensions.digest(v_token, 'sha256'), 'hex');
  v_view := public.api_read_not_me_link(v_hash);
  perform pg_temp.expect(v_view ->> 'company_name', 'Not Me Co', 'NM-6 the page');
  perform pg_temp.expect(v_view ->> 'stopped_until', null, 'NM-6 looking stops nothing');
  if (select changes_stopped_until is not null from public.companies
       where id = '4e000000-0000-4000-8000-000000000001') then
    raise exception 'NM-6: looking stopped something';
  end if;

  v_view := public.api_stop_changes(v_hash);
  perform pg_temp.expect(v_view ->> 'first', 'true', 'NM-6 first press');
  perform pg_temp.expect(
    (select (changes_stopped_until - now())::text from public.companies
      where id = '4e000000-0000-4000-8000-000000000001'), '3 days', 'NM-6 three days');
  if exists (select 1 from public.ownership_transfers
              where company_id = '4e000000-0000-4000-8000-000000000001' and canceled_at is null) then
    raise exception 'NM-6: the handover goes on';
  end if;

  update public.companies set changes_stopped_until = now() + interval '1 hour'
   where id = '4e000000-0000-4000-8000-000000000001';
  update public.not_me_links set used_at = now() - interval '2 days' where token_hash = v_hash;
  v_view := public.api_stop_changes(v_hash);
  perform pg_temp.expect((v_view ->> 'first') || (v_view ->> 'sign_out'), 'falsefalse', 'NM-6 again');
  perform pg_temp.expect(
    (select (changes_stopped_until - now())::text from public.companies
      where id = '4e000000-0000-4000-8000-000000000001'), '01:00:00', 'NM-6 no time added');

  update public.companies set changes_stopped_until = now() - interval '1 second'
   where id = '4e000000-0000-4000-8000-000000000001';
  if public.api_stop_changes(v_hash) is not null then
    raise exception 'NM-6: a used link stopped changes a second time';
  end if;
end $$;

-- NM-7. An old link, a made-up one, and one of a workspace that is erased do nothing.
do $$
declare v_hash text;
begin
  select encode(extensions.digest(token, 'sha256'), 'hex') into strict v_hash
    from public.api_link_leaders('4e000000-0000-4000-8000-000000000001',
                                 '4e000000-0000-4000-8000-00000000000d', 'number_released')
   where email = 'third@notme.local';
  if public.api_stop_changes('made-up') is not null then raise exception 'NM-7: made-up'; end if;
  update public.not_me_links set expires_at = now() where token_hash = v_hash;
  if public.api_stop_changes(v_hash) is not null then raise exception 'NM-7: old'; end if;
  perform public.api_prune_not_me();
  if exists (select 1 from public.not_me_links where token_hash = v_hash) then
    raise exception 'NM-7: an old link is still kept';
  end if;
end $$;

-- NM-8. Deleting an account forgets its old addresses.
do $$
begin
  update auth.users set email = 'fourth@notme.local' where id = '4e000000-0000-4000-8000-00000000000a';
  update auth.users set email = 'gone@account.invalid' where id = '4e000000-0000-4000-8000-00000000000a';
  if exists (select 1 from public.former_sign_in_emails
              where user_id = '4e000000-0000-4000-8000-00000000000a') then
    raise exception 'NM-8: an address outlived its account';
  end if;
  perform pg_temp.expect(pg_temp.told(), 'backup', 'NM-8 nobody is written to there');
end $$;

-- NM-9. A press keeps what was about to go for good as long as changes are stopped, and an
--       erased workspace keeps neither its links nor who ran it.
do $$
declare
  v_co   uuid := '4e000000-0000-4000-8000-000000000002';
  v_hash text;
  v_step jsonb;
begin
  update public.companies set deleted_at = now(), purge_after = now() + interval '1 hour' where id = v_co;
  select encode(extensions.digest(token, 'sha256'), 'hex') into strict v_hash
    from public.api_link_leaders(v_co, '4e000000-0000-4000-8000-00000000000e', 'workspace_closed');
  perform public.api_stop_changes(v_hash);
  if (select purge_after from public.companies where id = v_co) is distinct from now() + interval '72 hours' then
    raise exception 'NM-9: something goes for good while changes are stopped';
  end if;

  update public.companies set purge_after = now() - interval '1 hour' where id = v_co;
  for i in 1..500 loop
    v_step := public.purge_workspace_step(v_co, 500);
    exit when (v_step ->> 'done')::boolean;
  end loop;
  if exists (select 1 from public.not_me_links where company_id = v_co)
     or exists (select 1 from public.workspace_leaders where company_id = v_co) then
    raise exception 'NM-9: something outlived its workspace';
  end if;
end $$;

-- The rest starts from a workspace of its own, whose people have been there for a while.
insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at, created_at)
values ('4e000000-0000-4000-8000-000000000003','Third Co',
        '4e000000-0000-4000-8000-00000000000b','US','415', now(), now() - interval '90 days');
insert into public.company_members (id, company_id, user_id, role, created_at) values
  ('4e000000-0000-4000-8000-0000000000b3','4e000000-0000-4000-8000-000000000003','4e000000-0000-4000-8000-00000000000b','owner', now() - interval '90 days'),
  ('4e000000-0000-4000-8000-0000000000c3','4e000000-0000-4000-8000-000000000003','4e000000-0000-4000-8000-00000000000c','member', now() - interval '90 days'),
  ('4e000000-0000-4000-8000-0000000000d3','4e000000-0000-4000-8000-000000000003','4e000000-0000-4000-8000-00000000000d','admin', now() - interval '90 days'),
  ('4e000000-0000-4000-8000-0000000000e3','4e000000-0000-4000-8000-000000000003','4e000000-0000-4000-8000-00000000000e','member', now() - interval '90 days');
update public.companies set backup_owner_user_id = '4e000000-0000-4000-8000-00000000000c'
 where id = '4e000000-0000-4000-8000-000000000003';
update public.workspace_leaders set since = now() - interval '30 days'
 where company_id = '4e000000-0000-4000-8000-000000000003';

create function pg_temp.link(p_user text, p_event text default 'many_deleted') returns text
language sql as $$
  select encode(extensions.digest(l.token, 'sha256'), 'hex')
    from public.api_link_leaders('4e000000-0000-4000-8000-000000000003',
                                 '4e000000-0000-4000-8000-00000000000b', p_event) l
   where l.user_id = p_user::uuid
$$;
-- Every press below happens for the first time.
create function pg_temp.start_again() returns void language sql as $$
  update public.companies set changes_stopped_until = null
   where id = '4e000000-0000-4000-8000-000000000003';
  delete from public.not_me_links where company_id = '4e000000-0000-4000-8000-000000000003';
  delete from public.ownership_transfers where company_id = '4e000000-0000-4000-8000-000000000003';
$$;

-- NM-10. The first press uses up everybody's links. An admin sent away has a week to press,
--        and as long as anybody when the workspace was taken over.
do $$
declare
  v_admin text := pg_temp.link('4e000000-0000-4000-8000-00000000000d');
  v_owner text := pg_temp.link('4e000000-0000-4000-8000-00000000000b');
  v_taken text := pg_temp.link('4e000000-0000-4000-8000-00000000000d', 'ownership_taken');
begin
  update public.company_members set role = 'member' where id = '4e000000-0000-4000-8000-0000000000d3';
  if public.api_read_not_me_link(v_admin) is null then raise exception 'NM-10: within the week'; end if;
  update public.not_me_links set created_at = now() - interval '8 days';
  if public.api_read_not_me_link(v_admin) is not null then raise exception 'NM-10: after the week'; end if;
  if public.api_read_not_me_link(v_owner) is null then raise exception 'NM-10: the owner'; end if;
  if public.api_read_not_me_link(v_taken) is null then raise exception 'NM-10: taken over'; end if;
  update public.company_members set role = 'admin' where id = '4e000000-0000-4000-8000-0000000000d3';

  perform pg_temp.expect(public.api_stop_changes(v_owner) ->> 'first', 'true', 'NM-10 the first');
  perform pg_temp.expect(public.api_stop_changes(v_admin) ->> 'first', 'false', 'NM-10 the second');
  update public.companies set changes_stopped_until = now()
   where id = '4e000000-0000-4000-8000-000000000003';
  if public.api_stop_changes(v_taken) is not null then
    raise exception 'NM-10: a link nobody pressed stopped changes again';
  end if;
end $$;

-- NM-11. A backup owner's request ends when the owner presses, or the backup owner whose
--        account asked. For an admin it waits as long as changes are stopped.
do $$
declare
  v_co   uuid := '4e000000-0000-4000-8000-000000000003';
  v_who  text;
  v_hash text;
begin
  foreach v_who in array array['b', 'c', 'd'] loop
    perform pg_temp.start_again();
    insert into public.ownership_transfers
      (company_id, kind, from_user_id, to_user_id, initiated_by, ripens_at, expires_at)
    values (v_co, 'claim', '4e000000-0000-4000-8000-00000000000b', '4e000000-0000-4000-8000-00000000000c',
            '4e000000-0000-4000-8000-00000000000c', now() + interval '1 day', now() + interval '8 days');
    v_hash := pg_temp.link('4e000000-0000-4000-8000-00000000000' || v_who, 'ownership_claimed');
    perform public.api_stop_changes(v_hash);
    perform pg_temp.expect(
      (select case when canceled_at is not null then 'ended'
                   else (ripens_at - now())::text || ', ' || (expires_at - ripens_at)::text end
         from public.ownership_transfers where company_id = v_co),
      case v_who when 'd' then '3 days, 7 days' else 'ended' end, 'NM-11 ' || v_who);
  end loop;
end $$;

-- NM-12. A press ends the keys, webhooks, calendar feeds and invites of the last week, and
--        none that are older.
do $$
declare
  v_co   uuid := '4e000000-0000-4000-8000-000000000003';
  v_by   uuid := '4e000000-0000-4000-8000-00000000000b';
  v_view jsonb;
begin
  perform pg_temp.start_again();
  insert into public.api_keys (company_id, name, token_prefix, token_hash, scopes, created_by, created_at) values
    (v_co, 'old', 'lnx_sample1', repeat('a', 64), array['contacts:read'], v_by, now() - interval '30 days'),
    (v_co, 'new', 'lnx_sample2', repeat('b', 64), array['contacts:read'], v_by, now() - interval '2 days');
  insert into public.webhook_endpoints (company_id, url, description, secret, events, created_by, created_at) values
    (v_co, 'https://example.invalid/old', 'old', 'shown once', array['message.received'], v_by, now() - interval '30 days'),
    (v_co, 'https://example.invalid/moved', 'moved', 'shown once', array['message.received'], v_by, now() - interval '30 days'),
    (v_co, 'https://example.invalid/new', 'new', 'shown once', array['message.received'], v_by, now());
  update public.webhook_endpoints set url = 'https://example.invalid/elsewhere' where description = 'moved';
  insert into public.calendar_feed_tokens (company_id, user_id, token_hash, created_at)
  values (v_co, v_by, repeat('c', 64), now() - interval '1 day');
  insert into public.invites (company_id, email, role, invited_by, expires_at)
  values (v_co, 'invited@notme.local', 'admin', v_by, now() + interval '7 days');

  insert into public.calendar_connections
    (company_id, user_id, provider, provider_account_id, selected_calendar_id,
     selected_calendar_name, selected_calendar_timezone, credential_ciphertext, credential_iv,
     credential_key_version, created_at)
  values
    (v_co, v_by, 'google', 'new', 'x', 'x', 'UTC', 'AAECAwQFBgcICQoLDA0ODxAREhM', 'AAECAwQFBgcICQoL', 'v1', now() - interval '1 day'),
    (v_co, '4e000000-0000-4000-8000-00000000000c', 'google', 'old', 'x', 'x', 'UTC', 'AAECAwQFBgcICQoLDA0ODxAREhM', 'AAECAwQFBgcICQoL', 'v1', now() - interval '30 days');

  if public.api_end_new_ways_in(v_co) is not null then
    raise exception 'NM-12: ended without a stop';
  end if;
  perform public.api_stop_changes(pg_temp.link(v_by::text));
  if exists (select 1 from public.company_members
              where company_id = v_co and deactivated_at is null and signed_out_before is null) then
    raise exception 'NM-12: somebody is still signed in';
  end if;
  v_view := public.api_end_new_ways_in(v_co);
  perform pg_temp.expect(v_view::text,
    '{"apps": 0, "invites": 1, "api_keys": 1, "webhooks": 2, "calendars": 1}', 'NM-12 counted');
  if exists (select 1 from public.calendar_connections
              where provider_account_id = 'new' and revoked_at is null and disconnect_cleanup_action is null)
     or not exists (select 1 from public.calendar_connections
              where provider_account_id = 'old' and revoked_at is null and disconnect_cleanup_action is null) then
    raise exception 'NM-12: the wrong calendar was disconnected';
  end if;
  perform pg_temp.expect((select string_agg(name, ',') from public.api_keys
    where company_id = v_co and revoked_at is null), 'old', 'NM-12 keys');
  perform pg_temp.expect((select string_agg(description, ',') from public.webhook_endpoints
    where company_id = v_co and active), 'old', 'NM-12 webhooks');
  if exists (select 1 from public.calendar_feed_tokens where company_id = v_co and revoked_at is null)
     or exists (select 1 from public.invites where company_id = v_co and revoked_at is null) then
    raise exception 'NM-12: a calendar feed or an invite outlived the press';
  end if;
end $$;

-- NM-13. While changes are stopped, only somebody who came this week may be sent away, and
--        only by who ran the workspace before.
do $$
declare
  v_co    uuid := '4e000000-0000-4000-8000-000000000003';
  v_owner uuid := '4e000000-0000-4000-8000-00000000000b';
begin
  update public.companies set changes_stopped_until = now() + interval '70 hours' where id = v_co;
  if public.api_may_send_away(v_co, v_owner, '4e000000-0000-4000-8000-0000000000e3')
     or public.api_may_send_away(v_co, v_owner, '4e000000-0000-4000-8000-0000000000d3') then
    raise exception 'NM-13: somebody from before was sent away';
  end if;

  -- Invited again this week.
  update public.company_members set deactivated_at = now() where id = '4e000000-0000-4000-8000-0000000000e3';
  update public.company_members set deactivated_at = null where id = '4e000000-0000-4000-8000-0000000000e3';
  if not public.api_may_send_away(v_co, v_owner, '4e000000-0000-4000-8000-0000000000e3') then
    raise exception 'NM-13: somebody new could not be sent away';
  end if;
  -- An admin since this week sends nobody away, and goes themselves.
  update public.company_members set role = 'admin' where id = '4e000000-0000-4000-8000-0000000000e3';
  update public.company_members set rejoined_at = now() where id = '4e000000-0000-4000-8000-0000000000c3';
  if public.api_may_send_away(v_co, '4e000000-0000-4000-8000-00000000000e', '4e000000-0000-4000-8000-0000000000c3')
     or public.api_may_send_away(v_co, '4e000000-0000-4000-8000-00000000000e', '4e000000-0000-4000-8000-0000000000b3') then
    raise exception 'NM-13: somebody new sent the others away';
  end if;
  if not public.api_may_send_away(v_co, v_owner, '4e000000-0000-4000-8000-0000000000e3') then
    raise exception 'NM-13: a new admin could not be sent away';
  end if;
end $$;

-- NM-14. Nothing leaves the Trash for good while changes are stopped, and it does after.
do $$
declare v_co uuid := '4e000000-0000-4000-8000-000000000003';
begin
  insert into public.contacts (company_id, phone_e164, deleted_at)
  values (v_co, '+14155557592', now() - interval '40 days');
  if exists (select 1 from public.api_trash_due(1000) where company_id = v_co) then
    raise exception 'NM-14: something went for good';
  end if;
  update public.companies set changes_stopped_until = now() where id = v_co;
  if not exists (select 1 from public.api_trash_due(1000) where company_id = v_co) then
    raise exception 'NM-14: the Trash stays full';
  end if;
  update public.contacts set erasure_started_at = now() where company_id = v_co;
  if not exists (select 1 from public.api_customer_erasures_due(50) where company_id = v_co) then
    raise exception 'NM-14: an erasure is not due';
  end if;
  update public.companies set changes_stopped_until = now() + interval '1 hour' where id = v_co;
  if exists (select 1 from public.api_customer_erasures_due(50) where company_id = v_co) then
    raise exception 'NM-14: a customer was erased';
  end if;
end $$;

-- NM-15. The owner hears that changes are stopped, however new they are. Whoever closed a workspace, or handed one over, keeps their account for three days.
do $$
declare
  v_co    uuid := '4e000000-0000-4000-8000-000000000003';
  v_owner uuid := '4e000000-0000-4000-8000-00000000000b';
begin
  if not exists (select 1 from public.api_account_stays_until(v_owner)) then
    raise exception 'NM-15: an account goes while its team''s changes are stopped';
  end if;
  perform pg_temp.start_again();
  if exists (select 1 from public.api_account_stays_until(v_owner)) then
    raise exception 'NM-15: an account stays without a reason';
  end if;
  update public.companies set deleted_at = now() - interval '1 day' where id = v_co;
  perform pg_temp.expect(
    (select (until - now())::text from public.api_account_stays_until(v_owner)), '2 days', 'NM-15 closed');
  update public.companies set deleted_at = now() - interval '4 days' where id = v_co;
  if exists (select 1 from public.api_account_stays_until(v_owner)) then
    raise exception 'NM-15: an account stays for too long';
  end if;
  update public.companies set deleted_at = null where id = v_co;
  perform pg_temp.start_again();
  insert into public.ownership_transfers
    (company_id, kind, from_user_id, to_user_id, initiated_by, ripens_at, expires_at)
  values (v_co, 'offer', v_owner, '4e000000-0000-4000-8000-00000000000d', v_owner, now(), now() + interval '7 days');
  perform public.api_accept_ownership(v_co, '4e000000-0000-4000-8000-00000000000d');
  if not exists (select 1 from public.api_account_stays_until(v_owner)) then
    raise exception 'NM-15: an account goes right after a handover';
  end if;
  update public.workspace_leaders set since = now() where user_id = '4e000000-0000-4000-8000-00000000000d';
  perform pg_temp.expect(
    (select string_agg(split_part(email, '@', 1), ',' order by email) from public.api_hear_of_a_stop(v_co)),
    'admin,backup,member', 'NM-15 the new owner hears too');
end $$;

-- NM-16. An account that has to stay is deleted later, unless its owner signs in again or
--        changes are stopped meanwhile.
do $$
declare
  v_gone uuid := '4e000000-0000-4000-8000-00000000000a';
  v_back uuid := '4e000000-0000-4000-8000-00000000000b';
  v_held uuid := '4e000000-0000-4000-8000-00000000000c';
begin
  delete from public.ownership_transfers;
  insert into public.account_deletions (user_id, asked_at, due_at) values
    (v_gone, now() - interval '3 days', now()),
    (v_back, now() - interval '3 days', now()),
    (v_held, now() - interval '3 days', now());
  -- Signed out again since, so no sign-in is left to see.
  update auth.users set last_sign_in_at = now() - interval '1 day' where id = v_back;
  update public.companies set changes_stopped_until = now() + interval '1 day'
   where id = '4e000000-0000-4000-8000-000000000003';
  perform pg_temp.expect((select string_agg(u::text, ',') from public.api_account_deletions_due() u),
    v_gone::text, 'NM-16 due');
  if exists (select 1 from public.account_deletions where user_id = v_back) then
    raise exception 'NM-16: somebody who came back loses their account';
  end if;
  perform pg_temp.expect((select (due_at - now())::text from public.account_deletions where user_id = v_held),
    '1 day', 'NM-16 waits');

  update public.companies set owner_user_id = v_gone where id = '4e000000-0000-4000-8000-000000000003';
  if exists (select 1 from public.api_account_deletions_due()) then
    raise exception 'NM-16: an owner loses their account';
  end if;

  -- Both addresses are told, and a press keeps the account.
  perform pg_temp.start_again();
  update auth.users set email = 'new-address@notme.local' where id = v_held;
  perform pg_temp.expect(
    (select string_agg(e, ',' order by e) from public.api_delete_account_later(v_held, now() + interval '3 days') e),
    'backup@notme.local,new-address@notme.local', 'NM-16 both addresses');
  perform public.api_stop_changes(pg_temp.link(v_held::text));
  if exists (select 1 from public.account_deletions where user_id = v_held) then
    raise exception 'NM-16: a press lets the account go';
  end if;
end $$;

rollback;
