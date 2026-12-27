-- What Lou proposes, kept until the person presses (D264).
--
-- Lou changes nothing. It writes down a request to one of the app's own routes,
-- exactly as that route's schema read it, and the person it works for sees it
-- and presses. Only then does the server send that request to the route, signed
-- in as that person, so every rule the app has for them is asked again.
--
-- This table is the server's alone. A proposal belongs to one person in one
-- workspace, can be pressed once, and stops waiting after a while.

create table lou_private.proposals (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  -- The person Lou was working for. Nobody else can press it.
  user_id uuid not null,
  -- The proposals of one answer. One press can cover several of a set only
  -- when each stays inside the crew.
  set_id uuid not null,
  -- `METHOD /v1/path`, a name from the server's own list.
  op text not null check (char_length(op) between 8 and 120),
  -- The ids the path asks for, by name.
  ids jsonb not null default '{}'::jsonb check (jsonb_typeof(ids) = 'object'),
  body jsonb,
  query jsonb,
  press text not null check (press in ('customer_or_money', 'crew_change', 'careful')),
  reaches text[] not null default '{}',
  -- Lou's one line on why, shown beside the press as something Lou said.
  why text not null default '' check (char_length(why) <= 300),
  status text not null default 'waiting'
    check (status in ('waiting', 'pressed', 'done', 'refused', 'dismissed')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  pressed_at timestamptz,
  finished_at timestamptz,
  -- What the route answered, as a status and nothing more.
  result_status integer,
  check (octet_length(coalesce(body::text, '')) <= 20000),
  check (octet_length(coalesce(query::text, '')) <= 4000),
  check (octet_length(ids::text) <= 1000)
);

create index lou_proposals_person on lou_private.proposals (company_id, user_id, status, created_at desc);

alter table lou_private.proposals enable row level security;
revoke all on table lou_private.proposals from public;

-- Write down one answer's proposals. At most ten at a time, and a person never
-- has more than thirty waiting: the oldest of theirs stop waiting to make room.
create function public.api_lou_propose(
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
  if v_count < 1 or v_count > 10 then
    raise exception 'api_lou_propose: one to ten at a time';
  end if;
  -- Only somebody who is in the workspace now.
  if not exists (
    select 1 from public.company_members m
     where m.company_id = p_company_id and m.user_id = p_user_id and m.deactivated_at is null
  ) then
    raise exception 'api_lou_propose: not a member';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('lou_propose:' || p_company_id::text || ':' || p_user_id::text, 0));
  -- What stopped waiting on its own is said so, and the oldest make room.
  update lou_private.proposals p
     set status = 'dismissed', finished_at = now()
   where p.company_id = p_company_id and p.user_id = p_user_id and p.status = 'waiting'
     and (p.expires_at <= now() or p.id in (
       select w.id from lou_private.proposals w
        where w.company_id = p_company_id and w.user_id = p_user_id and w.status = 'waiting'
        order by w.created_at desc, w.id
        offset greatest(30 - v_count, 0)
     ));

  return query
  insert into lou_private.proposals as p
    (company_id, user_id, set_id, op, ids, body, query, press, reaches, why, expires_at)
  select p_company_id, p_user_id, v_set, r.op, coalesce(r.ids, '{}'::jsonb), r.body, r.query, r.press,
         coalesce(r.reaches, '{}'), coalesce(r.why, ''), now() + make_interval(mins => p_minutes)
    from jsonb_to_recordset(p_rows)
      as r(op text, ids jsonb, body jsonb, query jsonb, press text, reaches text[], why text)
  returning p.id, p.set_id;
end;
$$;

-- What is waiting for one person, newest first.
create function public.api_lou_proposals_waiting(p_company_id uuid, p_user_id uuid)
returns table (
  id uuid, set_id uuid, op text, ids jsonb, body jsonb, query jsonb, press text,
  reaches text[], why text, created_at timestamptz, expires_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.set_id, p.op, p.ids, p.body, p.query, p.press, p.reaches, p.why, p.created_at, p.expires_at
    from lou_private.proposals p
   where p.company_id = p_company_id and p.user_id = p_user_id
     and p.status = 'waiting' and p.expires_at > now()
   order by p.created_at desc, p.id
   limit 30;
$$;

-- The press. Hands the proposal over once: to the person it was made for, in
-- its own workspace, while it still waits. A second press gets nothing.
create function public.api_lou_press(p_id uuid, p_company_id uuid, p_user_id uuid)
returns table (
  id uuid, set_id uuid, op text, ids jsonb, body jsonb, query jsonb, press text, reaches text[]
)
language sql
security definer
set search_path = ''
as $$
  update lou_private.proposals p
     set status = 'pressed', pressed_at = now()
   where p.id = p_id and p.company_id = p_company_id and p.user_id = p_user_id
     and p.status = 'waiting' and p.expires_at > now()
  returning p.id, p.set_id, p.op, p.ids, p.body, p.query, p.press, p.reaches;
$$;

-- After the route answered. Only a pressed proposal can be finished, once.
create function public.api_lou_pressed(p_id uuid, p_company_id uuid, p_result_status integer)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with done as (
    update lou_private.proposals p
       set status = case when p_result_status between 200 and 299 then 'done' else 'refused' end,
           finished_at = now(),
           result_status = p_result_status
     where p.id = p_id and p.company_id = p_company_id and p.status = 'pressed'
    returning 1
  )
  select exists (select 1 from done);
$$;

-- The person says no. Only their own, only while it waits.
create function public.api_lou_dismiss(p_id uuid, p_company_id uuid, p_user_id uuid)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with gone as (
    update lou_private.proposals p
       set status = 'dismissed', finished_at = now()
     where p.id = p_id and p.company_id = p_company_id and p.user_id = p_user_id and p.status = 'waiting'
    returning 1
  )
  select exists (select 1 from gone);
$$;

do $$
declare
  f text;
  r text;
begin
  foreach f in array array[
    'public.api_lou_propose(uuid, uuid, jsonb, integer)',
    'public.api_lou_proposals_waiting(uuid, uuid)',
    'public.api_lou_press(uuid, uuid, uuid)',
    'public.api_lou_pressed(uuid, uuid, integer)',
    'public.api_lou_dismiss(uuid, uuid, uuid)'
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
