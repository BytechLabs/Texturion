-- Lou's proposals: written down for one person, pressed once, by that person.
--
--   LQ-1  nobody but the server reaches the table or its functions
--   LQ-2  a proposal is written only for somebody in the workspace now, one to
--         ten at a time, to wait a stated while
--   LQ-3  a row that is not a proposal refuses the whole answer's worth
--   LQ-4  the press hands a proposal over once, to its own person, in its own
--         workspace, while it waits
--   LQ-5  only a pressed proposal is finished, once, and says how it went
--   LQ-6  a person sees and dismisses only their own waiting proposals
--   LQ-7  a person never has more than a hundred waiting
--   LQ-8  one press covers the changes of a set that stay inside the crew, and
--         nothing else of it
--   LQ-9  what a person pressed is put back once, by them, for a day, and only a
--         change inside the crew has a way back
--   LQ-10 a proposal is gone a month after it was written, and what it held when
--         it was written comes back with the press
--   LQ-11 the sweep removes what is a month old in every workspace, and nothing
--         younger
--   LQ-12 erasing or removing a customer removes their workspace's proposals,
--         and no other workspace's
--   LQ-13 closing a workspace removes its proposals
--   LQ-14 a record deleted for good takes what was proposed before it went to
--         the Trash, and leaves what was proposed since
--   LQ-15 every table whose records are deleted for good is covered
--   LQ-16 a workspace under a legal hold keeps its proposals
--   LQ-17 a set is answered in the order it was given, a proposal keeps what
--         its card says beside the request, and none is written without the
--         mark of what its person was shown
--   LQ-18 one press for a set names the proposals its person was shown, and
--         runs none unless they are exactly the ones that wait. Nobody who
--         left the workspace presses or puts back

\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email, encrypted_password, email_confirmed_at,
                        created_at, updated_at, aud, role)
values ('22000000-0000-4000-8000-000000000001', 'lou-proposals-1@test.local', '', now(), now(), now(), 'authenticated', 'authenticated'),
       ('22000000-0000-4000-8000-000000000002', 'lou-proposals-2@test.local', '', now(), now(), now(), 'authenticated', 'authenticated'),
       ('22000000-0000-4000-8000-000000000003', 'lou-proposals-3@test.local', '', now(), now(), now(), 'authenticated', 'authenticated')
on conflict (id) do nothing;

insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at,
   subscription_status, plan)
values ('22000000-0000-4000-8000-0000000000a1', 'Sample Plumbing',
        '22000000-0000-4000-8000-000000000001', 'US', '212', now(), 'active', 'pro'),
       ('22000000-0000-4000-8000-0000000000b1', 'Sample Roofing',
        '22000000-0000-4000-8000-000000000001', 'US', '213', now(), 'active', 'pro');

-- One is the owner of both. Two is a member of Plumbing. Three has left Plumbing.
insert into public.company_members (company_id, user_id, role, deactivated_at)
values ('22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000001', 'owner', null),
       ('22000000-0000-4000-8000-0000000000b1', '22000000-0000-4000-8000-000000000001', 'owner', null),
       ('22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', 'member', null),
       ('22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000003', 'member', now());

-- One request, each time another: the same request asked for again takes the place of the one that waited (LQ-17).
create temporary sequence lou_asked;
create function pg_temp.one(p_why text default 'because') returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object(
    'op', 'PATCH /v1/tasks/:id',
    'ids', jsonb_build_object('id', '22000000-0000-4000-8000-0000000000f1'),
    'body', jsonb_build_object('title', 'Fix the tap'),
    'query', jsonb_build_object('asked', nextval('pg_temp.lou_asked')),
    'press', 'crew_change',
    'reaches', jsonb_build_array(),
    'saw', repeat('0', 64),
    'why', p_why));
$$;

-- The changes of a set that one press covers and that wait, as a screen would name them.
create function pg_temp.crew(p_set uuid) returns uuid[] language sql as $$
  select coalesce(array_agg(p.id order by p.place), '{}')
    from lou_private.proposals p
   where p.set_id = p_set and p.status = 'waiting' and p.press = 'crew_change' and p.reaches = '{}';
$$;

-- LQ-1
do $$
declare
  f text;
  r text;
  fns text[] := array[
    'public.api_lou_propose(uuid, uuid, jsonb, integer)',
    'public.api_lou_proposals_waiting(uuid, uuid)',
    'public.api_lou_press(uuid, uuid, uuid)',
    'public.api_lou_press_set(uuid, uuid, uuid, uuid[])',
    'public.api_lou_pressed(uuid, uuid, integer, jsonb)',
    'public.api_lou_dismiss(uuid, uuid, uuid)',
    'public.api_lou_undo(uuid, uuid, uuid)',
    'public.api_lou_undone(uuid, uuid, integer)',
    'public.api_lou_sweep_proposals()'
  ];
begin
  -- Nobody at all calls what only a trigger runs.
  foreach f in array array['lou_private.proposals_leave_with_customer()', 'lou_private.proposals_leave_with_record()',
                           'lou_private.proposals_leave_with_workspace()'] loop
    foreach r in array array['anon', 'authenticated', 'lou_reader', 'service_role'] loop
      if has_function_privilege(r, f, 'EXECUTE') then
        raise exception 'LQ-1: % can run %', r, f;
      end if;
    end loop;
    if (select proconfig from pg_proc where oid = f::regprocedure) is distinct from array['search_path=""'] then
      raise exception 'LQ-1: % is not fenced to its own search path', f;
    end if;
  end loop;
  foreach r in array array['anon', 'authenticated', 'lou_reader'] loop
    if has_table_privilege(r, 'lou_private.proposals', 'SELECT, INSERT, UPDATE, DELETE') then
      raise exception 'LQ-1: % can reach lou_private.proposals', r;
    end if;
    foreach f in array fns loop
      if has_function_privilege(r, f, 'EXECUTE') then
        raise exception 'LQ-1: % can run %', r, f;
      end if;
    end loop;
  end loop;
  foreach f in array fns loop
    if has_function_privilege('service_role', f, 'EXECUTE') is distinct from true then
      raise exception 'LQ-1: the server cannot run %', f;
    end if;
    if (select prosecdef from pg_proc where oid = f::regprocedure) is distinct from true
       or (select proconfig from pg_proc where oid = f::regprocedure) is distinct from array['search_path=""'] then
      raise exception 'LQ-1: % is not fenced to its own search path', f;
    end if;
  end loop;
  if (select relrowsecurity from pg_class where oid = 'lou_private.proposals'::regclass) is distinct from true then
    raise exception 'LQ-1: lou_private.proposals has no row security';
  end if;
end $$;

-- LQ-2
do $$
declare
  t record;
  v_raised boolean;
  v_user uuid;
  v_minutes integer;
  v_rows jsonb;
begin
  select * into t from public.api_lou_propose(
    '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', pg_temp.one(), 30);
  if t.id is null or t.set_id is null then
    raise exception 'LQ-2: a proposal for a member was not written';
  end if;
  if (select count(*) from lou_private.proposals p
       where p.id = t.id and p.status = 'waiting' and p.user_id = '22000000-0000-4000-8000-000000000002'
         and p.expires_at > now() + interval '29 minutes' and p.expires_at <= now() + interval '30 minutes'
         and p.body = '{"title":"Fix the tap"}'::jsonb and p.press = 'crew_change') is distinct from 1::bigint then
    raise exception 'LQ-2: the proposal was not written as it was given';
  end if;

  -- Somebody who left, somebody of another workspace, and nobody.
  foreach v_user in array array[
    '22000000-0000-4000-8000-000000000003', '22000000-0000-4000-8000-0000000000ff', null]::uuid[] loop
    v_raised := false;
    begin
      perform public.api_lou_propose('22000000-0000-4000-8000-0000000000a1', v_user, pg_temp.one(), 30);
    exception when others then
      v_raised := true;
    end;
    if v_raised is distinct from true then
      raise exception 'LQ-2: a proposal was written for %', v_user;
    end if;
  end loop;
  v_raised := false;
  begin
    perform public.api_lou_propose(
      '22000000-0000-4000-8000-0000000000b1', '22000000-0000-4000-8000-000000000002', pg_temp.one(), 30);
  exception when others then
    v_raised := true;
  end;
  if v_raised is distinct from true then
    raise exception 'LQ-2: a proposal was written in a workspace its person is not in';
  end if;

  foreach v_minutes in array array[0, -5, 61, 100000, null]::integer[] loop
    v_raised := false;
    begin
      perform public.api_lou_propose(
        '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', pg_temp.one(), v_minutes);
    exception when others then
      v_raised := true;
    end;
    if v_raised is distinct from true then
      raise exception 'LQ-2: a proposal may wait % minutes', v_minutes;
    end if;
  end loop;

  foreach v_rows in array array[
    '[]'::jsonb, 'null'::jsonb, '{}'::jsonb, '"x"'::jsonb,
    (select jsonb_agg(pg_temp.one() -> 0) from generate_series(1, 51))] loop
    v_raised := false;
    begin
      perform public.api_lou_propose(
        '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', v_rows, 30);
    exception when others then
      v_raised := true;
    end;
    if v_raised is distinct from true then
      raise exception 'LQ-2: % rows were taken', left(v_rows::text, 40);
    end if;
  end loop;
  v_raised := false;
  begin
    perform public.api_lou_propose(
      '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', null, 30);
  exception when others then
    v_raised := true;
  end;
  if v_raised is distinct from true then
    raise exception 'LQ-2: no rows at all were taken';
  end if;
end $$;

-- LQ-3
do $$
declare
  v_before bigint;
  v_raised boolean;
  v_bad jsonb;
  v_good jsonb := pg_temp.one() -> 0;
begin
  select count(*) into v_before from lou_private.proposals;
  foreach v_bad in array array[
    v_good || '{"press":"none"}'::jsonb,
    v_good - 'press',
    v_good - 'op',
    v_good || '{"op":"x"}'::jsonb,
    v_good || '{"ids":["a"]}'::jsonb,
    v_good || jsonb_build_object('why', repeat('w', 301)),
    v_good || jsonb_build_object('body', jsonb_build_object('title', repeat('t', 20001))),
    v_good || jsonb_build_object('query', jsonb_build_object('q', repeat('q', 4001))),
    v_good || jsonb_build_object('before', jsonb_build_object('title', repeat('t', 20001)))
  ] loop
    v_raised := false;
    begin
      -- A good one first: it must not be written when the one beside it is refused.
      perform public.api_lou_propose(
        '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002',
        jsonb_build_array(v_good, v_bad), 30);
    exception when others then
      v_raised := true;
    end;
    if v_raised is distinct from true then
      raise exception 'LQ-3: a row that is no proposal was written: %', left(v_bad::text, 60);
    end if;
  end loop;
  if (select count(*) from lou_private.proposals) is distinct from v_before then
    raise exception 'LQ-3: a refused answer left a proposal behind';
  end if;
