-- What an app carries, as rows (D275): the request behind a press on Allow, the
-- code that press gives out, and the tokens that code is exchanged for.
--
-- The server holds no grant on these two tables. It asks, through the functions
-- below, and each function is one whole step that either happens or does not:
--
--   * A request is stored once, as the server checked it, and lasts ten minutes.
--     Allow uses what was stored, never what a page sends back.
--   * Allow is the only way a connection is made or gets more, and it ends the
--     tokens the connection had before.
--   * A code works once, for sixty seconds, for the same app, the same return
--     address and the holder of the secret behind its challenge. A second try
--     with it ends what the first one got.
--   * A refresh token works once. A second use means a copy exists, and ends the
--     connection.
--   * A token is good only while everything behind it is: the token, the
--     connection, the app, the workspace and, for a person's app, the person's
--     place in the workspace. The answer is read here on every request.
--   * How long each of these lasts is decided here and nowhere else.
--   * The server no longer writes a connection itself. It can pause one, end one
--     and take away from one; making one and giving one more happen in the press
--     on Allow below, and nowhere else.
--
-- What this does not hold: who pressed. The person, the app and the workspace
-- are told to these functions by the server, which has checked the sign-in. The
-- database bounds what a press can make (an app for one person only looks and
-- drafts, the ceilings, the line in the workspace's history), not whether a
-- person pressed.
--
-- Only hashes are kept. Nothing reads or writes these tables yet.

-- ---------------------------------------------------------------------------
-- How long each thing lasts. One place: the functions below ask here and take
-- no time from the server. A thing this does not name lasts no time at all.
-- ---------------------------------------------------------------------------

create or replace function public.app_lifetime(p_of text)
returns interval
language sql
immutable
parallel safe
set search_path = ''
as $$
  select coalesce(case p_of
    when 'allow_request'          then interval '10 minutes'
    when 'code'                   then interval '60 seconds'
    when 'access_token'           then interval '1 hour'
    when 'refresh_token_unused'   then interval '30 days'
    when 'person_connection'      then interval '90 days'
    when 'kept_after_it_ended'    then interval '1 day'
    -- A refresh token presented again this soon after its use is a request sent
    -- twice, not a copy: it is refused, nothing ends, and the workspace's history
    -- says it happened. Kept short, so that a copy used just before the app's own
    -- turn is not taken for the app.
    when 'refresh_sent_twice'     then interval '3 seconds'
  end, interval '0')
$$;
revoke execute on function public.app_lifetime(text) from public, anon, authenticated;
grant execute on function public.app_lifetime(text) to service_role;

-- What we keep of a code or a token: the SHA-256 of it, in hex.
create or replace function public.app_hash_well_formed(p_hash text)
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
  select p_hash is not null and p_hash ~ '^[0-9a-f]{64}$'
$$;
revoke execute on function public.app_hash_well_formed(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Three more rules for an app that works for one person. It ends 90 days after
-- the last press on Allow, at the latest. It only looks and drafts: every
-- permission it holds ends in ":read" or is "drafts:write", whatever the lists
-- in the repository come to say. And a disconnect that is taken back counts
-- against the same ceiling as a new connection. Runs after app_connections_rules (triggers run
-- in the order of their names), so it sees the stamp that one set.
-- ---------------------------------------------------------------------------

create or replace function public.app_connections_rules_then_ends()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_latest timestamptz := new.granted_at + public.app_lifetime('person_connection');
begin
  if new.person_id is null then
    return new;
  end if;
  if exists (select 1 from unnest(new.scopes) as held(scope)
              where held.scope !~ '^[a-z_]+:read$' and held.scope <> 'drafts:write') then
    raise exception 'an app for one person only looks and drafts' using errcode = 'check_violation';
  end if;
  if new.expires_at is null or new.expires_at > v_latest then
    new.expires_at := v_latest;
  end if;
  -- A disconnect taken back is one more app at work for this person, so it asks
  -- the same ceiling as a press on Allow, and waits its turn behind one.
  if tg_op = 'UPDATE' and old.disconnected_at is not null and new.disconnected_at is null then
    perform pg_advisory_xact_lock(hashtextextended('app_connections:' || new.person_id::text, 0));
    if (select count(*) from public.app_connections c
         where c.person_id = new.person_id and c.id <> new.id and c.disconnected_at is null
           and (c.expires_at is null or c.expires_at > clock_timestamp()))
       >= public.app_limit_highest('ai_connections_at_once') then
      raise exception 'this person has too many apps connected' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.app_connections_rules_then_ends() from public, anon, authenticated;
create trigger app_connections_rules_then_ends
  before insert or update on public.app_connections
  for each row execute function public.app_connections_rules_then_ends();

-- From here on a connection is made, and given more, by the press on Allow
-- below and by nothing else. The server keeps what takes away or stops: fewer
-- permissions, an earlier end, fewer numbers, a pause, a disconnect, and the
-- time of last use. It holds no way to write the stamp of a press.
revoke insert, update on table public.app_connections from service_role;
grant update (scopes, all_numbers, expires_at, paused_at, paused_by,
              disconnected_at, disconnected_by, last_used_at)
  on table public.app_connections to service_role;

-- ---------------------------------------------------------------------------
-- The request behind a press on Allow, and the code the press gives out.
-- ---------------------------------------------------------------------------

create table public.app_allow_requests (
  id               uuid primary key default gen_random_uuid(),
  -- Which app, by its id in packages/shared/data/registered-apps.json, and what
  -- it sent, as the server checked it against that list.
  registered_app   text not null check (registered_app ~ '^[a-z][a-z0-9_]{1,39}$'),
  client_id        text not null check (length(client_id) between 1 and 2048),
  redirect_uri     text not null check (length(redirect_uri) between 9 and 2048 and redirect_uri ~ '^https://'),
  scopes           text[] not null check (public.app_scopes_well_formed(scopes)),
  -- PKCE, S256 only: the SHA-256 of a secret the app keeps, in base64url.
  code_challenge   text not null check (code_challenge ~ '^[A-Za-z0-9_-]{43}$'),
  -- The one place its tokens will work.
  audience         text not null check (audience in ('mcp', 'public_api')),
  -- The app's own value, handed back to it unread.
  state            text check (length(state) <= 1024),
  -- An app for one person, or a bot for the workspace.
  for_person       boolean not null,
  -- Who was signed in when the request arrived. Nobody else can answer it.
  person_id        uuid not null references auth.users(id) on delete cascade,
  created_at       timestamptz not null,
  expires_at       timestamptz not null,
  answered_at      timestamptz,
  allowed          boolean,
  company_id       uuid references public.companies(id) on delete cascade,
  connection_id    uuid,
  code_hash        text unique check (code_hash is null or public.app_hash_well_formed(code_hash)),
  code_expires_at  timestamptz,
  -- Set at the first try to exchange the code, whether or not it worked.
  code_tried_at    timestamptz,
  foreign key (connection_id, company_id)
    references public.app_connections (id, company_id) on delete cascade,
  -- An app for one person works in one place only: where it reads and drafts.
  check (not for_person or audience = 'mcp'),
  check ((answered_at is null) = (allowed is null)),
  -- Allowed: all of where, which connection and the code. Otherwise none of them.
  check (case when allowed
              then company_id is not null and connection_id is not null
                   and code_hash is not null and code_expires_at is not null
              else company_id is null and connection_id is null
                   and code_hash is null and code_expires_at is null
                   and code_tried_at is null end)
);
create index app_allow_requests_person_idx on public.app_allow_requests (person_id, created_at desc);
create index app_allow_requests_company_idx on public.app_allow_requests (company_id) where company_id is not null;
create index app_allow_requests_connection_idx on public.app_allow_requests (connection_id) where connection_id is not null;
create index app_allow_requests_created_idx on public.app_allow_requests (created_at);

alter table public.app_allow_requests enable row level security;
-- Nothing for the server: it asks through the functions below.
revoke all on table public.app_allow_requests from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- The tokens. An access token and a refresh token come from a code or from a
-- refresh; a bot's own token ('app') comes with the step that makes the bot.
-- ---------------------------------------------------------------------------

create table public.app_tokens (
  id             uuid primary key default gen_random_uuid(),
  connection_id  uuid not null,
  company_id     uuid not null references public.companies(id) on delete restrict,
  kind           text not null check (kind in ('access', 'refresh', 'app')),
  audience       text not null check (audience in ('mcp', 'public_api')),
  token_hash     text not null unique check (public.app_hash_well_formed(token_hash)),
  -- How the hash was made, so the way can change one day.
  hashed_with    text not null default 'sha256' check (hashed_with = 'sha256'),
  -- The start of a bot's own token, so an owner can tell two apart. Never looked up by.
  shown          text check (shown ~ '^lnx_app_[1-9][0-9]{0,3}_[A-Za-z0-9]{6}$'),
  issued_at      timestamptz not null,
  expires_at     timestamptz,
  -- A refresh token: when it was exchanged. Kept until it would have expired,
  -- so a second use is seen for what it is.
  used_at        timestamptz,
  ended_at       timestamptz,
  ended_because  text check (ended_because in ('replaced', 'allowed_again', 'used_twice')),
  foreign key (connection_id, company_id)
    references public.app_connections (id, company_id) on delete cascade,
  check ((kind = 'app') = (shown is not null)),
  -- Only a bot's own token can go without an end.
  check (kind = 'app' or expires_at is not null),
  check (kind <> 'app' or audience = 'public_api'),
  check (used_at is null or kind = 'refresh'),
  check ((ended_at is null) = (ended_because is null)),
  check (used_at is null or ended_at is not null)
);
create index app_tokens_connection_idx on public.app_tokens (connection_id);
create index app_tokens_company_idx on public.app_tokens (company_id);
create index app_tokens_expires_idx on public.app_tokens (expires_at) where expires_at is not null;

alter table public.app_tokens enable row level security;
-- Nothing for the server, not even reading: a hash never leaves the database.
revoke all on table public.app_tokens from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Is everything behind this connection still good? The one answer every function
-- below uses. Paused is not asked here: a paused connection keeps its tokens.
-- ---------------------------------------------------------------------------

create or replace function public.app_connection_stands(p_connection_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.app_connections c
      join public.companies w on w.id = c.company_id
     where c.id = p_connection_id
       and c.disconnected_at is null
       and (c.expires_at is null or c.expires_at > clock_timestamp())
       and w.deleted_at is null
       and (c.company_app_id is null or exists (
             select 1 from public.company_apps a
              where a.id = c.company_app_id and a.removed_at is null))
       and (c.person_id is null or public.app_rules_member(c.company_id, c.person_id, false))
  )
$$;
revoke execute on function public.app_connection_stands(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. The server stores a request it has checked, for the person signed in.
-- ---------------------------------------------------------------------------

create or replace function public.app_allow_open(
  p_registered_app text,
  p_client_id      text,
  p_redirect_uri   text,
  p_scopes         text[],
  p_code_challenge text,
  p_audience       text,
  p_state          text,
  p_for_person     boolean,
  p_person_id      uuid
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_id  uuid;
begin
  if public.app_lifetime('allow_request') <= interval '0' then
    raise exception 'a request has no time to live' using errcode = 'check_violation';
  end if;
  if p_person_id is null then
    raise exception 'a request is for somebody' using errcode = 'check_violation';
  end if;
  -- One person, ten pages waiting at most. One more takes the place of the
  -- oldest, so nobody can fill the list to keep a person from connecting.
  -- Whoever asks waits their turn, so two requests cannot both take a place.
  perform pg_advisory_xact_lock(hashtextextended('app_allow:' || p_person_id::text, 0));
  delete from public.app_allow_requests r
   where r.person_id = p_person_id and r.answered_at is null
     and r.id not in (
       select w.id from public.app_allow_requests w
        where w.person_id = p_person_id and w.answered_at is null and w.expires_at > v_now
        order by w.created_at desc, w.id
        limit 9);
  insert into public.app_allow_requests
    (registered_app, client_id, redirect_uri, scopes, code_challenge, audience, state,
     for_person, person_id, created_at, expires_at)
  values
    (p_registered_app, p_client_id, p_redirect_uri, p_scopes, p_code_challenge, p_audience, p_state,
     p_for_person, p_person_id, v_now, v_now + public.app_lifetime('allow_request'))
  returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 2. What the Allow page shows: the stored request, to the person it is for,
--    while it can still be answered.
-- ---------------------------------------------------------------------------

create or replace function public.app_allow_read(p_request_id uuid, p_person_id uuid)
returns table (
  registered_app text,
  client_id      text,
  redirect_uri   text,
  scopes         text[],
  audience       text,
  for_person     boolean,
  expires_at     timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.registered_app, r.client_id, r.redirect_uri, r.scopes, r.audience, r.for_person, r.expires_at
    from public.app_allow_requests r
   where r.id = p_request_id
     and r.person_id = p_person_id
     and r.answered_at is null
     and r.expires_at > clock_timestamp()
$$;

-- ---------------------------------------------------------------------------
-- 3. The press on Allow. The page sends which request, where, and which numbers.
--    The app, its return address, its permissions and its challenge are the
--    stored ones. Returns where to send the browser back.
-- ---------------------------------------------------------------------------

create or replace function public.app_allow(
  p_request_id  uuid,
  p_person_id   uuid,
  p_company_id  uuid,
  p_all_numbers boolean,
  p_number_ids  uuid[],
  p_code_hash   text
) returns table (
  connection_id uuid,
  redirect_uri  text,
  state         text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now      timestamptz := clock_timestamp();
  v_request  public.app_allow_requests;
  v_id       uuid;
  v_is_new   boolean := false;
  v_ran_out  boolean := false;
  v_numbers  uuid[] := coalesce(p_number_ids, '{}');
begin
  if p_all_numbers is null or p_company_id is null or p_person_id is null
     or not public.app_hash_well_formed(p_code_hash)
     or public.app_lifetime('code') <= interval '0' then
    raise exception 'this press on Allow is incomplete' using errcode = 'check_violation';
  end if;
  if array_ndims(v_numbers) is distinct from 1 and cardinality(v_numbers) <> 0 then
    raise exception 'the numbers are one list' using errcode = 'check_violation';
  end if;
  if (p_all_numbers and cardinality(v_numbers) <> 0) or cardinality(v_numbers) > 200
     or array_position(v_numbers, null) is not null then
    raise exception 'every number, or a list of some, and not both' using errcode = 'check_violation';
  end if;

  select * into v_request from public.app_allow_requests r where r.id = p_request_id for update;
  if not found
     or v_request.person_id is distinct from p_person_id
     or v_request.answered_at is not null
     or v_request.expires_at <= v_now then
    raise exception 'this request can no longer be answered' using errcode = 'check_violation';
  end if;
  -- An app for one person is allowed by that person, a bot by somebody who runs the workspace.
  if not public.app_rules_member(p_company_id, p_person_id, not v_request.for_person)
     or not exists (select 1 from public.companies w where w.id = p_company_id and w.deleted_at is null) then
    raise exception 'this person may not allow that here' using errcode = 'check_violation';
  end if;

  -- One person's connections are counted one press at a time, and two people
  -- allowing the same app in the same workspace go one after the other, so the
  -- second finds the connection the first one made.
  perform pg_advisory_xact_lock(hashtextextended('app_connections:' || p_person_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended(
    'app_connection:' || p_company_id::text || ':' || v_request.registered_app || ':'
      || case when v_request.for_person then p_person_id::text else 'bot' end, 0));

  select c.id, c.expires_at is not null and c.expires_at <= v_now
    into v_id, v_ran_out
    from public.app_connections c
   where c.company_id = p_company_id
     and c.registered_app = v_request.registered_app
     and c.person_id is not distinct from (case when v_request.for_person then p_person_id end)
     and c.disconnected_at is null
   for update;

  if v_id is null then
    -- What holds if the server's own, lower numbers do not.
    if (select count(*) from public.app_connections c
         where c.connected_by = p_person_id and c.connected_at > v_now - interval '1 day')
       >= public.app_limit_highest('new_connections') then
      raise exception 'this person has connected too many apps today' using errcode = 'check_violation';
    end if;
  end if;
  -- One more app at work for this person: a new one, or one that had run out and
  -- comes back with this press. One that ran out holds no place meanwhile.
  if v_request.for_person and (v_id is null or v_ran_out) and
     (select count(*) from public.app_connections c
       where c.person_id = p_person_id and c.disconnected_at is null
         and (c.expires_at is null or c.expires_at > v_now))
     >= public.app_limit_highest('ai_connections_at_once') then
    raise exception 'this person has too many apps connected' using errcode = 'check_violation';
  end if;
  if v_id is null then
    insert into public.app_connections
      (company_id, registered_app, person_id, connected_by, scopes, all_numbers)
    values
      (p_company_id, v_request.registered_app,
       case when v_request.for_person then p_person_id end,
       p_person_id, v_request.scopes, p_all_numbers)
    returning id into v_id;
    v_is_new := true;
  else
    -- Allowed again: what it may do is what this page showed, no more and no less.
    update public.app_connections c
       set scopes = v_request.scopes,
           all_numbers = p_all_numbers,
           expires_at = null,
           granted_by = p_person_id,
           granted_at = v_now
     where c.id = v_id;
    -- What it carried before stops here, and says so: a token from before this
    -- press, presented later, is from another time and ends nothing. The new
    -- code is the only way back in.
    update public.app_tokens t
       set ended_at = coalesce(t.ended_at, v_now), ended_because = 'allowed_again'
     where t.connection_id = v_id;
    update public.app_allow_requests r
       set code_tried_at = coalesce(r.code_tried_at, v_now)
     where r.connection_id = v_id and r.allowed;
  end if;

  delete from public.app_connection_numbers n where n.connection_id = v_id;
  insert into public.app_connection_numbers (connection_id, company_id, phone_number_id)
  select v_id, p_company_id, number_id from (select distinct unnest(v_numbers) as number_id) chosen;

  update public.app_allow_requests r
     set answered_at = v_now,
         allowed = true,
         company_id = p_company_id,
         connection_id = v_id,
         code_hash = p_code_hash,
         code_expires_at = v_now + public.app_lifetime('code')
   where r.id = p_request_id;

  insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
  values (p_company_id, p_person_id, 'app_connection.allowed', 'app_connection', v_id::text,
          jsonb_build_object('first_time', v_is_new),
          jsonb_build_object('app', v_request.registered_app, 'for_person', v_request.for_person,
                             'scopes', to_jsonb(v_request.scopes), 'all_numbers', p_all_numbers,
                             'numbers', cardinality(v_numbers)));

  return query select v_id, v_request.redirect_uri, v_request.state;
end $$;

-- ---------------------------------------------------------------------------
-- 4. The press on the other button. Returns where to send the browser back.
-- ---------------------------------------------------------------------------

create or replace function public.app_allow_refuse(p_request_id uuid, p_person_id uuid)
returns table (redirect_uri text, state text)
language sql
security definer
set search_path = ''
as $$
  update public.app_allow_requests r
     set answered_at = clock_timestamp(), allowed = false
   where r.id = p_request_id
     and r.person_id = p_person_id
     and r.answered_at is null
     and r.expires_at > clock_timestamp()
  returning r.redirect_uri, r.state
$$;

-- ---------------------------------------------------------------------------
-- 5. A code for tokens. The server has already checked who is asking (an app
--    with a secret proved it). Everything else is checked here. 'refused' says
--    nothing about why.
-- ---------------------------------------------------------------------------

create or replace function public.app_code_redeem(
  p_code_hash     text,
  p_client_id     text,
  p_redirect_uri  text,
  p_code_verifier text,
  p_audience      text,
  p_access_hash   text,
  p_refresh_hash  text
) returns table (
  status             text,
  connection_id      uuid,
  scopes             text[],
  access_expires_at  timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now        timestamptz := clock_timestamp();
  v_request    public.app_allow_requests;
  v_connection uuid;
  v_scopes     text[];
  v_good       boolean;
begin
  if not public.app_hash_well_formed(p_code_hash)
     or not public.app_hash_well_formed(p_access_hash)
     or not public.app_hash_well_formed(p_refresh_hash)
     or p_access_hash = p_refresh_hash
     or public.app_lifetime('access_token') <= interval '0'
     or public.app_lifetime('refresh_token_unused') <= interval '0' then
    return query select 'refused'::text, null::uuid, null::text[], null::timestamptz;
    return;
  end if;

  -- The connection first, then the request: the order Allow takes them in, so
  -- the two never wait on each other. What is read before the lock is read again
  -- under it.
  select r.connection_id into v_connection from public.app_allow_requests r where r.code_hash = p_code_hash;
  if v_connection is null then
    return query select 'refused'::text, null::uuid, null::text[], null::timestamptz;
    return;
  end if;
  select c.scopes into v_scopes from public.app_connections c where c.id = v_connection for update;
  select * into v_request
    from public.app_allow_requests r
   where r.code_hash = p_code_hash and r.connection_id = v_connection
   for update;
  if not found then
    return query select 'refused'::text, null::uuid, null::text[], null::timestamptz;
    return;
  end if;

  if v_request.code_tried_at is not null then
    -- A second try with one code, while the code would still have been good:
    -- whatever the first try got stops. Only for the newest press on Allow, since
    -- an older code has nothing left that came from it. Later than that it is
    -- only refused: a code passes through a browser's address bar, and what was
    -- seen there must not stop an app for good.
    if v_request.code_expires_at > v_now then
      update public.app_tokens t
         set ended_at = v_now, ended_because = 'used_twice'
       where t.connection_id = v_request.connection_id and t.ended_at is null and t.kind <> 'app'
         and not exists (
               select 1 from public.app_allow_requests later
                where later.connection_id = v_request.connection_id and later.allowed
                  and later.answered_at > v_request.answered_at);
    end if;
    return query select 'refused'::text, null::uuid, null::text[], null::timestamptz;
    return;
  end if;

  -- One try, good or not.
  update public.app_allow_requests r set code_tried_at = v_now where r.id = v_request.id;

  v_good := v_request.allowed
    and v_request.code_expires_at > v_now
    and p_client_id is not distinct from v_request.client_id
    and p_redirect_uri is not distinct from v_request.redirect_uri
    and p_audience is not distinct from v_request.audience
    and p_code_verifier is not null
    and p_code_verifier ~ '^[A-Za-z0-9._~-]{43,128}$'
    and translate(rtrim(encode(sha256(convert_to(p_code_verifier, 'UTF8')), 'base64'), '='), '+/', '-_')
        = v_request.code_challenge
    and public.app_connection_stands(v_request.connection_id)
    -- A hash already kept is not written again. Said here, so that the try stays spent.
    and not exists (select 1 from public.app_tokens t where t.token_hash in (p_access_hash, p_refresh_hash));
  if v_good is not true then
    return query select 'refused'::text, null::uuid, null::text[], null::timestamptz;
    return;
  end if;

  insert into public.app_tokens (connection_id, company_id, kind, audience, token_hash, issued_at, expires_at)
  values
    (v_request.connection_id, v_request.company_id, 'access', v_request.audience, p_access_hash,
     v_now, v_now + public.app_lifetime('access_token')),
    (v_request.connection_id, v_request.company_id, 'refresh', v_request.audience, p_refresh_hash,
     v_now, v_now + public.app_lifetime('refresh_token_unused'));

  return query select 'issued'::text, v_request.connection_id, v_scopes,
                      v_now + public.app_lifetime('access_token');
end $$;

-- ---------------------------------------------------------------------------
-- 6. A refresh token for the next pair. It works once.
-- ---------------------------------------------------------------------------

create or replace function public.app_token_refresh(
  p_refresh_hash     text,
  p_registered_app   text,
  p_audience         text,
  p_new_access_hash  text,
  p_new_refresh_hash text
) returns table (
  status             text,
  connection_id      uuid,
  scopes             text[],
  access_expires_at  timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now        timestamptz := clock_timestamp();
  v_token      public.app_tokens;
  v_connection uuid;
  v_scopes     text[];
  v_company    uuid;
begin
  if not public.app_hash_well_formed(p_refresh_hash)
     or not public.app_hash_well_formed(p_new_access_hash)
     or not public.app_hash_well_formed(p_new_refresh_hash)
     or p_new_access_hash = p_new_refresh_hash
     or public.app_lifetime('access_token') <= interval '0'
     or public.app_lifetime('refresh_token_unused') <= interval '0' then
    return query select 'refused'::text, null::uuid, null::text[], null::timestamptz;
    return;
  end if;

  -- The connection first, then the token: the order Allow takes them in. What
  -- is read before the lock is read again under it, so a disconnect that was
  -- under way is seen.
  select t.connection_id into v_connection
    from public.app_tokens t where t.token_hash = p_refresh_hash and t.kind = 'refresh';
  if v_connection is null then
    return query select 'refused'::text, null::uuid, null::text[], null::timestamptz;
    return;
  end if;
  select c.scopes into v_scopes from public.app_connections c where c.id = v_connection for update;
  select * into v_token
    from public.app_tokens t
   where t.token_hash = p_refresh_hash and t.kind = 'refresh' and t.connection_id = v_connection
   for update;
  if not found then
    return query select 'refused'::text, null::uuid, null::text[], null::timestamptz;
    return;
  end if;

  -- From another time: past its own end, or from before the last press on Allow.
  -- Refused, and nothing ends, so an old token that leaked cannot be used to
  -- keep ending a connection its person allowed again.
  if v_token.expires_at <= v_now or v_token.ended_because is not distinct from 'allowed_again' then
    return query select 'refused'::text, null::uuid, null::text[], null::timestamptz;
    return;
  end if;

  if v_token.used_at is not null then
    -- Sent twice within seconds: the same request again, as apps do when two
    -- sends cross. Refused, nothing ends, and the workspace's history says so.
    -- Once an hour for one connection: the line is there to be noticed, and
    -- whoever holds a token must not be able to fill the history with it.
    if v_token.used_at > v_now - public.app_lifetime('refresh_sent_twice') then
      insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
      select v_token.company_id, null, 'app_connection.refresh_sent_twice', 'app_connection',
             v_token.connection_id::text, '{}'::jsonb, '{}'::jsonb
       where not exists (
               select 1 from public.audit_log l
                where l.company_id = v_token.company_id
                  and l.action = 'app_connection.refresh_sent_twice'
                  and l.target_id = v_token.connection_id::text
                  and l.occurred_at > v_now - interval '1 hour');
      return query select 'refused'::text, null::uuid, null::text[], null::timestamptz;
      return;
    end if;
    -- Used before, so somebody else holds a copy. The connection ends, by nobody's
    -- press, and with it everything it carries.
    update public.app_tokens t
       set ended_at = v_now, ended_because = 'used_twice'
     where t.connection_id = v_token.connection_id and t.ended_at is null;
    update public.app_connections c
       set disconnected_at = v_now
     where c.id = v_token.connection_id and c.disconnected_at is null
    returning c.company_id into v_company;
    if v_company is not null then
      insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
      values (v_company, null, 'app_connection.ended', 'app_connection', v_token.connection_id::text,
              '{}'::jsonb, jsonb_build_object('because', 'token_used_twice'));
    end if;
    return query select 'refused'::text, null::uuid, null::text[], null::timestamptz;
    return;
  end if;

  if v_token.ended_at is not null
     or p_audience is distinct from v_token.audience
     or not public.app_connection_stands(v_token.connection_id)
     -- Only the app it was given to: the server says which app proved itself.
     or not exists (
          select 1 from public.app_connections c
           where c.id = v_token.connection_id and c.registered_app is not distinct from p_registered_app
             and c.registered_app is not null)
     or exists (select 1 from public.app_tokens t where t.token_hash in (p_new_access_hash, p_new_refresh_hash)) then
    return query select 'refused'::text, null::uuid, null::text[], null::timestamptz;
    return;
  end if;

  update public.app_tokens t
     set used_at = case when t.id = v_token.id then v_now end,
         ended_at = v_now, ended_because = 'replaced'
   where t.connection_id = v_token.connection_id and t.ended_at is null and t.kind <> 'app';

  insert into public.app_tokens (connection_id, company_id, kind, audience, token_hash, issued_at, expires_at)
  values
    (v_token.connection_id, v_token.company_id, 'access', v_token.audience, p_new_access_hash,
     v_now, v_now + public.app_lifetime('access_token')),
    (v_token.connection_id, v_token.company_id, 'refresh', v_token.audience, p_new_refresh_hash,
     v_now, v_now + public.app_lifetime('refresh_token_unused'));

  return query select 'issued'::text, v_token.connection_id, v_scopes,
                      v_now + public.app_lifetime('access_token');
end $$;

-- ---------------------------------------------------------------------------
-- 7. Whose token is this? Asked on every request, with nothing kept in between,
--    so a disconnect, a removal from the team or the end of a connection works
--    on the next request. No row means no. A paused connection answers with no
--    permissions, so that forgetting to look at `paused` gives nothing away.
-- ---------------------------------------------------------------------------

create or replace function public.app_token_holder(p_token_hash text, p_audience text)
returns table (
  connection_id   uuid,
  company_id      uuid,
  registered_app  text,
  company_app_id  uuid,
  person_id       uuid,
  scopes          text[],
  all_numbers     boolean,
  paused          boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.company_id, c.registered_app, c.company_app_id, c.person_id,
         case when c.paused_at is null then c.scopes else '{}'::text[] end,
         c.paused_at is null and c.all_numbers,
         c.paused_at is not null
    from public.app_tokens t
    join public.app_connections c on c.id = t.connection_id and c.company_id = t.company_id
   where public.app_hash_well_formed(p_token_hash)
     and t.token_hash = p_token_hash
     and t.kind in ('access', 'app')
     and t.audience = p_audience
     and t.ended_at is null
     and (t.expires_at is null or t.expires_at > clock_timestamp())
     and public.app_connection_stands(c.id)
$$;

-- ---------------------------------------------------------------------------
-- 8. Sweeping. A connection that ended keeps its tokens for the few seconds in
--    which the press can be taken back, and then they are erased. Requests and
--    tokens that are over go a day later, and a refresh token that was used goes
--    when it would have expired.
-- ---------------------------------------------------------------------------

create or replace function public.app_tokens_sweep()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now   timestamptz := clock_timestamp();
  v_keep  interval := public.app_lifetime('kept_after_it_ended');
  v_gone  integer := 0;
  v_count integer;
begin
  -- A row somebody is working on is left for the next sweep, so the sweep never
  -- stands in the way of a request.
  delete from public.app_tokens gone
   where gone.id in (
     select t.id
       from public.app_tokens t
       join public.app_connections c on c.id = t.connection_id
      where c.disconnected_at is not null
        and c.disconnected_at < v_now - interval '15 seconds'
        for update of t skip locked);
  get diagnostics v_count = row_count;
  v_gone := v_gone + v_count;

  delete from public.app_tokens gone
   where gone.id in (
     select t.id
       from public.app_tokens t
      where (t.expires_at is not null and t.expires_at < v_now - v_keep)
         or (t.ended_at is not null and t.ended_at < v_now - v_keep and t.used_at is null)
        for update skip locked);
  get diagnostics v_count = row_count;
  v_gone := v_gone + v_count;

  delete from public.app_allow_requests r where r.created_at < v_now - v_keep;
  get diagnostics v_count = row_count;
  return v_gone + v_count;
end $$;

revoke execute on function
  public.app_allow_open(text, text, text, text[], text, text, text, boolean, uuid),
  public.app_allow_read(uuid, uuid),
  public.app_allow(uuid, uuid, uuid, boolean, uuid[], text),
  public.app_allow_refuse(uuid, uuid),
  public.app_code_redeem(text, text, text, text, text, text, text),
  public.app_token_refresh(text, text, text, text, text),
  public.app_token_holder(text, text),
  public.app_tokens_sweep()
  from public, anon, authenticated;
grant execute on function
  public.app_allow_open(text, text, text, text[], text, text, text, boolean, uuid),
  public.app_allow_read(uuid, uuid),
  public.app_allow(uuid, uuid, uuid, boolean, uuid[], text),
  public.app_allow_refuse(uuid, uuid),
  public.app_code_redeem(text, text, text, text, text, text, text),
  public.app_token_refresh(text, text, text, text, text),
  public.app_token_holder(text, text),
  public.app_tokens_sweep()
  to service_role;

-- ---------------------------------------------------------------------------
-- Erasing a workspace takes these with it.
-- ---------------------------------------------------------------------------

do $mig$
declare
  v_def text;
  v_new text;
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'purge_workspace_step';
  v_new := replace(v_def,
    $$    'app_limit_rows', 'app_connection_numbers', 'app_connections', 'company_apps',$$,
    $$    'app_tokens', 'app_allow_requests',
    'app_limit_rows', 'app_connection_numbers', 'app_connections', 'company_apps',$$);
  if v_new = v_def then
    raise exception 'purge_workspace_step: the place for the new tables was not found';
  end if;
  execute v_new;
end $mig$;
revoke execute on function public.purge_workspace_step(uuid, int)
  from public, anon, authenticated;
grant execute on function public.purge_workspace_step(uuid, int) to service_role;
