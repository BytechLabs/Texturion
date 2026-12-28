-- Tells the people who run a workspace about its biggest changes, by email, with one button:
-- "This wasn't me". It stops changes like these for three days.
--
-- The email goes to whoever ran the workspace a week ago, at the address they had then. So
-- somebody who gets into an account can't add an address of their own, and can't take the
-- owner's off the list first.

set lock_timeout = '5s';

alter table public.companies add column changes_stopped_until timestamptz;
comment on column public.companies.changes_stopped_until is
  'Until then nobody deletes, closes, exports or changes the team, because somebody who runs the workspace said a change was not theirs.';

-- Since when somebody runs a workspace: its owner, an admin or the backup owner.
create table public.workspace_leaders (
  company_id        uuid not null references public.companies(id) on delete cascade,
  user_id           uuid not null references auth.users(id) on delete cascade,
  since             timestamptz not null default now(),
  -- When they stopped running it. They are still told for a week.
  stopped_at        timestamptz,
  primary key (company_id, user_id)
);

alter table public.workspace_leaders enable row level security;
revoke all on public.workspace_leaders from public, anon, authenticated;
grant select on public.workspace_leaders to service_role;

create function public.runs_workspace(p_company_id uuid, p_user_id uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.company_members m
      join public.companies c on c.id = m.company_id
     where m.company_id = p_company_id and m.user_id = p_user_id
       and m.deactivated_at is null
       and (m.role in ('owner', 'admin') or c.backup_owner_user_id = m.user_id)
  );
$$;