end $$;

-- LQ-4
do $$
declare
  t record;
  v_id uuid;
  v_n bigint;
begin
  select id into v_id from public.api_lou_propose(
    '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', pg_temp.one('press me'), 30);

  -- Not the owner of the same workspace, not the same person through another workspace, not a stranger.
  select count(*) into v_n from public.api_lou_press(v_id, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000001');
  if v_n is distinct from 0::bigint then raise exception 'LQ-4: somebody else pressed it'; end if;
  select count(*) into v_n from public.api_lou_press(v_id, '22000000-0000-4000-8000-0000000000b1', '22000000-0000-4000-8000-000000000002');
  if v_n is distinct from 0::bigint then raise exception 'LQ-4: it was pressed from another workspace'; end if;
  select count(*) into v_n from public.api_lou_press(v_id, null, '22000000-0000-4000-8000-000000000002');
  if v_n is distinct from 0::bigint then raise exception 'LQ-4: it was pressed from no workspace'; end if;
  select count(*) into v_n from public.api_lou_press(null, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  if v_n is distinct from 0::bigint then raise exception 'LQ-4: nothing was pressed and something came back'; end if;
  if (select status from lou_private.proposals where id = v_id) is distinct from 'waiting' then
    raise exception 'LQ-4: a press that was not its person''s changed it';
  end if;

  select * into t from public.api_lou_press(v_id, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  if t.id is distinct from v_id or t.op is distinct from 'PATCH /v1/tasks/:id'
     or t.body is distinct from '{"title":"Fix the tap"}'::jsonb or t.press is distinct from 'crew_change' then
    raise exception 'LQ-4: the press did not hand over what was proposed: %', t;
  end if;
  select count(*) into v_n from public.api_lou_press(v_id, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  if v_n is distinct from 0::bigint then raise exception 'LQ-4: it was pressed twice'; end if;

  -- One that has stopped waiting.
  select id into v_id from public.api_lou_propose(
    '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', pg_temp.one('too late'), 1);
  update lou_private.proposals set expires_at = now() - interval '1 second' where id = v_id;
  select count(*) into v_n from public.api_lou_press(v_id, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  if v_n is distinct from 0::bigint then raise exception 'LQ-4: it was pressed after it stopped waiting'; end if;
end $$;

-- LQ-5
do $$
declare
  v_a uuid;
  v_b uuid;
  v_c uuid;
  v_ok boolean;
begin
  select id into v_a from public.api_lou_propose('22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', pg_temp.one('a'), 30);
  select id into v_b from public.api_lou_propose('22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', pg_temp.one('b'), 30);
  select id into v_c from public.api_lou_propose('22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', pg_temp.one('c'), 30);

  if public.api_lou_pressed(v_a, '22000000-0000-4000-8000-0000000000a1', 200, null) is distinct from false then
    raise exception 'LQ-5: a proposal nobody pressed was finished';
  end if;
  perform public.api_lou_press(v_a, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  perform public.api_lou_press(v_b, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  if public.api_lou_pressed(v_a, '22000000-0000-4000-8000-0000000000b1', 200, null) is distinct from false then
    raise exception 'LQ-5: another workspace finished it';
  end if;
  -- Each answer is read in a statement of its own: a statement does not see what it wrote.
  v_ok := public.api_lou_pressed(v_a, '22000000-0000-4000-8000-0000000000a1', 204, null);
  if v_ok is distinct from true
     or (select status from lou_private.proposals where id = v_a) is distinct from 'done'
     or (select result_status from lou_private.proposals where id = v_a) is distinct from 204 then
    raise exception 'LQ-5: a pressed proposal the route took was not marked done';
  end if;
  v_ok := public.api_lou_pressed(v_a, '22000000-0000-4000-8000-0000000000a1', 500, null);
  if v_ok is distinct from false
     or (select status from lou_private.proposals where id = v_a) is distinct from 'done' then
    raise exception 'LQ-5: it was finished twice';
  end if;
  v_ok := public.api_lou_pressed(v_b, '22000000-0000-4000-8000-0000000000a1', 422, null);
  if v_ok is distinct from true
     or (select status from lou_private.proposals where id = v_b) is distinct from 'refused' then
    raise exception 'LQ-5: a pressed proposal the route refused was not marked refused';
  end if;
  -- No answer at all is not a yes.
  perform public.api_lou_press(v_c, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  perform public.api_lou_pressed(v_c, '22000000-0000-4000-8000-0000000000a1', null, null);
  if (select status from lou_private.proposals where id = v_c) is distinct from 'refused' then
    raise exception 'LQ-5: no answer from the route counted as done';
  end if;
end $$;

-- LQ-6
do $$
declare
  v_mine uuid;
  v_theirs uuid;
  v_n bigint;
begin
  update lou_private.proposals set status = 'dismissed' where status = 'waiting';
  select id into v_mine from public.api_lou_propose('22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', pg_temp.one('mine'), 30);
  select id into v_theirs from public.api_lou_propose('22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000001', pg_temp.one('theirs'), 30);
  perform public.api_lou_propose('22000000-0000-4000-8000-0000000000b1', '22000000-0000-4000-8000-000000000001', pg_temp.one('other workspace'), 30);

  select count(*) into v_n from public.api_lou_proposals_waiting('22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  if v_n is distinct from 1::bigint
     or (select why from public.api_lou_proposals_waiting('22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002')) is distinct from 'mine' then
    raise exception 'LQ-6: a person was shown something that is not theirs';
  end if;
  select count(*) into v_n from public.api_lou_proposals_waiting('22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000001');
  if v_n is distinct from 1::bigint then
    raise exception 'LQ-6: the owner was shown another workspace''s or another person''s proposal';
  end if;

  if public.api_lou_dismiss(v_theirs, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002') is distinct from false
     or public.api_lou_dismiss(v_mine, '22000000-0000-4000-8000-0000000000b1', '22000000-0000-4000-8000-000000000002') is distinct from false then
    raise exception 'LQ-6: somebody dismissed a proposal that is not theirs';
  end if;
  if public.api_lou_dismiss(v_mine, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002') is distinct from true then
    raise exception 'LQ-6: a person could not dismiss their own';
  end if;
  select count(*) into v_n from public.api_lou_press(v_mine, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  if v_n is distinct from 0::bigint then
    raise exception 'LQ-6: a dismissed proposal was pressed';
  end if;
  -- One that stopped waiting is not shown.
  update lou_private.proposals set expires_at = now() - interval '1 second' where id = v_theirs;
  select count(*) into v_n from public.api_lou_proposals_waiting('22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000001');
  if v_n is distinct from 0::bigint then
    raise exception 'LQ-6: a proposal that stopped waiting is still shown';
  end if;
end $$;

-- LQ-7
do $$
declare
  v_n bigint;
  v_first uuid;
begin
  update lou_private.proposals set status = 'dismissed' where status = 'waiting';
  select id into v_first from public.api_lou_propose('22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', pg_temp.one('the oldest'), 30);
  update lou_private.proposals set created_at = now() - interval '1 hour' where id = v_first;
  for i in 1..5 loop
    perform public.api_lou_propose(
      '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002',
      (select jsonb_agg(pg_temp.one() -> 0) from generate_series(1, 25)), 30);
  end loop;
  select count(*) into v_n from lou_private.proposals
   where company_id = '22000000-0000-4000-8000-0000000000a1' and user_id = '22000000-0000-4000-8000-000000000002' and status = 'waiting';
  if v_n is distinct from 100::bigint then
    raise exception 'LQ-7: a person has % waiting', v_n;
  end if;
  if (select status from lou_private.proposals where id = v_first) is distinct from 'dismissed' then
    raise exception 'LQ-7: the oldest did not make room';
  end if;
  -- Another person's are not counted with them, nor taken to make room.
  perform public.api_lou_propose('22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000001', pg_temp.one('the owner''s'), 30);
  -- The owner's is the newest of the workspace: counted with the member's, it would cost the member one more.
  update lou_private.proposals set created_at = now() + interval '1 minute'
   where company_id = '22000000-0000-4000-8000-0000000000a1' and user_id = '22000000-0000-4000-8000-000000000001' and status = 'waiting';
  perform public.api_lou_propose(
    '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002',
    (select jsonb_agg(pg_temp.one() -> 0) from generate_series(1, 10)), 30);
  select count(*) into v_n from lou_private.proposals
   where company_id = '22000000-0000-4000-8000-0000000000a1' and user_id = '22000000-0000-4000-8000-000000000001' and status = 'waiting';
  if v_n is distinct from 1::bigint then
    raise exception 'LQ-7: one person''s proposals made room for another''s';
  end if;
  select count(*) into v_n from lou_private.proposals
   where company_id = '22000000-0000-4000-8000-0000000000a1' and user_id = '22000000-0000-4000-8000-000000000002' and status = 'waiting';
  if v_n is distinct from 100::bigint then
    raise exception 'LQ-7: another person''s proposal was counted with theirs: % waiting', v_n;
  end if;
end $$;

-- LQ-8
do $$
declare
  v_set uuid;
  v_other uuid;
  v_n bigint;
  v_rows jsonb := jsonb_build_array(
    pg_temp.one('first') -> 0,
    pg_temp.one('second') -> 0,
    (pg_temp.one('a new time') -> 0) || '{"press":"customer_or_money","reaches":["visit_time"]}'::jsonb,
    (pg_temp.one('a deletion') -> 0) || '{"press":"careful"}'::jsonb,
    -- Marked as inside the crew and still said to reach a customer: the stricter reading holds.
    (pg_temp.one('both') -> 0) || '{"reaches":["rating_ask"]}'::jsonb);
begin
  update lou_private.proposals set status = 'dismissed' where status = 'waiting';
  select distinct set_id into v_set from public.api_lou_propose(
    '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', v_rows, 30);
  select distinct set_id into v_other from public.api_lou_propose(
    '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', pg_temp.one('another answer'), 30);
  if v_set is null or v_other is null or v_set = v_other then
    raise exception 'LQ-8: two answers share a set';
  end if;

  -- Not somebody else, not from another workspace, not a set that is nobody's.
  select count(*) into v_n from public.api_lou_press_set(v_set, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000001', pg_temp.crew(v_set));
  if v_n is distinct from 0::bigint then raise exception 'LQ-8: somebody else pressed a set'; end if;
  select count(*) into v_n from public.api_lou_press_set(v_set, '22000000-0000-4000-8000-0000000000b1', '22000000-0000-4000-8000-000000000002', pg_temp.crew(v_set));
  if v_n is distinct from 0::bigint then raise exception 'LQ-8: a set was pressed from another workspace'; end if;
  select count(*) into v_n from public.api_lou_press_set(null, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', pg_temp.crew(v_set));
  if v_n is distinct from 0::bigint then raise exception 'LQ-8: no set was pressed and something came back'; end if;

  select count(*) into v_n from public.api_lou_press_set(v_set, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', pg_temp.crew(v_set));
  if v_n is distinct from 2::bigint then
    raise exception 'LQ-8: one press of a set handed over % changes', v_n;
  end if;
  if (select array_agg(why order by why) from lou_private.proposals where set_id = v_set and status = 'pressed')
       is distinct from array['first', 'second'] then
    raise exception 'LQ-8: the set press took something that needs a press of its own';
  end if;
  if (select count(*) from lou_private.proposals where set_id = v_set and status = 'waiting') is distinct from 3::bigint
     or (select status from lou_private.proposals where set_id = v_other) is distinct from 'waiting' then
    raise exception 'LQ-8: the set press touched what it does not cover';
  end if;
  select count(*) into v_n from public.api_lou_press_set(v_set, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', pg_temp.crew(v_set));
  if v_n is distinct from 0::bigint then raise exception 'LQ-8: a set was pressed twice'; end if;
  -- One that stopped waiting is not in the press.
  update lou_private.proposals set expires_at = now() - interval '1 second' where set_id = v_other;
  select count(*) into v_n from public.api_lou_press_set(v_other, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', pg_temp.crew(v_other));
  if v_n is distinct from 0::bigint then raise exception 'LQ-8: a set was pressed after it stopped waiting'; end if;
end $$;

-- LQ-9
do $$
declare
  t record;
  v_id uuid;
  v_money uuid;
  v_refused uuid;
  v_n bigint;
  v_ok boolean;
  v_back jsonb := '{"op":"PATCH /v1/tasks/:id","ids":{"id":"22000000-0000-4000-8000-0000000000f1"},"body":{"title":"Fix the sink"}}'::jsonb;
begin
  select id into v_id from public.api_lou_propose(
    '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', pg_temp.one('to put back'), 30);
  select id into v_money from public.api_lou_propose(
    '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002',
    jsonb_build_array((pg_temp.one('a text') -> 0) || '{"press":"customer_or_money"}'::jsonb), 30);
  select id into v_refused from public.api_lou_propose(
    '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', pg_temp.one('refused'), 30);

  -- Nothing to put back before it happened.
  select count(*) into v_n from public.api_lou_undo(v_id, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  if v_n is distinct from 0::bigint then raise exception 'LQ-9: a proposal nobody pressed was put back'; end if;

  perform public.api_lou_press(v_id, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  perform public.api_lou_press(v_money, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  perform public.api_lou_press(v_refused, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  v_ok := public.api_lou_pressed(v_id, '22000000-0000-4000-8000-0000000000a1', 200, v_back);
  v_ok := public.api_lou_pressed(v_money, '22000000-0000-4000-8000-0000000000a1', 200, v_back);
  v_ok := public.api_lou_pressed(v_refused, '22000000-0000-4000-8000-0000000000a1', 409, v_back);
  if (select undo from lou_private.proposals where id = v_id) is distinct from v_back then
    raise exception 'LQ-9: the way back of a change inside the crew was not kept';
  end if;
  if (select undo from lou_private.proposals where id = v_money) is not null then
    raise exception 'LQ-9: what reached a customer has a way back';
  end if;
  if (select undo from lou_private.proposals where id = v_refused) is not null then
    raise exception 'LQ-9: what the route refused has a way back';
  end if;
  select count(*) into v_n from public.api_lou_undo(v_money, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  if v_n is distinct from 0::bigint then raise exception 'LQ-9: what reached a customer was put back'; end if;

  -- Only the person who pressed, in that workspace.
  select count(*) into v_n from public.api_lou_undo(v_id, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000001');
  if v_n is distinct from 0::bigint then raise exception 'LQ-9: somebody else put it back'; end if;
  select count(*) into v_n from public.api_lou_undo(v_id, '22000000-0000-4000-8000-0000000000b1', '22000000-0000-4000-8000-000000000002');
  if v_n is distinct from 0::bigint then raise exception 'LQ-9: it was put back from another workspace'; end if;

  select * into t from public.api_lou_undo(v_id, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  if t.id is distinct from v_id or t.undo is distinct from v_back then
    raise exception 'LQ-9: Undo did not hand over the way back: %', t;
  end if;
  select count(*) into v_n from public.api_lou_undo(v_id, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  if v_n is distinct from 0::bigint then raise exception 'LQ-9: the way back was handed over twice'; end if;

  -- The way back was refused: it can be tried again. Another workspace cannot say how it went.
  if public.api_lou_undone(v_id, '22000000-0000-4000-8000-0000000000b1', 200) is distinct from false then
    raise exception 'LQ-9: another workspace said how the way back went';
  end if;
  v_ok := public.api_lou_undone(v_id, '22000000-0000-4000-8000-0000000000a1', 409);
  if v_ok is distinct from true or (select status from lou_private.proposals where id = v_id) is distinct from 'done' then
    raise exception 'LQ-9: a refused way back changed how the proposal stands';
  end if;
  select count(*) into v_n from public.api_lou_undo(v_id, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  if v_n is distinct from 1::bigint then raise exception 'LQ-9: a refused way back cannot be tried again'; end if;
  -- No answer at all is not a yes.
  v_ok := public.api_lou_undone(v_id, '22000000-0000-4000-8000-0000000000a1', null);
  if (select status from lou_private.proposals where id = v_id) is distinct from 'done' then
    raise exception 'LQ-9: no answer from the way back counted as put back';
  end if;
  perform public.api_lou_undo(v_id, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  v_ok := public.api_lou_undone(v_id, '22000000-0000-4000-8000-0000000000a1', 200);
  if v_ok is distinct from true or (select status from lou_private.proposals where id = v_id) is distinct from 'undone' then
    raise exception 'LQ-9: what was put back does not say so';
  end if;
  select count(*) into v_n from public.api_lou_undo(v_id, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  if v_n is distinct from 0::bigint then raise exception 'LQ-9: it was put back twice'; end if;
  if public.api_lou_undone(v_id, '22000000-0000-4000-8000-0000000000a1', 200) is distinct from false then
    raise exception 'LQ-9: what nobody was putting back was said to be put back';
  end if;

  -- A day on, it stays.
  select id into v_id from public.api_lou_propose(
    '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', pg_temp.one('yesterday'), 30);
  perform public.api_lou_press(v_id, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  v_ok := public.api_lou_pressed(v_id, '22000000-0000-4000-8000-0000000000a1', 200, v_back);
  -- Nobody took its way back, so nobody can say it was put back.
  v_ok := public.api_lou_undone(v_id, '22000000-0000-4000-8000-0000000000a1', 200);
  if v_ok is distinct from false or (select status from lou_private.proposals where id = v_id) is distinct from 'done' then
    raise exception 'LQ-9: a change was said to be put back with nobody putting it back';
  end if;
  update lou_private.proposals set finished_at = now() - interval '25 hours' where id = v_id;
  select count(*) into v_n from public.api_lou_undo(v_id, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  if v_n is distinct from 0::bigint then raise exception 'LQ-9: a change of yesterday was put back'; end if;
  -- A way back that is no request is not kept.
  select id into v_id from public.api_lou_propose(
    '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', pg_temp.one('no way back'), 30);
  perform public.api_lou_press(v_id, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  v_ok := public.api_lou_pressed(v_id, '22000000-0000-4000-8000-0000000000a1', 200, '["x"]'::jsonb);
  if (select undo from lou_private.proposals where id = v_id) is not null then
    raise exception 'LQ-9: a way back that is no request was kept';
  end if;
end $$;

-- LQ-10
do $$
declare
  t record;
  v_old uuid;
  v_others uuid;
  v_id uuid;
begin
  select id into v_old from public.api_lou_propose(
    '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', pg_temp.one('a month old'), 30);
  select id into v_others from public.api_lou_propose(
    '22000000-0000-4000-8000-0000000000b1', '22000000-0000-4000-8000-000000000001', pg_temp.one('another workspace, a month old'), 30);
  update lou_private.proposals set created_at = now() - interval '31 days' where id in (v_old, v_others);
  select id into v_id from public.api_lou_propose(
    '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002',
    jsonb_build_array((pg_temp.one('with what it held') -> 0) || '{"before":{"title":"Fix the sink"}}'::jsonb), 30);
  if exists (select 1 from lou_private.proposals where id = v_old) then
    raise exception 'LQ-10: a proposal of a month ago is still kept';
  end if;
  if not exists (select 1 from lou_private.proposals where id = v_others) then
    raise exception 'LQ-10: one workspace''s asking cleared another''s proposals';
  end if;
  if (select before from public.api_lou_proposals_waiting('22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002')
       where id = v_id) is distinct from '{"title":"Fix the sink"}'::jsonb then
    raise exception 'LQ-10: what the record held is not shown with the proposal';
  end if;
  select * into t from public.api_lou_press(v_id, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  if t.before is distinct from '{"title":"Fix the sink"}'::jsonb then
    raise exception 'LQ-10: the press did not bring what the record held';
  end if;
end $$;

-- LQ-17
do $$
declare
  a1 constant uuid := '22000000-0000-4000-8000-0000000000a1';
  one constant uuid := '22000000-0000-4000-8000-000000000001';
  two constant uuid := '22000000-0000-4000-8000-000000000002';
  v_rows jsonb;
  v_ids uuid[];
  v_id uuid;
  v_theirs uuid;
  v_same jsonb;
  v_done uuid;
  v_elsewhere uuid;
  v_set uuid;
  v_count integer;
  t record;
  n integer;
begin
  -- Five, each with a mark of its own, come back in the order they were given.
  select jsonb_agg((pg_temp.one('number ' || g) -> 0) || jsonb_build_object('saw', repeat(g::text, 64)) order by g)
    into v_rows from generate_series(1, 5) g;
  select array_agg(r.id order by r.at) into v_ids
    from public.api_lou_propose(a1, two, v_rows, 30) with ordinality as r(id, set_id, at);
  if cardinality(v_ids) is distinct from 5 then
    raise exception 'LQ-17: five proposals were not answered as five';
  end if;
  for n in 1..5 loop
    if (select p.saw from lou_private.proposals p where p.id = v_ids[n]) is distinct from repeat(n::text, 64) then
      raise exception 'LQ-17: the answer does not say which proposal got which id (number %)', n;
    end if;
  end loop;

  -- Each keeps where it stood, and what waits comes back in that order.
  if (select array_agg(p.place order by array_position(v_ids, p.id)) from lou_private.proposals p where p.id = any(v_ids))
     is distinct from array[1, 2, 3, 4, 5]::smallint[] then
    raise exception 'LQ-17: a proposal does not keep where it stood in its answer';
  end if;
  if (select array_agg(w.id order by w.at) from public.api_lou_proposals_waiting(a1, two) with ordinality
        as w(id, set_id, op, ids, body, query, press, reaches, before, why, created_at, expires_at, left_out, more, saw, place, at)
       where w.id = any(v_ids)) is distinct from v_ids then
    raise exception 'LQ-17: what waits does not come back in the order it was given';
  end if;
  if (select array_agg(w.place order by w.place) from public.api_lou_proposals_waiting(a1, two) w where w.id = any(v_ids))
     is distinct from array[1, 2, 3, 4, 5]::smallint[] then
    raise exception 'LQ-17: what waits does not say where each stood';
  end if;
  -- One press for the set hands all five over, each saying where it stood. Pressed alone, the third says third.
  select r.id, r.set_id into v_id, v_set from public.api_lou_propose(a1, two, v_rows, 30) with ordinality as r(id, set_id, at)
   where r.at = 3;
  if (select r.place from public.api_lou_press(v_id, a1, two) r) is distinct from 3 then
    raise exception 'LQ-17: the press does not say where the proposal stood';
  end if;
  if (select array_agg(r.place order by r.place) from public.api_lou_press_set(v_set, a1, two, pg_temp.crew(v_set)) r)
     is distinct from array[1, 2, 4, 5]::smallint[] then
    raise exception 'LQ-17: one press for a set does not say where each stood';
  end if;

  -- What the card says beside the request is kept, and comes back where a proposal is handed over.
  select r.id, r.set_id into v_id, v_set from public.api_lou_propose(a1, two, jsonb_build_array(
    (pg_temp.one('says more') -> 0)
      || jsonb_build_object('left_out', jsonb_build_array('due_at', 'notes'), 'more', true, 'saw', repeat('ab', 32))), 30) r;
  select w.* into t from public.api_lou_proposals_waiting(a1, two) w where w.id = v_id;
  if t.left_out is distinct from array['due_at', 'notes'] or t.more is distinct from true or t.saw is distinct from repeat('ab', 32) then
    raise exception 'LQ-17: what is waiting does not say what its card says beside';
  end if;
  select r.* into t from public.api_lou_press_set(v_set, a1, two, pg_temp.crew(v_set)) r;
  if t.left_out is distinct from array['due_at', 'notes'] or t.more is distinct from true or t.saw is distinct from repeat('ab', 32) then
    raise exception 'LQ-17: one press for a set did not bring what its card says beside';
  end if;
  select r.id into v_id from public.api_lou_propose(a1, two, jsonb_build_array(
    (pg_temp.one('says more, alone') -> 0) || jsonb_build_object('left_out', jsonb_build_array('notes'), 'more', true, 'saw', repeat('cd', 32))), 30) r;
  select r.* into t from public.api_lou_press(v_id, a1, two) r;
  if t.left_out is distinct from array['notes'] or t.more is distinct from true or t.saw is distinct from repeat('cd', 32) then
    raise exception 'LQ-17: the press did not bring what its card says beside';
  end if;
  -- Said of nothing, nothing was left out and nothing more is uncovered.
  select r.id into v_id from public.api_lou_propose(a1, two, pg_temp.one('says nothing more'), 30) r;
  select w.* into t from public.api_lou_proposals_waiting(a1, two) w where w.id = v_id;
  if t.left_out is distinct from '{}'::text[] or t.more is distinct from false then
    raise exception 'LQ-17: a proposal that says nothing more is kept as saying something';
  end if;

  -- Without the mark of what was shown, or with something that is no mark, the whole set is refused.
  select count(*) into v_count from lou_private.proposals;
  foreach v_rows in array array[
    pg_temp.one('first') || jsonb_build_array((pg_temp.one('no mark') -> 0) - 'saw'),
    pg_temp.one('first') || jsonb_build_array((pg_temp.one('null mark') -> 0) || '{"saw":null}'::jsonb),
    pg_temp.one('first') || jsonb_build_array((pg_temp.one('a name') -> 0) || '{"saw":"Avery Stone"}'::jsonb),
    pg_temp.one('first') || jsonb_build_array((pg_temp.one('capitals') -> 0) || jsonb_build_object('saw', repeat('AB', 32))),
    pg_temp.one('first') || jsonb_build_array((pg_temp.one('too long') -> 0) || jsonb_build_object('saw', repeat('ab', 33))),
    pg_temp.one('first') || jsonb_build_array((pg_temp.one('too much left out') -> 0)
      || jsonb_build_object('left_out', (select jsonb_agg('field' || g) from generate_series(1, 51) g)))
  ] loop
    begin
      perform public.api_lou_propose(a1, two, v_rows, 30);
      raise exception 'LQ-17: written down although it should not be: %', v_rows -> 1 ->> 'why';
    exception
      when check_violation or not_null_violation then null;
    end;
  end loop;
  if (select count(*) from lou_private.proposals) is distinct from v_count then
    raise exception 'LQ-17: part of a refused set was written down';
  end if;

  -- Two of one set never stand in one place.
  select r.id, r.set_id into v_id, v_set from public.api_lou_propose(a1, two, pg_temp.one('stands first'), 30) r;
  begin
    insert into lou_private.proposals (company_id, user_id, set_id, op, press, saw, place, expires_at)
    values (a1, two, v_set, 'PATCH /v1/tasks/:id', 'crew_change', repeat('0', 64), 1, now() + interval '30 minutes');
    raise exception 'LQ-17: two proposals of one set stand in one place';
  exception
    when unique_violation then null;
  end;

  -- The same request asked for again takes the place of the one that waited. Another request, and a colleague's, stay.
  v_same := jsonb_build_array((pg_temp.one('asked once') -> 0) || '{"query":{"view":"week"}}'::jsonb);
  -- One that was pressed and went through is over, and stays as it ended.
  select r.id into v_done from public.api_lou_propose(a1, two, v_same, 30) r;
  perform public.api_lou_press(v_done, a1, two);
  perform public.api_lou_pressed(v_done, a1, 200, null);
  select r.id into v_id from public.api_lou_propose(a1, two, v_same, 30) r;
  -- The owner is in both workspaces, and asked the same in each.
  select r.id into v_theirs from public.api_lou_propose(a1, one, v_same, 30) r;
  select r.id into v_elsewhere from public.api_lou_propose('22000000-0000-4000-8000-0000000000b1', one, v_same, 30) r;
  v_ids := '{}';
  foreach v_rows in array array[
    (v_same -> 0) || '{"body":{"title":"Fix both taps"}}'::jsonb,
    (v_same -> 0) || '{"ids":{"id":"22000000-0000-4000-8000-0000000000f2"}}'::jsonb,
    (v_same -> 0) || '{"query":{"view":"day"}}'::jsonb,
    (v_same -> 0) - 'query',
    (v_same -> 0) || '{"op":"DELETE /v1/tasks/:id"}'::jsonb
  ] loop
    select v_ids || r.id into v_ids from public.api_lou_propose(a1, two, jsonb_build_array(v_rows), 30) r;
  end loop;
  if (select count(*) from lou_private.proposals p where p.id = any(v_ids || v_id || v_theirs || v_elsewhere) and p.status = 'waiting')
     is distinct from 8 then
    raise exception 'LQ-17: a request that is another one ended the one that waited';
  end if;
  -- Given with its fields in another order and a new reason, it is still the same request.
  perform public.api_lou_propose(a1, two, jsonb_build_array(jsonb_build_object(
    'why', 'asked again', 'saw', repeat('1', 64), 'reaches', jsonb_build_array(), 'press', 'crew_change',
    'query', v_same -> 0 -> 'query', 'body', v_same -> 0 -> 'body', 'ids', v_same -> 0 -> 'ids', 'op', v_same -> 0 ->> 'op')), 30);
  if (select p.status || ' ' || (p.finished_at is not null)::text from lou_private.proposals p where p.id = v_id)
     is distinct from 'dismissed true' then
    raise exception 'LQ-17: a request asked for again waits twice';
  end if;
  if (select count(*) from lou_private.proposals p where p.id = any(v_ids) and p.status = 'waiting') is distinct from 5 then
    raise exception 'LQ-17: asking again ended another request';
  end if;
  if (select p.status from lou_private.proposals p where p.id = v_theirs) is distinct from 'waiting' then
    raise exception 'LQ-17: asking again ended a colleague''s same request';
  end if;
  if (select p.status from lou_private.proposals p where p.id = v_done) is distinct from 'done' then
    raise exception 'LQ-17: asking again said of a finished proposal that it was dismissed';
  end if;
  -- The owner asks again in one workspace: what waits for them in the other stays.
  perform public.api_lou_propose(a1, one, v_same, 30);
  if (select p.status from lou_private.proposals p where p.id = v_theirs) is distinct from 'dismissed'
     or (select p.status from lou_private.proposals p where p.id = v_elsewhere) is distinct from 'waiting' then
    raise exception 'LQ-17: asking again in one workspace ended what waits in another, or did not end its own';
  end if;

  -- What ran out is said to have stopped once its person is proposed to again. A colleague's is not theirs to end.
  select r.id into v_id from public.api_lou_propose(a1, two, pg_temp.one('runs out'), 30) r;
  select r.id into v_theirs from public.api_lou_propose(a1, one, pg_temp.one('a colleague''s, run out'), 30) r;
  update lou_private.proposals set expires_at = now() - interval '1 second' where id in (v_id, v_theirs);
  perform public.api_lou_propose(a1, two, pg_temp.one('asked again'), 30);
  if (select p.status || ' ' || (p.finished_at is not null)::text from lou_private.proposals p where p.id = v_id)
     is distinct from 'dismissed true' then
    raise exception 'LQ-17: what ran out is not said to have stopped when its person is proposed to again';
  end if;
  if (select p.status || ' ' || (p.finished_at is not null)::text from lou_private.proposals p where p.id = v_theirs)
     is distinct from 'waiting false' then
    raise exception 'LQ-17: one person''s new answer ended a colleague''s proposal';
  end if;
end $$;

-- LQ-18
do $$
declare
  a1 uuid := '22000000-0000-4000-8000-0000000000a1';
  one uuid := '22000000-0000-4000-8000-000000000001';
  two uuid := '22000000-0000-4000-8000-000000000002';
  three uuid := '22000000-0000-4000-8000-000000000003';
  v_rows jsonb;
  v_ids uuid[];
  v_set uuid;
  v_other uuid;
  v_careful uuid;
  v_named jsonb;
  v_names uuid[];
  v_answer uuid[];
  v_n bigint;
  v_id uuid;
  v_case text;
  t record;
begin
  update lou_private.proposals set status = 'dismissed' where status = 'waiting';
  -- Eight changes inside the crew and one that needs a press of its own.
  select jsonb_agg(pg_temp.one('number ' || g) -> 0 order by g)
           || jsonb_build_array((pg_temp.one('a deletion') -> 0) || '{"press":"careful"}'::jsonb)
    into v_rows from generate_series(1, 8) g;
  select array_agg(r.id order by r.at), min(r.set_id::text)::uuid into v_ids, v_set
    from public.api_lou_propose(a1, two, v_rows, 30) with ordinality as r(id, set_id, at);
  v_careful := v_ids[9];
  v_ids := v_ids[1:8];
  select r.id into v_other from public.api_lou_propose(a1, two, pg_temp.one('another answer'), 30) r;

  -- Named wrongly, nothing is pressed, and the answer is the ones that wait, in their order, by id alone.
  for v_case, v_named in select * from (values
    ('one left out', to_jsonb(v_ids[1:7])),
    ('one of another answer besides', to_jsonb(v_ids || v_other)),
    ('one that needs a press of its own besides', to_jsonb(v_ids || v_careful)),
    ('one named twice in place of another', to_jsonb(v_ids[1:7] || v_ids[1])),
    ('one named twice besides', to_jsonb(v_ids || v_ids[1])),
    ('one that is nobody''s in place of another', to_jsonb(v_ids[1:7] || gen_random_uuid())),
    ('nothing in place of one', to_jsonb(v_ids[1:7]) || 'null'::jsonb),
    ('only another answer''s', to_jsonb(array[v_other])),
    ('none', '[]'::jsonb),
    ('no names at all', 'null'::jsonb)
  ) as cases(what, named) loop
    if jsonb_typeof(v_named) = 'array' then
      select coalesce(array_agg(nullif(e.one, 'null')::uuid order by e.at), '{}') into v_names
        from jsonb_array_elements_text(v_named) with ordinality as e(one, at);
      if v_case = 'nothing in place of one' then v_names := v_ids[1:7] || null::uuid; end if;
    else
      v_names := null;
    end if;
    select array_agg(r.id order by r.at), count(*) filter (where r.handed is distinct from false
             or r.op is not null or r.body is not null or r.ids is not null or r.saw is not null or r.before is not null)
      into v_answer, v_n
      from public.api_lou_press_set(v_set, a1, two, v_names) with ordinality
        as r(handed, id, set_id, op, ids, body, query, press, reaches, before, left_out, more, saw, place, at);
    if v_n is distinct from 0::bigint then
      raise exception 'LQ-18: with %, something of a request was handed over', v_case;
    end if;
    if v_answer is distinct from v_ids then
      raise exception 'LQ-18: with %, the answer is not the ones that wait in their order', v_case;
    end if;
    if (select count(*) from lou_private.proposals p where p.set_id = v_set and p.status = 'waiting') is distinct from 9::bigint
       or exists (select 1 from lou_private.proposals p where p.set_id = v_set and p.status = 'pressed')
       or (select status from lou_private.proposals where id = v_other) is distinct from 'waiting' then
      raise exception 'LQ-18: with %, a press that named the wrong ones used some up', v_case;
    end if;
  end loop;

  -- The same request asked for again takes the third out of the set. The eight the first card showed no longer press.
  perform public.api_lou_propose(a1, two, jsonb_build_array(v_rows -> 2), 30);
  if (select status from lou_private.proposals where id = v_ids[3]) is distinct from 'dismissed' then
    raise exception 'LQ-18: asking again did not take the third out, so this checks nothing';
  end if;
  select array_agg(r.id order by r.at), count(*) filter (where r.handed is distinct from false) into v_answer, v_n
    from public.api_lou_press_set(v_set, a1, two, v_ids) with ordinality
      as r(handed, id, set_id, op, ids, body, query, press, reaches, before, left_out, more, saw, place, at);
  if v_n is distinct from 0::bigint or v_answer is distinct from (v_ids[1:2] || v_ids[4:8]) then
    raise exception 'LQ-18: a set with one taken out was pressed as its first card showed it';
  end if;
  if exists (select 1 from lou_private.proposals p where p.set_id = v_set and p.status = 'pressed') then
    raise exception 'LQ-18: a refused press of a set marked something pressed';
  end if;

  -- Somebody else, another workspace and somebody who left get nothing, though they name the right ones.
  v_names := v_ids[1:2] || v_ids[4:8];
  select count(*) into v_n from public.api_lou_press_set(v_set, a1, one, v_names);
  if v_n is distinct from 0::bigint then raise exception 'LQ-18: somebody else was answered about a set'; end if;
  select count(*) into v_n from public.api_lou_press_set(v_set, '22000000-0000-4000-8000-0000000000b1', two, v_names);
  if v_n is distinct from 0::bigint then raise exception 'LQ-18: another workspace was answered about a set'; end if;
  select count(*) into v_n from public.api_lou_press_set(v_set, a1, three, v_names);
  if v_n is distinct from 0::bigint then raise exception 'LQ-18: somebody who left was answered about a set'; end if;
  -- Nor are they told which ones wait when they name the wrong ones. One is in both workspaces, and the set is Two's.
  select count(*) into v_n from public.api_lou_press_set(v_set, a1, one, v_ids[1:1]);
  if v_n is distinct from 0::bigint then raise exception 'LQ-18: somebody else was told what waits in a set'; end if;
  select count(*) into v_n from public.api_lou_press_set(v_set, '22000000-0000-4000-8000-0000000000b1', one, v_ids[1:1]);
  if v_n is distinct from 0::bigint then raise exception 'LQ-18: another workspace was told what waits in a set'; end if;
  if exists (select 1 from lou_private.proposals p where p.set_id = v_set and p.status = 'pressed') then
    raise exception 'LQ-18: a press by somebody else marked something pressed';
  end if;

  -- Named exactly, in any order, the seven are handed over in the order they were proposed, and nothing else is.
  select array_agg(r.id order by r.at), count(*) filter (where r.handed is distinct from true or r.saw is null or r.op is null)
    into v_answer, v_n
    from public.api_lou_press_set(v_set, a1, two, array[v_ids[8], v_ids[1], v_ids[5], v_ids[2], v_ids[7], v_ids[4], v_ids[6]])
      with ordinality as r(handed, id, set_id, op, ids, body, query, press, reaches, before, left_out, more, saw, place, at);
  if v_n is distinct from 0::bigint or v_answer is distinct from v_names then
    raise exception 'LQ-18: the ones that wait, named exactly, were not handed over in the order they were proposed';
  end if;
  if (select array_agg(p.id order by p.place) from lou_private.proposals p where p.set_id = v_set and p.status = 'pressed') is distinct from v_names
     or (select status from lou_private.proposals where id = v_careful) is distinct from 'waiting'
     or (select status from lou_private.proposals where id = v_other) is distinct from 'waiting' then
    raise exception 'LQ-18: one press for a set marked something other than what it named';
  end if;
  select count(*) into v_n from public.api_lou_press_set(v_set, a1, two, v_names);
  if v_n is distinct from 0::bigint then raise exception 'LQ-18: a set was pressed twice'; end if;

  -- Somebody who has left the workspace presses nothing and puts nothing back, and is in again once they are back.
  -- Being in another workspace does not count: Two is in Roofing all the while, and no press comes from there.
  insert into public.company_members (company_id, user_id, role) values ('22000000-0000-4000-8000-0000000000b1', two, 'member');
  select r.id into v_id from public.api_lou_propose(a1, two, pg_temp.one('before leaving'), 30) r;
  select set_id into v_set from lou_private.proposals where id = v_id;
  select count(*) into v_n from public.api_lou_press(v_id, '22000000-0000-4000-8000-0000000000b1', two);
  if v_n is distinct from 0::bigint then raise exception 'LQ-18: a proposal was pressed from another workspace'; end if;
  select count(*) into v_n from public.api_lou_press_set(v_set, '22000000-0000-4000-8000-0000000000b1', two, array[v_set]);
  if v_n is distinct from 0::bigint then raise exception 'LQ-18: another workspace of the same person was told what waits in a set'; end if;
  update public.company_members set deactivated_at = now() where company_id = a1 and user_id = two;
  select count(*) into v_n from public.api_lou_press(v_id, a1, two);
  if v_n is distinct from 0::bigint then raise exception 'LQ-18: somebody who left pressed'; end if;
  select count(*) into v_n from public.api_lou_press_set(v_set, a1, two, array[v_id]);
  if v_n is distinct from 0::bigint then raise exception 'LQ-18: somebody who left pressed a set'; end if;
  if (select status from lou_private.proposals where id = v_id) is distinct from 'waiting' then
    raise exception 'LQ-18: a press by somebody who left changed the proposal';
  end if;
  update public.company_members set deactivated_at = null where company_id = a1 and user_id = two;
  select count(*) into v_n from public.api_lou_press(v_id, a1, two);
  if v_n is distinct from 1::bigint then raise exception 'LQ-18: somebody who is back could not press'; end if;
  perform public.api_lou_pressed(v_id, a1, 200, '{"op":"PATCH /v1/tasks/:id"}'::jsonb);
  update public.company_members set deactivated_at = now() where company_id = a1 and user_id = two;
  select count(*) into v_n from public.api_lou_undo(v_id, a1, two);
  if v_n is distinct from 0::bigint or (select undo_taken_at from lou_private.proposals where id = v_id) is not null then
    raise exception 'LQ-18: somebody who left put a change back';
  end if;
  update public.company_members set deactivated_at = null where company_id = a1 and user_id = two;
  select count(*) into v_n from public.api_lou_undo(v_id, a1, two);
  if v_n is distinct from 1::bigint then raise exception 'LQ-18: somebody who is back could not put their change back'; end if;
  delete from public.company_members where company_id = '22000000-0000-4000-8000-0000000000b1' and user_id = two;
end $$;

-- LQ-11
do $$
declare
  v_old uuid;
  v_others uuid;
  v_young uuid;
  v_gone integer;
begin
  delete from lou_private.proposals;
  select id into v_old from public.api_lou_propose(
    '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', pg_temp.one('a month old'), 30);
  select id into v_others from public.api_lou_propose(
    '22000000-0000-4000-8000-0000000000b1', '22000000-0000-4000-8000-000000000001', pg_temp.one('another workspace, a month old'), 30);
  select id into v_young from public.api_lou_propose(
    '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000001', pg_temp.one('29 days old'), 30);
  update lou_private.proposals set created_at = now() - interval '30 days 1 minute' where id in (v_old, v_others);
  update lou_private.proposals set created_at = now() - interval '29 days 23 hours' where id = v_young;
  v_gone := public.api_lou_sweep_proposals();
  if v_gone is distinct from 2 then
    raise exception 'LQ-11: the sweep removed % and not the two that are a month old', v_gone;
  end if;
  if exists (select 1 from lou_private.proposals where id in (v_old, v_others)) then
    raise exception 'LQ-11: a proposal of a month ago is still kept';
  end if;
  if not exists (select 1 from lou_private.proposals where id = v_young) then
    raise exception 'LQ-11: the sweep removed a proposal younger than a month';
  end if;
  if public.api_lou_sweep_proposals() is distinct from 0 then
    raise exception 'LQ-11: a second sweep found something to remove';
  end if;
end $$;

-- LQ-12
do $$
declare
  v_customer uuid;
  v_other uuid;
  v_step text;
begin
  insert into public.contacts (company_id, phone_e164, name)
  values ('22000000-0000-4000-8000-0000000000a1', '+14155550141', 'Sample Customer') returning id into v_customer;
  insert into public.contacts (company_id, phone_e164, name)
  values ('22000000-0000-4000-8000-0000000000a1', '+14155550142', 'Another Customer') returning id into v_other;

  foreach v_step in array array['changed', 'started', 'ended', 'removed'] loop
    delete from lou_private.proposals;
    perform public.api_lou_propose(
      '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', pg_temp.one('holds a customer''s words'), 30);
    perform public.api_lou_propose(
      '22000000-0000-4000-8000-0000000000b1', '22000000-0000-4000-8000-000000000001', pg_temp.one('another workspace'), 30);
    if v_step = 'changed' then
      -- An ordinary change to a customer removes nothing.
      update public.contacts set name = 'Sample Customer Two' where id = v_customer;
      if (select count(*) from lou_private.proposals where company_id = '22000000-0000-4000-8000-0000000000a1') is distinct from 1 then
        raise exception 'LQ-12: renaming a customer removed a proposal';
      end if;
      continue;
    elsif v_step = 'started' then
      update public.contacts set deleted_at = now(), erasure_started_at = now() where id = v_customer;
    elsif v_step = 'ended' then
      update public.contacts set erasure_completed_at = now() where id = v_customer;
    else
      delete from public.contacts where id = v_other;
    end if;
    if exists (select 1 from lou_private.proposals where company_id = '22000000-0000-4000-8000-0000000000a1') then
      raise exception 'LQ-12: a proposal outlived a customer (%)', v_step;
    end if;
    if (select count(*) from lou_private.proposals where company_id = '22000000-0000-4000-8000-0000000000b1') is distinct from 1 then
      raise exception 'LQ-12: a customer leaving (%) removed another workspace''s proposal', v_step;
    end if;
  end loop;

  -- And through the app's own erasure, which is what a person asks for.
  insert into public.contacts (company_id, phone_e164, name)
  values ('22000000-0000-4000-8000-0000000000a1', '+14155550143', 'Erased Customer') returning id into v_customer;
  perform public.api_lou_propose(
    '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', pg_temp.one('holds a customer''s words'), 30);
  perform public.api_contact_erasure(
    '22000000-0000-4000-8000-0000000000a1', v_customer, '{}'::uuid[], '22000000-0000-4000-8000-000000000001');
  if (select erasure_started_at from public.contacts where id = v_customer) is null then
    raise exception 'LQ-12: the erasure did not start, so this checks nothing';
  end if;
  if exists (select 1 from lou_private.proposals where company_id = '22000000-0000-4000-8000-0000000000a1') then
    raise exception 'LQ-12: a proposal outlived the erasure a person asked for';
  end if;
end $$;

-- LQ-14
-- Five proposals around the time a record went to the Trash: a minute before,
-- while an answer could still be under way, just after that hour, today, and
-- one of another workspace.
create temp table lq14 (name text primary key, id uuid not null);

create function pg_temp.proposals_around(p_trashed timestamptz) returns void
language plpgsql as $$
declare
  a1 constant uuid := '22000000-0000-4000-8000-0000000000a1';
  b1 constant uuid := '22000000-0000-4000-8000-0000000000b1';
  u1 constant uuid := '22000000-0000-4000-8000-000000000001';
  u2 constant uuid := '22000000-0000-4000-8000-000000000002';
begin
  delete from lou_private.proposals;
  delete from lq14;
  insert into lq14 (name, id)
  select 'before', id from public.api_lou_propose(a1, u2, pg_temp.one('before it went to the Trash'), 30);
  insert into lq14 (name, id)
  select 'within', id from public.api_lou_propose(a1, u2, pg_temp.one('an answer under way when it went'), 30);
  insert into lq14 (name, id)
  select 'since', id from public.api_lou_propose(a1, u1, pg_temp.one('since it went to the Trash'), 30);
  insert into lq14 (name, id)
  select 'today', id from public.api_lou_propose(a1, u1, pg_temp.one('today'), 30);
  insert into lq14 (name, id)
  select 'others', id from public.api_lou_propose(b1, u1, pg_temp.one('another workspace'), 30);
  update lou_private.proposals p
     set created_at = case l.name
           when 'before' then p_trashed - interval '1 minute'
           when 'within' then p_trashed + interval '59 minutes'
           when 'since' then p_trashed + interval '61 minutes'
           when 'others' then p_trashed - interval '1 minute'
           else now() end
    from lq14 l where l.id = p.id;
end $$;

-- Which of them are left, in that order.
create function pg_temp.left_of(p_case text, p_want text) returns void
language plpgsql as $$
declare
  v_left text;
begin
  select coalesce(string_agg(l.name, ' ' order by array_position(array['before', 'within', 'since', 'today', 'others'], l.name)), '')
    into v_left
    from lq14 l join lou_private.proposals p on p.id = l.id;
  if v_left is distinct from p_want then
    raise exception 'LQ-14: %: left are "%", and it should be "%"', p_case, v_left, p_want;
  end if;
end $$;

-- The app put something in the Trash just now. This makes it some days ago.
create function pg_temp.trashed_at(p_at timestamptz) returns void
language plpgsql as $$
declare
  c record;
begin
  for c in
    select table_name, column_name from information_schema.columns
     where table_schema = 'public' and data_type = 'timestamp with time zone'
       and table_name in ('attachments', 'calls', 'contacts', 'conversations', 'messages', 'scheduled_messages', 'task_comments', 'tasks')
       and column_name in ('deleted_at', 'trashed_at', 'trashed_with_source_at', 'trashed_with_conversation_at', 'voicemail_deleted_at')
  loop
    execute format('update public.%I set %I = $1 where %I = now()', c.table_name, c.column_name, c.column_name) using p_at;
  end loop;
end $$;

-- The app's own "Delete forever".
create function pg_temp.forever(p_case text, p_kind text, p_id uuid, p_by_hand boolean default true) returns void
language plpgsql as $$
declare
  v_outcome text;
begin
  if p_by_hand then
    v_outcome := public.api_purge_trash_item(p_kind, p_id, '22000000-0000-4000-8000-000000000001', '22000000-0000-4000-8000-0000000000a1') ->> 'outcome';
  else
    v_outcome := public.api_purge_trash_item(p_kind, p_id) ->> 'outcome';
  end if;
  if v_outcome is distinct from 'purged' then
    raise exception 'LQ-14: %: the app did not delete it for good (%), so this checks nothing', p_case, v_outcome;
  end if;
end $$;

do $$
declare
  a1 constant uuid := '22000000-0000-4000-8000-0000000000a1';
  u1 constant uuid := '22000000-0000-4000-8000-000000000001';
  line constant uuid := '22000000-0000-4000-8000-0000000000f1';
  v_trashed constant timestamptz := now() - interval '3 days';
  v_contact uuid;
  v_conversation uuid;
  v_other uuid;
  v_message uuid;
  v_task uuid;
  v_comment uuid;
  v_call uuid;
  v_file uuid;
  v_series uuid;
  v_case text;
begin
  insert into public.phone_numbers (id, company_id, number_e164, status, country, provisioning_key)
  values (line, a1, '+14155550144', 'active', 'US', 'lou-proposals-1');
  insert into public.contacts (company_id, phone_e164, name) values (a1, '+14155550145', 'Sample Customer')
  returning id into v_contact;
  insert into public.conversations (company_id, contact_id, phone_number_id)
  values (a1, v_contact, line) returning id into v_conversation;

  v_case := 'a text that went to the Trash and came back';
  perform pg_temp.proposals_around(v_trashed);
  insert into public.messages (company_id, conversation_id, direction, body)
  values (a1, v_conversation, 'note', 'the gate code is 0000') returning id into v_message;
  insert into public.tasks (company_id, title, created_by_user_id, message_id, conversation_id)
  values (a1, 'the gate code is 0000', u1, v_message, v_conversation) returning id into v_task;
  perform public.api_trash_message(a1, u1, v_message, null, true);
  perform public.api_restore_trash(a1, u1, 'message', v_message);
  if exists (select 1 from public.messages where id = v_message and deleted_at is not null) then
    raise exception 'LQ-14: %: it did not come back, so this checks nothing', v_case;
  end if;
  -- What a person does themselves takes nothing either: a task renamed and
  -- deleted, a repeat renamed, a voicemail written down again, deleted and
  -- brought back, a summary made again.
  update public.tasks set title = 'Open the gate', description = '' where id = v_task;
  perform public.delete_task(a1, v_task, u1);
  insert into public.task_series (company_id, kind, unit, time_zone, anchor_on, title, created_by_user_id, conversation_id)
  values (a1, 'schedule', 'week', 'America/Toronto', current_date, 'Open the gate', u1, v_conversation)
  returning id into v_series;
  update public.task_series set title = 'Close the gate', description = '' where id = v_series;
  insert into public.calls (company_id, call_session_id, phone_number_id, conversation_id, voicemail_transcript)
  values (a1, 'lou-proposals-call-0', line, v_conversation, 'please call me back') returning id into v_call;
  update public.calls set voicemail_transcript = 'please call back' where id = v_call;
  perform public.api_trash_call(a1, u1, v_call, true);
  perform public.api_restore_trash(a1, u1, 'voicemail', v_call);
  if exists (select 1 from public.calls where id = v_call and (voicemail_deleted_at is not null or voicemail_transcript is null)) then
    raise exception 'LQ-14: %: the voicemail did not come back, so this checks nothing', v_case;
  end if;
  insert into public.conversation_summaries (conversation_id, company_id, last_message_id, lines, model)
  values (v_conversation, a1, v_message, '[{"text":"gate"}]', 'sample-model');
  update public.conversation_summaries set lines = '[{"text":"the gate"}]' where conversation_id = v_conversation;
  perform pg_temp.left_of(v_case, 'before within since today others');
  -- So that the next check starts without a summary. It is the app that removes one, when a text is deleted for good.
  delete from public.conversation_summaries where conversation_id = v_conversation;

  v_case := 'a text';
  perform pg_temp.proposals_around(v_trashed);
  insert into public.messages (company_id, conversation_id, direction, body)
  values (a1, v_conversation, 'note', 'the gate code is 0000') returning id into v_message;
  perform public.api_trash_message(a1, u1, v_message);
  perform pg_temp.trashed_at(v_trashed);
  perform pg_temp.forever(v_case, 'message', v_message);
  perform pg_temp.left_of(v_case, 'since today others');

  -- The task keeps the text's words in view until the text is deleted for good.
  v_case := 'a text whose task was kept';
  perform pg_temp.proposals_around(v_trashed);
  insert into public.messages (company_id, conversation_id, direction, body)
  values (a1, v_conversation, 'note', 'the gate code is 0000') returning id into v_message;
  insert into public.tasks (company_id, title, created_by_user_id, message_id, conversation_id)
  values (a1, 'the gate code is 0000', u1, v_message, v_conversation) returning id into v_task;
  perform public.api_trash_message(a1, u1, v_message);
  perform pg_temp.trashed_at(v_trashed);
  perform pg_temp.forever(v_case, 'message', v_message);
  if exists (select 1 from public.tasks where id = v_task and (title ~ 'gate' or deleted_at is not null)) then
    raise exception 'LQ-14: %: the task was not kept without its words, so this checks nothing', v_case;
  end if;
  perform pg_temp.left_of(v_case, 'others');

  v_case := 'a text whose task went to the Trash a day ago';
  perform pg_temp.proposals_around(v_trashed);
  insert into public.messages (company_id, conversation_id, direction, body)
  values (a1, v_conversation, 'note', 'the gate code is 0000') returning id into v_message;
  insert into public.tasks (company_id, title, created_by_user_id, message_id, conversation_id)
  values (a1, 'the gate code is 0000', u1, v_message, v_conversation) returning id into v_task;
  perform public.api_trash_message(a1, u1, v_message);
  perform pg_temp.trashed_at(v_trashed);
  perform public.delete_task(a1, v_task, u1);
  perform pg_temp.trashed_at(now() - interval '1 day');
  perform pg_temp.forever(v_case, 'message', v_message);
  perform pg_temp.left_of(v_case, 'today others');

  v_case := 'a text whose task went to the Trash with it';
  perform pg_temp.proposals_around(v_trashed);
  insert into public.messages (company_id, conversation_id, direction, body)
  values (a1, v_conversation, 'note', 'the gate code is 0000') returning id into v_message;
  insert into public.tasks (company_id, title, created_by_user_id, message_id, conversation_id)
  values (a1, 'the gate code is 0000', u1, v_message, v_conversation) returning id into v_task;
  insert into public.task_comments (company_id, task_id, author_user_id, body)
  values (a1, v_task, u1, 'the gate code is 0000');
  perform public.api_trash_message(a1, u1, v_message, null, true);
  if not exists (select 1 from public.tasks where id = v_task and deleted_at is not null) then
    raise exception 'LQ-14: %: the task did not go with it, so this checks nothing', v_case;
  end if;
  perform pg_temp.trashed_at(v_trashed);
  perform pg_temp.forever(v_case, 'message', v_message);
  perform pg_temp.left_of(v_case, 'since today others');

  v_case := 'a text whose task repeats';
  perform pg_temp.proposals_around(v_trashed);
  insert into public.messages (company_id, conversation_id, direction, body)
  values (a1, v_conversation, 'note', 'the gate code is 0000') returning id into v_message;
  insert into public.task_series (company_id, kind, unit, time_zone, anchor_on, title, created_by_user_id, conversation_id)
  values (a1, 'schedule', 'week', 'America/Toronto', current_date, 'the gate code is 0000', u1, v_conversation)
  returning id into v_series;
  insert into public.tasks (company_id, title, created_by_user_id, message_id, conversation_id, series_id, occurrence_no)
  values (a1, 'the gate code is 0000', u1, v_message, v_conversation, v_series, 1) returning id into v_task;
  perform public.api_trash_message(a1, u1, v_message, null, true);
  perform pg_temp.trashed_at(v_trashed);
  perform pg_temp.forever(v_case, 'message', v_message);
  if exists (select 1 from public.task_series where id = v_series and title ~ 'gate') then
    raise exception 'LQ-14: %: the repeat kept its words, so this checks nothing', v_case;
  end if;
  perform pg_temp.left_of(v_case, 'others');

  v_case := 'a text in a conversation with a summary';
  perform pg_temp.proposals_around(v_trashed);
  insert into public.messages (company_id, conversation_id, direction, body)
  values (a1, v_conversation, 'note', 'the gate code is 0000') returning id into v_message;
  insert into public.conversation_summaries (conversation_id, company_id, last_message_id, lines, model)
  values (v_conversation, a1, v_message, '[{"text":"gate code 0000"}]', 'sample-model');
  perform public.api_trash_message(a1, u1, v_message);
  perform pg_temp.trashed_at(v_trashed);
  perform pg_temp.forever(v_case, 'message', v_message);
  if exists (select 1 from public.conversation_summaries where conversation_id = v_conversation) then
    raise exception 'LQ-14: %: the summary stayed, so this checks nothing', v_case;
  end if;
  perform pg_temp.left_of(v_case, 'others');

  v_case := 'a call';
  perform pg_temp.proposals_around(v_trashed);
  insert into public.calls (company_id, call_session_id, phone_number_id, conversation_id, voicemail_transcript)
  values (a1, 'lou-proposals-call-1', line, v_conversation, 'please call me back') returning id into v_call;
  perform public.api_trash_call(a1, u1, v_call);
  perform pg_temp.trashed_at(v_trashed);
  perform pg_temp.forever(v_case, 'call', v_call);
  perform pg_temp.left_of(v_case, 'since today others');

  v_case := 'a call whose task was kept';
  perform pg_temp.proposals_around(v_trashed);
  insert into public.calls (company_id, call_session_id, phone_number_id, conversation_id)
  values (a1, 'lou-proposals-call-2', line, v_conversation) returning id into v_call;
  insert into public.tasks (company_id, title, created_by_user_id, source_call_id, conversation_id)
  values (a1, 'the gate code is 0000', u1, v_call, v_conversation) returning id into v_task;
  perform public.api_trash_call(a1, u1, v_call);
  perform pg_temp.trashed_at(v_trashed);
  perform pg_temp.forever(v_case, 'call', v_call);
  if exists (select 1 from public.tasks where id = v_task and (title ~ 'gate' or deleted_at is not null)) then
    raise exception 'LQ-14: %: the task was not kept without its words, so this checks nothing', v_case;
  end if;
  perform pg_temp.left_of(v_case, 'others');

  v_case := 'a voicemail';
  perform pg_temp.proposals_around(v_trashed);
  insert into public.calls (company_id, call_session_id, phone_number_id, conversation_id, voicemail_transcript)
  values (a1, 'lou-proposals-call-3', line, v_conversation, 'please call me back') returning id into v_call;
  perform public.api_trash_call(a1, u1, v_call, true);
  perform pg_temp.trashed_at(v_trashed);
  perform pg_temp.forever(v_case, 'voicemail', v_call);
  if exists (select 1 from public.calls where id = v_call and voicemail_transcript is not null) then
    raise exception 'LQ-14: %: its words stayed, so this checks nothing', v_case;
  end if;
  perform pg_temp.left_of(v_case, 'since today others');

  v_case := 'a task';
  perform pg_temp.proposals_around(v_trashed);
  insert into public.tasks (company_id, title, created_by_user_id) values (a1, 'Fix the gate', u1) returning id into v_task;
  insert into public.task_comments (company_id, task_id, author_user_id, body)
  values (a1, v_task, u1, 'the gate code is 0000');
  perform public.delete_task(a1, v_task, u1);
  perform pg_temp.trashed_at(v_trashed);
  perform pg_temp.forever(v_case, 'task', v_task);
  perform pg_temp.left_of(v_case, 'since today others');

  -- A comment is deleted for good only by the nightly run, a month on.
  v_case := 'a comment';
  perform pg_temp.proposals_around(now() - interval '31 days');
  insert into public.tasks (company_id, title, created_by_user_id) values (a1, 'Fix the gate', u1) returning id into v_task;
  insert into public.task_comments (company_id, task_id, author_user_id, body, deleted_at)
  values (a1, v_task, u1, 'the gate code is 0000', now() - interval '31 days') returning id into v_comment;
  perform pg_temp.forever(v_case, 'task_comment', v_comment, false);
  perform pg_temp.left_of(v_case, 'since today others');

  v_case := 'a file';
  perform pg_temp.proposals_around(v_trashed);
  insert into public.attachments (company_id, owner_type, owner_id, storage_path, content_type, size_bytes, deleted_at, trashed_at)
  values (a1, 'task', v_task, 'lou-proposals/sample.pdf', 'application/pdf', 10, v_trashed, v_trashed) returning id into v_file;
  perform pg_temp.forever(v_case, 'file', v_file);
  perform pg_temp.left_of(v_case, 'since today others');

  v_case := 'a customer';
  perform pg_temp.proposals_around(v_trashed);
  insert into public.contacts (company_id, phone_e164, name) values (a1, '+14155550146', 'Another Sample')
  returning id into v_comment;
  update public.contacts set deleted_at = v_trashed, deleted_by_user_id = u1 where id = v_comment;
  perform pg_temp.forever(v_case, 'contact', v_comment);
  perform pg_temp.left_of(v_case, 'since today others');

  -- Its texts and its call have no time of their own: they count from the conversation's.
  v_case := 'a conversation';
  perform pg_temp.proposals_around(v_trashed);
  insert into public.contacts (company_id, phone_e164, name) values (a1, '+14155550147', 'Third Sample')
  returning id into v_contact;
  insert into public.conversations (company_id, contact_id, phone_number_id)
  values (a1, v_contact, line) returning id into v_other;
  insert into public.messages (company_id, conversation_id, direction, body)
  values (a1, v_other, 'note', 'the gate code is 0000') returning id into v_message;
  insert into public.calls (company_id, call_session_id, phone_number_id, conversation_id, voicemail_transcript)
  values (a1, 'lou-proposals-call-4', line, v_other, 'please call me back') returning id into v_call;
  insert into public.tasks (company_id, title, created_by_user_id, message_id, conversation_id)
  values (a1, 'the gate code is 0000', u1, v_message, v_other) returning id into v_task;
  insert into public.conversation_summaries (conversation_id, company_id, last_message_id, lines, model)
  values (v_other, a1, v_message, '[{"text":"gate code 0000"}]', 'sample-model');
  perform public.api_trash_conversations(a1, u1, array[v_other]);
  perform pg_temp.trashed_at(v_trashed);
  perform pg_temp.forever(v_case, 'conversation', v_other);
  if exists (select 1 from public.messages where id = v_message and purged_at is null)
     or exists (select 1 from public.tasks where id = v_task and title ~ 'gate') then
    raise exception 'LQ-14: %: its text or its task kept their words, so this checks nothing', v_case;
  end if;
  perform pg_temp.left_of(v_case, 'since today others');

  -- The task was moved to a conversation that stays, so it was in view until now.
  v_case := 'a conversation whose text has a task somewhere else';
  perform pg_temp.proposals_around(v_trashed);
  insert into public.contacts (company_id, phone_e164, name) values (a1, '+14155550148', 'Fourth Sample')
  returning id into v_contact;
  insert into public.conversations (company_id, contact_id, phone_number_id)
  values (a1, v_contact, line) returning id into v_other;
  insert into public.messages (company_id, conversation_id, direction, body)
  values (a1, v_other, 'note', 'the gate code is 0000') returning id into v_message;
  insert into public.tasks (company_id, title, created_by_user_id, message_id, conversation_id)
  values (a1, 'the gate code is 0000', u1, v_message, v_other) returning id into v_task;
  perform public.api_trash_conversations(a1, u1, array[v_other]);
  perform pg_temp.trashed_at(v_trashed);
  update public.tasks set conversation_id = v_conversation, deleted_at = null, trashed_at = null,
         trashed_with_conversation_at = null, deleted_by_user_id = null
   where id = v_task;
  perform pg_temp.forever(v_case, 'conversation', v_other);
  if exists (select 1 from public.tasks where id = v_task and title ~ 'gate') then
    raise exception 'LQ-14: %: the task kept its words, so this checks nothing', v_case;
  end if;
  perform pg_temp.left_of(v_case, 'others');

  -- A record marked as deleted for good that was never in the Trash: everything up to now goes.
  v_case := 'a record that was never in the Trash';
  perform pg_temp.proposals_around(v_trashed);
  insert into public.tasks (company_id, title, created_by_user_id) values (a1, 'Made from a text', u1) returning id into v_task;
  update public.tasks set purged_at = now() where id = v_task;
  perform pg_temp.left_of(v_case, 'others');
  -- It is removed once. Marking it again later takes nothing that was proposed in between.
  perform pg_temp.proposals_around(v_trashed);
  update public.tasks set purged_at = now() + interval '1 second' where id = v_task;
  perform pg_temp.left_of(v_case || ', marked again', 'before within since today others');

  -- A file that was not in the Trash goes with its record, which has its own mark.
  v_case := 'a file that was never in the Trash';
  insert into public.tasks (company_id, title, created_by_user_id) values (a1, 'Has a file', u1) returning id into v_task;
  insert into public.attachments (company_id, owner_type, owner_id, storage_path, content_type, size_bytes)
  values (a1, 'task', v_task, 'lou-proposals/sample-2.pdf', 'application/pdf', 10) returning id into v_file;
  delete from public.attachments where id = v_file;
  perform pg_temp.left_of(v_case, 'before within since today others');
end $$;

-- LQ-15
do $$
declare
  t record;
begin
  for t in
    select c.table_name
      from information_schema.columns c
      join information_schema.tables b on b.table_schema = c.table_schema and b.table_name = c.table_name and b.table_type = 'BASE TABLE'
     where c.table_schema = 'public' and c.column_name = 'purged_at' and c.table_name <> 'companies'
  loop
    if not exists (
      select 1 from pg_trigger g
       where g.tgrelid = format('public.%I', t.table_name)::regclass and g.tgname = 'lou_proposals_leave_purged' and g.tgenabled = 'O'
    ) then
      raise exception 'LQ-15: public.% is deleted for good by a mark, and Lou''s proposals do not leave with it', t.table_name;
    end if;
  end loop;
  if (select count(*) from pg_trigger where tgname = 'lou_proposals_leave_purged') is distinct from 5 then
    raise exception 'LQ-15: the tables deleted for good by a mark are not the five this test was written for';
  end if;
end $$;

-- A proposal written at a given time.
create function pg_temp.proposed_at(p_company uuid, p_user uuid, p_why text, p_at timestamptz) returns uuid
language plpgsql as $$
declare
  v_id uuid;
begin
  select id into v_id from public.api_lou_propose(p_company, p_user, pg_temp.one(p_why), 30);
  update lou_private.proposals set created_at = p_at where id = v_id;
  return v_id;
end $$;

-- LQ-13, after the checks that need the workspace open
do $$
begin
  delete from lou_private.proposals;
  perform public.api_lou_propose(
    '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', pg_temp.one('of a workspace that closes'), 30);
  perform public.api_lou_propose(
    '22000000-0000-4000-8000-0000000000b1', '22000000-0000-4000-8000-000000000001', pg_temp.one('another workspace'), 30);
  -- A change that closes nothing removes nothing.
  update public.companies set name = 'Sample Plumbing Two' where id = '22000000-0000-4000-8000-0000000000a1';
  if (select count(*) from lou_private.proposals) is distinct from 2 then
    raise exception 'LQ-13: renaming a workspace removed a proposal';
  end if;
  update public.companies set deleted_at = now(), purge_after = now() + interval '30 days'
   where id = '22000000-0000-4000-8000-0000000000a1';
  if exists (select 1 from lou_private.proposals where company_id = '22000000-0000-4000-8000-0000000000a1') then
    raise exception 'LQ-13: a proposal outlived its workspace''s closing';
  end if;
  if (select count(*) from lou_private.proposals where company_id = '22000000-0000-4000-8000-0000000000b1') is distinct from 1 then
    raise exception 'LQ-13: closing one workspace removed another''s proposal';
  end if;
  -- Erased at the end, with whatever was written in between.
  insert into lou_private.proposals (company_id, user_id, set_id, op, press, saw, expires_at)
  values ('22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', gen_random_uuid(),
          'PATCH /v1/tasks/:id', 'crew_change', repeat('0', 64), now() + interval '30 minutes');
  update public.companies set purged_at = now() where id = '22000000-0000-4000-8000-0000000000a1';
  if exists (select 1 from lou_private.proposals where company_id = '22000000-0000-4000-8000-0000000000a1') then
    raise exception 'LQ-13: a proposal outlived its workspace''s erasure';
  end if;
end $$;

-- LQ-16
do $$
declare
  a1 constant uuid := '22000000-0000-4000-8000-0000000000c1';
  b1 constant uuid := '22000000-0000-4000-8000-0000000000b1';
  v_held uuid;
  v_free uuid;
  v_gone integer;
begin
  -- Plumbing is closed and erased by now, so a third workspace is the one held.
  insert into public.companies
    (id, name, owner_user_id, country, requested_area_code, aup_accepted_at, subscription_status, plan)
  values (a1, 'Sample Electric', '22000000-0000-4000-8000-000000000001', 'US', '214', now(), 'active', 'pro');
  insert into public.company_members (company_id, user_id, role)
  values (a1, '22000000-0000-4000-8000-000000000002', 'owner');
  delete from lou_private.proposals;
  v_held := pg_temp.proposed_at(a1, '22000000-0000-4000-8000-000000000002', 'under a hold', now() - interval '31 days');
  v_free := pg_temp.proposed_at(b1, '22000000-0000-4000-8000-000000000001', 'no hold', now() - interval '31 days');
  update public.companies set legal_hold_at = now() where id = a1;
  if public.is_on_legal_hold(a1) is not true then
    raise exception 'LQ-16: the hold was not placed, so this checks nothing';
  end if;
  -- The sweep takes the other workspace's and leaves the held one's.
  v_gone := public.api_lou_sweep_proposals();
  if v_gone is distinct from 1 or exists (select 1 from lou_private.proposals where id = v_free)
     or not exists (select 1 from lou_private.proposals where id = v_held) then
    raise exception 'LQ-16: the sweep removed a proposal of a workspace under a legal hold, or left the other workspace''s';
  end if;
  -- Its own asking leaves them too.
  perform public.api_lou_propose(a1, '22000000-0000-4000-8000-000000000002', pg_temp.one('asked under a hold'), 30);
  if not exists (select 1 from lou_private.proposals where id = v_held) then
    raise exception 'LQ-16: asking again removed a proposal of a workspace under a legal hold';
  end if;
  -- And closing it.
  update public.companies set deleted_at = now(), purge_after = now() + interval '30 days' where id = a1;
  if not exists (select 1 from lou_private.proposals where id = v_held) then
    raise exception 'LQ-16: closing a workspace under a legal hold removed its proposals';
  end if;
  -- Once the hold is lifted, the sweep takes what is a month old.
  update public.companies set legal_hold_at = null where id = a1;
  v_gone := public.api_lou_sweep_proposals();
  if v_gone is distinct from 1 or exists (select 1 from lou_private.proposals where id = v_held) then
    raise exception 'LQ-16: a month-old proposal stayed after the hold was lifted';
  end if;
end $$;

rollback;
