-- What we switch off is a row (D275).
--
-- Two switches are ours: one app off for every workspace, and everything off,
-- which is every app at once while people go on working in Loonext as before.
-- Each is a row, so pressing one needs no release, and it works on an app's
-- next request, because the one question asked on every request reads it.
--
-- Off is for the server to press, by itself or when one of us tells it to: it
-- only takes away. Back on is not the server's. Only the owner of the table
-- puts a switch back on, so whoever holds the server's sign-in cannot undo a
-- switch we pressed. The server holds nothing on the table and asks through
-- the functions below.
--
-- A row is one stretch of being off. No row is deleted or rewritten, by the
-- owner either, so the table is also the history: what, when, who and why.
-- (Emptying the whole table is the one thing a row's rule cannot refuse its
-- owner. The server holds no right to it.)
--
-- While an app is off:
--   * its tokens answer with no permission and no number, and say so, which is
--     how the server tells "off for now" from "not a token";
--   * nobody starts connecting it or presses Allow for it;
--   * no code and no refresh token is exchanged for it, and neither is spent,
--     so the app carries on by itself once the switch is back on.
-- Those three say so with their own error, LXOFF, for "not now, come back".

-- ---------------------------------------------------------------------------
-- 1. The switches.
-- ---------------------------------------------------------------------------

create table public.app_switches (
  id             uuid primary key default gen_random_uuid(),
  what           text not null check (what in ('everything', 'app')),
  -- For one app: its id in packages/shared/data/registered-apps.json.
  registered_app text check (registered_app ~ '^[a-z][a-z0-9_]{1,39}$'),
  off_at         timestamptz not null,
  -- The sign-in that pressed it: the server's, or ours.
  off_by         text not null check (length(off_by) between 1 and 63),
  off_reason     text not null check (
                   length(btrim(off_reason)) >= 3 and length(off_reason) <= 200
                   and off_reason !~ '[[:cntrl:]]'),
  on_at          timestamptz,
  on_by          text check (length(on_by) between 1 and 63),
  on_reason      text check (
                   length(btrim(on_reason)) >= 3 and length(on_reason) <= 200
                   and on_reason !~ '[[:cntrl:]]'),
  check ((what = 'app') = (registered_app is not null)),
  check ((on_at is null) = (on_by is null) and (on_at is null) = (on_reason is null)),
  check (on_at is null or on_at >= off_at)
);
-- One thing is off once.
create unique index app_switches_off_idx
  on public.app_switches (what, coalesce(registered_app, ''))
  where on_at is null;

alter table public.app_switches enable row level security;
revoke all on table public.app_switches from public, anon, authenticated, service_role;

comment on table public.app_switches is
  'D275: our own off switches for connected apps. A row is one stretch of being off; '
  'it is put back on once, by the owner of the table, and is never deleted or rewritten.';

create or replace function public.app_switches_rules()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'a switch that was pressed stays in the list' using errcode = 'restrict_violation';
  end if;

  if tg_op = 'INSERT' then
    if new.on_at is not null or new.on_by is not null or new.on_reason is not null then
      raise exception 'a switch is pressed off, and put back on later' using errcode = 'check_violation';
    end if;
    new.off_at := clock_timestamp();
    new.off_by := session_user::text;
    return new;
  end if;

  if old.on_at is not null then
    raise exception 'this switch is back on, and stays written as it is' using errcode = 'check_violation';
  end if;
  if (new.id, new.what, new.registered_app, new.off_at, new.off_by, new.off_reason)
     is distinct from (old.id, old.what, old.registered_app, old.off_at, old.off_by, old.off_reason) then
    raise exception 'a switch is put back on, never rewritten' using errcode = 'check_violation';
  end if;
  new.on_at := clock_timestamp();
  new.on_by := session_user::text;
  return new;
end $$;
revoke execute on function public.app_switches_rules() from public, anon, authenticated, service_role;
create trigger app_switches_rules
  before insert or update or delete on public.app_switches
  for each row execute function public.app_switches_rules();

-- ---------------------------------------------------------------------------
-- 2. Is this app off? With no app named: is everything off?
-- ---------------------------------------------------------------------------

create or replace function public.app_is_off(p_registered_app text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.app_switches s
     where s.on_at is null
       and (s.what = 'everything'
            or (s.what = 'app' and s.registered_app = p_registered_app)))
$$;
revoke execute on function public.app_is_off(text) from public, anon, authenticated, service_role;

