-- Where a press on Allow would stand, asked before it is made (D275).
--
-- The press itself holds the highest numbers of two limits: how many apps one
-- person connects in a day, and how many of their own are connected at once.
-- The server holds the lower numbers that are in force, and to hold them it
-- has to know what the press would make, and how many there are already. It
-- has no grant on the requests, so it asks here.
--
-- One row, always: `known` says whether this person can still answer this
-- request. The counts are the same ones `app_allow` makes, by the same rules:
-- a press for an app that is connected here already makes no new connection,
-- and takes a place only when that connection had run out. It reads the clock,
-- so it is not marked as answering the same within one statement.

create function public.app_allow_standing(p_request_id uuid, p_person_id uuid, p_company_id uuid)
returns table (
  known              boolean,
  makes_a_connection boolean,
  takes_a_place      boolean,
  connected_today    integer,
  at_work            integer
)
language sql
security definer
set search_path = ''
as $$
  select asked.id is not null,
         asked.id is not null and here.id is null,
         asked.id is not null and asked.for_person
           and (here.id is null or (here.expires_at is not null and here.expires_at <= clock_timestamp())),
         (select count(*)::integer
            from public.app_connections c
           where c.connected_by = p_person_id
             and c.connected_at > clock_timestamp() - interval '1 day'),
         (select count(*)::integer
            from public.app_connections c
           where c.person_id = p_person_id
             and c.disconnected_at is null
             and (c.expires_at is null or c.expires_at > clock_timestamp()))
    from (select 1) one
    left join public.app_allow_requests asked
      on asked.id = p_request_id
     and asked.person_id = p_person_id
     and asked.answered_at is null
     and asked.expires_at > clock_timestamp()
    left join public.app_connections here
      on here.company_id = p_company_id
     and here.registered_app = asked.registered_app
     and here.person_id is not distinct from (case when asked.for_person then p_person_id end)
     and here.disconnected_at is null
$$;

revoke execute on function public.app_allow_standing(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.app_allow_standing(uuid, uuid, uuid) to service_role;