-- Whoever comes back within the week keeps their place: taking a role away and giving it
-- back must not make them new.
create function public.note_leader(p_company_id uuid, p_user_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.runs_workspace(p_company_id, p_user_id) then
    insert into public.workspace_leaders as w (company_id, user_id)
    values (p_company_id, p_user_id)
    on conflict (company_id, user_id) do update
       set since = case when w.stopped_at <= now() - interval '7 days' then now() else w.since end,
           stopped_at = null
     where w.stopped_at is not null;
  else
    update public.workspace_leaders w set stopped_at = now()
     where w.company_id = p_company_id and w.user_id = p_user_id and w.stopped_at is null;
  end if;
end;
$$;

create function public.note_leader_of_member() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.note_leader(new.company_id, new.user_id);
  return null;
end;
$$;

create trigger note_leader_added after insert on public.company_members
  for each row execute function public.note_leader_of_member();
create trigger note_leader_changed after update of role, deactivated_at on public.company_members
  for each row
  when (old.role is distinct from new.role or old.deactivated_at is distinct from new.deactivated_at)
  execute function public.note_leader_of_member();

create function public.note_backup_leader() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.backup_owner_user_id is not null then
    perform public.note_leader(new.id, old.backup_owner_user_id);
  end if;
  if new.backup_owner_user_id is not null then
    perform public.note_leader(new.id, new.backup_owner_user_id);
  end if;
  return null;
end;
$$;

create trigger note_backup_leader after update of backup_owner_user_id on public.companies
  for each row when (old.backup_owner_user_id is distinct from new.backup_owner_user_id)
  execute function public.note_backup_leader();

-- Everybody who runs one today counts from when they joined.
insert into public.workspace_leaders (company_id, user_id, since)
select m.company_id, m.user_id, m.created_at
  from public.company_members m
  join public.companies c on c.id = m.company_id
 where m.deactivated_at is null
   and (m.role in ('owner', 'admin') or c.backup_owner_user_id = m.user_id);

-- Whether somebody ran it a week before a moment. In a workspace younger than that, whether
-- they ran it from the start.
create function public.led_a_week_before(p_company_id uuid, p_user_id uuid, p_at timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.workspace_leaders w
      join public.companies c on c.id = w.company_id
     where w.company_id = p_company_id and w.user_id = p_user_id
       and w.since <= greatest(p_at - interval '7 days', c.created_at + interval '1 hour')
  );
$$;

-- Somebody who is invited again keeps the row, and its date, of their first time.
alter table public.company_members add column rejoined_at timestamptz;

create function public.note_rejoined() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.rejoined_at := now();
  return new;
end;
$$;

create trigger note_rejoined before update of deactivated_at on public.company_members
  for each row when (old.deactivated_at is not null and new.deactivated_at is null)
  execute function public.note_rejoined();

-- A webhook that was given another address is as new as one that was just made.
alter table public.webhook_endpoints add column url_changed_at timestamptz;

create function public.note_webhook_url() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.url_changed_at := now();
  return new;
end;
$$;

create trigger note_webhook_url before update of url on public.webhook_endpoints
  for each row when (old.url is distinct from new.url)
  execute function public.note_webhook_url();

-- The address somebody signed in with before they changed it. Kept for a week.
create table public.former_sign_in_emails (
  user_id     uuid not null references auth.users(id) on delete cascade,
  email       text not null,
  replaced_at timestamptz not null default now(),
  primary key (user_id, replaced_at)
);

alter table public.former_sign_in_emails enable row level security;
revoke all on public.former_sign_in_emails from public, anon, authenticated;
grant select, delete on public.former_sign_in_emails to service_role;

create function public.keep_former_sign_in_email() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Deleting an account takes the address away, and so must this.
  if new.email is null or new.email like '%@account.invalid' then
    delete from public.former_sign_in_emails f where f.user_id = new.id;
  elsif old.email_confirmed_at is not null and coalesce(old.email, '') <> '' then
    insert into public.former_sign_in_emails (user_id, email) values (new.id, old.email)
    on conflict do nothing;
  end if;
  return null;
end;
$$;

create trigger keep_former_sign_in_email after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function public.keep_former_sign_in_email();

-- One button in one email. Only the hash of its link is kept.
create table public.not_me_links (
  token_hash    text primary key,
  company_id    uuid not null references public.companies(id) on delete cascade,
  user_id       uuid not null references auth.users(id) on delete cascade,
  event         text not null check (event in
    ('workspace_closed', 'number_released', 'ownership_offered', 'ownership_claimed',
     'ownership_taken', 'many_deleted')),
  actor_user_id uuid not null references auth.users(id) on delete cascade,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null default now() + interval '30 days',
  used_at       timestamptz
);
create index not_me_links_company_idx on public.not_me_links (company_id, created_at desc);
create index not_me_links_user_idx on public.not_me_links (user_id);
create index not_me_links_actor_idx on public.not_me_links (actor_user_id);

alter table public.not_me_links enable row level security;
revoke all on public.not_me_links from public, anon, authenticated;
grant select on public.not_me_links to service_role;

-- Who is told: whoever ran the workspace a week ago, at the address they had then.
create function public.api_workspace_leaders(p_company_id uuid)
returns table (user_id uuid, email text, locale text)
language sql
stable
security definer
set search_path = ''
as $$
  select w.user_id,
         coalesce(
           (select f.email from public.former_sign_in_emails f
             where f.user_id = w.user_id and f.replaced_at > now() - interval '7 days'
             order by f.replaced_at limit 1),
           u.email::text),
         p.locale
    from public.workspace_leaders w
    join auth.users u on u.id = w.user_id
    left join public.profiles p on p.user_id = w.user_id
   where w.company_id = p_company_id
     and public.led_a_week_before(w.company_id, w.user_id, now())
     and (w.stopped_at is null or w.stopped_at > now() - interval '7 days')
     and u.email_confirmed_at is not null
     and u.email not like '%@account.invalid';
$$;

-- The same people, each with a link of their own for one email. The caller sends it.
create function public.api_link_leaders(
  p_company_id uuid,
  p_actor      uuid,
  p_event      text,
  p_once_a_day boolean default false
) returns table (user_id uuid, email text, locale text, token text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if p_once_a_day then
    perform pg_advisory_xact_lock(
      hashtextextended('not_me_links' || p_company_id::text || p_actor::text || p_event, 0));
    if exists (
      select 1 from public.not_me_links l
       where l.company_id = p_company_id and l.actor_user_id = p_actor and l.event = p_event
         and l.created_at > now() - interval '1 day'
    ) then
      return;
    end if;
  end if;

  return query
  with told as materialized (
    select w.*, translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_') as token
      from public.api_workspace_leaders(p_company_id) w
  ), linked as (
    insert into public.not_me_links (token_hash, company_id, user_id, event, actor_user_id)
    select encode(extensions.digest(t.token, 'sha256'), 'hex'), p_company_id, t.user_id, p_event, p_actor
      from told t
  )
  select t.user_id, t.email, t.locale, t.token from told t;
end;
$$;

-- What the page behind the button shows, or null for a link that does nothing any more. Who
-- no longer runs the workspace has a week to press, and as long as anybody when it was taken
-- over.
create function public.api_read_not_me_link(p_token_hash text) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'company_id', c.id,
    'user_id', l.user_id,
    'company_name', c.name,
    'timezone', c.timezone,
    'locale', p.locale,
    'event', l.event,
    'stopped_until', case when l.used_at is not null then c.changes_stopped_until end)
    from public.not_me_links l
    join public.companies c on c.id = l.company_id
    left join public.profiles p on p.user_id = l.user_id
   where l.token_hash = p_token_hash
     and l.expires_at > now()
     and c.purged_at is null
     and (l.used_at is null or c.changes_stopped_until > now())
     and (l.event = 'ownership_taken'
          or l.created_at > now() - interval '7 days'
          or public.runs_workspace(l.company_id, l.user_id));
$$;

create function public.changes_stopped(p_company_id uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.companies c
     where c.id = p_company_id and c.changes_stopped_until > now()
  );
$$;

-- What somebody could have left behind to come back with. Older keys and webhooks may be
-- what the business runs on, so they stay. Asked again every hour while changes are stopped,
-- for what was being made just as the button was pressed, and for a calendar that was busy.
create function public.end_ways_in_since(p_company_id uuid, p_from timestamptz) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_invites   int;
  v_keys      int;
  v_webhooks  int;
  v_apps      int;
  v_own_apps  int := 0;
  v_calendars int := 0;
  v_failed    text;
  v_row       record;
begin
  update public.invites i set revoked_at = now()
   where i.company_id = p_company_id and i.accepted_at is null and i.revoked_at is null;
  get diagnostics v_invites = row_count;

  update public.api_keys k set revoked_at = now()
   where k.company_id = p_company_id and k.revoked_at is null and k.created_at > p_from;
  get diagnostics v_keys = row_count;

  update public.webhook_endpoints w set active = false, disabled_at = now()
   where w.company_id = p_company_id and w.active
     and greatest(w.created_at, w.url_changed_at) > p_from;
  get diagnostics v_webhooks = row_count;

  update public.app_connections a set disconnected_at = now()
   where a.company_id = p_company_id and a.disconnected_at is null and a.company_app_id is null
     and a.granted_at > p_from;
  get diagnostics v_apps = row_count;

  -- The workspace's own app ends with the app itself, and only somebody who runs the
  -- workspace may remove one. A token replaced by hand is new too.
  begin
    update public.company_apps o set removed_at = now(),
           removed_by = (select c.owner_user_id from public.companies c where c.id = p_company_id)
     where o.company_id = p_company_id and o.removed_at is null
       and (o.created_at > p_from or exists (
         select 1 from public.app_connections a
           join public.app_tokens t on t.connection_id = a.id and t.company_id = a.company_id
          where a.company_app_id = o.id and a.company_id = o.company_id and t.issued_at > p_from));
    get diagnostics v_own_apps = row_count;
  exception when others then
    -- One of these must not bring the keys and webhooks above back.
    v_failed := sqlerrm;
  end;

  update public.calendar_feed_tokens f set revoked_at = now()
   where f.company_id = p_company_id and f.revoked_at is null and f.created_at > p_from;

  for v_row in
    select g.id, g.user_id from public.calendar_connections g
     where g.company_id = p_company_id and g.revoked_at is null
       and g.disconnect_cleanup_action is null and g.created_at > p_from
  loop
    begin
      if public.api_revoke_calendar_connection(p_company_id, v_row.user_id, v_row.id) ->> 'outcome' <> 'busy' then
        v_calendars := v_calendars + 1;
      end if;
    exception when others then
      v_failed := sqlerrm;
    end;
  end loop;

  return jsonb_build_object('invites', v_invites, 'api_keys', v_keys, 'webhooks', v_webhooks,
    'apps', v_apps + v_own_apps, 'calendars', v_calendars)
    || case when v_failed is null then '{}' else jsonb_build_object('failed', v_failed) end;
end;
$$;

create function public.api_end_new_ways_in(p_company_id uuid) returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public.end_ways_in_since(c.id, c.changes_stopped_until - interval '72 hours' - interval '7 days')
    from public.companies c
   where c.id = p_company_id and c.changes_stopped_until > now();
$$;

-- The press. The first one uses up every link of the workspace, so changes are stopped once
-- for one trouble, however many emails went out about it.
create function public.api_stop_changes(p_token_hash text) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link    public.not_me_links;
  v_company uuid;
  v_first   boolean;
  v_until   timestamptz := now() + interval '72 hours';
begin
  select l.company_id into v_company from public.not_me_links l where l.token_hash = p_token_hash;
  if v_company is null then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('api_stop_changes' || v_company::text, 0));
  if public.api_read_not_me_link(p_token_hash) is null then
    return null;
  end if;
  select l.* into v_link from public.not_me_links l where l.token_hash = p_token_hash;

  v_first := v_link.used_at is null;
  if v_first then
    update public.not_me_links l set used_at = now()
     where l.company_id = v_company and l.used_at is null;

    -- An offer ends. A backup owner may be asking because the owner is gone, so only the
    -- owner, or the backup owner whose account asked, ends that. For anybody else it waits.
    update public.ownership_transfers t
       set canceled_at = now(), canceled_by = v_link.user_id
      from public.companies c
     where t.company_id = v_company and c.id = t.company_id
       and t.accepted_at is null and t.declined_at is null and t.canceled_at is null
       and (t.kind = 'offer' or v_link.user_id in (c.owner_user_id, t.initiated_by));
    update public.ownership_transfers t
       set expires_at = t.expires_at + greatest(v_until - t.ripens_at, interval '0'),
           ripens_at = greatest(t.ripens_at, v_until)
     where t.company_id = v_company
       and t.accepted_at is null and t.declined_at is null and t.canceled_at is null;

    -- What was about to go for good waits as long.
    update public.companies c
       set changes_stopped_until = v_until,
           purge_after = case when c.purge_after > now()
                              then greatest(c.purge_after, v_until)
                              else c.purge_after end,
           updated_at = now()
     where c.id = v_company;

    -- Everybody is out in the same moment. The server then ends their sign-ins and lines.
    update public.company_members m
       set signed_out_before = clock_timestamp()
     where m.company_id = v_company and m.deactivated_at is null;
  end if;
  -- Whoever presses means to keep their account.
  delete from public.account_deletions d where d.user_id = v_link.user_id;
  return public.api_read_not_me_link(p_token_hash) || jsonb_build_object(
    'first', v_first,
    -- A press that failed halfway may sign everybody out again. An old link may not.
    'sign_out', v_first or v_link.used_at > now() - interval '10 minutes');
