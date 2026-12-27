-- The server hands live updates to the people looking (apps/api/src/live).
-- A trigger's notice waits in realtime.messages, saved with the change it is
-- about, and the server takes it from there.

-- Takes the notices that wait, oldest first. Two servers never take the same one.
create function public.take_live_updates(p_most integer default 500)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  with taken as (
    delete from realtime.messages m
    where (m.id, m.inserted_at) in (
      select w.id, w.inserted_at from realtime.messages w
      order by w.inserted_at
      limit p_most
      for update skip locked
    )
    returning m.topic, m.event, m.payload, m.inserted_at
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object('topic', topic, 'event', event, 'payload', payload)
      order by inserted_at, (payload ->> 'seq')::bigint
    ),
    '[]'
  )
  from taken
$$;

-- Puts back what could not be handed over, for the next try.
create function public.return_live_updates(p_updates jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into realtime.messages (id, topic, event, payload, private, extension)
  select gen_random_uuid(), u.topic, u.event, u.payload, true, 'broadcast'
  from jsonb_to_recordset(p_updates) as u (topic text, event text, payload jsonb)
$$;

-- Which of these topics a person may listen to. The rule itself stays in
-- is_company_topic_member, which reads who is asking from the request.
create function public.live_topics_allowed(p_user_id uuid, p_topics text[])
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('request.jwt.claim.sub', p_user_id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user_id)::text, true);
  return array(
    select t from unnest(p_topics) as t where public.is_company_topic_member(t)
  );
end;
$$;

revoke all on function public.take_live_updates(integer) from public, anon, authenticated;
revoke all on function public.return_live_updates(jsonb) from public, anon, authenticated;
revoke all on function public.live_topics_allowed(uuid, text[]) from public, anon, authenticated;
grant execute on function public.take_live_updates(integer) to service_role;
grant execute on function public.return_live_updates(jsonb) to service_role;
grant execute on function public.live_topics_allowed(uuid, text[]) to service_role;
