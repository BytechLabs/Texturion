-- Reminder and calendar jobs serve every workspace in turn, a calendar link
-- belongs to the member who started it, follows that member's role, and gives
-- its access back when it ends.

\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email) values
  ('cf000000-0000-4000-8000-00000000000a', 'cf-owner@test.local'),
  ('cf000000-0000-4000-8000-00000000000b', 'cf-member@test.local'),
  ('cf000000-0000-4000-8000-00000000000c', 'cf-second@test.local'),
  ('cf000000-0000-4000-8000-00000000000d', 'cf-other-owner@test.local');

insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at, timezone,
   subscription_status, plan)
values
  ('cf000000-0000-4000-8000-0000000000c1', 'Busy Heating',
   'cf000000-0000-4000-8000-00000000000a', 'CA', '780', now(),
   'America/Edmonton', 'active', 'starter'),
  ('cf000000-0000-4000-8000-0000000000c2', 'Quiet Plumbing',
   'cf000000-0000-4000-8000-00000000000d', 'CA', '780', now(),
   'America/Edmonton', 'active', 'starter');

insert into public.company_members (company_id, user_id, role) values
  ('cf000000-0000-4000-8000-0000000000c1', 'cf000000-0000-4000-8000-00000000000a', 'owner'),
  ('cf000000-0000-4000-8000-0000000000c1', 'cf000000-0000-4000-8000-00000000000b', 'member'),
  ('cf000000-0000-4000-8000-0000000000c1', 'cf000000-0000-4000-8000-00000000000c', 'member'),
  ('cf000000-0000-4000-8000-0000000000c2', 'cf000000-0000-4000-8000-00000000000d', 'owner'),
  -- The same member is also in the other workspace.
  ('cf000000-0000-4000-8000-0000000000c2', 'cf000000-0000-4000-8000-00000000000b', 'member');

create or replace function pg_temp.connect(p_company uuid, p_user uuid, p_provider text, p_account text)
returns uuid language sql as $$
  insert into public.calendar_connections (
    company_id, user_id, provider, provider_account_id, selected_calendar_id,
    selected_calendar_timezone, credential_ciphertext, credential_iv,
    credential_key_version, sync_due_at
  ) values (
    p_company, p_user, p_provider, p_account, 'primary', 'America/Edmonton',
    'AQIDBAUGBwgJCgsMDQ4PEBESExQ', 'AQIDBAUGBwgJCgsM', 'v1', now() - interval '1 minute'
  ) returning id
$$;

-- CF-1. Reminders: a share per workspace, most urgent of each first, in the window.
do $$
declare
  v_ids uuid[];
  v_companies uuid[];
