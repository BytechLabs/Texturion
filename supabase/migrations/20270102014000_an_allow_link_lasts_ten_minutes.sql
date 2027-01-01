-- An Allow link stops working ten minutes after it is made, works once, and is
-- for one workspace (D275).
--
-- Until now the ten minutes began when the page stored the request, so a link
-- lasted for as long as nobody had opened it. Now the server hands the page a
-- ticket it made when the app sent the browser over, and the request stored
-- from it carries three things more:
--
--   when the link was made   the ten minutes run from then, wherever they were spent;
--   which ticket it was      a ticket stores one request, whoever presents it again;
--   which workspace          the one the page showed, and the only one it is read in.
--
-- The same person storing the same ticket again, in the same workspace, gets
-- the request they stored, for as long as it waits: a page whose first try was
-- lost on the way back tries again and finds it. Anybody else, and anything
-- later, is refused.
--
-- A request whose place is taken by a newer one is kept as refused, not
-- deleted, so that its ticket stays used.

alter table public.app_allow_requests
  add column asked_in    uuid references public.companies(id) on delete cascade,
  add column ticket_hash text check (ticket_hash is null or public.app_hash_well_formed(ticket_hash)),
  -- Both or neither: neither only for a request from before there were tickets,
  -- which nothing reads any more.
  add constraint app_allow_requests_ticket_and_workspace check ((asked_in is null) = (ticket_hash is null));
create unique index app_allow_requests_ticket_idx
  on public.app_allow_requests (ticket_hash) where ticket_hash is not null;
create index app_allow_requests_asked_in_idx
  on public.app_allow_requests (asked_in) where asked_in is not null;

-- ---------------------------------------------------------------------------
-- 1. The server stores a request it has checked, for the person signed in, in
--    the workspace they are in, from a ticket it made itself.
-- ---------------------------------------------------------------------------

drop function public.app_allow_open(text, text, text, text[], text, text, text, boolean, uuid);

create function public.app_allow_open(
  p_registered_app text,
  p_client_id      text,
  p_redirect_uri   text,
  p_scopes         text[],
  p_code_challenge text,
  p_audience       text,
  p_state          text,
  p_for_person     boolean,
  p_person_id      uuid,
  p_company_id     uuid,
  p_ticket_hash    text,
  p_asked_at       timestamptz
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now   timestamptz := clock_timestamp();
  v_lasts interval := public.app_lifetime('allow_request');
  v_id    uuid;
begin
  if v_lasts <= interval '0' then
    raise exception 'a request has no time to live' using errcode = 'check_violation';
  end if;
  if p_person_id is null or p_company_id is null or p_state is null or p_asked_at is null
     or not public.app_hash_well_formed(p_ticket_hash) then
    raise exception 'this request is incomplete' using errcode = 'check_violation';
  end if;
  -- The server's clock and this one are two clocks. A link from further ahead
  -- than they can differ was not made by the server that presents it.
  if p_asked_at > v_now + interval '30 seconds' then
    raise exception 'this request is incomplete' using errcode = 'check_violation';
  end if;
  if p_asked_at + v_lasts <= v_now then
    raise exception 'this request can no longer be answered' using errcode = 'check_violation';
  end if;
  if not public.app_rules_member(p_company_id, p_person_id, false)
     or not exists (select 1 from public.companies w where w.id = p_company_id and w.deleted_at is null) then
    raise exception 'this person may not allow that here' using errcode = 'check_violation';
  end if;

  -- One person, ten pages waiting at most. One more takes the place of the
  -- oldest, so nobody can fill the list to keep a person from connecting.
  -- Whoever asks waits their turn, so two requests cannot both take a place,
  -- and one person's second try finds what the first one stored.
  perform pg_advisory_xact_lock(hashtextextended('app_allow:' || p_person_id::text, 0));
  select r.id into v_id
    from public.app_allow_requests r
   where r.ticket_hash = p_ticket_hash
     and r.person_id = p_person_id
     and r.asked_in = p_company_id
     and r.answered_at is null
     and r.expires_at > v_now;
  if v_id is not null then
    return v_id;
  end if;
  with stays as materialized (
    select w.id from public.app_allow_requests w
     where w.person_id = p_person_id and w.answered_at is null and w.expires_at > v_now
     order by w.created_at desc, w.id
     limit 9)
  update public.app_allow_requests r
     set answered_at = v_now, allowed = false
   where r.person_id = p_person_id and r.answered_at is null
     and not exists (select 1 from stays where stays.id = r.id);
  -- A ticket stores one request. The table holds that, so it holds between two
  -- people who present one ticket at the same moment as well: the second waits
  -- for the first, and is refused like anybody who comes later.
  begin
    insert into public.app_allow_requests
      (registered_app, client_id, redirect_uri, scopes, code_challenge, audience, state,
       for_person, person_id, asked_in, ticket_hash, created_at, expires_at)
    values
      (p_registered_app, p_client_id, p_redirect_uri, p_scopes, p_code_challenge, p_audience, p_state,
       p_for_person, p_person_id, p_company_id, p_ticket_hash, v_now, least(p_asked_at, v_now) + v_lasts)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'this request can no longer be answered' using errcode = 'check_violation';
  end;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 2. What the Allow page shows: the stored request, to the person it is for,
--    in the workspace it was stored in, while it can still be answered.
-- ---------------------------------------------------------------------------

drop function public.app_allow_read(uuid, uuid);

create function public.app_allow_read(p_request_id uuid, p_person_id uuid, p_company_id uuid)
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
     and r.asked_in = p_company_id
     and r.answered_at is null
     and r.expires_at > clock_timestamp()
$$;

revoke execute on function
  public.app_allow_open(text, text, text, text[], text, text, text, boolean, uuid, uuid, text, timestamptz),
  public.app_allow_read(uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function
  public.app_allow_open(text, text, text, text[], text, text, text, boolean, uuid, uuid, text, timestamptz),
  public.app_allow_read(uuid, uuid, uuid)
  to service_role;
