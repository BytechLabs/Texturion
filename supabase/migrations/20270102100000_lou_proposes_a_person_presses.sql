-- What Lou proposes, kept until the person presses (D267, D324).
--
-- Lou changes nothing. It writes down a request to one of the app's own routes,
-- exactly as that route's schema read it, and the person it works for sees it
-- and presses. Only then does the server send that request to the route, signed
-- in as that person, so every rule the app has for them is asked again.
--
-- This table is the server's alone. A proposal belongs to one person in one
-- workspace, can be pressed once, and stops waiting after a while. A change
-- that stayed inside the crew can be put back once, for a day.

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
  -- What the record held when this was written down, as the server read it
  -- for that person. The press reads it again and stops when it differs.
  before jsonb,
  -- Lou's one line on why, shown beside the press as something Lou said.
  why text not null default '' check (char_length(why) <= 300),
  status text not null default 'waiting'
    check (status in ('waiting', 'pressed', 'done', 'refused', 'dismissed', 'undone')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  pressed_at timestamptz,
  finished_at timestamptz,
  -- What the route answered, as a status and nothing more.
  result_status integer,
  -- The request that puts it back, written by the server after the press.
  -- Only for a change inside the crew. No model sees it.
  undo jsonb check (undo is null or jsonb_typeof(undo) = 'object'),
  undo_taken_at timestamptz,
  check (octet_length(coalesce(body::text, '')) <= 20000),
  check (octet_length(coalesce(query::text, '')) <= 4000),
  check (octet_length(ids::text) <= 1000),
  check (octet_length(coalesce(before::text, '')) <= 20000),
  check (octet_length(coalesce(undo::text, '')) <= 24000),
  check (undo is null or press = 'crew_change')
);

create index lou_proposals_person on lou_private.proposals (company_id, user_id, status, created_at desc);
create index lou_proposals_set on lou_private.proposals (set_id);

alter table lou_private.proposals enable row level security;
revoke all on table lou_private.proposals from public;

-- Write down one answer's proposals. At most fifty at a time, which is as many
-- rows as one lookup hands Lou, and a person never has more than a hundred
-- waiting: the oldest of theirs stop waiting to make room.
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
   where p.company_id = p_company_id and p.created_at < now() - interval '30 days';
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
  insert into lou_private.proposals as p
    (company_id, user_id, set_id, op, ids, body, query, press, reaches, before, why, expires_at)
  select p_company_id, p_user_id, v_set, r.op, coalesce(r.ids, '{}'::jsonb), r.body, r.query, r.press,
         coalesce(r.reaches, '{}'), r.before, coalesce(r.why, ''), now() + make_interval(mins => p_minutes)
    from jsonb_to_recordset(p_rows)
      as r(op text, ids jsonb, body jsonb, query jsonb, press text, reaches text[], before jsonb, why text)
  returning p.id, p.set_id;
end;
$$;

-- What is waiting for one person, newest first.
create function public.api_lou_proposals_waiting(p_company_id uuid, p_user_id uuid)
returns table (
  id uuid, set_id uuid, op text, ids jsonb, body jsonb, query jsonb, press text,
  reaches text[], before jsonb, why text, created_at timestamptz, expires_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.set_id, p.op, p.ids, p.body, p.query, p.press, p.reaches, p.before, p.why, p.created_at, p.expires_at
    from lou_private.proposals p
   where p.company_id = p_company_id and p.user_id = p_user_id
     and p.status = 'waiting' and p.expires_at > now()
   order by p.created_at desc, p.id
   limit 100;
$$;

-- The press. Hands the proposal over once: to the person it was made for, in
-- its own workspace, while it still waits. A second press gets nothing.
create function public.api_lou_press(p_id uuid, p_company_id uuid, p_user_id uuid)
returns table (
  id uuid, set_id uuid, op text, ids jsonb, body jsonb, query jsonb, press text, reaches text[], before jsonb
)
language sql
security definer
set search_path = ''
as $$
  update lou_private.proposals p
     set status = 'pressed', pressed_at = now()
   where p.id = p_id and p.company_id = p_company_id and p.user_id = p_user_id
     and p.status = 'waiting' and p.expires_at > now()
  returning p.id, p.set_id, p.op, p.ids, p.body, p.query, p.press, p.reaches, p.before;
$$;

-- One press for a set. Hands over only what stays inside the crew: anything
-- else in the set keeps waiting for a press of its own.
create function public.api_lou_press_set(p_set_id uuid, p_company_id uuid, p_user_id uuid)
returns table (
  id uuid, set_id uuid, op text, ids jsonb, body jsonb, query jsonb, press text, reaches text[], before jsonb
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
  returning p.id, p.set_id, p.op, p.ids, p.body, p.query, p.press, p.reaches, p.before;
$$;

-- After the route answered. Only a pressed proposal can be finished, once. The
-- way back is kept only for a change inside the crew that went through.
create function public.api_lou_pressed(p_id uuid, p_company_id uuid, p_result_status integer, p_undo jsonb)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with done as (
    update lou_private.proposals p
       set status = case when p_result_status between 200 and 299 then 'done' else 'refused' end,
           finished_at = now(),
           result_status = p_result_status,
           undo = case
             when p_result_status between 200 and 299 and p.press = 'crew_change' and p.reaches = '{}'
                  and jsonb_typeof(p_undo) = 'object' then p_undo
             else null
           end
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

-- Undo. Hands the way back over once, to the person who pressed, for a day
-- after the change went through.
create function public.api_lou_undo(p_id uuid, p_company_id uuid, p_user_id uuid)
returns table (id uuid, undo jsonb)
language sql
security definer
set search_path = ''
as $$
  update lou_private.proposals p
     set undo_taken_at = now()
   where p.id = p_id and p.company_id = p_company_id and p.user_id = p_user_id
     and p.status = 'done' and p.undo is not null and p.undo_taken_at is null
     and p.finished_at > now() - interval '1 day'
  returning p.id, p.undo;
$$;

-- After the way back answered. Put back, it is over. Refused, it can be tried again.
create function public.api_lou_undone(p_id uuid, p_company_id uuid, p_result_status integer)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with back as (
    update lou_private.proposals p
       set status = case when p_result_status between 200 and 299 then 'undone' else p.status end,
           undo_taken_at = case when p_result_status between 200 and 299 then p.undo_taken_at else null end
     where p.id = p_id and p.company_id = p_company_id and p.status = 'done' and p.undo_taken_at is not null
    returning 1
  )
  select exists (select 1 from back);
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
    'public.api_lou_press_set(uuid, uuid, uuid)',
    'public.api_lou_pressed(uuid, uuid, integer, jsonb)',
    'public.api_lou_dismiss(uuid, uuid, uuid)',
    'public.api_lou_undo(uuid, uuid, uuid)',
    'public.api_lou_undone(uuid, uuid, integer)'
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