end;
$$;

-- While changes are stopped, whoever ran the workspace a week before may still send away
-- somebody who came to it, or came to run it, in that week.
create function public.api_may_send_away(p_company_id uuid, p_actor uuid, p_member_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.companies c
      join public.company_members m on m.company_id = c.id and m.id = p_member_id
      left join public.workspace_leaders w on w.company_id = c.id and w.user_id = m.user_id
      cross join lateral (select c.changes_stopped_until - interval '72 hours' as at) stop
     where c.id = p_company_id
       and public.runs_workspace(c.id, p_actor)
       and public.led_a_week_before(c.id, p_actor, stop.at)
       and not public.led_a_week_before(c.id, m.user_id, stop.at)
       and greatest(m.created_at, m.rejoined_at, w.since) > stop.at - interval '7 days'
  );
$$;

-- Until when an account stays: three days after its owner closed a workspace or handed one
-- over, so that "This wasn't me" still finds the account it was done with, and while a team
-- it is on has its changes stopped. No row when it may go.
create function public.api_account_stays_until(p_user_id uuid)
returns table (until timestamptz, timezone text)
language sql
stable
security definer
set search_path = ''
as $$
  select held.until, held.timezone
    from (
      select c.deleted_at + interval '72 hours' as until, c.timezone
        from public.companies c
       where c.owner_user_id = p_user_id and c.purged_at is null
      union all
      select t.accepted_at + interval '72 hours', c.timezone
        from public.ownership_transfers t
        join public.companies c on c.id = t.company_id
       where t.from_user_id = p_user_id
      union all
      select c.changes_stopped_until, c.timezone
        from public.company_members m
        join public.companies c on c.id = m.company_id
       where m.user_id = p_user_id and m.deactivated_at is null
    ) held
   where held.until > now()
   order by held.until desc
   limit 1;
