-- How many questions Lou answers at once, for a person and for a workspace.
--
--   LA-1  nobody but the server reaches the count or its two functions
--   LA-2  a person is let in up to their limit, and no further
--   LA-3  a workspace is let in up to its limit, whoever asks
--   LA-4  a question that ended makes room again
--   LA-5  a question that never said it ended stops counting after two minutes
--   LA-6  a limit that is missing, zero, negative or absurd lets nothing in
--   LA-7  one workspace's questions are not another's

\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email, encrypted_password, email_confirmed_at,
                        created_at, updated_at, aud, role)
values ('22000000-0000-4000-8000-000000000001', 'lou-asking@test.local', '', now(),
        now(), now(), 'authenticated', 'authenticated')
on conflict (id) do nothing;

insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at,
   subscription_status, plan)
values ('22000000-0000-4000-8000-0000000000a1', 'Sample Plumbing',
        '22000000-0000-4000-8000-000000000001', 'US', '212', now(), 'active', 'pro'),
       ('22000000-0000-4000-8000-0000000000b1', 'Sample Roofing',
        '22000000-0000-4000-8000-000000000001', 'US', '213', now(), 'active', 'pro');

-- LA-1
do $$
declare
  r text;
  f text;
begin
  foreach r in array array['anon', 'authenticated', 'lou_reader'] loop
    if has_table_privilege(r, 'lou_private.asking', 'SELECT, INSERT, UPDATE, DELETE') then
      raise exception 'LA-1: % can reach lou_private.asking', r;
    end if;
    foreach f in array array[
      'public.api_lou_asking_begin(uuid, uuid, integer, integer)',
      'public.api_lou_asking_end(uuid)'
    ] loop
      if has_function_privilege(r, f, 'EXECUTE') then
        raise exception 'LA-1: % can run %', r, f;
      end if;
    end loop;
  end loop;
  if has_function_privilege('service_role', 'public.api_lou_asking_begin(uuid, uuid, integer, integer)', 'EXECUTE') is distinct from true
     or has_function_privilege('service_role', 'public.api_lou_asking_end(uuid)', 'EXECUTE') is distinct from true then
    raise exception 'LA-1: the server cannot count questions';
  end if;
  if (select relrowsecurity from pg_class where oid = 'lou_private.asking'::regclass) is distinct from true then
    raise exception 'LA-1: lou_private.asking has no row security';
  end if;
  foreach f in array array[
    'public.api_lou_asking_begin(uuid, uuid, integer, integer)',
    'public.api_lou_asking_end(uuid)'
  ] loop
    if (select prosecdef from pg_proc where oid = f::regprocedure) is distinct from true
       or (select proconfig from pg_proc where oid = f::regprocedure) is distinct from array['search_path=""'] then
      raise exception 'LA-1: % is not fenced to its own search path', f;
    end if;
  end loop;
end $$;

-- LA-2, LA-3 and LA-4
do $$
declare
  a constant uuid := '22000000-0000-4000-8000-0000000000a1';
  sam constant uuid := '22000000-0000-4000-8000-000000000011';
  alex constant uuid := '22000000-0000-4000-8000-000000000012';
  priya constant uuid := '22000000-0000-4000-8000-000000000013';
  first uuid;
  second uuid;
  third uuid;