begin
  -- Forty tasks due earlier than the quiet workspace's one, and one from years back.
  insert into public.tasks (company_id, title, assigned_user_id, due_at, created_by_user_id)
  select 'cf000000-0000-4000-8000-0000000000c1', 'Busy ' || n,
         'cf000000-0000-4000-8000-00000000000b', now() - make_interval(mins => 100 + n),
         'cf000000-0000-4000-8000-00000000000b'
    from generate_series(1, 40) n;
  insert into public.tasks (company_id, title, assigned_user_id, due_at, created_by_user_id)
  values
    ('cf000000-0000-4000-8000-0000000000c1', 'Ancient',
     'cf000000-0000-4000-8000-00000000000b', now() - interval '5 years',
     'cf000000-0000-4000-8000-00000000000b'),
    ('cf000000-0000-4000-8000-0000000000c2', 'Quiet',
     'cf000000-0000-4000-8000-00000000000d', now() - interval '20 minutes',
     'cf000000-0000-4000-8000-00000000000d');

  select array_agg(n.company_id order by n.ord), array_agg(n.id) into v_companies, v_ids
    from public.api_due_task_notices(
      'due', now() - interval '1 day', now() + interval '30 minutes', 25, 100
    ) with ordinality as n(id, company_id, conversation_id, title, due_at, assigned_user_id, ord)
   where n.company_id in ('cf000000-0000-4000-8000-0000000000c1', 'cf000000-0000-4000-8000-0000000000c2');
  if cardinality(v_ids) is distinct from 26 then
    raise exception 'CF-1 FAILED: expected 25 busy and 1 quiet, got %', cardinality(v_ids);
  end if;
  if not ('cf000000-0000-4000-8000-0000000000c2'::uuid = any (v_companies[1:2])) then
    raise exception 'CF-1 FAILED: the quiet workspace waited behind the busy one';
  end if;
  if exists (select 1 from public.tasks t where t.id = any (v_ids) and t.title = 'Ancient') then
    raise exception 'CF-1 FAILED: a task outside the window was returned';
  end if;
  if (select count(*) from public.api_due_task_notices(
        'overdue', now() - interval '2 hours', now() - interval '15 minutes', 25, 100
      ) n where n.company_id = 'cf000000-0000-4000-8000-0000000000c2') is distinct from 1 then
    raise exception 'CF-1 FAILED: the overdue window missed a task';
  end if;
  -- Booked again for later: the visit is the date to go by, so nobody is told that it is overdue.
  insert into public.task_schedule_blocks(id, company_id, task_id, assignee_id, starts_at, ends_at)
    select gen_random_uuid(), n.company_id, n.id, n.assigned_user_id, now() + interval '1 day', now() + interval '25 hours'
      from public.api_due_task_notices('overdue', now() - interval '2 hours', now() - interval '15 minutes', 25, 100) n
     where n.company_id = 'cf000000-0000-4000-8000-0000000000c2';
  if exists (select 1 from public.api_due_task_notices(
        'overdue', now() - interval '2 hours', now() - interval '15 minutes', 25, 100
      ) n where n.company_id = 'cf000000-0000-4000-8000-0000000000c2') then
    raise exception 'CF-1 FAILED: a task that is booked again is overdue';
  end if;
  raise notice 'CF-1 PASSED: each workspace gets its share of a reminder run';
end $$;

-- CF-2. Calendar reads take one from every workspace before a second from any.
do $$
declare
  v_companies uuid[];
begin
  perform pg_temp.connect('cf000000-0000-4000-8000-0000000000c1', 'cf000000-0000-4000-8000-00000000000a', 'google', 'a@test.local');
  perform pg_temp.connect('cf000000-0000-4000-8000-0000000000c1', 'cf000000-0000-4000-8000-00000000000b', 'google', 'b@test.local');
  perform pg_temp.connect('cf000000-0000-4000-8000-0000000000c1', 'cf000000-0000-4000-8000-00000000000c', 'microsoft', 'c@test.local');
  perform pg_temp.connect('cf000000-0000-4000-8000-0000000000c2', 'cf000000-0000-4000-8000-00000000000d', 'google', 'd@test.local');
  update public.calendar_connections set sync_due_at = now() - interval '1 hour'
   where company_id = 'cf000000-0000-4000-8000-0000000000c1';

  select array_agg(c.company_id) into v_companies
    from public.api_claim_due_calendar_pulls('cf-worker', 2, 120) c;
  if cardinality(v_companies) is distinct from 2
     or not v_companies @> array['cf000000-0000-4000-8000-0000000000c2'::uuid] then
    raise exception 'CF-2 FAILED: one workspace took the whole claim: %', v_companies;
  end if;
  raise notice 'CF-2 PASSED: calendar reads take turns between workspaces';
end $$;

-- CF-3. Only the member who started a connection can finish it, once.
do $$
declare
  v jsonb;
  v_owner uuid := 'cf000000-0000-4000-8000-00000000000a';
  v_member uuid := 'cf000000-0000-4000-8000-00000000000b';
  v_c1 uuid := 'cf000000-0000-4000-8000-0000000000c1';
  v_c2 uuid := 'cf000000-0000-4000-8000-0000000000c2';
