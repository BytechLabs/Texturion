-- What another app may do in a workspace, as rows (D275).
--
-- Three things live here: the apps a workspace makes for itself, every connection
-- between a workspace and an app with what it was allowed, and a limit set apart
-- from where it starts. The rules that must hold whatever the server does are held
-- here as well as there:
--
--   * An app whose record is in the database is a workspace's own and nothing more.
--     The table has no column that could say otherwise.
--   * A connection never gets more without a new press on Allow. More permissions,
--     a later end, every number, or one more number are only accepted together
--     with a new stamp of who allowed it and when, and that person is checked.
--   * A connection belongs to one workspace for good, and its numbers are that
--     workspace's numbers.
--   * No limit row goes above the highest value of its limit, and a limit that is
--     fixed takes no row at all.
--   * A limit row is never rewritten. A change ends the row and adds another, so
--     the table is its own history, and a workspace's own rows are written to its
--     audit log by the database.
--
-- Nothing reads or writes these tables yet.

-- ---------------------------------------------------------------------------
-- The highest value of each limit. packages/shared/data/app-limits.json is where
-- they are decided; a test fails when this function and that file differ, so
-- raising one takes a reviewed change to both.
-- ---------------------------------------------------------------------------

create or replace function public.app_limit_highest(p_limit_id text)
returns integer
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case p_limit_id
    when 'connection_requests'               then 300
    when 'company_requests'                  then 600
    when 'work_at_once'                      then 5
    when 'ai_lookups'                        then 300
    when 'ai_lookup_rows'                    then 10000
    when 'ai_drafts'                         then 200
    when 'app_record_changes'                then 20000
    when 'company_record_changes'            then 50000
    when 'new_connections'                   then 20
    when 'ai_connections_at_once'            then 10
    when 'proof_changes'                     then 50
    when 'app_texts'                         then 1000
    when 'company_app_texts'                 then 2000
    when 'customer_app_texts'                then 50
    when 'new_customer_app_texts'            then 10
    when 'cold_number_app_texts'             then 30
    when 'app_spam_refusals'                 then 10
    when 'app_spam_refusal_percent'          then 10
    when 'address_events'                    then 60
    when 'company_events'                    then 300
    when 'host_events'                       then 600
    when 'address_events_waiting'            then 10000
    when 'company_apps'                      then 50
    when 'company_webhook_addresses'         then 50
    when 'subscribing_app_webhook_addresses' then 200
  end
$$;

-- Limits by the minute are counted where the request arrives, in fixed steps.
create or replace function public.app_limit_counted_at_the_edge(p_limit_id text)
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
  select p_limit_id in (
    'connection_requests',
    'company_requests',
    'ai_lookups'
  )
$$;

revoke execute on function public.app_limit_highest(text), public.app_limit_counted_at_the_edge(text)
  from public, anon, authenticated;
grant execute on function public.app_limit_highest(text), public.app_limit_counted_at_the_edge(text)
  to service_role;

-- Is this person in the workspace now, and (when asked) one who runs it?
create or replace function public.app_rules_member(p_company_id uuid, p_user_id uuid, p_runs_it boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.company_members m
     where m.company_id = p_company_id
       and m.user_id = p_user_id
       and m.deactivated_at is null
       and (not p_runs_it or m.role in ('owner', 'admin'))
  )
$$;
revoke execute on function public.app_rules_member(uuid, uuid, boolean) from public, anon, authenticated;

-- Is there room for one more app or key in this workspace? Apps and keys are counted
-- together, against the highest value the limit can be set to. The server holds a
-- workspace to its own, lower number; this is what holds if the server does not.
-- Whoever asks waits for anybody else asking for the same workspace, so two requests
-- cannot both take the last place.
create or replace function public.app_rules_room_for_one_more(p_company_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('company_apps:' || p_company_id::text, 0));
  return (select count(*) from public.company_apps a
           where a.company_id = p_company_id and a.removed_at is null)
       + (select count(*) from public.api_keys k
           where k.company_id = p_company_id and k.revoked_at is null)
       < public.app_limit_highest('company_apps');
