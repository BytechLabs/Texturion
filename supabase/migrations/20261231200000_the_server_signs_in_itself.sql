-- The server signs in to Postgres as itself.
--
-- Until now it reached the database over HTTP, and a gateway switched each
-- request to service_role. Over a connection of its own there is no gateway, so
-- the sign-in carries those settings: every session of api_server starts as
-- service_role and can become nothing else.
--
-- This file gives the role no login. Each environment turns that on with a
-- password of its own when the database is set up, never from the repository.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'api_server') then
    create role api_server nologin noinherit nobypassrls;
  end if;
end $$;

grant service_role to api_server;

alter role api_server set role = 'service_role';
alter role api_server set search_path = public, extensions;
alter role api_server set timezone = 'UTC';
-- A little under the ten seconds after which the server stops waiting.
alter role api_server set statement_timeout = '8s';