begin
  perform public.api_create_calendar_oauth_state(
    v_c1, v_member, 'google', repeat('a', 64),
    'AAECAwQFBgcICQoLDA0ODxAREhM', 'AAECAwQFBgcICQoL', 'v1',
    'https://api.test/calendar/google/callback', '/settings', now() + interval '10 minutes'
  );
  if public.api_take_calendar_oauth_state(v_c1, v_owner, 'google', repeat('a', 64))->>'outcome' is distinct from 'invalid' then
    raise exception 'CF-3 FAILED: another member finished it';
  end if;
  if public.api_take_calendar_oauth_state(v_c2, v_member, 'google', repeat('a', 64))->>'outcome' is distinct from 'invalid' then
    raise exception 'CF-3 FAILED: it was finished in another workspace';
  end if;
  if public.api_take_calendar_oauth_state(v_c1, v_member, 'microsoft', repeat('a', 64))->>'outcome' is distinct from 'invalid' then
    raise exception 'CF-3 FAILED: it was finished for another provider';
  end if;
  v := public.api_take_calendar_oauth_state(v_c1, v_member, 'google', repeat('a', 64));
  if v->>'outcome' is distinct from 'consumed' or (v->'state'->>'user_id')::uuid is distinct from v_member then
    raise exception 'CF-3 FAILED: the member who started could not finish: %', v;
  end if;
  if public.api_take_calendar_oauth_state(v_c1, v_member, 'google', repeat('a', 64))->>'outcome' is distinct from 'invalid' then
    raise exception 'CF-3 FAILED: it was finished twice';
  end if;

  perform public.api_create_calendar_oauth_state(
    v_c2, v_member, 'google', repeat('b', 64),
    'AAECAwQFBgcICQoLDA0ODxAREhM', 'AAECAwQFBgcICQoL', 'v1',
    'https://api.test/calendar/google/callback', '/settings', now() + interval '10 minutes'
  );
  update public.company_members set role = 'read_only'
   where company_id = v_c2 and user_id = v_member;
  if public.api_take_calendar_oauth_state(v_c2, v_member, 'google', repeat('b', 64))->>'outcome' is distinct from 'invalid' then
    raise exception 'CF-3 FAILED: a member who may no longer edit tasks finished it';
  end if;
  delete from public.oauth_states where user_id = v_member;
  raise notice 'CF-3 PASSED: a connection is finished once, by the member who started it';
end $$;

-- CF-4. A role that cannot edit tasks ends the calendar, and no change gets in.
do $$
declare
  v_member uuid := 'cf000000-0000-4000-8000-00000000000b';
  v_second uuid := 'cf000000-0000-4000-8000-00000000000c';
  v_c1 uuid := 'cf000000-0000-4000-8000-0000000000c1';
  v_conn public.calendar_connections%rowtype;
begin
  update public.company_members set role = 'admin' where company_id = v_c1 and user_id = v_member;
  select * into v_conn from public.calendar_connections where company_id = v_c1 and user_id = v_member;
  if v_conn.status is distinct from 'active' then
    raise exception 'CF-4 FAILED: a role that still edits tasks ended the calendar';
  end if;

  update public.company_members set role = 'read_only' where company_id = v_c1 and user_id = v_member;
  select * into v_conn from public.calendar_connections where company_id = v_c1 and user_id = v_member;
  if v_conn.status not in ('disconnected', 'revoked') then
    raise exception 'CF-4 FAILED: the calendar stayed % after the change', v_conn.status;
  end if;

  -- The check itself, for a connection whose role changed without the trigger.
  select * into v_conn from public.calendar_connections where company_id = v_c1 and user_id = v_second;
  update public.calendar_connections
     set pull_lease_owner = 'cf-worker', pull_lease_expires_at = now() + interval '2 minutes'
   where id = v_conn.id
  returning * into v_conn;
  if public.calendar_sync_mutation_lease_outcome(
       v_c1, v_conn.id, null, 'cf-worker', v_conn.pull_generation, null, null
     ) is distinct from 'current' then
    raise exception 'CF-4 FAILED: a member who edits tasks was refused';
  end if;
  alter table public.company_members disable trigger user;
  update public.company_members set role = 'read_only' where company_id = v_c1 and user_id = v_second;
  alter table public.company_members enable trigger user;
  if public.calendar_sync_mutation_lease_outcome(
       v_c1, v_conn.id, null, 'cf-worker', v_conn.pull_generation, null, null
     ) is distinct from 'disconnected' then
    raise exception 'CF-4 FAILED: a change was accepted for a read-only member';
  end if;

  -- A role that cannot read tasks also loses the text copied to the calendar.
  insert into public.webhook_subscriptions (
    company_id, connection_id, provider_subscription_id, provider_calendar_id,
    client_state_hash, expires_at
  ) values (v_c1, v_conn.id, 'cf-role-watch', 'primary', repeat('9', 64), now() + interval '1 day');
  update public.company_members set role = 'bookkeeper' where company_id = v_c1 and user_id = v_second;
  if not exists (
    select 1 from public.calendar_connections
     where id = v_conn.id and status = 'disconnected' and disconnect_cleanup_action = 'scrub'
  ) then
    raise exception 'CF-4 FAILED: the copied task text was kept';
  end if;
  raise notice 'CF-4 PASSED: a calendar follows its member''s role';
