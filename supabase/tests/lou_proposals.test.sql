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
--   LQ-7  a person never has more than thirty waiting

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
    'public.api_lou_pressed(uuid, uuid, integer)',
    'public.api_lou_dismiss(uuid, uuid, uuid)'
  ];
begin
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
    (select jsonb_agg(pg_temp.one() -> 0) from generate_series(1, 11))] loop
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
    v_good || jsonb_build_object('query', jsonb_build_object('q', repeat('q', 4001)))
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

  if public.api_lou_pressed(v_a, '22000000-0000-4000-8000-0000000000a1', 200) is distinct from false then
    raise exception 'LQ-5: a proposal nobody pressed was finished';
  end if;
  perform public.api_lou_press(v_a, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  perform public.api_lou_press(v_b, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  if public.api_lou_pressed(v_a, '22000000-0000-4000-8000-0000000000b1', 200) is distinct from false then
    raise exception 'LQ-5: another workspace finished it';
  end if;
  -- Each answer is read in a statement of its own: a statement does not see what it wrote.
  v_ok := public.api_lou_pressed(v_a, '22000000-0000-4000-8000-0000000000a1', 204);
  if v_ok is distinct from true
     or (select status from lou_private.proposals where id = v_a) is distinct from 'done'
     or (select result_status from lou_private.proposals where id = v_a) is distinct from 204 then
    raise exception 'LQ-5: a pressed proposal the route took was not marked done';
  end if;
  v_ok := public.api_lou_pressed(v_a, '22000000-0000-4000-8000-0000000000a1', 500);
  if v_ok is distinct from false
     or (select status from lou_private.proposals where id = v_a) is distinct from 'done' then
    raise exception 'LQ-5: it was finished twice';
  end if;
  v_ok := public.api_lou_pressed(v_b, '22000000-0000-4000-8000-0000000000a1', 422);
  if v_ok is distinct from true
     or (select status from lou_private.proposals where id = v_b) is distinct from 'refused' then
    raise exception 'LQ-5: a pressed proposal the route refused was not marked refused';
  end if;
  -- No answer at all is not a yes.
  perform public.api_lou_press(v_c, '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002');
  perform public.api_lou_pressed(v_c, '22000000-0000-4000-8000-0000000000a1', null);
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
  for i in 1..7 loop
    perform public.api_lou_propose(
      '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002',
      (select jsonb_agg(pg_temp.one() -> 0) from generate_series(1, 5)), 30);
  end loop;
  select count(*) into v_n from lou_private.proposals
   where company_id = '22000000-0000-4000-8000-0000000000a1' and user_id = '22000000-0000-4000-8000-000000000002' and status = 'waiting';
  if v_n is distinct from 30::bigint then
    raise exception 'LQ-7: a person has % waiting', v_n;
  end if;
  if (select status from lou_private.proposals where id = v_first) is distinct from 'dismissed' then
    raise exception 'LQ-7: the oldest did not make room';
  end if;
  -- Another person's are not counted with them, nor taken to make room.
  perform public.api_lou_propose('22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000001', pg_temp.one('the owner''s'), 30);
  perform public.api_lou_propose(
    '22000000-0000-4000-8000-0000000000a1', '22000000-0000-4000-8000-000000000002',
    (select jsonb_agg(pg_temp.one() -> 0) from generate_series(1, 10)), 30);
  select count(*) into v_n from lou_private.proposals
   where company_id = '22000000-0000-4000-8000-0000000000a1' and user_id = '22000000-0000-4000-8000-000000000001' and status = 'waiting';
  if v_n is distinct from 1::bigint then
    raise exception 'LQ-7: one person''s proposals made room for another''s';
  end if;
end $$;

rollback;