$$;

-- The workspaces whose changes are stopped now.
create function public.api_stopped_workspaces() returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.id from public.companies c where c.changes_stopped_until > now();
$$;

-- An account that is deleted when it no longer has to stay.
create table public.account_deletions (
  user_id  uuid primary key references auth.users(id) on delete cascade,
  asked_at timestamptz not null default now(),
  due_at   timestamptz not null
);
create index account_deletions_due_idx on public.account_deletions (due_at);

alter table public.account_deletions enable row level security;
revoke all on public.account_deletions from public, anon, authenticated;
grant select, delete on public.account_deletions to service_role;

-- Plans it, and answers with the addresses to tell: today's, and the one from a week ago.
create function public.api_delete_account_later(p_user_id uuid, p_due_at timestamptz)
returns setof text
language sql
security definer
set search_path = ''
as $$
  insert into public.account_deletions (user_id, asked_at, due_at)
  values (p_user_id, clock_timestamp(), p_due_at)
  on conflict (user_id) do update set asked_at = excluded.asked_at, due_at = excluded.due_at;
  select u.email::text from auth.users u
   where u.id = p_user_id and u.email is not null and u.email not like '%@account.invalid'
  union
  (select f.email from public.former_sign_in_emails f
    where f.user_id = p_user_id and f.replaced_at > now() - interval '7 days'
    order by f.replaced_at limit 1);