end $$;

-- CF-5. A finished disconnect leaves Google one thing to be told.
do $$
declare
  v_member uuid := 'cf000000-0000-4000-8000-00000000000b';
  v_c1 uuid := 'cf000000-0000-4000-8000-0000000000c1';
  v_google uuid;
  v_microsoft uuid;
  v_live uuid;
  v_row record;
begin
  -- CF-4 ended this one. It had no events or watch, so it is already final.
  select id into v_google from public.calendar_connections
   where company_id = v_c1 and user_id = v_member and revoked_at is not null and credential_ciphertext is null;
  if v_google is null
     or not exists (select 1 from public.calendar_grant_revocations where connection_id = v_google) then
    raise exception 'CF-5 FAILED: ending a Google calendar queued nothing';
  end if;

  select id into v_microsoft from public.calendar_connections
   where company_id = v_c1 and provider = 'microsoft';
  perform public.calendar_begin_connection_disconnect(v_microsoft, 'unlink');
  if exists (select 1 from public.calendar_grant_revocations where connection_id = v_microsoft) then
    raise exception 'CF-5 FAILED: a Microsoft calendar queued a request Microsoft does not have';
  end if;

  -- Connecting again right now: wait to see which account.
  insert into public.oauth_states (
    company_id, user_id, provider, state_hash, verifier_ciphertext, verifier_iv,
    verifier_key_version, redirect_uri, expires_at
  ) values (
    v_c1, v_member, 'google', repeat('c', 64), 'AAECAwQFBgcICQoLDA0ODxAREhM',
    'AAECAwQFBgcICQoL', 'v1', 'https://api.test/calendar/google/callback',
    now() + interval '10 minutes'
  );
  if exists (select 1 from public.api_claim_calendar_grant_revocations('cf-worker', 25, 120) g
              where g.connection_id = v_google) then
    raise exception 'CF-5 FAILED: access was returned while the member was connecting again';
  end if;
  delete from public.oauth_states where user_id = v_member;

  select * into v_row from public.api_claim_calendar_grant_revocations('cf-worker', 25, 120) g
   where g.connection_id = v_google;
  if v_row.attempts is distinct from 1 or v_row.credential_ciphertext is null
     or v_row.user_id is distinct from v_member then
    raise exception 'CF-5 FAILED: claim returned %', v_row;
  end if;
  if exists (select 1 from public.api_claim_calendar_grant_revocations('cf-other', 25, 120) g
              where g.connection_id = v_google) then
    raise exception 'CF-5 FAILED: two runs claimed the same row';
  end if;

  -- The same Google account connected elsewhere owns the access now.
  update public.calendar_grant_revocations set lease_owner = null, lease_expires_at = null
   where connection_id = v_google;
  v_live := pg_temp.connect(
    'cf000000-0000-4000-8000-0000000000c2', v_member, 'google',
    (select provider_account_id from public.calendar_connections where id = v_google)
  );
  if exists (select 1 from public.api_claim_calendar_grant_revocations('cf-worker', 25, 120) g
              where g.connection_id = v_google) then
    raise exception 'CF-5 FAILED: access still in use was claimed';
  end if;
  if exists (select 1 from public.calendar_grant_revocations where connection_id = v_google) then
    raise exception 'CF-5 FAILED: access still in use was going to be returned';
  end if;
  if has_table_privilege('authenticated', 'public.calendar_grant_revocations', 'SELECT')
     or has_table_privilege('anon', 'public.calendar_grant_revocations', 'SELECT') then
    raise exception 'CF-5 FAILED: members can read stored credentials';
  end if;
  raise notice 'CF-5 PASSED: ending a Google calendar gives its access back once';