-- What is off now, for the server to say so on a page and at the door, and
-- which sign-in pressed it, so that one the server pressed is told from ours.
-- Why is ours to know, so it is not in the answer.
create or replace function public.app_switches_now()
returns table (
  what           text,
  registered_app text,
  off_at         timestamptz,
  off_by         text
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.what, s.registered_app, s.off_at, s.off_by
    from public.app_switches s
   where s.on_at is null
   order by s.off_at, s.id
$$;
revoke execute on function public.app_switches_now() from public, anon, authenticated;
grant execute on function public.app_switches_now() to service_role;

-- ---------------------------------------------------------------------------
-- 3. Pressing one off. Pressed twice, it is off once.
--
--    One sign-in has at most 50 apps off at a time, so the list cannot be
--    filled with names nobody uses, and what the server pressed never stands in
--    the way of a press of ours. Everything off is not counted at all.
--
--    A press waits for nothing but another press, or a back on, of the same
--    switch that is not finished yet, and for that it waits two seconds and
--    then says busy (55P03), so one left open cannot hold ours for long
--    without being seen. It answers with the row that is off, or it fails.
-- ---------------------------------------------------------------------------

create or replace function public.app_switch_off(
  p_what           text,
  p_registered_app text,
  p_reason         text
) returns uuid
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_id uuid;
begin
  -- The answer is the row that is off, or an error: never nothing. A row can
  -- be put back on between the two looks below, so they are taken again, and
  -- after three goes the press fails and says to press again.
  for v_try in 1..3 loop
    select s.id into v_id
      from public.app_switches s
     where s.on_at is null and s.what = p_what
       and s.registered_app is not distinct from p_registered_app;
    if v_id is not null then
      return v_id;
    end if;
    if p_what is distinct from 'everything'
       and (select count(*) from public.app_switches s
             where s.on_at is null and s.what <> 'everything'
               and s.off_by = session_user::text) >= 50 then
      raise exception 'too many switches are off at once' using errcode = 'check_violation';
    end if;
    insert into public.app_switches (what, registered_app, off_reason)
    values (p_what, p_registered_app, p_reason)
    on conflict (what, coalesce(registered_app, '')) where on_at is null do nothing
    returning id into v_id;
    if v_id is not null then
      return v_id;
    end if;
  end loop;
  raise exception 'this switch was pressed and put back at the same moment: press again'
    using errcode = 'serialization_failure';
end $$;
revoke execute on function public.app_switch_off(text, text, text) from public, anon, authenticated;
grant execute on function public.app_switch_off(text, text, text) to service_role;

-- Putting one back on: for the owner of the table only. It runs as whoever
-- calls it, and nobody else may change a row.
create or replace function public.app_switch_on(
  p_what           text,
  p_registered_app text,
  p_reason         text
) returns uuid
language sql
set search_path = ''
as $$
  update public.app_switches s
     set on_reason = p_reason
   where s.on_at is null and s.what = p_what
     and s.registered_app is not distinct from p_registered_app
  returning s.id
$$;
revoke execute on function public.app_switch_on(text, text, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. While it is off, nobody starts connecting it or presses Allow for it, and
--    no code or refresh token is exchanged for it. The error undoes the whole
--    step, so a code's one try and a refresh token's one use are not spent.
--    A token for a workspace's own app is still made: people go on working,
--    and it answers once everything is back on.
-- ---------------------------------------------------------------------------

create or replace function public.app_allow_requests_while_on()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (tg_op = 'INSERT' or (new.allowed is true and old.allowed is distinct from true))
     and public.app_is_off(new.registered_app) then
    raise exception 'this app is switched off for now' using errcode = 'LXOFF';
  end if;
  return new;
end $$;
revoke execute on function public.app_allow_requests_while_on() from public, anon, authenticated, service_role;
create trigger app_allow_requests_while_on
  before insert or update on public.app_allow_requests
  for each row execute function public.app_allow_requests_while_on();

create or replace function public.app_tokens_while_on()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind is distinct from 'app'
     and public.app_is_off((select c.registered_app from public.app_connections c
                             where c.id = new.connection_id)) then
    raise exception 'this app is switched off for now' using errcode = 'LXOFF';
  end if;
  return new;
end $$;
revoke execute on function public.app_tokens_while_on() from public, anon, authenticated, service_role;
create trigger app_tokens_while_on
  before insert on public.app_tokens
  for each row execute function public.app_tokens_while_on();

-- ---------------------------------------------------------------------------
-- 5. Whose token is this? As before, and now it also says when the app is off,
--    with no permission and no number beside it, so that forgetting to look at
--    `switched_off` gives nothing away.
-- ---------------------------------------------------------------------------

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
  switched_off    boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.company_id, c.registered_app, c.company_app_id, c.person_id,
         case when c.paused_at is null and not sw.is_off then c.scopes else '{}'::text[] end,
         c.paused_at is null and not sw.is_off and c.all_numbers,
         c.paused_at is not null,
         sw.is_off
    from public.app_tokens t
    join public.app_connections c on c.id = t.connection_id and c.company_id = t.company_id
   cross join lateral (select public.app_is_off(c.registered_app) as is_off) sw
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
