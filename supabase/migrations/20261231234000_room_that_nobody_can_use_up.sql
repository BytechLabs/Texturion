-- More room for files than the plans promise, so one full workspace never stops the
-- others. What customers send in goes on a quarter past it (apps/api/src/storage/files.ts).
alter table public.stored_files_total alter column most_bytes set default 2::bigint * 1024 ^ 4;
update public.stored_files_total set most_bytes = default;

-- Without its one row, every upload would be refused.
revoke insert, delete on public.stored_files_total from service_role;

-- The smallest database takes 79 connections. What asks for them (docs/deploy/
-- amazon-database.yaml) stays under these, which leaves some for a
-- migration, and for looking into trouble.
alter role api_server connection limit 50;
alter role auth_server connection limit 15;

-- As it was, but a notice whose place in line isn't a number holds up nobody else's.
create or replace function public.take_live_updates(p_most integer default 500)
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
      order by noticed_at, case when jsonb_typeof(payload -> 'seq') = 'number' then (payload ->> 'seq')::numeric end
    ),
    '[]'
  )
  from (select * from again union all select * from taken) as handed
$$;
