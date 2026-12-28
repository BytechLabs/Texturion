-- What an app used today is counted in the database, at the moment of use (D275).
--
-- The limits by the day and by the hour are counted here and nowhere else, so
-- a count is exact, and ten apps cannot add up to more than their workspace
-- may. The server holds nothing on the table of counts. It asks one function to
-- take from a connection's limits, and the database works out by itself whose
-- count that is, which day it is for that workspace, and what the limit is: the
-- starting value from packages/shared/data/app-limits.json, a row of ours for
-- that app, workspace, plan or everyone, the lower number of a workspace's
-- first 14 days, and a workspace's own lower row. Nothing here is the server's
-- to say but how much, and which connection.
--
-- Not here yet: texts to one customer and to a number that did not text first,
-- refusals by carriers, places at one moment, and emails about a limit.

-- ---------------------------------------------------------------------------
-- 1. What the data file says, held here as well. A test holds the two to each
--    other (packages/shared/src/app-limits-database.test.ts), so changing a
--    number takes a change to both.
-- ---------------------------------------------------------------------------

create or replace function public.app_limit_starts_at(p_limit_id text)
returns integer
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case p_limit_id
    when 'connection_requests'               then 60
    when 'token_requests_before_lookup'      then 300
    when 'company_requests'                  then 300
    when 'old_style_key_misses'              then 60
    when 'work_at_once'                      then 3
    when 'early_work_at_once_shared'         then 2
    when 'early_work_at_once_each'           then 1
    when 'ai_lookups'                        then 60
    when 'ai_lookup_rows'                    then 2000
    when 'ai_lookup_rows_owners_told'        then 1000
    when 'ai_lookup_rows_each'               then 50
    when 'ai_lookup_seconds'                 then 2
    when 'ai_drafts'                         then 50
    when 'draft_days_unconfirmed'            then 7
    when 'app_record_changes'                then 2000
    when 'company_record_changes'            then 5000
    when 'allow_page_opens'                  then 10
    when 'token_requests'                    then 10
    when 'failed_token_requests'             then 10
    when 'proven_app_failed_token_requests'  then 300
    when 'new_connections'                   then 10
    when 'ai_connections_at_once'            then 5
    when 'proof_changes'                     then 20
    when 'app_texts'                         then 200
    when 'company_app_texts'                 then 500
    when 'customer_app_texts'                then 20
    when 'new_customer_app_texts'            then 5
    when 'cold_number_app_texts'             then 10
    when 'app_text_burst'                    then 5
    when 'company_text_burst'                then 10
    when 'app_spam_refusals'                 then 5
    when 'app_spam_refusal_percent'          then 5
    when 'owner_restarts_after_spam_stop'    then 1
    when 'address_events'                    then 20
    when 'company_events'                    then 60
    when 'host_events'                       then 120
    when 'address_run_seconds'               then 20
    when 'event_tries'                       then 6
    when 'event_try_seconds'                 then 10
    when 'address_failures_in_a_row'         then 20
    when 'address_events_waiting'            then 2000
    when 'company_apps'                      then 10
    when 'company_webhook_addresses'         then 10
    when 'subscribing_app_webhook_addresses' then 50
    when 'limit_emails'                      then 1
  end
$$;

create or replace function public.app_limit_first_14_days(p_limit_id text)
returns integer
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case p_limit_id
    when 'company_record_changes'            then 500
    when 'app_texts'                         then 50
    when 'company_app_texts'                 then 100
  end
$$;

