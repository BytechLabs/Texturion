-- A proposal keeps what its person was shown (D267, D324).
--
-- A card says more than the request does: which fields were left out because
-- a row held nothing, whether more records like this one are not covered, and
-- what each record was called and held when the card was made. The first two
-- are kept as they are, so that the card reads the same when it is opened
-- again. The third is kept as a mark of what was read: the press reads it
-- again and stops when the mark differs, whatever the request changes.
--
-- It also keeps where it stood in its answer. One press runs the changes of a
-- set in the order Lou proposed them, and they are written in one moment, so
-- nothing else tells the first from the last.

-- destructive-ok: nothing writes this table yet, as no route hands Lou the
-- tool that proposes, so it holds no rows. One written before this would have
-- no mark to press by, and a press without a mark is what this takes away.
delete from lou_private.proposals;

alter table lou_private.proposals
  add column left_out text[] not null default '{}'
    check (cardinality(left_out) <= 50 and octet_length(left_out::text) <= 2000),
  add column more boolean not null default false,
  -- Never the names themselves: a mark made from them, and from what the record held.
  add column saw text not null check (saw ~ '^[0-9a-f]{64}$'),
  add column place smallint not null default 1 check (place between 1 and 50),
  add constraint proposals_place_once unique (set_id, place);

-- Written down in the order given, and answered in that order: the caller
-- tells which proposal got which id by where it stands.
create or replace function public.api_lou_propose(
  p_company_id uuid, p_user_id uuid, p_rows jsonb, p_minutes integer
) returns table (id uuid, set_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_set uuid := gen_random_uuid();
  v_count integer;
begin
  if p_company_id is null or p_user_id is null then
    raise exception 'api_lou_propose: nobody to propose to';
  end if;
  if coalesce(p_minutes between 1 and 60, false) is not true then
    raise exception 'api_lou_propose: not a time to wait';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'api_lou_propose: not a list';
  end if;
  v_count := jsonb_array_length(p_rows);
  if v_count < 1 or v_count > 50 then
    raise exception 'api_lou_propose: one to fifty at a time';
  end if;
  -- Only somebody who is in the workspace now.
  if not exists (
    select 1 from public.company_members m
     where m.company_id = p_company_id and m.user_id = p_user_id and m.deactivated_at is null
  ) then
    raise exception 'api_lou_propose: not a member';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('lou_propose:' || p_company_id::text || ':' || p_user_id::text, 0));
  -- A proposal holds words that may be a customer's. A month on, nobody needs it.
  delete from lou_private.proposals p
   where p.company_id = p_company_id and p.created_at < now() - interval '30 days'
     and not public.is_on_legal_hold(p_company_id);
  -- The same request asked for again takes the place of the one that waited:
  -- a person is never shown one change twice, whatever became of the first.
  update lou_private.proposals p
     set status = 'dismissed', finished_at = now()
   where p.company_id = p_company_id and p.user_id = p_user_id and p.status = 'waiting'
     and exists (
       select 1
         from jsonb_array_elements(p_rows) as e(one)
        where e.one ->> 'op' = p.op
          and coalesce(e.one -> 'ids', '{}'::jsonb) = p.ids
          and coalesce(e.one -> 'body', 'null'::jsonb) = coalesce(p.body, 'null'::jsonb)
          and coalesce(e.one -> 'query', 'null'::jsonb) = coalesce(p.query, 'null'::jsonb)
     );
  -- What stopped waiting on its own is said so, and the oldest make room.
  update lou_private.proposals p
     set status = 'dismissed', finished_at = now()
   where p.company_id = p_company_id and p.user_id = p_user_id and p.status = 'waiting'
     and (p.expires_at <= now() or p.id in (
       select w.id from lou_private.proposals w
        where w.company_id = p_company_id and w.user_id = p_user_id and w.status = 'waiting'
        order by w.created_at desc, w.id
        offset greatest(100 - v_count, 0)
     ));

  return query
  with given as materialized (
    select gen_random_uuid() as new_id, e.at, r.*
      from jsonb_array_elements(p_rows) with ordinality as e(one, at)
     cross join lateral jsonb_to_record(e.one)
        as r(op text, ids jsonb, body jsonb, query jsonb, press text, reaches text[], before jsonb, why text,
             left_out text[], more boolean, saw text)
  ), written as (
    insert into lou_private.proposals
      (id, company_id, user_id, set_id, op, ids, body, query, press, reaches, before, why, left_out, more, saw, place,
       expires_at)
    select g.new_id, p_company_id, p_user_id, v_set, g.op, coalesce(g.ids, '{}'::jsonb), g.body, g.query, g.press,
           coalesce(g.reaches, '{}'), g.before, coalesce(g.why, ''), coalesce(g.left_out, '{}'), coalesce(g.more, false),
           g.saw, g.at::smallint, now() + make_interval(mins => p_minutes)
      from given g
    returning 1
  )
  select g.new_id, v_set from given g order by g.at;
