-- The server hands live updates on (20261231220000).
-- psql-runnable: every test is a DO block that RAISEs EXCEPTION on failure.

\set ON_ERROR_STOP on

begin;

-- LU-1. Nobody but the server takes updates or asks what somebody may hear.
do $$
declare
  v_open text;
begin
  select string_agg(r || ' ' || f, ', ') into v_open
  from unnest(array['anon', 'authenticated']) as r,
       unnest(array[
         'public.take_live_updates(integer)',
         'public.live_updates_delivered(uuid[])',
         'public.live_topics_allowed(uuid, uuid, text, text[])',
         'public.live_access_moved(uuid, uuid)'
       ]) as f
  where has_function_privilege(r, f, 'execute');
  if v_open is not null then
    raise exception 'LU-1 FAILED: %', v_open;
  end if;
  raise notice 'LU-1 PASSED: only the server reaches the live updates';
end $$;

-- LU-2. An update is taken once, in order, and again if nobody says it arrived.
do $$
declare
  v_first jsonb;
  v_again jsonb;
begin
  delete from realtime.messages;
  delete from public.live_updates_taken;
  perform realtime.send('{"seq": 1}', 'one', 'company:lu', true);
  perform realtime.send('{"seq": 2}', 'two', 'company:lu', true);
  v_first := public.take_live_updates(500);
  if v_first #>> '{0,event}' is distinct from 'one' or v_first #>> '{1,event}' is distinct from 'two'
     or public.take_live_updates(500) is distinct from '[]' then
    raise exception 'LU-2 FAILED: took %', v_first;
  end if;

  update public.live_updates_taken set taken_at = now() - interval '2 minutes';
  v_again := public.take_live_updates(500);
  if v_again is distinct from v_first then
    raise exception 'LU-2 FAILED: % was not taken again, got %', v_first, v_again;
  end if;

  perform public.live_updates_delivered(array(select (u ->> 'id')::uuid from jsonb_array_elements(v_first) u));
  if exists (select 1 from public.live_updates_taken) then
    raise exception 'LU-2 FAILED: a delivered update is still kept';
  end if;

  insert into public.live_updates_taken (topic, event, noticed_at, taken_at, tries)
  values ('company:lu', 'never', now(), now() - interval '2 minutes', 5);
  v_again := public.take_live_updates(500);
  if v_again is distinct from '[]' or exists (select 1 from public.live_updates_taken) then
    raise exception 'LU-2 FAILED: an update nobody can take is tried for ever';
  end if;

  perform realtime.send('{"seq": "soon"}', 'odd', 'company:lu', true);
  perform realtime.send('{"seq": 3}', 'three', 'company:lu', true);
  if jsonb_array_length(public.take_live_updates(500)) <> 2 then
    raise exception 'LU-2 FAILED: one odd update holds up the others';
  end if;
  delete from public.live_updates_taken;
  raise notice 'LU-2 PASSED: an update is taken once, in order, and again until it arrives';
end $$;

create temporary table lu (ann uuid, bob uuid, co uuid, other uuid, session uuid) on commit drop;
insert into lu
values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid());
insert into auth.users (id, email)
select id, id || '@lu.test' from lu, unnest(array[ann, bob]) as id;
insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at)
select co, 'LU one', ann, 'CA', '613', now() from lu
union all select other, 'LU two', bob, 'CA', '613', now() from lu;
insert into public.company_members (company_id, user_id, role)
select co, ann, 'owner'::public.member_role from lu
union all select other, bob, 'owner'::public.member_role from lu;
insert into auth.sessions (id, user_id, created_at, updated_at) select session, ann, now(), now() from lu;

-- What Ann's device may hear with this session and this way of signing in.
create function pg_temp.hears(p_session uuid, p_aal text default 'aal1') returns boolean
language sql as $$
  select public.live_topics_allowed(ann, p_session, p_aal, array['company:' || co])
         = array['company:' || co] from lu