end $$;
revoke execute on function public.app_rules_room_for_one_more(uuid) from public, anon, authenticated;

-- A key takes one of the same places. Its own count of 10 is as it was.
create or replace function public.enforce_api_key_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  if not public.app_rules_room_for_one_more(new.company_id) then
    raise exception 'no room for another key in workspace %', new.company_id
      using errcode = 'check_violation';
  end if;
  select count(*) into v_count
    from public.api_keys
   where company_id = new.company_id
     and revoked_at is null;
  if v_count >= 10 then
    raise exception 'api key cap reached for company %', new.company_id
      using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke execute on function public.enforce_api_key_cap() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- A workspace's own apps.
-- ---------------------------------------------------------------------------

create table public.company_apps (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete restrict,
  name        text not null check (
                length(name) between 1 and 120 and name = btrim(name) and name !~ '[[:cntrl:]]'),
  created_by  uuid not null references auth.users(id) on delete restrict,
  created_at  timestamptz not null default now(),
  removed_at  timestamptz,
  removed_by  uuid references auth.users(id) on delete restrict,
  unique (id, company_id),
  check (removed_by is null or removed_at is not null)
);
create index company_apps_company_idx on public.company_apps (company_id, created_at desc);
-- Two of a workspace's apps never carry the same name at one time.
create unique index company_apps_live_name_idx
  on public.company_apps (company_id, lower(name)) where removed_at is null;

alter table public.company_apps enable row level security;
revoke all on table public.company_apps from public, anon, authenticated, service_role;
-- No delete: an app that is removed stays as a row that says who removed it.
grant select, insert, update on table public.company_apps to service_role;

create or replace function public.company_apps_rules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    if new.removed_at is not null or new.removed_by is not null then
      raise exception 'an app is made live' using errcode = 'check_violation';
    end if;
    if not public.app_rules_member(new.company_id, new.created_by, true) then
      raise exception 'only somebody who runs the workspace makes an app for it'
        using errcode = 'check_violation';
    end if;
    if not public.app_rules_room_for_one_more(new.company_id) then
      raise exception 'no room for another app in workspace %', new.company_id
        using errcode = 'check_violation';
    end if;
    return new;
  end if;

  if new.id is distinct from old.id
     or new.company_id is distinct from old.company_id
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'whose app it is, and who made it, never change' using errcode = 'check_violation';
  end if;
  if old.removed_at is not null then
    raise exception 'a removed app stays as it was' using errcode = 'check_violation';
  end if;
  if new.removed_at is not null then
    new.removed_at := now();
    -- Its connection ends in the same step, so a removed app can do nothing.
    update public.app_connections c
       set disconnected_at = now(), disconnected_by = new.removed_by
     where c.company_app_id = new.id and c.disconnected_at is null;
  end if;
  return new;
end $$;
revoke execute on function public.company_apps_rules() from public, anon, authenticated;
create trigger company_apps_rules
  before insert or update on public.company_apps
  for each row execute function public.company_apps_rules();

-- ---------------------------------------------------------------------------
-- A connection: one app, in one workspace, with what it was allowed.
-- ---------------------------------------------------------------------------

-- A list of permissions is one plain list of 1 to 40 names, each once, each of the
-- shape "records:verb" and nothing else in it.
create or replace function public.app_scopes_well_formed(p_scopes text[])
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
  select coalesce(
    array_ndims(p_scopes) = 1
    and array_lower(p_scopes, 1) = 1
    and cardinality(p_scopes) between 1 and 40
    and not exists (select 1 from unnest(p_scopes) s where s is null or s !~ '^[a-z_]+:[a-z_]+$')
    and (select count(distinct s) from unnest(p_scopes) s) = cardinality(p_scopes),
    false)
