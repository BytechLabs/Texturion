-- D275: which connection a refresh token is for, asked before it is used.
--
-- An app renews its tokens at most ten times a minute for one connection, and
-- that is counted where the request arrives. The count is kept for the
-- connection, so the server has to know the connection before the token is
-- spent: once app_token_refresh has answered, the old token is gone and
-- refusing would leave the app with nothing.
--
-- This says only that: the connection of a refresh token that
-- app_token_refresh would do anything with. It says nothing about whether the
-- token is still good. app_token_refresh decides that, as before.
--
-- A token from another time names no connection: one past its own end, or one
-- from before the last press on Allow. app_token_refresh only refuses those and
-- ends nothing, so that an old token that leaked cannot be used against a
-- connection its person allowed again. For the same reason it is counted for
-- nobody here, or whoever holds such a token could use up the ten and keep
-- the app from renewing.

-- It always answers one row, which says whether the token names a connection
-- and which. The server reads "names none" only from a row that says so, never
-- from an answer with nothing in it, because "names none" tells the app to
-- give up for good.
create function public.app_refresh_connection(p_refresh_hash text)
returns table (known boolean, connection_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select named.connection_id is not null, named.connection_id
    from (select (select t.connection_id
                    from public.app_tokens t
                   where t.token_hash = p_refresh_hash
                     and t.kind = 'refresh'
                     and t.expires_at > clock_timestamp()
                     and t.ended_because is distinct from 'allowed_again') as connection_id) named
$$;

revoke execute on function public.app_refresh_connection(text) from public, anon, authenticated;
grant execute on function public.app_refresh_connection(text) to service_role;