$$;

-- Whose time has come. Whoever signed in again, even for a moment, keeps their account, and
-- so does whoever owns a workspace again.
create function public.api_account_deletions_due() returns setof uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.account_deletions d
   where exists (select 1 from auth.users u where u.id = d.user_id and u.last_sign_in_at > d.asked_at)
      or exists (select 1 from public.companies c where c.owner_user_id = d.user_id and c.deleted_at is null);
  update public.account_deletions d set due_at = held.until
    from (select w.user_id, a.until
            from public.account_deletions w
            cross join lateral public.api_account_stays_until(w.user_id) a) held
   where held.user_id = d.user_id and d.due_at < held.until;
  return query select d.user_id from public.account_deletions d where d.due_at <= now();
end;
$$;

-- Who hears that changes are stopped: whoever could have pressed, and the owner, who may be
-- new this week.
create function public.api_hear_of_a_stop(p_company_id uuid)
returns table (user_id uuid, email text, locale text)
language sql
stable
security definer
set search_path = ''
as $$
  select l.user_id, l.email, l.locale from public.api_workspace_leaders(p_company_id) l
  union
  select u.id, u.email::text, p.locale
    from public.companies c
    join auth.users u on u.id = c.owner_user_id
    left join public.profiles p on p.user_id = u.id
   where c.id = p_company_id
     and u.email_confirmed_at is not null and u.email not like '%@account.invalid'
     and not exists (select 1 from public.api_workspace_leaders(p_company_id) l where l.user_id = u.id);