$$;
revoke execute on function public.app_scopes_well_formed(text[]) from public, anon, authenticated;
grant execute on function public.app_scopes_well_formed(text[]) to service_role;

create table public.app_connections (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null references public.companies(id) on delete restrict,
  -- Which app: one from the list in the repository (packages/shared/data/
  -- registered-apps.json), by its id there, or one of the workspace's own.
  registered_app   text check (registered_app ~ '^[a-z][a-z0-9_]{1,39}$'),
  company_app_id   uuid,
  -- The person the app works for. Empty for a bot, which works for the workspace.
  person_id        uuid references auth.users(id) on delete restrict,
  connected_by     uuid not null references auth.users(id) on delete restrict,
  connected_at     timestamptz not null default now(),
  -- What it may do. packages/shared/src/app-scopes.ts decides what each name means
  -- and who may hold it, when the row is written and again each time it is read.
  scopes           text[] not null check (public.app_scopes_well_formed(scopes)),
  -- The last press on Allow.
  granted_by       uuid not null references auth.users(id) on delete restrict,
  granted_at       timestamptz not null default now(),
  -- Every number of the workspace, now and later. Otherwise only the numbers in
  -- app_connection_numbers, and with none there, no number at all.
  all_numbers      boolean not null default false,
  expires_at       timestamptz,
  paused_at        timestamptz,
  -- Empty when Loonext paused it.
  paused_by        uuid references auth.users(id) on delete restrict,
  disconnected_at  timestamptz,
  disconnected_by  uuid references auth.users(id) on delete restrict,
  last_used_at     timestamptz,
  unique (id, company_id),
  foreign key (company_app_id, company_id)
    references public.company_apps (id, company_id) on delete restrict,
  check ((registered_app is null) <> (company_app_id is null)),
  -- A workspace's own app is a bot.
  check (company_app_id is null or person_id is null),
  -- Nobody connects an app in somebody else's name.
  check (person_id is null or person_id = connected_by),
  check (paused_by is null or paused_at is not null),
  check (disconnected_by is null or disconnected_at is not null)
);
create index app_connections_company_idx on public.app_connections (company_id, connected_at desc);
create index app_connections_person_idx on public.app_connections (person_id) where person_id is not null;
-- One person has an app connected once in a workspace, a bot is connected once in a
-- workspace, and a workspace's own app has one connection.
create unique index app_connections_live_person_idx
  on public.app_connections (company_id, registered_app, person_id)
  where person_id is not null and disconnected_at is null;
create unique index app_connections_live_bot_idx
  on public.app_connections (company_id, registered_app)
  where person_id is null and registered_app is not null and disconnected_at is null;
create unique index app_connections_live_own_app_idx
  on public.app_connections (company_app_id)
  where company_app_id is not null and disconnected_at is null;

alter table public.app_connections enable row level security;
revoke all on table public.app_connections from public, anon, authenticated, service_role;
-- No delete: a connection that ended stays as a row that says who ended it.
grant select, insert, update on table public.app_connections to service_role;

