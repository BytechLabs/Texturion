-- Whose token is this, answered in one read (D275).
--
-- The step that reads a request needs three things about a token: what it may
-- do, which numbers it may use, and whether it is a bot's own token or one an
-- app was given at Allow. Until now the numbers were a second read, and a
-- change between the two reads could put one moment's permissions beside
-- another moment's numbers. Now one row says all of it, as of one moment.
--
-- `number_ids` is null only beside `all_numbers`. A connection held to numbers
-- answers with the list, which can be empty, and an empty list is no number.
-- Paused or switched off, there is no permission and no number beside it, as
-- before.
--
-- The list holds only numbers whose own row is in the connection's workspace
-- at this moment. A number that moved to another workspace drops out of the
-- list of an app it was once allowed for, without anybody having to remember
-- to take it out. Whether a number can still send is not said here: a released
-- number keeps its conversations, and the step that sends asks for itself.

drop function public.app_token_holder(text, text);

create function public.app_token_holder(p_token_hash text, p_audience text)
returns table (
  connection_id   uuid,
  company_id      uuid,
  registered_app  text,
  company_app_id  uuid,
  person_id       uuid,
  scopes          text[],
  all_numbers     boolean,
  paused          boolean,
  switched_off    boolean,
  kind            text,
  number_ids      uuid[]
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.company_id, c.registered_app, c.company_app_id, c.person_id,
         case when live.is_live then c.scopes else '{}'::text[] end,
         live.is_live and c.all_numbers,
         c.paused_at is not null,
         sw.is_off,
         t.kind,
         case
           when live.is_live and c.all_numbers then null
           when live.is_live then coalesce(
             (select array_agg(n.phone_number_id order by n.phone_number_id)
                from public.app_connection_numbers n
                join public.phone_numbers p on p.id = n.phone_number_id and p.company_id = c.company_id
               where n.connection_id = c.id and n.company_id = c.company_id),
             '{}'::uuid[])
           else '{}'::uuid[]
         end
    from public.app_tokens t
    join public.app_connections c on c.id = t.connection_id and c.company_id = t.company_id
   cross join lateral (select public.app_is_off(c.registered_app) as is_off) sw
   cross join lateral (select c.paused_at is null and not sw.is_off as is_live) live
   where public.app_hash_well_formed(p_token_hash)
     and t.token_hash = p_token_hash
     and t.kind in ('access', 'app')
     and t.audience = p_audience
     and t.ended_at is null
     and (t.expires_at is null or t.expires_at > clock_timestamp())
     and public.app_connection_stands(c.id)
$$;
revoke execute on function public.app_token_holder(text, text) from public, anon, authenticated;
grant execute on function public.app_token_holder(text, text) to service_role;