$$;

-- Nothing leaves the Trash for good, and no customer is erased, while changes are stopped.
do $mig$
declare
  v_name text;
  v_def  text;
  v_new  text;
begin
  foreach v_name in array array['api_trash_due', 'api_customer_erasures_due'] loop
    select pg_get_functiondef(p.oid) into strict v_def
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = v_name;
    v_new := replace(v_def, 'co.deleted_at is null',
      'co.deleted_at is null and not public.changes_stopped(co.id)');
    if v_new = v_def then
      raise exception '%: the place for the stop was not found', v_name;
    end if;
    execute v_new;
  end loop;
end $mig$;

-- Erasing a workspace takes these too.
do $mig$
declare
  v_def text;
  v_new text;
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'purge_workspace_step';
  v_new := replace(v_def,
    $$    'company_members',$$,
    $$    'company_members', 'not_me_links', 'workspace_leaders',$$);
  if v_new = v_def then
    raise exception 'purge_workspace_step: the place for the new tables was not found';
  end if;
  execute v_new;
end $mig$;
revoke execute on function public.purge_workspace_step(uuid, int)
  from public, anon, authenticated;
grant execute on function public.purge_workspace_step(uuid, int) to service_role;

-- What nobody needs any more, once a day.
create function public.api_prune_not_me() returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.not_me_links l where l.expires_at <= now();
  delete from public.former_sign_in_emails f where f.replaced_at <= now() - interval '7 days';
  delete from public.workspace_leaders w
   where w.stopped_at <= now() - interval '7 days';
$$;

revoke execute on function
  public.runs_workspace(uuid, uuid),
  public.note_leader(uuid, uuid),
  public.note_leader_of_member(),
  public.note_backup_leader(),
  public.note_rejoined(),
  public.note_webhook_url(),
  public.led_a_week_before(uuid, uuid, timestamptz),
  public.changes_stopped(uuid),
  public.keep_former_sign_in_email(),
  public.api_workspace_leaders(uuid),
  public.api_link_leaders(uuid, uuid, text, boolean),
  public.api_read_not_me_link(text),
  public.api_stop_changes(text),
  public.end_ways_in_since(uuid, timestamptz),
  public.api_end_new_ways_in(uuid),
  public.api_stopped_workspaces(),
  public.api_account_deletions_due(),
  public.api_delete_account_later(uuid, timestamptz),
  public.api_may_send_away(uuid, uuid, uuid),
  public.api_account_stays_until(uuid),
  public.api_hear_of_a_stop(uuid),
  public.api_prune_not_me()
  from public, anon, authenticated;
grant execute on function
  public.api_workspace_leaders(uuid),
  public.api_link_leaders(uuid, uuid, text, boolean),
  public.api_read_not_me_link(text),
  public.api_stop_changes(text),
  public.api_end_new_ways_in(uuid),
  public.api_stopped_workspaces(),
  public.api_account_deletions_due(),
  public.api_delete_account_later(uuid, timestamptz),
  public.api_may_send_away(uuid, uuid, uuid),
  public.api_account_stays_until(uuid),
  public.api_hear_of_a_stop(uuid),
  public.api_prune_not_me()
  to service_role;

select public.keep_in_company('public.workspace_leaders');
select public.keep_in_company('public.not_me_links');