-- The limits counted in the table below, and over what time.
create or replace function public.app_limit_counted_per(p_limit_id text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case p_limit_id
    when 'ai_lookup_rows'                    then 'day'
    when 'ai_drafts'                         then 'day'
    when 'app_record_changes'                then 'day'
    when 'company_record_changes'            then 'day'
    when 'proof_changes'                     then 'hour'
    when 'app_texts'                         then 'day'
    when 'company_app_texts'                 then 'day'
  end
$$;

-- And for whom: the app (one connection), the workspace, or the person the
-- connection is for.
create or replace function public.app_limit_counted_for(p_limit_id text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case p_limit_id
    when 'ai_lookup_rows'                    then 'person'
    when 'ai_drafts'                         then 'person'
    when 'app_record_changes'                then 'app'
    when 'company_record_changes'            then 'company'
    when 'proof_changes'                     then 'company'
    when 'app_texts'                         then 'app'
    when 'company_app_texts'                 then 'company'
  end
$$;

revoke execute on function
  public.app_limit_starts_at(text), public.app_limit_first_14_days(text),
  public.app_limit_counted_per(text), public.app_limit_counted_for(text)
  from public, anon, authenticated;
grant execute on function
  public.app_limit_starts_at(text), public.app_limit_first_14_days(text),
  public.app_limit_counted_per(text), public.app_limit_counted_for(text)
  to service_role;

-- ---------------------------------------------------------------------------
-- 2. Past its first 14 days. A workspace leaves that group sooner once it has
--    paid for its subscription or its carrier registration is approved, so
--    sign-ups that never pay stay in it. Not knowing is the lower number.
-- ---------------------------------------------------------------------------

create or replace function public.app_company_established(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.companies w
     where w.id = p_company_id
       and (w.created_at <= clock_timestamp() - interval '14 days'
            or (w.subscription_started_at is not null and w.subscription_status = 'active')
            or exists (select 1 from public.messaging_registrations m
                        where m.company_id = w.id and m.status = 'approved'))
  )
$$;
revoke execute on function public.app_company_established(uuid) from public, anon, authenticated;
grant execute on function public.app_company_established(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 3. The number a limit has for one workspace and, where it is an app's, one
--    connection. There is no input for which this returns no limit: a name that
--    is not a limit raises.
-- ---------------------------------------------------------------------------

create or replace function public.app_limit_in_force(
  p_limit_id      text,
  p_company_id    uuid,
  p_connection_id uuid
) returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_value   integer := public.app_limit_starts_at(p_limit_id);
  v_highest integer := public.app_limit_highest(p_limit_id);
  v_early   integer := public.app_limit_first_14_days(p_limit_id);
  v_plan    public.plan_id;
  v_row     integer;
  v_for     text := public.app_limit_counted_for(p_limit_id);
  v_theirs  uuid[];
begin
  if v_value is null then
    raise exception '% is not a limit', p_limit_id using errcode = 'check_violation';
  end if;
  if p_company_id is null then
    raise exception 'a limit is read for a workspace' using errcode = 'check_violation';
  end if;

  -- Which rows for one connection speak here. A limit counted for an app we
  -- registered is one count for all of that app's connections in the
  -- workspace, also those that ended, so a row for any of them is a row for the
  -- app: ending a connection and allowing the app again loses no row, and one
  -- person's connection cannot be given more of a count that is everybody's. A
  -- limit counted for a person or for the workspace takes no row for one
  -- connection at all.
  if p_connection_id is not null and v_for is distinct from 'person' and v_for is distinct from 'company' then
    select array_agg(same.id) into v_theirs
      from public.app_connections c
      join public.app_connections same
        on same.company_id = c.company_id
       and (same.id = c.id or (v_for = 'app' and same.registered_app = c.registered_app))
     where c.id = p_connection_id and c.company_id = p_company_id;
  end if;

  -- A row of ours, the closest one: for this app, this workspace, its plan,
  -- everyone. Of two for one app, the lower. Only a limit with a highest value
  -- takes a row at all.
  if v_highest is not null then
    select w.plan into v_plan from public.companies w where w.id = p_company_id;
    select r.value into v_row
      from public.app_limit_rows r
     where r.limit_id = p_limit_id
       and not r.set_by_owner
       and r.ended_at is null
       and (   (r.applies_to = 'connection' and r.company_id = p_company_id and r.connection_id = any (v_theirs))
            or (r.applies_to = 'company' and r.company_id = p_company_id)
            or (r.applies_to = 'plan' and r.plan = v_plan)
            or  r.applies_to = 'everyone')
     order by case r.applies_to when 'connection' then 1 when 'company' then 2 when 'plan' then 3 else 4 end,
              r.value
     limit 1;
    if v_row is not null then
      v_value := least(v_row, v_highest);
    end if;
  end if;

  if v_early is not null and not public.app_company_established(p_company_id) then
    v_value := least(v_value, v_early);
  end if;

  -- The workspace's own rows only ever lower it.
  if v_highest is not null then
    select min(r.value) into v_row
      from public.app_limit_rows r
     where r.limit_id = p_limit_id
       and r.set_by_owner
       and r.ended_at is null
       and r.company_id = p_company_id
       and (r.applies_to = 'company'
            or (r.applies_to = 'connection' and r.connection_id = any (v_theirs)));
    if v_row is not null then
      v_value := least(v_value, v_row);
    end if;
  end if;

  if v_value is null or v_value < 0 then
    raise exception '% has no usable number', p_limit_id using errcode = 'check_violation';
  end if;
  return v_value;
end $$;
revoke execute on function public.app_limit_in_force(text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.app_limit_in_force(text, uuid, uuid) to service_role;

-- A row for one connection on a limit that is counted for a person or for the
-- whole workspace would say nothing, so it is not taken. Neither is a new row
-- for a connection that has ended: a row written while it stood goes on
-- speaking for the app, and a page shows it under a connection that stands.
create or replace function public.app_limit_rows_for_whom()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.applies_to = 'connection' and public.app_limit_counted_for(new.limit_id) in ('person', 'company') then
    raise exception '% is not counted for one connection', new.limit_id using errcode = 'check_violation';
  end if;
  if new.applies_to = 'connection' and not exists (
    select 1 from public.app_connections c
     where c.id = new.connection_id and c.disconnected_at is null
  ) then
    raise exception 'a limit row is written for a connection that stands' using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke execute on function public.app_limit_rows_for_whom() from public, anon, authenticated;
create trigger app_limit_rows_for_whom
  before insert on public.app_limit_rows
  for each row execute function public.app_limit_rows_for_whom();

-- ---------------------------------------------------------------------------
-- 4. The counts. One row for one limit, one holder and one stretch of time.
--    `counted_for` is written by the functions below from the connection, never
--    by a caller: 'company'; 'person:<id>' for the person a connection is for;
--    'app:<name>' for an app we registered, so a connection that is ended and
--    allowed again keeps its count; 'connection:<id>' for a workspace's own app.
-- ---------------------------------------------------------------------------

create table public.app_counts (
  company_id   uuid not null references public.companies (id) on delete restrict,
  limit_id     text not null check (public.app_limit_counted_per(limit_id) is not null),
  counted_for  text not null check (
                 counted_for ~ '^(company|(connection|person):[0-9a-f-]{36}|app:[a-z][a-z0-9_]{1,39})$'),
  period_start timestamptz not null,
  period_end   timestamptz not null,
  used         integer not null check (used >= 0),
  primary key (company_id, limit_id, counted_for, period_start),
  check (period_end > period_start and period_end <= period_start + interval '26 hours')
);
create index app_counts_over_idx on public.app_counts (period_end);

alter table public.app_counts enable row level security;
-- Nothing for the server: a count is taken and read through the functions.
revoke all on table public.app_counts from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Where a count stands now, for one key.
--
--    A day is the workspace's own calendar day, and the hour is the clock's. A
--    count is never cut short and never started early: a row that is running is
--    the count, whatever the time zone has become since. When none is running,
--    the day now worked out carries on from the last row if it began before
--    that row ended, which is what a change of time zone gives. So another zone
--    brings nothing until one of its days begins after the last one ended:
--    changing zone can cost a workspace some hours of a new count, and never
--    gains it one. A zone the database cannot read is counted as UTC.
-- ---------------------------------------------------------------------------

create or replace function public.app_count_standing(
  p_company_id  uuid,
  p_limit_id    text,
  p_counted_for text,
  p_now         timestamptz,
  out period_start timestamptz,
  out period_end   timestamptz,
  out used         integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_per  text := public.app_limit_counted_per(p_limit_id);
  v_zone text;
  v_last public.app_counts;
begin
  select * into v_last
    from public.app_counts n
   where n.company_id = p_company_id and n.limit_id = p_limit_id and n.counted_for = p_counted_for
   order by n.period_end desc
   limit 1;
  if v_last.period_end > p_now then
    period_start := v_last.period_start;
    period_end   := v_last.period_end;
    used         := v_last.used;
    return;
  end if;

  if v_per = 'day' then
    select coalesce(w.timezone, 'UTC') into v_zone from public.companies w where w.id = p_company_id;
    begin
      period_start := date_trunc('day', p_now at time zone v_zone) at time zone v_zone;
      period_end   := (date_trunc('day', p_now at time zone v_zone) + interval '1 day') at time zone v_zone;
    exception when invalid_parameter_value then
      period_start := date_trunc('day', p_now, 'UTC');
      period_end   := period_start + interval '1 day';
    end;
  elsif v_per = 'hour' then
    period_start := date_trunc('hour', p_now, 'UTC');
    period_end   := period_start + interval '1 hour';
  else
    raise exception '% is not counted here', p_limit_id using errcode = 'check_violation';
  end if;
  used := case when v_last.period_end is not null and period_start < v_last.period_end then v_last.used else 0 end;
end $$;
revoke execute on function public.app_count_standing(uuid, text, text, timestamptz)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Taking, counting and reading. The server says which connection, which
--    limits and how much; everything else is worked out here.
--
--    take:  all of the limits named, or none. When one has no room, nothing is
--           counted and every row says where it stands.
--    count: what already happened is counted, also past a limit, and also for
--           a connection that was paused or ended meanwhile. A lookup takes
--           one row before it runs and counts the rest after, so a count goes
--           over by less than one lookup for each lookup running at that
--           moment, and those are held by the places at one moment.
--    read:  where the counts stand, also for a connection that is paused or
--           over. Nothing is counted and nothing waits.
--
--    Nothing gives a count back: a text that was counted and then refused
--    further on stays counted.
--
--    A take is its own short transaction, before the work and never inside it,
--    and names all its limits in one call. A caller that would wait more than
--    two seconds for another's count gets an error instead (55P03). Waits add
--    up over the limits named, so the statement's own time limit (57014) can
--    come first. The server answers both as 503.
-- ---------------------------------------------------------------------------

create or replace function public.app_count_do(
  p_connection_id uuid,
  p_limit_ids     text[],
  p_amount        integer,
  p_what          text
) returns table (
  limit_id  text,
  allowed   integer,
  used      integer,
  resets_at timestamptz,
  refused   boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now        timestamptz := clock_timestamp();
  v_connection public.app_connections;
  v_limit      text;
  v_for        text;
  v_key        text;
  v_stands     record;
  v_allowed    integer;
  v_limits     text[] := '{}';
  v_keys       text[] := '{}';
  v_starts     timestamptz[] := '{}';
  v_ends       timestamptz[] := '{}';
  v_useds      integer[] := '{}';
  v_alloweds   integer[] := '{}';
  v_refused    boolean := false;
  v_counts     boolean;
  v_n          integer;
begin
  if p_what is null or p_what not in ('take', 'count', 'read') then
    raise exception 'this count is incomplete' using errcode = 'check_violation';
  end if;
  if p_connection_id is null
     or p_limit_ids is null or cardinality(p_limit_ids) not between 1 and 8
     or array_position(p_limit_ids, null) is not null
     or cardinality(p_limit_ids) <> (select count(distinct x) from unnest(p_limit_ids) as given(x))
     or (p_what = 'read') <> (p_amount is null)
     or p_amount < 1 or p_amount > 100000 then
    raise exception 'this count is incomplete' using errcode = 'check_violation';
  end if;

  select * into v_connection from public.app_connections c where c.id = p_connection_id;
  if v_connection.id is null
     or (p_what = 'take' and (v_connection.paused_at is not null
                              or not public.app_connection_stands(p_connection_id))) then
    raise exception 'this connection is not at work' using errcode = 'check_violation';
  end if;

  -- In the order of their names, so two calls never wait on each other.
  for v_limit in select x from unnest(p_limit_ids) as given(x) order by x loop
    v_for := public.app_limit_counted_for(v_limit);
    if v_for is null or public.app_limit_counted_per(v_limit) is null then
      raise exception '% is not counted here', v_limit using errcode = 'check_violation';
    end if;
    v_key := case v_for
      when 'company' then 'company'
      when 'person'  then 'person:' || v_connection.person_id::text
      when 'app'     then coalesce('app:' || v_connection.registered_app,
                                   'connection:' || v_connection.id::text)
    end;
    if v_key is null then
      raise exception '% is counted for a person, and this connection is nobody''s', v_limit
        using errcode = 'check_violation';
    end if;

    if p_what <> 'read' then
      perform pg_advisory_xact_lock(hashtextextended(
        'app_counts:' || v_connection.company_id::text || ':' || v_limit || ':' || v_key, 0));
    end if;
    select * into v_stands
      from public.app_count_standing(v_connection.company_id, v_limit, v_key, v_now);
    v_allowed := public.app_limit_in_force(v_limit, v_connection.company_id, v_connection.id);

    if p_what = 'take' and v_stands.used::bigint + p_amount > v_allowed then
      v_refused := true;
    end if;
    v_limits   := v_limits || v_limit;
    v_keys     := v_keys || v_key;
    v_starts   := v_starts || v_stands.period_start;
    v_ends     := v_ends || v_stands.period_end;
    v_useds    := v_useds || v_stands.used;
    v_alloweds := v_alloweds || v_allowed;
  end loop;

  v_counts := p_what = 'count' or (p_what = 'take' and not v_refused);
  for v_n in 1 .. cardinality(v_limits) loop
    if v_counts then
      -- The whole number, written under the key's lock. A day that carries on
      -- from a row with the same start moves that row's end.
      insert into public.app_counts as n (company_id, limit_id, counted_for, period_start, period_end, used)
      values (v_connection.company_id, v_limits[v_n], v_keys[v_n], v_starts[v_n], v_ends[v_n],
              least(v_useds[v_n]::bigint + p_amount, 2147483647)::integer)
      on conflict on constraint app_counts_pkey
      do update set used = excluded.used, period_end = excluded.period_end;
    end if;
    limit_id  := v_limits[v_n];
    allowed   := v_alloweds[v_n];
    used      := least(v_useds[v_n]::bigint + case when v_counts then p_amount else 0 end, 2147483647)::integer;
    resets_at := v_ends[v_n];
    refused   := case p_what
                   when 'take' then v_useds[v_n]::bigint + p_amount > v_alloweds[v_n]
                   else used >= allowed
                 end;
    return next;
  end loop;
end $$;
revoke execute on function public.app_count_do(uuid, text[], integer, text)
  from public, anon, authenticated, service_role;

create or replace function public.app_count_take(p_connection_id uuid, p_limit_ids text[], p_amount integer)
returns table (limit_id text, allowed integer, used integer, resets_at timestamptz, refused boolean)
language sql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
  select * from public.app_count_do(p_connection_id, p_limit_ids, coalesce(p_amount, 0), 'take')
$$;

create or replace function public.app_count_count(p_connection_id uuid, p_limit_ids text[], p_amount integer)
returns table (limit_id text, allowed integer, used integer, resets_at timestamptz, refused boolean)
language sql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
  select * from public.app_count_do(p_connection_id, p_limit_ids, coalesce(p_amount, 0), 'count')
$$;

create or replace function public.app_count_read(p_connection_id uuid, p_limit_ids text[])
returns table (limit_id text, allowed integer, used integer, resets_at timestamptz, refused boolean)
language sql
security definer
set search_path = ''
as $$
  select * from public.app_count_do(p_connection_id, p_limit_ids, null, 'read')
$$;

-- Counts that are over go two days after their end: until then the last row
-- says where the next day carries on from.
create or replace function public.app_counts_sweep()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from public.app_counts gone
   where (gone.company_id, gone.limit_id, gone.counted_for, gone.period_start) in (
     select n.company_id, n.limit_id, n.counted_for, n.period_start
       from public.app_counts n
      where n.period_end < clock_timestamp() - interval '2 days'
      limit 5000
        for update skip locked);
  get diagnostics v_count = row_count;
  return v_count;
end $$;

revoke execute on function
  public.app_count_take(uuid, text[], integer), public.app_count_count(uuid, text[], integer),
  public.app_count_read(uuid, text[]), public.app_counts_sweep()
  from public, anon, authenticated;
grant execute on function
  public.app_count_take(uuid, text[], integer), public.app_count_count(uuid, text[], integer),
  public.app_count_read(uuid, text[]), public.app_counts_sweep()
  to service_role;

-- ---------------------------------------------------------------------------
-- Erasing a workspace takes its counts with it.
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
    $$    'app_tokens', 'app_allow_requests',$$,
    $$    'app_counts', 'app_tokens', 'app_allow_requests',$$);
  if v_new = v_def then
    raise exception 'purge_workspace_step: the place for the new table was not found';
  end if;
  execute v_new;
end $mig$;
revoke execute on function public.purge_workspace_step(uuid, int)
  from public, anon, authenticated;
grant execute on function public.purge_workspace_step(uuid, int) to service_role;
