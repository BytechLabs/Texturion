-- The server hands live updates to the people looking (apps/api/src/live).
-- A trigger's notice waits in realtime.messages, saved with the change it is
-- about, and the server takes it from there.

-- What a server took and hasn't said it delivered. A server can stop halfway,
-- so what stays here for a minute is taken again, and given up after a few tries.
create table public.live_updates_taken (
  id uuid primary key default gen_random_uuid(),
  topic text not null,
  event text not null,
  payload jsonb,
  noticed_at timestamptz not null,
  taken_at timestamptz not null default now(),
  tries smallint not null default 1
);
create index live_updates_taken_at on public.live_updates_taken (taken_at);
alter table public.live_updates_taken enable row level security;
revoke all on public.live_updates_taken from public, anon, authenticated;

-- Takes the notices that wait, oldest first. Two servers never take the same one.
create function public.take_live_updates(p_most integer default 500)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  with given_up as (
    delete from public.live_updates_taken t
    where t.tries >= 5 and t.taken_at < now() - interval '1 minute'
  ),
  again as (
    update public.live_updates_taken t
    set taken_at = now(), tries = t.tries + 1
    where t.id in (
      select l.id from public.live_updates_taken l
      where l.tries < 5 and l.taken_at < now() - interval '1 minute'
      order by l.noticed_at
      limit p_most
      for update skip locked
    )
    returning t.id, t.topic, t.event, t.payload, t.noticed_at
  ),
  fresh as (
    delete from realtime.messages m
    where (m.id, m.inserted_at) in (
      select w.id, w.inserted_at from realtime.messages w
      where w.private and w.extension = 'broadcast'
      order by w.inserted_at
      limit p_most - (select count(*) from again)
      for update skip locked
    )
    returning m.topic, m.event, m.payload, m.inserted_at
  ),
  taken as (
    insert into public.live_updates_taken (topic, event, payload, noticed_at)
    select f.topic, f.event, f.payload, f.inserted_at at time zone 'UTC' from fresh f
    returning id, topic, event, payload, noticed_at
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object('id', id, 'topic', topic, 'event', event, 'payload', payload)
      order by noticed_at, (payload ->> 'seq')::bigint
    ),
    '[]'
  )
  from (select * from again union all select * from taken) as handed
$$;

-- These reached the people they are for.
create function public.live_updates_delivered(p_ids uuid[])
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.live_updates_taken where id = any(p_ids)
$$;

-- Which of these topics a signed-in device may listen to. The rule itself stays
-- in is_company_topic_member, which reads who is asking from the request. It
-- needs the session and how the person signed in, not only who they are.
create function public.live_topics_allowed(
  p_user_id uuid,
  p_session_id uuid,
  p_aal text,
  p_topics text[]
)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('request.jwt.claim.sub', p_user_id::text, true);
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', p_user_id, 'session_id', p_session_id, 'aal', p_aal)::text,
    true
  );
  return array(
    select t from unnest(p_topics) as t where public.is_company_topic_member(t)
  );
end;
$$;

revoke all on function public.take_live_updates(integer) from public, anon, authenticated;
revoke all on function public.live_updates_delivered(uuid[]) from public, anon, authenticated;
revoke all on function public.live_topics_allowed(uuid, uuid, text, text[])
  from public, anon, authenticated;
grant execute on function public.take_live_updates(integer) to service_role;
grant execute on function public.live_updates_delivered(uuid[]) to service_role;
grant execute on function public.live_topics_allowed(uuid, uuid, text, text[]) to service_role;

-- Tells the server that what somebody may hear has changed. No device can join
-- this topic: it is for the server, which asks the rule again for each of them.
-- Without a person it is about everybody in the workspace.
create function public.live_access_moved(p_company_id uuid, p_user_id uuid default null)
returns void
language sql
security definer
set search_path = ''
as $$
  select realtime.send(
    jsonb_strip_nulls(jsonb_build_object('user_id', p_user_id)),
    'access.moved',
    'company:' || p_company_id::text || ':access',
    true
  )
$$;
revoke all on function public.live_access_moved(uuid, uuid) from public, anon, authenticated;

create function public.live_access_member_moved()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.live_access_moved(old.company_id, old.user_id);
  return null;
end;
$$;

create trigger live_access_member_moved
  after update of role, deactivated_at, signed_out_before on public.company_members
  for each row
  when ((old.role, old.deactivated_at, old.signed_out_before)
        is distinct from (new.role, new.deactivated_at, new.signed_out_before))
  execute function public.live_access_member_moved();
create trigger live_access_member_removed
  after delete on public.company_members
  for each row execute function public.live_access_member_moved();

create function public.live_access_company_moved()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.live_access_moved(new.id);
  return null;
end;
$$;

create trigger live_access_company_moved
  after update of deleted_at, mfa_required_at, mfa_grace_until on public.companies
  for each row
  when ((old.deleted_at, old.mfa_required_at, old.mfa_grace_until)
        is distinct from (new.deleted_at, new.mfa_required_at, new.mfa_grace_until))
  execute function public.live_access_company_moved();

create function public.live_access_session_ended()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.live_access_moved(m.company_id, new.user_id)
  from public.company_members m
  where m.user_id = new.user_id and m.deactivated_at is null;
  return null;
end;
$$;

create trigger live_access_session_ended
  after update of revoked_at on public.user_sessions
  for each row
  when (old.revoked_at is null and new.revoked_at is not null)
  execute function public.live_access_session_ended();

revoke all on function public.live_access_member_moved() from public, anon, authenticated;
revoke all on function public.live_access_company_moved() from public, anon, authenticated;
revoke all on function public.live_access_session_ended() from public, anon, authenticated;