$$;

-- LU-3. A person hears their own workspace and no other.
do $$
declare
  v lu%rowtype;
  v_asked text[];
begin
  select * into v from lu;
  v_asked := array['company:' || v.co, 'company:' || v.other, 'company:' || v.co || ':access',
                   'company:', 'anything', null];
  if public.live_topics_allowed(v.ann, v.session, 'aal1', v_asked)
       is distinct from array['company:' || v.co]
     or public.live_topics_allowed(v.bob, null, 'aal1', v_asked)
       is distinct from array['company:' || v.other]
     or public.live_topics_allowed(gen_random_uuid(), null, 'aal1', v_asked) is distinct from '{}'
     or public.live_topics_allowed(null, null, 'aal2', v_asked) is distinct from '{}' then
    raise exception 'LU-3 FAILED: somebody hears another workspace';
  end if;
  raise notice 'LU-3 PASSED: a person hears their own workspace and no other';
end $$;

-- LU-4. The session and the second step count, as they do for every request.
do $$
declare
  v lu%rowtype;
begin
  select * into v from lu;
  if pg_temp.hears(gen_random_uuid()) then
    raise exception 'LU-4 FAILED: a session that is gone still hears';
  end if;

  update public.company_members set signed_out_before = now() - interval '1 day' where user_id = v.ann;
  if not pg_temp.hears(v.session) then
    raise exception 'LU-4 FAILED: a session newer than the sign-out hears nothing';
  end if;
  update public.company_members set signed_out_before = now() + interval '1 day' where user_id = v.ann;
  if pg_temp.hears(v.session) then
    raise exception 'LU-4 FAILED: a session from before the sign-out still hears';
  end if;
  update public.company_members set signed_out_before = null where user_id = v.ann;

  update public.companies set mfa_required_at = now() - interval '2 days',
                              mfa_grace_until = now() - interval '1 day' where id = v.co;
  if pg_temp.hears(v.session) or not pg_temp.hears(v.session, 'aal2') then
    raise exception 'LU-4 FAILED: the second step the workspace asks for does not count';
  end if;
  update public.companies set mfa_required_at = null, mfa_grace_until = null where id = v.co;

  insert into public.user_sessions (session_id, user_id, client, revoked_at)
  values (v.session, v.ann, 'web', now());
  if pg_temp.hears(v.session) then
    raise exception 'LU-4 FAILED: a device that was signed out still hears';
  end if;
  update public.user_sessions set revoked_at = null where session_id = v.session;
  raise notice 'LU-4 PASSED: the session and the second step count';
end $$;

-- LU-5. Every way somebody's access ends tells the server.
do $$
declare
  v lu%rowtype;
  v_step text;
  v_who uuid;
begin
  select * into v from lu;
  foreach v_step in array array[
    'update public.company_members set role = ''member'' where user_id = $1',
    'update public.company_members set signed_out_before = now() where user_id = $1',
    'update public.user_sessions set revoked_at = now() where user_id = $1',
    'update public.company_members set deactivated_at = now() where user_id = $1',
    'delete from public.company_members where user_id = $1',
    'update public.companies set mfa_required_at = now() where owner_user_id = $1',
    'update public.companies set deleted_at = now() where owner_user_id = $1'
  ] loop
    delete from realtime.messages;
    execute v_step using v.ann;
    v_who := case when v_step like '%public.companies%' then null else v.ann end;
    if not exists (
      select 1 from realtime.messages m
      where m.topic = 'company:' || v.co || ':access' and m.private
        and (m.payload ->> 'user_id')::uuid is not distinct from v_who
    ) then
      raise exception 'LU-5 FAILED: nothing said so after: %', v_step;
    end if;
  end loop;
  raise notice 'LU-5 PASSED: every way access ends tells the server';
end $$;

drop function pg_temp.hears(uuid, text);
rollback;
