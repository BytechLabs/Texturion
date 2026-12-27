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
         'public.return_live_updates(jsonb)',
         'public.live_topics_allowed(uuid, text[])'
       ]) as f
  where has_function_privilege(r, f, 'execute');
  if v_open is not null then
    raise exception 'LU-1 FAILED: %', v_open;
  end if;
  raise notice 'LU-1 PASSED: only the server reaches the live updates';
end $$;

-- LU-2. An update is taken once, in order, and can be put back.
do $$
declare
  v_first jsonb;
  v_again jsonb;
begin
  delete from realtime.messages;
  perform realtime.send('{"seq": 1}', 'one', 'company:lu', true);
  perform realtime.send('{"seq": 2}', 'two', 'company:lu', true);
  v_first := public.take_live_updates(500);
  if v_first #>> '{0,event}' is distinct from 'one' or v_first #>> '{1,event}' is distinct from 'two'
     or public.take_live_updates(500) is distinct from '[]' then
    raise exception 'LU-2 FAILED: took %', v_first;
  end if;
  perform public.return_live_updates(v_first);
  v_again := public.take_live_updates(500);
  if v_again is distinct from v_first then
    raise exception 'LU-2 FAILED: put back %, got %', v_first, v_again;
  end if;
  raise notice 'LU-2 PASSED: an update is taken once, in order, and can be put back';
end $$;

-- LU-3. A person hears their own workspace and no other.
do $$
declare
  v_ann uuid := gen_random_uuid();
  v_bob uuid := gen_random_uuid();
  v_co uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_asked text[];
begin
  insert into auth.users (id, email) values (v_ann, v_ann || '@lu.test'), (v_bob, v_bob || '@lu.test');
  insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at)
  values (v_co, 'LU one', v_ann, 'CA', '613', now()), (v_other, 'LU two', v_bob, 'CA', '613', now());
  insert into public.company_members (company_id, user_id, role)
  values (v_co, v_ann, 'owner'), (v_other, v_bob, 'owner');

  v_asked := array['company:' || v_co, 'company:' || v_other, 'company:', 'anything', null];
  if public.live_topics_allowed(v_ann, v_asked) is distinct from array['company:' || v_co]
     or public.live_topics_allowed(v_bob, v_asked) is distinct from array['company:' || v_other]
     or public.live_topics_allowed(gen_random_uuid(), v_asked) is distinct from '{}'
     or public.live_topics_allowed(null, v_asked) is distinct from '{}' then
    raise exception 'LU-3 FAILED: somebody hears another workspace';
  end if;
  raise notice 'LU-3 PASSED: a person hears their own workspace and no other';
end $$;

rollback;
