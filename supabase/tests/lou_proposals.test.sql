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

create function pg_temp.one(p_why text default 'because') returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object(
    'op', 'PATCH /v1/tasks/:id',
    'ids', jsonb_build_object('id', '22000000-0000-4000-8000-0000000000f1'),
    'body', jsonb_build_object('title', 'Fix the tap'),
    'press', 'crew_change',
    'reaches', jsonb_build_array(),
    'why', p_why));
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
    'public.api_lou_press_set(uuid, uuid, uuid)',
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
  select count(*) into v_n from public.api_lou_press_set(v_set, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000001');
  if v_n is distinct from 0::bigint then raise exception 'LQ-8: somebody else pressed a set'; end if;
  select count(*) into v_n from public.api_lou_press_set(v_set, '22000000-0000-4000-8000-0000000000b1', '22000000-0000-4000-8000-000000000002');
  if v_n is distinct from 0::bigint then raise exception 'LQ-8: a set was pressed from another workspace'; end if;
  select count(*) into v_n from public.api_lou_press_set(null, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  if v_n is distinct from 0::bigint then raise exception 'LQ-8: no set was pressed and something came back'; end if;

  select count(*) into v_n from public.api_lou_press_set(v_set, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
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
  select count(*) into v_n from public.api_lou_press_set(v_set, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  if v_n is distinct from 0::bigint then raise exception 'LQ-8: a set was pressed twice'; end if;
  -- One that stopped waiting is not in the press.
  update lou_private.proposals set expires_at = now() - interval '1 second' where set_id = v_other;
  select count(*) into v_n from public.api_lou_press_set(v_other, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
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
  if v_gone <> 2 then
    raise exception 'LQ-11: the sweep removed % and not the two that are a month old', v_gone;
  end if;
  if exists (select 1 from lou_private.proposals where id in (v_old, v_others)) then
    raise exception 'LQ-11: a proposal of a month ago is still kept';
  end if;
  if not exists (select 1 from lou_private.proposals where id = v_young) then
    raise exception 'LQ-11: the sweep removed a proposal younger than a month';
  end if;
  if public.api_lou_sweep_proposals() <> 0 then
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
      if (select count(*) from lou_private.proposals where company_id = '22000000-0000-4000-8000-0000000000a1') <> 1 then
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
    if (select count(*) from lou_private.proposals where company_id = '22000000-0000-4000-8000-0000000000b1') <> 1 then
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

-- LQ-13
do $$
begin
  delete from lou_private.proposals;
  perform public.api_lou_propose(
    '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', pg_temp.one('of a workspace that closes'), 30);
  perform public.api_lou_propose(
    '22000000-0000-4000-8000-0000000000b1', '22000000-0000-4000-8000-000000000001', pg_temp.one('another workspace'), 30);
  -- A change that closes nothing removes nothing.
  update public.companies set name = 'Sample Plumbing Two' where id = '22000000-0000-4000-8000-0000000000a1';
  if (select count(*) from lou_private.proposals) <> 2 then
    raise exception 'LQ-13: renaming a workspace removed a proposal';
  end if;
  update public.companies set deleted_at = now(), purge_after = now() + interval '30 days'
   where id = '22000000-0000-4000-8000-0000000000a1';
  if exists (select 1 from lou_private.proposals where company_id = '22000000-0000-4000-8000-0000000000a1') then
    raise exception 'LQ-13: a proposal outlived its workspace''s closing';
  end if;
  if (select count(*) from lou_private.proposals where company_id = '22000000-0000-4000-8000-0000000000b1') <> 1 then
    raise exception 'LQ-13: closing one workspace removed another''s proposal';
  end if;
  -- Erased at the end, with whatever was written in between.
  insert into lou_private.proposals (company_id, user_id, set_id, op, press, expires_at)
  values ('22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002', gen_random_uuid(),
          'PATCH /v1/tasks/:id', 'crew_change', now() + interval '30 minutes');
  update public.companies set purged_at = now() where id = '22000000-0000-4000-8000-0000000000a1';
  if exists (select 1 from lou_private.proposals where company_id = '22000000-0000-4000-8000-0000000000a1') then
    raise exception 'LQ-13: a proposal outlived its workspace''s erasure';
  end if;
end $$;

-- LQ-14
create function pg_temp.proposed_at(p_company uuid, p_user uuid, p_why text, p_at timestamptz) returns uuid
language plpgsql as $$
declare
  v_id uuid;
begin
  select id into v_id from public.api_lou_propose(p_company, p_user, pg_temp.one(p_why), 30);
  update lou_private.proposals set created_at = p_at where id = v_id;
  return v_id;
end $$;

do $$
declare
  a1 constant uuid := '22000000-0000-4000-8000-0000000000a1';
  b1 constant uuid := '22000000-0000-4000-8000-0000000000b1';
  u1 constant uuid := '22000000-0000-4000-8000-000000000001';
  u2 constant uuid := '22000000-0000-4000-8000-000000000002';
  v_trashed constant timestamptz := now() - interval '3 days';
  v_contact uuid;
  v_conversation uuid;
  v_message uuid;
  v_task uuid;
  v_comment uuid;
  v_call uuid;
  v_file uuid;
  v_before uuid;
  v_within uuid;
  v_since uuid;
  v_others uuid;
  v_kind text;
begin
  insert into public.phone_numbers (id, company_id, number_e164, status, country, provisioning_key)
  values ('22000000-0000-4000-8000-0000000000f1', a1, '+14155550144', 'active', 'US', 'lou-proposals-1');
  insert into public.contacts (company_id, phone_e164, name) values (a1, '+14155550145', 'Trashed Customer')
  returning id into v_contact;
  insert into public.conversations (company_id, contact_id, phone_number_id)
  values (a1, v_contact, '22000000-0000-4000-8000-0000000000f1') returning id into v_conversation;
  insert into public.messages (company_id, conversation_id, direction, body)
  values (a1, v_conversation, 'note', 'the gate code is 0000') returning id into v_message;
  insert into public.tasks (company_id, title, created_by_user_id) values (a1, 'Fix the gate', u1) returning id into v_task;
  insert into public.task_comments (company_id, task_id, author_user_id, body)
  values (a1, v_task, u1, 'the gate code is 0000') returning id into v_comment;
  insert into public.calls (company_id, call_session_id, phone_number_id, voicemail_transcript)
  values (a1, 'lou-proposals-vm-1', '22000000-0000-4000-8000-0000000000f1', 'please call me back') returning id into v_call;

  foreach v_kind in array array['not purged', 'message', 'task', 'task_comment', 'voicemail', 'call', 'conversation', 'contact', 'never in the Trash'] loop
    delete from lou_private.proposals;
    v_before := pg_temp.proposed_at(a1, u2, 'before it went to the Trash', v_trashed - interval '1 minute');
    v_within := pg_temp.proposed_at(a1, u2, 'an answer under way when it went', v_trashed + interval '59 minutes');
    v_since := pg_temp.proposed_at(a1, u1, 'since it went to the Trash', v_trashed + interval '61 minutes');
    v_others := pg_temp.proposed_at(b1, u1, 'another workspace', v_trashed - interval '1 minute');

    if v_kind = 'not purged' then
      -- Going to the Trash, coming back and any other change remove nothing.
      update public.messages set deleted_at = v_trashed where id = v_message;
      update public.messages set deleted_at = null, body = 'the gate code is 1111' where id = v_message;
      update public.calls set voicemail_deleted_at = v_trashed, voicemail_transcript = 'please call back' where id = v_call;
      update public.calls set voicemail_deleted_at = null where id = v_call;
      update public.task_comments set deleted_at = v_trashed where id = v_comment;
      update public.task_comments set deleted_at = null where id = v_comment;
      if (select count(*) from lou_private.proposals) <> 4 then
        raise exception 'LQ-14: a record that was not deleted for good removed a proposal';
      end if;
      continue;
    elsif v_kind = 'message' then
      update public.messages set deleted_at = v_trashed where id = v_message;
      update public.messages set body = '', purged_at = now() where id = v_message;
    elsif v_kind = 'task' then
      update public.tasks set deleted_at = v_trashed where id = v_task;
      update public.tasks set purged_at = now() where id = v_task;
    elsif v_kind = 'task_comment' then
      insert into public.task_comments (company_id, task_id, author_user_id, body, deleted_at)
      values (a1, v_task, u1, 'the gate code is 0000', v_trashed) returning id into v_comment;
      delete from public.task_comments where id = v_comment;
    elsif v_kind = 'voicemail' then
      update public.calls set voicemail_deleted_at = v_trashed where id = v_call;
      update public.calls set voicemail_transcript = null where id = v_call;
    elsif v_kind = 'call' then
      update public.calls set deleted_at = v_trashed where id = v_call;
      update public.calls set purged_at = now() where id = v_call;
    elsif v_kind = 'conversation' then
      update public.conversations set deleted_at = v_trashed where id = v_conversation;
      update public.conversations set purged_at = now() where id = v_conversation;
    elsif v_kind = 'contact' then
      update public.contacts set deleted_at = v_trashed where id = v_contact;
      update public.contacts set purged_at = now() where id = v_contact;
    else
      -- Removed without a day in the Trash, as a task made from a purged text is: everything up to now goes.
      insert into public.tasks (company_id, title, created_by_user_id) values (a1, 'Made from a text', u1) returning id into v_task;
      update public.tasks set purged_at = now() where id = v_task;
      if exists (select 1 from lou_private.proposals where company_id = a1) then
        raise exception 'LQ-14: a proposal outlived a record that was removed without a day in the Trash';
      end if;
      if not exists (select 1 from lou_private.proposals where id = v_others) then
        raise exception 'LQ-14: a record removed in one workspace cleared another''s proposal';
      end if;
      -- It is removed once. Marking it again later takes nothing that was proposed in between.
      v_since := pg_temp.proposed_at(a1, u1, 'after it was removed', now());
      update public.tasks set purged_at = now() + interval '1 second' where id = v_task;
      if not exists (select 1 from lou_private.proposals where id = v_since) then
        raise exception 'LQ-14: a record already deleted for good removed a later proposal';
      end if;
      continue;
    end if;

    if exists (select 1 from lou_private.proposals where id in (v_before, v_within)) then
      raise exception 'LQ-14: a proposal written before a % went to the Trash outlived it', v_kind;
    end if;
    if not exists (select 1 from lou_private.proposals where id = v_since) then
      raise exception 'LQ-14: deleting a % for good removed a proposal written since it went to the Trash', v_kind;
    end if;
    if not exists (select 1 from lou_private.proposals where id = v_others) then
      raise exception 'LQ-14: deleting a % for good cleared another workspace''s proposal', v_kind;
    end if;
  end loop;

  -- A file that was in the Trash by itself.
  delete from lou_private.proposals;
  v_before := pg_temp.proposed_at(a1, u2, 'before it went to the Trash', v_trashed - interval '1 minute');
  v_since := pg_temp.proposed_at(a1, u1, 'since it went to the Trash', v_trashed + interval '61 minutes');
  insert into public.tasks (company_id, title, created_by_user_id) values (a1, 'Has a file', u1) returning id into v_task;
  insert into public.attachments (company_id, owner_type, owner_id, storage_path, content_type, size_bytes, deleted_at)
  values (a1, 'task', v_task, 'lou-proposals/sample.pdf', 'application/pdf', 10, v_trashed) returning id into v_file;
  delete from public.attachments where id = v_file;
  if exists (select 1 from lou_private.proposals where id = v_before)
     or not exists (select 1 from lou_private.proposals where id = v_since) then
    raise exception 'LQ-14: a file deleted for good did not take exactly what was proposed before it went to the Trash';
  end if;
  -- A file or a comment that was not in the Trash goes with its record, which has its own mark.
  insert into public.attachments (company_id, owner_type, owner_id, storage_path, content_type, size_bytes)
  values (a1, 'task', v_task, 'lou-proposals/sample-2.pdf', 'application/pdf', 10) returning id into v_file;
  delete from public.attachments where id = v_file;
  if not exists (select 1 from lou_private.proposals where id = v_since) then
    raise exception 'LQ-14: a file that was never in the Trash removed a proposal';
  end if;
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
  if (select count(*) from pg_trigger where tgname = 'lou_proposals_leave_purged') <> 5 then
    raise exception 'LQ-15: the tables deleted for good by a mark are not the five this test was written for';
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
  if v_gone <> 1 or exists (select 1 from lou_private.proposals where id = v_free)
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
  if v_gone <> 1 or exists (select 1 from lou_private.proposals where id = v_held) then
    raise exception 'LQ-16: a month-old proposal stayed after the hold was lifted';
  end if;
end $$;

rollback;