end;
$$;

-- The three that hand a proposal over also hand over what its card says beside.
drop function public.api_lou_proposals_waiting(uuid, uuid);
drop function public.api_lou_press(uuid, uuid, uuid);
drop function public.api_lou_press_set(uuid, uuid, uuid);

-- What is waiting for one person, the newest answer first, each in the order it was given.
create function public.api_lou_proposals_waiting(p_company_id uuid, p_user_id uuid)
returns table (
  id uuid, set_id uuid, op text, ids jsonb, body jsonb, query jsonb, press text,
  reaches text[], before jsonb, why text, created_at timestamptz, expires_at timestamptz,
  left_out text[], more boolean, saw text, place smallint
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.set_id, p.op, p.ids, p.body, p.query, p.press, p.reaches, p.before, p.why, p.created_at, p.expires_at,
         p.left_out, p.more, p.saw, p.place
    from lou_private.proposals p
   where p.company_id = p_company_id and p.user_id = p_user_id
     and p.status = 'waiting' and p.expires_at > now()
   order by p.created_at desc, p.set_id, p.place
   limit 100;
$$;

-- The press: its own person, in its own workspace, once, while it waits.
create function public.api_lou_press(p_id uuid, p_company_id uuid, p_user_id uuid)
returns table (
  id uuid, set_id uuid, op text, ids jsonb, body jsonb, query jsonb, press text, reaches text[], before jsonb,
  left_out text[], more boolean, saw text, place smallint
)
language sql
security definer
set search_path = ''
as $$
  update lou_private.proposals p
     set status = 'pressed', pressed_at = now()
   where p.id = p_id and p.company_id = p_company_id and p.user_id = p_user_id
     and p.status = 'waiting' and p.expires_at > now()
  returning p.id, p.set_id, p.op, p.ids, p.body, p.query, p.press, p.reaches, p.before, p.left_out, p.more, p.saw, p.place;
$$;

-- One press for the changes of a set that stay inside the crew.
create function public.api_lou_press_set(p_set_id uuid, p_company_id uuid, p_user_id uuid)
returns table (
  id uuid, set_id uuid, op text, ids jsonb, body jsonb, query jsonb, press text, reaches text[], before jsonb,
  left_out text[], more boolean, saw text, place smallint
)
language sql
security definer
set search_path = ''
as $$
  update lou_private.proposals p
     set status = 'pressed', pressed_at = now()
   where p.set_id = p_set_id and p.company_id = p_company_id and p.user_id = p_user_id
     and p.status = 'waiting' and p.expires_at > now()
     and p.press = 'crew_change' and p.reaches = '{}'
  returning p.id, p.set_id, p.op, p.ids, p.body, p.query, p.press, p.reaches, p.before, p.left_out, p.more, p.saw, p.place;
$$;

do $$
declare
  f text;
  r text;
begin
  foreach f in array array[
    'public.api_lou_proposals_waiting(uuid, uuid)',
    'public.api_lou_press(uuid, uuid, uuid)',
    'public.api_lou_press_set(uuid, uuid, uuid)'
  ] loop
    execute format('revoke all on function %s from public', f);
    foreach r in array array['anon', 'authenticated', 'lou_reader'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on function %s from %I', f, r);
      end if;
    end loop;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
end $$;