begin
  first := public.api_lou_asking_begin(a, sam, 2, 3);
  second := public.api_lou_asking_begin(a, sam, 2, 3);
  if first is null or second is null or first is not distinct from second then
    raise exception 'LA-2: a person''s first two questions were not let in';
  end if;
  if public.api_lou_asking_begin(a, sam, 2, 3) is not null then
    raise exception 'LA-2: a person''s third question at once was let in';
  end if;
  if (select count(*) from lou_private.asking where company_id = a) is distinct from 2 then
    raise exception 'LA-2: a question that was not let in was counted';
  end if;

  third := public.api_lou_asking_begin(a, alex, 2, 3);
  if third is null then
    raise exception 'LA-3: another person was kept out while the workspace had room';
  end if;
  if public.api_lou_asking_begin(a, priya, 2, 3) is not null then
    raise exception 'LA-3: a fourth question at once was let in to a workspace of three';
  end if;

  perform public.api_lou_asking_end(first);
  if public.api_lou_asking_begin(a, priya, 2, 3) is null then
    raise exception 'LA-4: a question that ended made no room';
  end if;
  -- Ending twice, or ending nothing, changes nothing.
  perform public.api_lou_asking_end(first);
  perform public.api_lou_asking_end(null);
  if (select count(*) from lou_private.asking where company_id = a) is distinct from 3 then
    raise exception 'LA-4: ending a question twice took another one out';
  end if;
end $$;

-- LA-5
do $$
declare
  a constant uuid := '22000000-0000-4000-8000-0000000000a1';
  sam constant uuid := '22000000-0000-4000-8000-000000000011';
begin
  update lou_private.asking set started_at = now() - interval '119 seconds' where company_id = a;
  if public.api_lou_asking_begin(a, sam, 2, 3) is not null then
    raise exception 'LA-5: a question was forgotten before two minutes';
  end if;
  update lou_private.asking set started_at = now() - interval '121 seconds' where company_id = a;
  if public.api_lou_asking_begin(a, sam, 2, 3) is null then
    raise exception 'LA-5: questions that never ended still count after two minutes';
  end if;
  if (select count(*) from lou_private.asking where company_id = a) is distinct from 1 then
    raise exception 'LA-5: the old questions were not cleared away';
  end if;
  delete from lou_private.asking where company_id = a;
end $$;

-- LA-6
do $$
declare
  a constant uuid := '22000000-0000-4000-8000-0000000000a1';
  sam constant uuid := '22000000-0000-4000-8000-000000000011';
  l record;
  failed boolean;
begin
  for l in
    select * from (values (null::integer, 3), (2, null::integer), (0, 3), (2, 0), (-1, 3), (2, -1), (101, 3), (2, 101)) as v(person, workspace)
  loop
    if public.api_lou_asking_begin(a, sam, l.person, l.workspace) is not null then
      raise exception 'LA-6: limits of % and % let a question in', l.person, l.workspace;
    end if;
  end loop;
  if (select count(*) from lou_private.asking where company_id = a) is distinct from 0 then
    raise exception 'LA-6: a question that was not let in was counted';
  end if;
  failed := false;
  begin
    perform public.api_lou_asking_begin(null, sam, 2, 3);
  exception when others then failed := true;
  end;
  if failed is distinct from true then raise exception 'LA-6: a question with no workspace was not refused'; end if;
  failed := false;
  begin
    perform public.api_lou_asking_begin(a, null, 2, 3);
  exception when others then failed := true;
  end;
  if failed is distinct from true then raise exception 'LA-6: a question with no person was not refused'; end if;
end $$;

-- LA-7
do $$
declare
  a constant uuid := '22000000-0000-4000-8000-0000000000a1';
  b constant uuid := '22000000-0000-4000-8000-0000000000b1';
  sam constant uuid := '22000000-0000-4000-8000-000000000011';
begin
  if public.api_lou_asking_begin(a, sam, 1, 1) is null then
    raise exception 'LA-7: the first workspace was not let in';
  end if;
  -- The same person, in another workspace they belong to.
  if public.api_lou_asking_begin(b, sam, 1, 1) is null then
    raise exception 'LA-7: one workspace''s question kept another workspace out';
  end if;
  if public.api_lou_asking_begin(a, sam, 1, 1) is not null or public.api_lou_asking_begin(b, sam, 1, 1) is not null then
    raise exception 'LA-7: a full workspace was let in';
  end if;
end $$;

rollback;

\echo 'lou_asking: all checks passed'