create or replace function public.app_connections_rules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_more boolean;
begin
  if tg_op = 'INSERT' then
    new.connected_at := now();
    new.granted_by := new.connected_by;
    new.granted_at := new.connected_at;
    new.last_used_at := null;
    if new.paused_at is not null or new.paused_by is not null
       or new.disconnected_at is not null or new.disconnected_by is not null then
      raise exception 'a connection is made live' using errcode = 'check_violation';
    end if;
    if new.expires_at is not null and new.expires_at <= now() then
      raise exception 'a connection is made with time left' using errcode = 'check_violation';
    end if;
    -- A bot is connected by somebody who runs the workspace, an app for one person by that person.
    if not public.app_rules_member(new.company_id, new.connected_by, new.person_id is null) then
      raise exception 'this person may not connect that app here' using errcode = 'check_violation';
    end if;
    if new.company_app_id is not null and not exists (
         select 1 from public.company_apps a
          where a.id = new.company_app_id and a.company_id = new.company_id and a.removed_at is null) then
      raise exception 'a removed app is not connected again' using errcode = 'check_violation';
    end if;
    return new;
  end if;

  if new.id is distinct from old.id
     or new.company_id is distinct from old.company_id
     or new.registered_app is distinct from old.registered_app
     or new.company_app_id is distinct from old.company_app_id
     or new.person_id is distinct from old.person_id
     or new.connected_by is distinct from old.connected_by
     or new.connected_at is distinct from old.connected_at then
    raise exception 'which app, whose, where and who connected it never change'
      using errcode = 'check_violation';
  end if;

  if old.disconnected_at is not null then
    -- Over, but for the few seconds in which the press can be taken back. The
    -- server gives 10; the 5 more are for the trip here. Told by the clock on the
    -- wall: the time a transaction began says nothing about how long ago that was.
    if new.disconnected_at is null
       and old.disconnected_at > clock_timestamp() - interval '15 seconds'
       and (to_jsonb(new) - 'disconnected_at' - 'disconnected_by')
         = (to_jsonb(old) - 'disconnected_at' - 'disconnected_by')
       and not exists (
         select 1 from public.company_apps a where a.id = old.company_app_id and a.removed_at is not null) then
      new.disconnected_by := null;
      return new;
    end if;
    raise exception 'a connection that ended stays as it was' using errcode = 'check_violation';
  end if;

  if new.disconnected_at is not null then
    new.disconnected_at := clock_timestamp();
  end if;
  if new.paused_at is not null and old.paused_at is null then
    new.paused_at := now();
  end if;
  if new.last_used_at is distinct from old.last_used_at and new.last_used_at is not null then
    new.last_used_at := now();
  end if;

  v_more := not (new.scopes <@ old.scopes)
    or (new.all_numbers and not old.all_numbers)
    or (old.expires_at is not null and (new.expires_at is null or new.expires_at > old.expires_at));

  if new.granted_at is distinct from old.granted_at or new.granted_by is distinct from old.granted_by then
    -- A new press on Allow: by the person it works for, or for a bot by somebody who runs the workspace.
    if new.granted_by is distinct from coalesce(new.person_id, new.granted_by)
       or not public.app_rules_member(new.company_id, new.granted_by, new.person_id is null) then
      raise exception 'this person may not allow that here' using errcode = 'check_violation';
    end if;
    if new.disconnected_at is not null then
      raise exception 'a connection is not allowed more as it ends' using errcode = 'check_violation';
    end if;
    new.granted_at := now();
  elsif v_more then
    raise exception 'a connection gets more only with a new press on Allow'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke execute on function public.app_connections_rules() from public, anon, authenticated;
create trigger app_connections_rules
  before insert or update on public.app_connections
  for each row execute function public.app_connections_rules();

-- The numbers a connection may use, when it is not all of them.
create table public.app_connection_numbers (
  connection_id    uuid not null,
  company_id       uuid not null references public.companies(id) on delete restrict,
  phone_number_id  uuid not null references public.phone_numbers(id) on delete cascade,
  primary key (connection_id, phone_number_id),
  foreign key (connection_id, company_id)
    references public.app_connections (id, company_id) on delete cascade
);
create index app_connection_numbers_company_idx on public.app_connection_numbers (company_id);
create index app_connection_numbers_number_idx on public.app_connection_numbers (phone_number_id);

alter table public.app_connection_numbers enable row level security;
revoke all on table public.app_connection_numbers from public, anon, authenticated, service_role;
-- No update: a number is added with a press on Allow, or taken away.
grant select, insert, delete on table public.app_connection_numbers to service_role;