end $$;

-- CF-6. A delivery of notices is one call, and a page of changes is one lookup.
do $$
declare
  v jsonb;
  v_conn uuid;
begin
  select id into v_conn from public.calendar_connections
   where company_id = 'cf000000-0000-4000-8000-0000000000c2'
     and user_id = 'cf000000-0000-4000-8000-00000000000d';
  insert into public.webhook_subscriptions (
    company_id, connection_id, provider_subscription_id, provider_calendar_id,
    client_state_hash, expires_at
  ) values (
    'cf000000-0000-4000-8000-0000000000c2', v_conn, 'cf-watch', 'primary',
    repeat('e', 64), now() + interval '1 day'
  );
  v := public.api_request_calendar_pulls('google', jsonb_build_array(
    jsonb_build_object('subscription_id', 'cf-watch', 'resource_id', null, 'client_state_hash', repeat('e', 64)),
    jsonb_build_object('subscription_id', 'cf-unknown', 'resource_id', null, 'client_state_hash', repeat('e', 64))
  ));
  if v is distinct from '{"requested": 2, "queued": 1}'::jsonb then
    raise exception 'CF-6 FAILED: batch answered %', v;
  end if;

  insert into public.task_calendar_links (
    company_id, connection_id, task_id, provider_event_id, provider_instance_id,
    base_snapshot, link_state, unlinked_at
  )
  select t.company_id, v_conn, t.id, 'event-' || t.title, 'event-' || t.title,
         public.calendar_snapshot_from_fields(
           now(), now() + interval '1 hour', 'America/Edmonton', t.title, ''
         ), 'active', null
    from public.tasks t where t.title = 'Quiet';
  if (select count(*) from public.api_calendar_links_for_events(
        'cf000000-0000-4000-8000-0000000000c2', v_conn, array['event-Quiet', 'somebody-elses']
      )) is distinct from 1
     or exists (select 1 from public.api_calendar_links_for_events(
        'cf000000-0000-4000-8000-0000000000c1', v_conn, array['event-Quiet'])) then
    raise exception 'CF-6 FAILED: the page lookup is wrong';
  end if;
  raise notice 'CF-6 PASSED: notices and changes are read in one call each';
end $$;

-- CF-7. A closed workspace's next erasure try is its date, or the later retry.
do $$
declare
  v_c1 uuid := 'cf000000-0000-4000-8000-0000000000c1';
begin
  if (select purge_due_at from public.companies where id = v_c1) is not null then
    raise exception 'CF-7 FAILED: an open workspace has an erasure date';
  end if;
  update public.companies set purge_retry_at = now() + interval '2 days' where id = v_c1;
  if (select purge_due_at from public.companies where id = v_c1) is not null then
    raise exception 'CF-7 FAILED: a retry date alone scheduled an erasure';
  end if;
  update public.companies set deleted_at = now() - interval '31 days', purge_after = now() - interval '1 day'
   where id = v_c1;
  if (select purge_due_at from public.companies where id = v_c1) is distinct from now() + interval '2 days' then
    raise exception 'CF-7 FAILED: the retry date was ignored';
  end if;
  update public.companies set purge_after = now() + interval '30 days' where id = v_c1;
  if (select purge_due_at from public.companies where id = v_c1) is distinct from now() + interval '30 days' then
    raise exception 'CF-7 FAILED: an old retry date brought an erasure forward';
  end if;
  raise notice 'CF-7 PASSED: an erasure that did not finish waits its turn';
end $$;

rollback;

\echo 'calendar_shares_and_follows_people.test.sql: CF-1..CF-7 PASSED'
