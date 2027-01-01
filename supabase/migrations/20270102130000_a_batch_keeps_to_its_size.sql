-- A batch keeps to its size however the database runs it.
--
-- These four chose their batch inside the statement that takes it: "where id in (select ...
-- limit N for update skip locked)". The database may make that choice once, or again for every
-- row it looks at, and each time it skips what is already taken and picks the next N. So a run
-- meant to take 50 could take everything that waits. The batch is now chosen first, once.
-- Nothing else about them changes.

create or replace function public.api_claim_waiting_emails(p_limit integer)
returns table(id uuid, message jsonb)
language plpgsql
security definer
set search_path to ''
as $$
begin
  delete from public.waiting_emails w where w.created_at < now() - interval '3 days';

  return query
  with batch as materialized (
    select due.id from public.waiting_emails due
     where due.next_try_at <= now()
     order by due.next_try_at
     limit p_limit
     for update skip locked
  )
  update public.waiting_emails w
     set tries = w.tries + 1,
         next_try_at = now() + least(interval '10 minutes' * (2 ^ least(w.tries, 5)), interval '4 hours')
    from batch
   where w.id = batch.id
  returning w.id, w.message;
end;
$$;

create or replace function public.take_live_updates(p_most integer default 500)
returns jsonb
language sql
security definer
set search_path to ''
as $$
  with given_up as (
    delete from public.live_updates_taken t
    where t.tries >= 5 and t.taken_at < now() - interval '1 minute'
  ),
  overdue as materialized (
    select l.id from public.live_updates_taken l
    where l.tries < 5 and l.taken_at < now() - interval '1 minute'
    order by l.noticed_at
    limit p_most
    for update skip locked
  ),
  again as (
    update public.live_updates_taken t
    set taken_at = now(), tries = t.tries + 1
    from overdue
    where t.id = overdue.id
    returning t.id, t.topic, t.event, t.payload, t.noticed_at
  ),
  waiting as materialized (
    select w.id, w.inserted_at from realtime.messages w
    where w.private and w.extension = 'broadcast'
    order by w.inserted_at
    limit p_most - (select count(*) from again)
    for update skip locked
  ),
  fresh as (
    delete from realtime.messages m
    using waiting
    where (m.id, m.inserted_at) = (waiting.id, waiting.inserted_at)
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

create or replace function public.claim_second_factor_notices(p_limit integer default 50)
returns table(factor_id uuid, user_id uuid, email text, locale text)
language plpgsql
security definer
set search_path to ''
as $$
begin
  delete from public.second_factor_notices n
   where not exists (select 1 from auth.mfa_factors f where f.id = n.factor_id);

  insert into public.second_factor_notices (factor_id)
  select f.id from auth.mfa_factors f
   where f.status = 'verified'
     and not exists (select 1 from public.second_factor_notices n where n.factor_id = f.id)
  on conflict on constraint second_factor_notices_pkey do nothing;

  return query
  with batch as materialized (
    select due.factor_id from public.second_factor_notices due
     where due.claimed_at is null
       -- An address that has refused the email for a day is left alone.
       and due.seen_at > now() - interval '1 day'
     order by due.seen_at
     limit greatest(p_limit, 0)
     for update skip locked
  ),
  claimed as (
    update public.second_factor_notices n
       set claimed_at = now()
      from batch
     where n.factor_id = batch.factor_id
    returning n.factor_id
  )
  select c.factor_id, u.id, u.email::text, coalesce(p.locale, u.raw_user_meta_data ->> 'locale')
    from claimed c
    join auth.mfa_factors f on f.id = c.factor_id
    join auth.users u on u.id = f.user_id
    left join public.profiles p on p.user_id = u.id
   where coalesce(u.email, '') <> '';
end $$;

create or replace function public.api_claim_calendar_attention_notices(p_limit integer default 50)
returns table(company_id uuid, link_id uuid, user_id uuid)
language sql
security definer
set search_path to ''
as $$
  with batch as materialized (
    select q.id from public.calendar_attention_notices q
     order by q.created_at, q.id
     limit least(greatest(p_limit, 1), 100)
     for update skip locked
  ),
  claimed as (
    delete from public.calendar_attention_notices n
     using batch
     where n.id = batch.id
     returning n.company_id, n.link_id
  )
  select n.company_id, n.link_id, c.user_id
    from claimed n
    join public.task_calendar_links l on (l.company_id, l.id) = (n.company_id, n.link_id)
    join public.calendar_connections c on (c.company_id, c.id) = (l.company_id, l.connection_id)
    join public.tasks t on (t.company_id, t.id) = (l.company_id, l.task_id)
    join public.companies w on w.id = n.company_id
   where c.status = 'active' and c.revoked_at is null and w.deleted_at is null
     and t.deleted_at is null and public.calendar_task_access_allowed(c.user_id, t.company_id, t.conversation_id)
     and (l.link_state in ('event_removed', 'refused')
       or (l.link_state = 'conflict' and (l.event_removed_at is not null or l.refusal_code is not null)));
$$;