create or replace function public.app_connection_numbers_rules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
       select 1 from public.phone_numbers n
        where n.id = new.phone_number_id and n.company_id = new.company_id) then
    raise exception 'a connection uses only its own workspace''s numbers'
      using errcode = 'check_violation';
  end if;
  -- One more number is more, so it comes in the same step as the press on Allow.
  if not exists (
       select 1 from public.app_connections c
        where c.id = new.connection_id and c.company_id = new.company_id
          and c.disconnected_at is null and c.granted_at = now()) then
    raise exception 'a number is added only with a press on Allow' using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke execute on function public.app_connection_numbers_rules() from public, anon, authenticated;
create trigger app_connection_numbers_rules
  before insert on public.app_connection_numbers
  for each row execute function public.app_connection_numbers_rules();

-- ---------------------------------------------------------------------------
-- A limit set apart from where it starts: for everyone, a plan, a workspace or
-- one connection. A row is ours, or a lower number of the workspace's own.
-- ---------------------------------------------------------------------------

create table public.app_limit_rows (
  id             uuid primary key default gen_random_uuid(),
  limit_id       text not null check (limit_id ~ '^[a-z][a-z0-9_]{1,59}$'),
  applies_to     text not null check (applies_to in ('everyone', 'plan', 'company', 'connection')),
  plan           public.plan_id,
  company_id     uuid references public.companies(id) on delete restrict,
  connection_id  uuid,
  value          integer not null check (value >= 0),
  -- Set by somebody who runs the workspace, for their own workspace. It can only
  -- lower: the server takes the smaller of this and ours. Only these come from the
  -- server; a row of ours is set by the owner of this table.
  set_by_owner   boolean not null default false,
  -- Empty when we set it.
  set_by         uuid references auth.users(id) on delete restrict,
  reason         text check (length(reason) between 1 and 500),
  set_at         timestamptz not null default now(),
  ended_at       timestamptz,
  ended_by       uuid references auth.users(id) on delete restrict,
  foreign key (connection_id, company_id)
    references public.app_connections (id, company_id) on delete restrict,
  check (case applies_to
    when 'everyone'   then plan is null     and company_id is null     and connection_id is null
    when 'plan'       then plan is not null and company_id is null     and connection_id is null
    when 'company'    then plan is null     and company_id is not null and connection_id is null
    when 'connection' then plan is null     and company_id is not null and connection_id is not null
  end),
  check (not set_by_owner or (company_id is not null and set_by is not null)),
  check (set_by_owner or reason is not null),
  check (ended_by is null or ended_at is not null)
);
-- One row in force for a limit in one place, of ours and of the workspace's own.
create unique index app_limit_rows_in_force_idx
  on public.app_limit_rows (limit_id, applies_to, set_by_owner, plan, company_id, connection_id)
  nulls not distinct
  where ended_at is null;
create index app_limit_rows_company_idx on public.app_limit_rows (company_id) where company_id is not null;

alter table public.app_limit_rows enable row level security;
revoke all on table public.app_limit_rows from public, anon, authenticated, service_role;
-- No delete. Update is for ending a row, and the rule below lets it do nothing else.
grant select, insert, update on table public.app_limit_rows to service_role;

-- A row of ours is set and ended by whoever owns this table, which the server is not:
-- a migration, or a change made by hand and reviewed. The server sets and ends only a
-- workspace's own lower number. This one runs as whoever asks, to see who that is.
create or replace function public.app_limit_rows_ours()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_owner_of_table constant boolean := coalesce(current_user = (
    select t.tableowner from pg_catalog.pg_tables t
     where t.schemaname = 'public' and t.tablename = 'app_limit_rows'), false);
begin
  if v_owner_of_table then
    return new;
  end if;
  if not new.set_by_owner then
    raise exception 'only we set or end a limit row of ours' using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'UPDATE' and new.ended_by is null then
    raise exception 'a workspace''s limit row is ended by a person' using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke execute on function public.app_limit_rows_ours() from public, anon, authenticated;
grant execute on function public.app_limit_rows_ours() to service_role;

create or replace function public.app_limit_rows_rules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_highest integer;
  v_before  integer;
begin
  if tg_op = 'UPDATE' then
    if old.ended_at is not null
       or new.ended_at is null
       or (to_jsonb(new) - 'ended_at' - 'ended_by') <> (to_jsonb(old) - 'ended_at' - 'ended_by') then
      raise exception 'a limit row is ended, never rewritten' using errcode = 'check_violation';
    end if;
    if old.set_by_owner and new.ended_by is not null
       and not public.app_rules_member(old.company_id, new.ended_by, true) then
      raise exception 'only somebody who runs the workspace ends its limit row'
        using errcode = 'check_violation';
    end if;
    new.ended_at := now();
    -- Ended on its own. When another row replaces it, that row's entry says both.
    if new.company_id is not null and pg_trigger_depth() < 2 then
      insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
      values (new.company_id, new.ended_by, 'app_limit.changed', 'app_limit', new.limit_id,
              jsonb_build_object('value', old.value, 'connection_id', old.connection_id),
              jsonb_build_object('connection_id', old.connection_id));
    end if;
    return new;
  end if;

  v_highest := public.app_limit_highest(new.limit_id);
  if v_highest is null then
    raise exception '% is not a limit a row can set', new.limit_id using errcode = 'check_violation';
  end if;
  if new.value > v_highest then
    raise exception '% goes no higher than %', new.limit_id, v_highest using errcode = 'check_violation';
  end if;
  if public.app_limit_counted_at_the_edge(new.limit_id) and new.value not in (10, 60, 300, 600) then
    raise exception '% is counted in fixed steps', new.limit_id using errcode = 'check_violation';
  end if;
  if new.set_by_owner and not public.app_rules_member(new.company_id, new.set_by, true) then
    raise exception 'only somebody who runs the workspace lowers its limits'
      using errcode = 'check_violation';
  end if;
  if new.ended_at is not null or new.ended_by is not null then
    raise exception 'a limit row starts in force' using errcode = 'check_violation';
  end if;
  new.set_at := now();

  -- The row this one replaces ends in the same step.
  update public.app_limit_rows r
     set ended_at = now(), ended_by = new.set_by
   where r.limit_id = new.limit_id
     and r.applies_to = new.applies_to
     and r.set_by_owner = new.set_by_owner
     and r.plan is not distinct from new.plan
     and r.company_id is not distinct from new.company_id
     and r.connection_id is not distinct from new.connection_id
     and r.ended_at is null
  returning r.value into v_before;

  if new.company_id is not null then
    insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
    values (new.company_id, new.set_by, 'app_limit.changed', 'app_limit', new.limit_id,
            jsonb_build_object('value', v_before, 'connection_id', new.connection_id),
            jsonb_build_object('value', new.value, 'connection_id', new.connection_id,
                               'by_owner', new.set_by_owner));
  end if;
  return new;
end $$;
revoke execute on function public.app_limit_rows_rules() from public, anon, authenticated;
-- Triggers run in the order of their names: who may, then what.
create trigger app_limit_rows_ours
  before insert or update on public.app_limit_rows
  for each row execute function public.app_limit_rows_ours();
create trigger app_limit_rows_rules
  before insert or update on public.app_limit_rows
  for each row execute function public.app_limit_rows_rules();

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
    $$    'api_keys', 'realtime_topic_seq',$$,
    $$    'app_limit_rows', 'app_connection_numbers', 'app_connections', 'company_apps',
    'api_keys', 'realtime_topic_seq',$$);
  if v_new = v_def then
    raise exception 'purge_workspace_step: the place for the new tables was not found';
  end if;
  execute v_new;
end $mig$;
revoke execute on function public.purge_workspace_step(uuid, int)
  from public, anon, authenticated;
grant execute on function public.purge_workspace_step(uuid, int) to service_role;
