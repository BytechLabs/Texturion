-- D337: support can lock a workspace, and give it back to the person it belongs to.
--
-- Everything the support portal may do is a function in the closed schema `support`. The
-- portal signs in as `support_portal`, which can run those functions and read or write no
-- table. So each rule below is kept here, whatever the portal's own code says:
--   * somebody signed in with their passkey, and gives a reason. Both go in a log that
--     nobody can change, and into the workspace's own activity log
--   * locking takes one proof. Bringing records back takes two different ones and the lock
--   * every old and new address is told, and any of them can object
--   * giving the workspace back waits a day, unless the person proves it with what the
--     account had a week before the trouble
--   * nothing here answers what a text, a note, a photo or a voicemail says

set lock_timeout = '5s';

create schema support;
revoke all on schema support from public;

-- ---------------------------------------------------------------------------
-- 1. A locked workspace
-- ---------------------------------------------------------------------------
alter table public.companies add column locked_at timestamptz;
comment on column public.companies.locked_at is
  'D337: since when support keeps everybody out while it finds out whose workspace this is. Customers'' texts and calls keep arriving.';

insert into restore.columns (table_name, name, rule) values ('companies', 'locked_at', 'here');

create function public.workspace_locked(p_company_id uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.companies c where c.id = p_company_id and c.locked_at is not null);
$$;

-- Nothing is erased in it, by anybody, and nothing in it runs out.
create or replace function public.is_on_legal_hold(p_company_id uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.companies
     where id = p_company_id and (legal_hold_at is not null or locked_at is not null)
  );
$$;

create or replace function public.changes_stopped(p_company_id uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.companies c
     where c.id = p_company_id and (c.changes_stopped_until > now() or c.locked_at is not null)
  );
$$;

-- Each place that lets somebody or something in, or sends something out, asks for the lock
-- where it asks whether the workspace is closed. Changed in place, so what these functions
-- say today stays as it is.
create function pg_temp.reword(p_function regprocedure, p_old text, p_new text)
returns void language plpgsql as $$
declare
  v_text text := pg_get_functiondef(p_function);
begin
  if (length(v_text) - length(replace(v_text, p_old, ''))) / length(p_old) <> 1 then
    raise exception '% does not hold the expected line once', p_function;
  end if;
  execute replace(v_text, p_old, p_new);
end $$;

select pg_temp.reword(f::regprocedure, was, now) from (values
  -- People.
  ('public.api_authorize_request(uuid,uuid,uuid,text,text,text,text,text,text)',
   'and c.deleted_at is null', 'and c.deleted_at is null and c.locked_at is null'),
  ('public.session_workspaces(uuid,uuid)',
   'and c.deleted_at is null', 'and c.deleted_at is null and c.locked_at is null'),
  ('public.is_company_topic_member(text)',
   'and c.deleted_at is null', 'and c.deleted_at is null and c.locked_at is null'),
  -- Keys, connected apps and calendars.
  ('public.api_resolve_key(text)',
   'and c.deleted_at is null', 'and c.deleted_at is null and c.locked_at is null'),
  ('public.app_connection_stands(uuid)',
   'and w.deleted_at is null', 'and w.deleted_at is null and w.locked_at is null'),
  ('public.api_resolve_calendar_feed_token(text)',
   'and c.deleted_at is null', 'and c.deleted_at is null and c.locked_at is null'),
  ('public.api_claim_due_calendar_pulls(text,integer,integer)',
   'and co.deleted_at is null', 'and co.deleted_at is null and co.locked_at is null'),
  ('public.api_claim_calendar_outbox(text,integer,integer)',
   'and co.deleted_at is null', 'and co.deleted_at is null and co.locked_at is null'),
  -- What the crew is told about customers.
  ('public.api_due_daily_summaries(timestamptz,integer)',
   'and c.deleted_at is null', 'and c.deleted_at is null and c.locked_at is null'),
  ('public.api_due_lead_chases(timestamptz,integer,integer)',
   'and co.deleted_at is null', 'and co.deleted_at is null and co.locked_at is null'),
  ('public.api_lease_notification_batches(timestamptz,uuid,integer)',
   'and company.deleted_at is null', 'and company.deleted_at is null and company.locked_at is null'),
  -- Opening a closed one again is for its owner, and that is what has to be found out.
  ('public.reopen_workspace(uuid,boolean,timestamptz)',
   'if v_deleted_at is null then',
   'if public.workspace_locked(p_company_id) then
    return jsonb_build_object(''outcome'', ''locked'');
  end if;
  if v_deleted_at is null then'),
  -- A closed one is erased 30 days later, but not while it is locked or somebody asks for it.
  ('public.purge_workspace_step(uuid,integer)',
   'and purge_after <= now()', 'and purge_after <= now() and locked_at is null
       and not exists (select 1 from support.requests q where q.company_id = companies.id and q.state = ''open'')'),
  ('public.api_claim_webhook_deliveries(integer,boolean)',
   'where d.status in (''pending'', ''delivering'') and d.next_attempt_at <= now()
       and (p_opens_sealed', 'where d.status in (''pending'', ''delivering'') and d.next_attempt_at <= now()
       and not exists (select 1 from public.companies c where c.id = d.company_id and c.locked_at is not null)
       and (p_opens_sealed')
) as x (f, was, now);

-- Only support locks and unlocks, and not the server in any other way.
create function public.only_support_locks() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('service_role', 'authenticated', 'anon') then
    raise exception 'only support locks a workspace' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.only_support_locks() from public, anon, authenticated, service_role;
create trigger only_support_locks before update of locked_at on public.companies
  for each row when (old.locked_at is distinct from new.locked_at) execute function public.only_support_locks();

-- The address somebody signed in with is what they prove later. It was kept for a week. A
-- break-in is often noticed after longer, and a copy of the database goes back 90 days.
select pg_temp.reword('public.api_prune_not_me()',
  'where f.replaced_at <= now() - interval ''7 days''', 'where f.replaced_at <= now() - interval ''97 days''');
select pg_temp.reword('public.api_prune_not_me()',
  'where w.stopped_at <= now() - interval ''7 days''', 'where w.stopped_at <= now() - interval ''97 days''');

-- ---------------------------------------------------------------------------
-- 2. Who works in support
-- ---------------------------------------------------------------------------
create table support.staff (
  email      text primary key check (email = lower(email)),
  created_at timestamptz not null default now(),
  left_at    timestamptz
);
create table support.passkeys (
  id          text primary key,          -- the credential's id, base64url
  staff_email text not null references support.staff (email) on delete cascade,
  public_key  text not null,             -- COSE, base64url
  counter     bigint not null default 0,
  created_at  timestamptz not null default now(),
  used_at     timestamptz
);
-- A link that lets somebody add a passkey, once. Made by hand, never by the portal.
create table support.passkey_links (
  token_hash  text primary key,
  staff_email text not null references support.staff (email) on delete cascade,
  expires_at  timestamptz not null default now() + interval '1 hour',
  used_at     timestamptz
);
create table support.challenges (
  challenge   text primary key,
  staff_email text not null references support.staff (email) on delete cascade,
  link_hash   text references support.passkey_links (token_hash) on delete cascade,
  expires_at  timestamptz not null default now() + interval '5 minutes'
);
create table support.sessions (
  token_hash  text primary key,
  staff_email text not null references support.staff (email) on delete cascade,
  passkey_id  text not null references support.passkeys (id) on delete cascade,
  started_at  timestamptz not null default now(),
  seen_at     timestamptz not null default now(),
  ended_at    timestamptz
);

-- ---------------------------------------------------------------------------
-- 3. Requests, proofs, objections
-- ---------------------------------------------------------------------------
create table support.requests (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies (id) on delete cascade,
  -- Whose account it is, and so who gets the workspace back.
  user_id      uuid not null references auth.users (id) on delete cascade,
  -- Who wrote to us, and the address they want when their old one is gone for them too.
  asked_from   text not null,
  new_email    text,
  -- When they pressed the link we sent there. A typing mistake hands the workspace to nobody.
  new_email_read_at timestamptz,
  -- They can't open their authenticator app any more either.
  second_step_lost boolean not null default false,
  state        text not null default 'open' check (state in ('open', 'given_back', 'dropped')),
  -- The first thing that wasn't them, and the sign-ins somebody else had.
  broke_in_at  timestamptz not null,
  taken_over   uuid[] not null default '{}',
  locked_at    timestamptz,
  -- When the last of the emails about this request had gone out.
  told_at      timestamptz,
  run_id       uuid references restore.runs (id) on delete set null,
  given_back_at timestamptz,
  -- The addresses that the person and today's owner had for a week when this began. Kept here,
  -- because what somebody types in later can't change it.
  settled      text[] not null default '{}',
  -- Whether they were still its owner then. Somebody who sold it isn't.
  owned_it     boolean not null default false,
  -- What they signed in with before we gave it back, so that a wrong one can be undone.
  address_before text,
  first_given_at timestamptz,
  created_by   text not null references support.staff (email),
  created_at   timestamptz not null default now(),
  check (broke_in_at <= created_at)
);
create unique index requests_one_open on support.requests (company_id) where (state = 'open');
create index requests_user_idx on support.requests (user_id);
create index requests_run_idx on support.requests (run_id);

-- Nobody's account goes while a workspace of theirs is locked or asked for.
select pg_temp.reword('public.delete_account(uuid)',
  'where owner_user_id = p_user_id and deleted_at is null',
  'where owner_user_id = p_user_id and (deleted_at is null or locked_at is not null
       or exists (select 1 from support.requests q where q.company_id = companies.id and q.state = ''open''))');
select pg_temp.reword('public.api_account_stays_until(uuid)',
  '    ) held',
  '      union all
      select now() + interval ''72 hours'', c.timezone
        from public.company_members m
        join public.companies c on c.id = m.company_id
       where m.user_id = p_user_id and c.locked_at is not null
      union all
      select now() + interval ''72 hours'', c.timezone
        from support.requests q
        join public.companies c on c.id = q.company_id
       where q.state = ''open'' and (q.user_id = p_user_id or p_user_id = any (q.taken_over))
    ) held');

create table support.proofs (
  request_id  uuid not null references support.requests (id) on delete cascade,
  kind        text not null check (kind in (
    'email',        -- pressed the link at the address the account had a week before
    'second_step',  -- gave the code of the app the account had then
    'colleague',    -- an owner, admin or backup owner from then said so, signed in
    'card',         -- knew the card that pays, and read a small charge back
    'number'        -- read a code back from the business number
  )),
  -- It counts toward giving the workspace back without the wait.
  strong      boolean not null default false,
  user_id     uuid references auth.users (id) on delete cascade,
  recorded_by text references support.staff (email),
  made_at     timestamptz not null default now(),
  primary key (request_id, kind),
  -- The first three are made by the person on our own pages, and never typed in here.
  check ((recorded_by is null) = (kind in ('email', 'second_step', 'colleague'))),
  check (not (strong and recorded_by is not null))
);

-- A link in an email. Only its hash is kept.
create table support.links (
  token_hash text primary key,
  request_id uuid not null references support.requests (id) on delete cascade,
  kind       text not null check (kind in ('object', 'email', 'colleague')),
  email      text not null,
  user_id    uuid references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at    timestamptz
);
create index links_request_idx on support.links (request_id);

create table support.objections (
  id         uuid primary key default gen_random_uuid(),
  request_id uuid not null references support.requests (id) on delete cascade,
  email      text not null,
  -- It came from us, or from somebody who ran the workspace before the trouble.
  is_old     boolean not null default false,
  made_at    timestamptz not null default now(),
  -- They pressed the button in an email about this request.
  by_link    boolean not null default false,
  -- Who of us wrote it down, when they said it on the phone.
  recorded_by text references support.staff (email),
  cleared_at timestamptz,
  cleared_by text references support.staff (email)
);
create index objections_request_idx on support.objections (request_id);

-- What the server does for a request: it sends the emails, ends phone lines and asks for the
-- files of a restore. The portal can't send anything itself.
create table support.work (
  id         bigint generated always as identity primary key,
  request_id uuid not null references support.requests (id) on delete cascade,
  kind       text not null check (kind in ('email', 'lines', 'files')),
  details    jsonb not null,
  next_at    timestamptz not null default now(),
  tries      integer not null default 0,
  done_at    timestamptz
);
create index work_waiting on support.work (next_at) where (done_at is null);
create index work_request_idx on support.work (request_id);

-- Everything anybody did in the portal, and why. No references, so that it outlives both.
create table support.log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  staff_email text not null,
  company_id  uuid,
  request_id  uuid,
  action      text not null,
  reason      text,
  details     jsonb not null default '{}'
);
create index log_company_idx on support.log (company_id, at desc);

-- That support looked at a workspace is in its own activity log once it is locked, or a few
-- days later. Whoever got in could read it there before.
create table support.untold (
  company_id uuid not null,
  at         timestamptz not null default now()
);

-- What only the portal knows, so that the password for the database alone signs nobody in.
create table support.portal (
  is_one   boolean primary key default true check (is_one),
  key_hash text not null
);

create function support.log_stays() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and old.at < now() - interval '2 years' then return old; end if;
  raise exception 'support: the log can''t be changed';
end $$;
create trigger log_stays before update or truncate on support.log
  for each statement execute function support.log_stays();
create trigger log_line_stays before delete on support.log
  for each row execute function support.log_stays();
alter table support.log enable always trigger log_stays;
alter table support.log enable always trigger log_line_stays;

do $$
declare t text;
begin
  for t in select c.relname from pg_class c where c.relnamespace = 'support'::regnamespace and c.relkind = 'r' loop
    execute format('alter table support.%I enable row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Signing in
-- ---------------------------------------------------------------------------
create function support.refuse(p_what text) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception '%', p_what using errcode = 'SU001';
end $$;

-- Who this is. Half an hour without use ends a session, and eight hours always does. `look` is
-- a page that loads itself again and doesn't count as use. What can't be taken back easily is
-- `fresh`: their passkey was used in the last quarter of an hour.
create function support.who(p_session text, p_how text default 'use') returns text
language plpgsql set search_path = '' as $$
declare
  v_email text;
begin
  update support.sessions s set seen_at = case when p_how = 'look' then s.seen_at else now() end
    from support.staff w
   where s.token_hash = p_session and s.ended_at is null and w.email = s.staff_email and w.left_at is null
     and s.seen_at > now() - interval '30 minutes' and s.started_at > now() - interval '8 hours'
     and (p_how <> 'fresh' or s.started_at > now() - interval '15 minutes')
  returning s.staff_email into v_email;
  if v_email is null then
    raise exception 'Sign in again' using errcode = 'SU002';
  end if;
  return v_email;
end $$;

-- A challenge for one sign-in, or for adding a passkey with a link. Cloudflare Access said
-- which address this is. Answers the passkeys that person has.
create function support.challenge(p_email text, p_challenge text, p_link text default null) returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(p_email);
begin
  if not exists (select 1 from support.staff w where w.email = v_email and w.left_at is null) then
    perform support.refuse('You don''t work in support');
  end if;
  if p_link is not null and not exists (
    select 1 from support.passkey_links l
     where l.token_hash = p_link and l.staff_email = v_email and l.used_at is null and l.expires_at > now()) then
    perform support.refuse('This link has expired. Ask for a new one');
  end if;
  delete from support.challenges c where c.expires_at <= now();
  insert into support.challenges (challenge, staff_email, link_hash) values (p_challenge, v_email, p_link);
  return array(select k.id from support.passkeys k where k.staff_email = v_email order by k.created_at);
end $$;

-- The challenge is over, whatever comes of it.
create function support.use_challenge(p_email text, p_challenge text, p_link text) returns void
language plpgsql set search_path = '' as $$
begin
  delete from support.challenges c
   where c.challenge = p_challenge and c.staff_email = lower(p_email) and c.expires_at > now()
     and c.link_hash is not distinct from p_link;
  if not found then perform support.refuse('That took too long. Try again'); end if;
end $$;

-- Somebody works in support from now on, and adds a passkey with a link that only they see.
-- For the database's owner alone (scripts/ops/support-staff.mjs), like the one after it.
create function public.support_staff_link(p_email text, p_link_hash text) returns boolean
language plpgsql set search_path = '' as $$
begin
  if p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or p_link_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'support: an email address and a sha-256 in hex are needed';
  end if;
  insert into support.staff (email) values (lower(p_email)) on conflict (email) do update set left_at = null;
  insert into support.passkey_links (token_hash, staff_email) values (p_link_hash, lower(p_email));
  insert into support.log (staff_email, action) values (lower(p_email), 'link_made');
  return true;
end $$;
create function public.support_staff_leaves(p_email text) returns boolean
language plpgsql set search_path = '' as $$
begin
  update support.staff w set left_at = now() where w.email = lower(p_email) and w.left_at is null;
  if not found then return false; end if;
  delete from support.passkeys k where k.staff_email = lower(p_email);
  delete from support.passkey_links l where l.staff_email = lower(p_email);
  insert into support.log (staff_email, action) values (lower(p_email), 'left');
  return true;
end $$;
-- The portal's own password, as Postgres keeps it, and the hash of its key. Nobody can sign in
-- with these themselves.
create function public.support_portal_password(p_verifier text, p_key_hash text) returns boolean
language plpgsql set search_path = '' as $$
begin
  if p_verifier !~ '^SCRAM-SHA-256\$[0-9]{4,7}:[A-Za-z0-9+/=]{24}\$[A-Za-z0-9+/=]{44}:[A-Za-z0-9+/=]{44}$' then
    raise exception 'support: that is no SCRAM-SHA-256 verifier';
  end if;
  if p_key_hash !~ '^[0-9a-f]{64}$' then raise exception 'support: a sha-256 in hex is needed'; end if;
  insert into support.portal (key_hash) values (p_key_hash) on conflict (is_one) do update set key_hash = excluded.key_hash;
  -- destructive-ok: this runs when somebody makes a new password, and only signs support out.
  delete from support.sessions;
  execute format('alter role support_portal login password %L', p_verifier);
  return true;
end $$;
revoke all on function public.support_staff_link(text, text), public.support_staff_leaves(text),
  public.support_portal_password(text, text)
  from public, anon, authenticated, service_role;

create function support.add_passkey(p_email text, p_link text, p_challenge text, p_id text, p_public_key text, p_counter bigint)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform support.use_challenge(p_email, p_challenge, p_link);
  update support.passkey_links l set used_at = now()
   where l.token_hash = p_link and l.staff_email = lower(p_email) and l.used_at is null and l.expires_at > now();
  if not found then perform support.refuse('This link has expired. Ask for a new one'); end if;
  insert into support.passkeys (id, staff_email, public_key, counter) values (p_id, lower(p_email), p_public_key, p_counter);
  insert into support.log (staff_email, action) values (lower(p_email), 'passkey_added');
end $$;

create function support.passkey(p_email text, p_id text) returns table (public_key text, counter bigint)
language sql stable security definer set search_path = '' as $$
  select k.public_key, k.counter from support.passkeys k where k.id = p_id and k.staff_email = lower(p_email);
$$;

-- The portal has checked what the passkey signed, and shows with its key that it is the portal. A counter that didn't move is a copied key,
-- and one that jumped would keep its owner out.
create function support.sign_in(p_email text, p_challenge text, p_id text, p_counter bigint, p_session text, p_key text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from support.portal k where k.key_hash = encode(extensions.digest(p_key, 'sha256'), 'hex')) then
    perform support.refuse('The portal isn''t set up');
  end if;
  perform support.use_challenge(p_email, p_challenge, null);
  update support.passkeys k set counter = p_counter, used_at = now()
   where k.id = p_id and k.staff_email = lower(p_email) 
     -- One that never counts doesn't start to.
     and ((p_counter between k.counter + 1 and k.counter + 10000 and (k.counter > 0 or k.used_at is null)) or (p_counter = 0 and k.counter = 0));
  if not found then perform support.refuse('This passkey doesn''t work here'); end if;
  insert into support.sessions (token_hash, staff_email, passkey_id) values (p_session, lower(p_email), p_id);
  insert into support.log (staff_email, action) values (lower(p_email), 'signed_in');
end $$;

create function support.sign_out(p_session text) returns void
language sql security definer set search_path = '' as $$
  update support.sessions s set ended_at = now() where s.token_hash = p_session and s.ended_at is null;
$$;

create function support.own_up(p_company uuid) returns void
language sql set search_path = '' as $$
  with u as (delete from support.untold x where x.company_id = p_company returning x.at)
  insert into public.audit_log (company_id, action, target_type, target_id, after)
  select p_company, 'support.looked_at', 'company', p_company::text, jsonb_build_object('looked_at', u.at) from u
   where exists (select 1 from public.companies c where c.id = p_company);
$$;

-- One line for us, and one the workspace reads in its own activity log. It says "Loonext
-- support" there, and never who.
create function support.note(p_staff text, p_company uuid, p_request uuid, p_action text, p_reason text, p_details jsonb default '{}')
returns void
language plpgsql set search_path = '' as $$
begin
  if coalesce(btrim(p_reason), '') = '' then perform support.refuse('Say why'); end if;
  insert into support.log (staff_email, company_id, request_id, action, reason, details)
  values (p_staff, p_company, p_request, p_action, left(btrim(p_reason), 500), p_details);
  if p_action = 'looked_at' then
    insert into support.untold (company_id) values (p_company);
  elsif p_action in ('locked', 'unlocked', 'dropped', 'restored', 'taken_back', 'given_back') then
    perform support.own_up(p_company);
  end if;
  if p_action in ('locked', 'unlocked', 'restored', 'taken_back', 'given_back') then
    insert into public.audit_log (company_id, action, target_type, target_id)
    values (p_company, 'support.' || p_action, 'company', p_company::text);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 5. What the account had before
-- ---------------------------------------------------------------------------
create function support.is_address(p_email text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_email, '') <> '' and p_email not like '%@account.invalid';
$$;

-- A week before the trouble, or the first hour of a workspace that is younger. What was added
-- after it counts as new.
create function support.before(p_request support.requests) returns timestamptz
language sql stable set search_path = '' as $$
  select greatest(p_request.broke_in_at - interval '7 days', least(c.created_at + interval '1 hour', p_request.broke_in_at))
    from public.companies c where c.id = p_request.company_id;
$$;

-- The address somebody signed in with at a moment, when we still know it.
create function support.email_at(p_user uuid, p_at timestamptz) returns text
language sql stable set search_path = '' as $$
  select lower(x.email) from (
    select coalesce(
      (select f.email from public.former_sign_in_emails f
        where f.user_id = u.id and f.replaced_at > p_at order by f.replaced_at limit 1),
      u.email::text) as email
      from auth.users u where u.id = p_user and u.created_at <= p_at) x
   where support.is_address(x.email);
$$;

-- The addresses that the person and today's owner have and had for a week already.
create function support.settled_now(p_company uuid, p_user uuid) returns text[]
language sql stable set search_path = '' as $$
  select coalesce(array_agg(distinct lower(u.email::text)), '{}')
    from auth.users u join public.companies c on c.id = p_company
   where (u.id = p_user or (u.id = c.owner_user_id and exists (
            select 1 from public.workspace_leaders w
             where w.company_id = c.id and w.user_id = u.id and w.since <= now() - interval '7 days' and w.stopped_at is null)))
     and support.email_at(u.id, now() - interval '7 days') = lower(u.email::text);
$$;
-- Whether somebody was already in the workspace's lead a week before the trouble, and whether
-- they had a second step then that they still have.
create function support.led_then(p_company uuid, p_user uuid, p_broke_in_at timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select public.led_a_week_before(p_company, p_user, p_broke_in_at)
     and not exists (select 1 from public.workspace_leaders w
                      where w.company_id = p_company and w.user_id = p_user and w.stopped_at <= p_broke_in_at);
$$;
create function support.led_before(p_request support.requests, p_user uuid) returns boolean
language sql stable set search_path = '' as $$
  select p_user <> all (p_request.taken_over) and support.led_then(p_request.company_id, p_user, p_request.broke_in_at);
$$;
-- Whether somebody led it at a moment.
create function support.led_at(p_company uuid, p_user uuid, p_at timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.workspace_leaders w where w.company_id = p_company and w.user_id = p_user and w.since < p_at);
$$;
create function support.old_second_step(p_request support.requests, p_user uuid) returns table (factor_id uuid, secret text)
language sql stable set search_path = '' as $$
  select f.id, f.secret from auth.mfa_factors f
   where f.user_id = p_user and f.status = 'verified' and f.factor_type = 'totp'
     and f.created_at <= support.before(p_request)
   order by f.created_at limit 1;
$$;

-- Everybody who should hear about it: whoever leads the workspace or led it, at every
-- address they have and had, and the address that asked. `is_old` are the ones that the
-- person and whoever ran it with them had before the trouble.
create function support.addresses(p_request support.requests)
returns table (email text, user_id uuid, locale text, is_old boolean)
language sql stable set search_path = '' as $$
  with people as (
    select w.user_id from public.workspace_leaders w where w.company_id = p_request.company_id
    union select m.user_id from public.company_members m
           where m.company_id = p_request.company_id and m.role in ('owner', 'admin')
    union select c.owner_user_id from public.companies c where c.id = p_request.company_id
    union select p_request.user_id
  ), known as (
    select lower(u.email::text) as email, p.user_id, false as is_old from people p join auth.users u on u.id = p.user_id
    union select lower(f.email), p.user_id, false from people p join public.former_sign_in_emails f on f.user_id = p.user_id
    union select support.email_at(p.user_id, support.before(p_request)), p.user_id,
                 p.user_id = p_request.user_id or support.led_then(p_request.company_id, p.user_id, p_request.broke_in_at)
            from people p
    union select lower(p_request.asked_from), null, false
    union select x, null, false from unnest(p_request.settled) x
  )
  select distinct on (k.email) k.email, k.user_id,
         coalesce(l.locale, (select c.locale from public.companies c where c.id = p_request.company_id)), k.is_old
    from known k left join public.profiles l on l.user_id = k.user_id
   where support.is_address(k.email)
   order by k.email, k.is_old desc, k.user_id nulls last;
$$;

-- ---------------------------------------------------------------------------
-- 6. What a request allows
-- ---------------------------------------------------------------------------
-- Why records can't be brought back now, or null.
create function support.why_not_restore(p_request support.requests) returns text
language sql stable set search_path = '' as $$
  select case
    when p_request.state <> 'open' then 'This request is closed'
    when p_request.locked_at is null or not public.workspace_locked(p_request.company_id) then 'Lock the account first'
    when (select count(*) from support.proofs p where p.request_id = p_request.id) < 2 then 'Two different proofs are needed'
    -- A colleague's phone rings when somebody calls the business number.
    when not exists (select 1 from support.proofs p where p.request_id = p_request.id and p.kind not in ('colleague', 'number'))
      then 'One colleague could have both of these proofs. Another one is needed'
    when exists (select 1 from support.objections o where o.request_id = p_request.id and o.cleared_at is null)
      then 'Somebody objected. Find out who it is first' end;
$$;

-- Where they sign in from then on.
create function support.return_address(p_request support.requests) returns text
language sql stable set search_path = '' as $$
  select coalesce(lower(p_request.new_email), support.email_at(p_request.user_id, support.before(p_request)));
$$;

-- Whether the person proved it with what the account had before, so nobody has to wait: the
-- link at their old address, and their old second step or a colleague with theirs. It goes
-- back to the same person at the same address, and they didn't hand the workspace over since.
create function support.proved(p_request support.requests) returns boolean
language sql stable set search_path = '' as $$
  select p_request.new_email is null and not p_request.second_step_lost
     and support.email_at(p_request.user_id, support.before(p_request)) is not null
     and exists (select 1 from support.proofs p where p.request_id = p_request.id and p.kind = 'email' and p.strong)
     and exists (select 1 from support.proofs p
                  where p.request_id = p_request.id and p.kind in ('second_step', 'colleague') and p.strong)
     and not exists (select 1 from public.ownership_transfers t
                      where t.company_id = p_request.company_id and t.from_user_id = p_request.user_id
                        and t.accepted_at >= support.before(p_request))
     -- Another address that is no news today gets its time to object.
     and p_request.settled <@ array[support.return_address(p_request)]
     -- So does everybody after we set aside what somebody from before said.
     and not exists (select 1 from support.objections o where o.request_id = p_request.id and o.is_old and o.cleared_by is not null);
$$;

-- Whether they showed both the address and the second step that only they had, and nobody else
-- owned the workspace when this began.
create function support.surely_them(p_request support.requests) returns boolean
language sql stable set search_path = '' as $$
  select count(*) = 2 and p_request.owned_it from support.proofs p where p.request_id = p_request.id and p.kind in ('email', 'second_step') and p.strong;
$$;

-- An email that never arrived. We hear of it at once, or from the other side a little later.
create function support.is_lost(p_work support.work) returns boolean
language sql stable set search_path = '' as $$
  select p_work.kind = 'email' and p_work.done_at is not null and (p_work.details ? 'failed'
    or exists (select 1 from public.email_suppressions s where lower(s.email) = p_work.details->>'to' and s.cleared_at is null)
    or exists (select 1 from public.email_events e where lower(e.email) = p_work.details->>'to' and e.event = 'bounced'
                  and e.occurred_at >= p_work.done_at - interval '10 minutes'));
$$;

-- A day for objecting. Three days when they want another address, when we wrote down every proof
-- ourselves, or when an email to somebody from before didn't arrive.
create function support.time_to_object(p_request support.requests) returns interval
language sql stable set search_path = '' as $$
  select case when p_request.new_email is not null
           or not exists (select 1 from support.proofs p where p.request_id = p_request.id and p.recorded_by is null)
           or exists (select 1 from support.work w where w.request_id = p_request.id and support.is_lost(w)
                        and (w.details ? 'is_old' or w.details->>'to' = any (p_request.settled)))
         then interval '72 hours' else interval '24 hours' end;
$$;
-- From when the workspace may be given back. Null until it is locked and everybody was told.
create function support.free_at(p_request support.requests) returns timestamptz
language sql stable set search_path = '' as $$
  select case when support.proved(p_request) then p_request.created_at
              when p_request.told_at is not null then greatest(p_request.told_at + support.time_to_object(p_request),
                -- Whom we couldn't reach has a day to call back.
                (select max(l.at) + interval '24 hours' from support.log l
                  where l.request_id = p_request.id and l.action = 'asked_them' and l.details->>'answer' = 'not_reached')) end;
$$;

-- Whoever ran it before and can't say no, because no email arrives there. Somebody asks them
-- another way and writes down what they said. An answer counts for the emails from before it.
create function support.unasked(p_request support.requests) returns text[]
language sql stable set search_path = '' as $$
  select coalesce(array_agg(distinct w.details->>'to' order by w.details->>'to'), '{}') from support.work w
   where w.request_id = p_request.id and support.is_lost(w)
     and (w.details ? 'is_old' or w.details->>'to' = any (p_request.settled))
     and w.details->>'to' is distinct from p_request.new_email
     -- They read the emails there, or did when it mattered.
     and not (w.details->>'to' is not distinct from support.email_at(p_request.user_id, support.before(p_request))
              and exists (select 1 from support.proofs p where p.request_id = p_request.id and p.kind = 'email'))
     and not exists (select 1 from support.log l where l.request_id = p_request.id and l.action = 'asked_them'
                        and l.details->>'to' = w.details->>'to' and l.at >= w.done_at);
$$;

create function support.why_not_give_back(p_request support.requests) returns text
language sql stable set search_path = '' as $$
  select coalesce(support.why_not_restore(p_request), case
    when support.free_at(p_request) is null then 'The emails about this are still going out'
    when support.free_at(p_request) > now() then 'The time for objecting isn''t over yet'
    when exists (select 1 from restore.runs r where r.id = p_request.run_id
                    and (r.working_since is not null or (r.state = 'compared' and r.approved_at is not null)
                         or (r.state = 'applied' and r.undo_asked_at is not null)))
      then 'The records are still being brought back'
    when not exists (select 1 from public.companies c where c.id = p_request.company_id and c.owner_user_id = p_request.user_id)
      then 'Somebody else owns the workspace now. Restore the records first'
    when support.return_address(p_request) is null then 'We don''t know their old address any more. Write down the one they use now'
    when p_request.new_email is not null and p_request.new_email_read_at is null and exists (select 1 from support.work w
           where w.request_id = p_request.id and support.is_lost(w) and w.details->>'to' = p_request.new_email)
      then 'No email arrives at their new address. Write down another one'
    when p_request.new_email is not null and p_request.new_email_read_at is null
      then 'They haven''t pressed the link at their new address yet'
    -- One that nobody confirmed or uses gives way.
    when exists (select 1 from auth.users u where lower(u.email::text) = support.return_address(p_request) and u.id <> p_request.user_id
                    and (u.email_confirmed_at is not null or exists (select 1 from public.company_members m where m.user_id = u.id)))
      then 'That address has another account. They delete that one first, or use another address'
    when support.unasked(p_request) <> '{}' then 'Ask whoever no email reaches first' end);
$$;

-- The restore asks this itself before it opens a copy and before it writes, so it doesn't
-- take the portal's word.
create function support.why_not_run(p_run uuid) returns text
language sql stable set search_path = '' as $$
  select case when q.id is null then 'Nobody asked for this' else support.why_not_restore(q) end
    from (select 1) x left join support.requests q on q.run_id = p_run
   order by q.created_at desc limit 1;
$$;

create function restore.check_asked(p_run uuid) returns void
language plpgsql stable set search_path = '' as $$
declare
  v_why text := support.why_not_run(p_run);
begin
  -- Taking records back out only wants the workspace locked.
  if v_why is not null and not exists (
    select 1 from restore.runs r join support.requests q on q.run_id = r.id
     where r.id = p_run and r.state = 'applied' and r.undo_asked_at is not null and q.state = 'open' and q.locked_at is not null
       and public.workspace_locked(q.company_id)) then
    raise exception 'restore: %: %', p_run, v_why using errcode = 'RS002'; end if;
end $$;
select pg_temp.reword(f::regprocedure, was, now) from (values
  ('restore.what_next(uuid,text)', 'v_next := case', 'perform restore.check_asked(p_run);
  v_next := case'),
  ('restore.apply(uuid)', 'for v_try in 1 .. 2 loop', 'perform restore.check_asked(p_run);
  for v_try in 1 .. 2 loop'),
  -- Somebody may have objected while it wrote.
  ('restore.apply(uuid)', E'  update restore.runs r\n     set state = ''applied'', applied_at = now(),', E'  perform restore.check_asked(p_run);
  update restore.runs r\n     set state = ''applied'', applied_at = now(),'),
  ('restore.undo(uuid)', 'v_erased := array(', 'perform restore.check_asked(p_run);
  v_erased := array(')
) as x (f, was, now);

-- ---------------------------------------------------------------------------
-- 7. Looking
-- ---------------------------------------------------------------------------
-- Workspaces by name, a member's address or a number. At most twenty.
create function support.find(p_session text, p_what text)
returns table (company_id uuid, name text, owner_email text, state text, request_id uuid, step text)
language plpgsql security definer set search_path = '' as $$
declare
  v_staff text := support.who(p_session);
  v_what text := btrim(p_what);
  v_digits text := regexp_replace(p_what, '\D', '', 'g');
begin
  if length(v_what) < 3 then perform support.refuse('Type at least three letters'); end if;
  insert into support.log (staff_email, action, details) values (v_staff, 'searched', jsonb_build_object('for', left(v_what, 200)));
  return query
    select c.id, c.name, u.email::text,
           case when c.locked_at is not null then 'locked' when c.purged_at is not null then 'erased'
                when c.deleted_at is not null then 'closed' else c.subscription_status::text end,
           q.id, support.step(q)
      from public.companies c join auth.users u on u.id = c.owner_user_id
      left join support.requests q on q.company_id = c.id and q.state = 'open'
     where strpos(lower(c.name), lower(v_what)) > 0
        or c.id::text = lower(v_what)
        or exists (select 1 from public.company_members m join auth.users w on w.id = m.user_id
                    where m.company_id = c.id and (lower(w.email::text) = lower(v_what)
                      or exists (select 1 from public.former_sign_in_emails f where f.user_id = w.id and lower(f.email) = lower(v_what))))
        or (length(v_digits) >= 7 and exists (select 1 from public.phone_numbers n
                    where n.company_id = c.id and strpos(n.number_e164, v_digits) > 0))
     order by (lower(c.name) = lower(v_what)) desc, c.created_at desc limit 20;
end $$;

-- The last email there didn't arrive, so nobody will press a link in one.
create function support.no_email_at(p_request support.requests, p_email text) returns boolean
language sql stable set search_path = '' as $$
  select coalesce((select support.is_lost(w) from support.work w
    where w.request_id = p_request.id and w.kind = 'email' and w.details->>'to' = p_email order by w.id desc limit 1), false);
$$;
create function support.old_email_lost(p_request support.requests) returns boolean
language sql stable set search_path = '' as $$
  select support.no_email_at(p_request, support.email_at(p_request.user_id, support.before(p_request)));
$$;

-- They said no to this request, and not yes since. Saying it again changes nothing.
create function support.says_no(p_request support.requests, p_email text, p_by_phone boolean) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from support.objections o
    where o.request_id = p_request.id and o.email = p_email and o.cleared_at is null and o.made_at >= p_request.created_at
      and (o.recorded_by is not null or not p_by_phone)
      and not exists (select 1 from support.log l where l.request_id = p_request.id and l.action = 'said_yes'
                         and l.details->>'to' = o.email and l.at >= o.made_at));
$$;

-- What comes next with a request, and whose turn it is. Its page opens on the same step.
create function support.step(p_request support.requests) returns text
language plpgsql stable set search_path = '' as $$
declare
  r restore.runs;
begin
  if p_request.state <> 'open' then return p_request.state; end if;
  if exists (select 1 from support.objections o where o.request_id = p_request.id and o.cleared_at is null) then return 'said_no'; end if;
  select * into r from restore.runs x where x.id = p_request.run_id;
  if r.problem is not null then return 'stopped'; end if;
  if p_request.locked_at is null and exists (select 1 from support.proofs p where p.request_id = p_request.id) then return 'lock'; end if;
  if support.why_not_restore(p_request) is not null then
    return case when exists (select 1 from support.log l where l.request_id = p_request.id and l.action = 'link_sent' and l.details->>'kind' = 'email')
                 and not support.old_email_lost(p_request)
                 and not exists (select 1 from support.proofs p where p.request_id = p_request.id and p.kind = 'email') then 'waits_proof' else 'prove' end;
  end if;
  if r.id is null or r.state in ('undone', 'dropped') then return 'look'; end if;
  if r.state = 'compared' and r.counts is not null and r.approved_at is null then return 'check'; end if;
  if r.state <> 'applied' or r.undo_asked_at is not null then return 'working'; end if;
  return case when support.why_not_give_back(p_request) is null then 'hand_over'
              when support.unasked(p_request) <> '{}' then 'ask'
              when coalesce(support.free_at(p_request) > now(), true) then 'waits_time' else 'waits' end;
end $$;

-- Requests somebody has to do something about, and the last ones.
create function support.waiting(p_session text)
returns table (request_id uuid, company_id uuid, name text, step text, locked boolean, created_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  perform support.who(p_session);
  return query
    select q.id, q.company_id, c.name, support.step(q), q.locked_at is not null, q.created_at
      from support.requests q join public.companies c on c.id = q.company_id
     order by (q.state = 'open') desc, q.created_at desc limit 50;
end $$;

-- One workspace: what it is, who is in it, and what we did. Nothing its customers wrote.
create function support.company(p_session text, p_company uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  v_staff text := support.who(p_session);
  v_answer jsonb;
begin
  select jsonb_build_object(
      'id', c.id, 'name', c.name, 'created_at', c.created_at, 'plan', c.plan, 'subscription', c.subscription_status,
      'locked_at', c.locked_at, 'closed_at', c.deleted_at, 'erased_on', c.purge_after,
      'changes_stopped_until', case when c.changes_stopped_until > now() then c.changes_stopped_until end,
      'timezone', c.timezone, 'backup_owner', c.backup_owner_user_id, 'owner', c.owner_user_id,
      'numbers', (select coalesce(jsonb_agg(jsonb_build_object('number', n.number_e164, 'status', n.status) order by n.created_at), '[]')
                    from public.phone_numbers n where n.company_id = c.id),
      'team', (select coalesce(jsonb_agg(jsonb_build_object(
                  'user_id', m.user_id, 'name', p.display_name, 'email', u.email, 'role', m.role,
                  'active', m.deactivated_at is null, 'joined_at', m.created_at,
                  'second_step', public.user_has_verified_mfa(m.user_id),
                  'email_changed_at', (select max(f.replaced_at) from public.former_sign_in_emails f where f.user_id = m.user_id))
                  order by m.deactivated_at is not null, m.role, m.created_at), '[]')
                from public.company_members m join auth.users u on u.id = m.user_id
                left join public.profiles p on p.user_id = m.user_id where m.company_id = c.id),
      'requests', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'step', support.step(q), 'created_at', q.created_at)
                  order by q.created_at desc), '[]') from support.requests q where q.company_id = c.id))
    into v_answer from public.companies c where c.id = p_company;
  if v_answer is null then perform support.refuse('There is no such workspace'); end if;
  if coalesce(btrim(p_reason), '') = '' and exists (
    select 1 from support.log l where l.staff_email = v_staff and l.company_id = p_company
       and l.action = 'looked_at' and l.at > now() - interval '8 hours') then
    return v_answer;
  end if;
  perform support.note(v_staff, p_company, null, 'looked_at', p_reason);
  return v_answer;
end $$;

-- Its name, which finding it shows too.
create function support.workspace_name(p_session text, p_company uuid) returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform support.who(p_session);
  return (select c.name from public.companies c where c.id = p_company);
end $$;

-- How many, yes or no, and words of our own such as a role. Never a name, a number to call or a text.
create function support.plain(p_details jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(d.key, d.value), '{}') from jsonb_each(p_details) d
   where jsonb_typeof(d.value) in ('number', 'boolean')
      or d.key in ('role', 'level', 'access', 'scope', 'source', 'outcome', 'plan', 'pending_plan', 'status');
$$;

-- The workspace's big changes, to find out when the trouble began. Who and what kind, never
-- what a record says.
create function support.changes(p_session text, p_company uuid, p_before timestamptz default null)
returns table (at timestamptz, user_id uuid, action text, place text, before jsonb, after jsonb)
language plpgsql security definer set search_path = '' as $$
declare
  v_staff text := support.who(p_session);
begin
  if not exists (select 1 from support.log l where l.staff_email = v_staff and l.company_id = p_company
                    and l.action = 'looked_at' and l.at > now() - interval '8 hours') then
    perform support.refuse('Open the workspace first');
  end if;
  return query
    select a.occurred_at, a.actor_user_id, a.action, a.actor_ip, support.plain(a.before), support.plain(a.after) from public.audit_log a
     where a.company_id = p_company and (p_before is null or a.occurred_at < p_before)
       -- What a customer paid or owes is none of our business.
       and not coalesce(a.before ? 'amount_cents' or a.after ? 'amount_cents', false)
     order by a.occurred_at desc limit 100;
end $$;

-- `p_again` is a page that loads itself again.
create function support.request(p_session text, p_request uuid, p_again boolean) returns jsonb
language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  v_staff text := support.who(p_session, case when p_again then 'look' else 'use' end);
  q support.requests;
begin
  select * into q from support.requests r where r.id = p_request;
  if q.id is null then perform support.refuse('There is no such request'); end if;
  return to_jsonb(q) || jsonb_build_object(
    'company_name', (select c.name from public.companies c where c.id = q.company_id),
    'timezone', (select c.timezone from public.companies c where c.id = q.company_id),
    'person', (select p.display_name from public.profiles p where p.user_id = q.user_id),
    'is_closed', (select c.deleted_at is not null from public.companies c where c.id = q.company_id),
    'person_second_step', exists (select 1 from support.old_second_step(q, q.user_id)),
    'old_email', support.email_at(q.user_id, support.before(q)),
    'old_email_lost', support.old_email_lost(q),
    'return_address', support.return_address(q),
    'proofs', (select coalesce(jsonb_agg(jsonb_build_object('kind', p.kind, 'strong', p.strong, 'made_at', p.made_at,
                 'recorded_by', p.recorded_by) order by p.made_at), '[]') from support.proofs p where p.request_id = q.id),
    'objections', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'email', o.email, 'made_at', o.made_at,
                 'is_old', o.is_old, 'cleared_at', o.cleared_at,
                 'said', case when o.recorded_by is not null then (select l.reason from support.log l where l.company_id = q.company_id and l.action = 'asked_them'
                            and l.details->>'to' = o.email and l.details->>'answer' = 'no' order by l.at desc limit 1) end, 'why_not_clear', support.why_not_clear(q, o, v_staff)) order by o.made_at), '[]') from support.objections o where o.request_id = q.id),
    'could_vouch', (select coalesce(jsonb_agg(jsonb_build_object('user_id', w.user_id, 'name', p.display_name, 'email', u.email,
                 'second_step', exists (select 1 from support.old_second_step(q, w.user_id)),
                 'no_email', support.no_email_at(q, lower(u.email::text))) order by support.no_email_at(q, lower(u.email::text)), u.email), '[]')
                 from public.workspace_leaders w join auth.users u on u.id = w.user_id
                 left join public.profiles p on p.user_id = w.user_id
                where w.company_id = q.company_id and w.user_id <> q.user_id and support.led_before(q, w.user_id)
                  and support.is_address(u.email::text)
                  -- Who says no to this one is asked no more. When somebody said it on the phone, maybe it wasn't them.
                  and not exists (select 1 from support.objections o where o.request_id = q.id and o.cleared_at is null and o.email = lower(u.email::text)
                                     and o.made_at >= q.created_at and o.recorded_by is null)),
    'team', (select coalesce(jsonb_agg(jsonb_build_object('user_id', m.user_id, 'name', p.display_name, 'email', u.email, 'role', m.role)
                 order by m.deactivated_at is not null, m.role, m.created_at), '[]')
                 from public.company_members m join auth.users u on u.id = m.user_id
                 left join public.profiles p on p.user_id = m.user_id where m.company_id = q.company_id),
    'log', (select coalesce(jsonb_agg(jsonb_build_object('at', l.at, 'by', l.staff_email, 'action', l.action, 'reason', l.reason,
                 'details', l.details) order by l.id desc), '[]') from support.log l where l.request_id = q.id),
    -- Proofs that can't exist aren't offered.
    'has_paid', (select c.subscription_status <> 'incomplete' from public.companies c where c.id = q.company_id),
    'has_number', exists (select 1 from public.phone_numbers n where n.company_id = q.company_id and n.status = 'active'),
    'not_reached', support.unasked(q),
    'from_before', (select coalesce(jsonb_agg(a.email order by a.email), '[]') from support.addresses(q) a
                 where (a.is_old or a.email = any (q.settled))
                   and not support.says_no(q, a.email, true)),
    'payments_changed', exists (select 1 from public.audit_log a where a.company_id = q.company_id and a.occurred_at >= q.broke_in_at
                 and a.action = 'payments.account_connected')
       and not exists (select 1 from restore.runs r where r.id = q.run_id and r.state = 'applied'),
    'files', (select jsonb_build_object('found', w.details->'found', 'lost', w.details->'lost', 'done', w.done_at is not null)
                from support.work w where w.request_id = q.id and w.kind = 'files' order by w.id desc limit 1),
    'plan_ended', (select c.subscription_status in ('canceled', 'unpaid', 'incomplete_expired') from public.companies c where c.id = q.company_id),
    'proved', support.proved(q), 'free_at', support.free_at(q),
    'why_not_restore', support.why_not_restore(q), 'why_not_give_back', support.why_not_give_back(q),
    'run', (select jsonb_build_object('id', r.id, 'state', r.state, 'back_to', r.back_to, 'counts', r.counts,
                 'problem', r.problem, 'working', r.working_since is not null, 'approved_at', r.approved_at,
                 'applied_at', r.applied_at, 'undo_asked_at', r.undo_asked_at, 'undone_at', r.undone_at,
                 'unsure_too', r.unsure_too, 'erasures_asked', r.erasures_asked,
                 'names', (select jsonb_object_agg(t.name, t.why) from restore.tables t where r.counts ? t.name),
                 'team', (select coalesce(jsonb_agg(to_jsonb(t) || jsonb_build_object('name', p.display_name)), '[]')
                            from restore.team_after(r.id) t left join public.profiles p on p.user_id = t.user_id))
              from restore.runs r where r.id = q.run_id));
end $$;

-- ---------------------------------------------------------------------------
-- 8. Doing
-- ---------------------------------------------------------------------------
-- The request somebody works on, held until the end of the step.
-- A day that we can look back to, when they already ran it.
create function support.check_day(p_company uuid, p_user uuid, p_day timestamptz, p_from timestamptz) returns void
language plpgsql set search_path = '' as $$
begin
  if p_day is null or p_day > p_from or not support.led_then(p_company, p_user, p_day)
     or not exists (select 1 from auth.users u where u.id = p_user and u.created_at <= p_day) then
    perform support.refuse('They didn''t run this workspace before that day');
  end if;
  if p_day < p_from - interval '90 days' then perform support.refuse('We can look back 90 days at most'); end if;
end $$;

create function support.take_up(p_request uuid) returns support.requests
language plpgsql set search_path = '' as $$
declare
  q support.requests;
begin
  select * into q from support.requests r where r.id = p_request for update;
  if q.id is null then perform support.refuse('There is no such request'); end if;
  return q;
end $$;

create function support.mail(p_request uuid, p_template text, p_email text, p_user uuid, p_locale text, p_link text default null, p_is_old boolean default false)
returns void
language sql set search_path = '' as $$
  insert into support.work (request_id, kind, details)
  values (p_request, 'email', jsonb_strip_nulls(jsonb_build_object(
    'template', p_template, 'to', p_email, 'user_id', p_user, 'locale', p_locale, 'link', p_link,
    'is_old', case when p_is_old then true end)));
$$;

-- The time for objecting starts when the workspace is locked and everybody was told.
create function support.settle_told(p_request uuid) returns void
language sql set search_path = '' as $$
  update support.requests q set told_at = now()
   where q.id = p_request and q.told_at is null and q.locked_at is not null
     and not exists (select 1 from support.work w where w.request_id = q.id and w.done_at is null
                        and w.details->>'template' in ('asked', 'alert_asked', 'objection_cleared', 'alert_cleared'));
$$;

-- Tells everybody who wasn't told yet, or the ones from before once more. Until the workspace is
-- locked, only the ones from before hear of it, because another one may be whoever got in.
create function support.tell(p_request support.requests, p_again boolean) returns void
language sql set search_path = '' as $$
  select support.mail(p_request.id, 'asked', a.email, a.user_id, a.locale, 'object', a.is_old) from support.addresses(p_request) a
   where (a.is_old or a.email = p_request.asked_from or p_request.locked_at is not null)
     and ((p_again and (a.is_old or a.email = any (p_request.settled))) or not exists (select 1 from support.work w
                       where w.request_id = p_request.id and w.details->>'template' = 'asked' and w.details->>'to' = a.email));
  select support.settle_told(p_request.id);
$$;

-- The link that shows whether they read the emails at the address they want.
create function support.try_new_address(p_request support.requests) returns void
language sql set search_path = '' as $$
  select support.mail(p_request.id, 'email', p_request.new_email, p_request.user_id,
                      (select p.locale from public.profiles p where p.user_id = p_request.user_id), 'email')
   where p_request.new_email is not null and p_request.new_email_read_at is null;
$$;

-- Somebody says an account was theirs. Whoever ran it before hears it at once.
create function support.ask(
  p_session text, p_company uuid, p_user uuid, p_asked_from text, p_new_email text,
  p_broke_in_at timestamptz, p_reason text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_staff text := support.who(p_session);
  q support.requests;
begin
  if p_asked_from !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or p_new_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    perform support.refuse('That isn''t an email address');
  end if;
  if exists (select 1 from public.companies c where c.id = p_company and c.purged_at is not null) then
    perform support.refuse('This workspace was erased for good');
  end if;
  if exists (select 1 from support.requests r where r.company_id = p_company and r.state = 'open') then
    perform support.refuse('There is a request for this workspace already');
  end if;
  -- Only somebody who ran it before can get it back.
  perform support.check_day(p_company, p_user, least(p_broke_in_at, now()), now());
  insert into support.requests (company_id, user_id, asked_from, new_email, broke_in_at, taken_over, settled, owned_it, created_by)
  values (p_company, p_user, lower(btrim(p_asked_from)), nullif(lower(btrim(p_new_email)), ''), least(p_broke_in_at, now()),
          array[p_user], support.settled_now(p_company, p_user),
          exists (select 1 from public.companies c where c.id = p_company and c.owner_user_id = p_user), v_staff)
  returning * into q;
  -- What somebody from before said about the last request, and nobody settled, counts here too.
  insert into support.objections (request_id, email, is_old, made_at, recorded_by)
  select q.id, x.email, true, x.made_at, x.recorded_by from (
    select distinct on (o.email) o.* from support.objections o join support.requests r on r.id = o.request_id
     where r.company_id = p_company and r.state = 'dropped' and r.created_at > now() - interval '30 days' and o.is_old
     order by o.email, r.created_at desc, o.cleared_at is not null, o.made_at desc) x
   where x.cleared_at is null;
  perform support.note(v_staff, p_company, q.id, 'asked', p_reason);
  -- The address they had is no other one.
  update support.requests r set new_email = null where r.id = q.id and r.new_email = support.email_at(p_user, support.before(q));
  select * into q from support.requests r where r.id = q.id;
  perform support.tell(q, false);
  perform support.try_new_address(q);
  perform support.mail(q.id, 'alert_asked', null, null, null, 'object');
  return q.id;
end $$;

-- These may sign in again, unless another workspace of theirs is still locked.
create function support.let_in(p_request uuid, p_users uuid[]) returns void
language sql set search_path = '' as $$
  update auth.users u set banned_until = null, updated_at = now()
   where u.id = any (p_users) and u.banned_until > now() + interval '9 years'
     and support.is_address(u.email::text)
     and not exists (select 1 from support.requests o where o.id <> p_request and o.state = 'open' and o.locked_at is not null
                        and u.id = any (o.taken_over));
$$;

-- Changes what we know: when it began, whose sign-ins were taken, which address they use now.
-- A day or a list that is null stays as it is. Once the records are back both have to.
create function support.correct(
  p_session text, p_request uuid, p_broke_in_at timestamptz, p_taken_over uuid[], p_new_email text,
  p_second_step_lost boolean, p_reason text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_staff text := support.who(p_session, 'fresh');
  q support.requests := support.take_up(p_request);
  n support.requests := q;
  v_new text := nullif(lower(btrim(p_new_email)), '');
  v_changed boolean;
  v_is_back boolean := exists (select 1 from restore.runs r where r.id = q.run_id and r.state = 'applied');
begin
  if q.state <> 'open' then perform support.refuse('This request is closed'); end if;
  if (v_is_back and (p_broke_in_at is not null or p_taken_over is not null))
     or exists (select 1 from restore.runs r where r.id = q.run_id and (r.working_since is not null or r.undo_asked_at is not null and r.state = 'applied')) then
    perform support.refuse('The records came back already. Take that back first');
  end if;
  p_broke_in_at := coalesce(p_broke_in_at, q.broke_in_at);
  p_taken_over := coalesce(p_taken_over, q.taken_over);
  if v_new !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then perform support.refuse('That isn''t an email address'); end if;
  if exists (select 1 from unnest(p_taken_over) t (id)
              where not exists (select 1 from public.company_members m where m.company_id = q.company_id and m.user_id = t.id)) then
    perform support.refuse('Somebody in that list isn''t in this workspace');
  end if;
  if p_broke_in_at is distinct from q.broke_in_at then
    perform support.check_day(q.company_id, q.user_id, p_broke_in_at, q.created_at);
  end if;
  n.broke_in_at := p_broke_in_at;
  if v_new = support.email_at(q.user_id, support.before(n)) then v_new := null; end if;
  v_changed := v_new is distinct from q.new_email;
  -- What was proved or approved was about the other day. What we wrote down ourselves stays.
  if p_broke_in_at is distinct from q.broke_in_at then
    delete from support.proofs p where p.request_id = q.id and p.recorded_by is null;
    update support.links l set used_at = now() where l.request_id = q.id and l.kind <> 'object' and l.used_at is null;
  end if;
  delete from support.proofs p where p.request_id = q.id and p.kind = 'colleague' and p.user_id = any (p_taken_over);
  if q.run_id is not null then
    perform restore.drop(r.id) from restore.runs r where r.id = q.run_id and r.state in ('reading', 'compared');
  end if;
  update support.requests r
     set broke_in_at = p_broke_in_at, taken_over = (select array_agg(distinct x) from unnest(p_taken_over || q.user_id) x),
         new_email = v_new, new_email_read_at = case when v_new = r.new_email then r.new_email_read_at end, second_step_lost = p_second_step_lost,
         run_id = case when v_is_back then r.run_id end,
         -- Another address gets its own time for objecting.
         told_at = case when v_new is distinct from q.new_email then null else r.told_at end
   where r.id = q.id returning * into q;
  if q.locked_at is not null then
    perform support.keep_out(q);
    perform support.let_in(q.id, array(select x from unnest(n.taken_over) x where x <> all (q.taken_over)));
  end if;
  perform support.note(v_staff, q.company_id, q.id, 'corrected', p_reason);
  perform support.tell(q, v_changed);
  if v_changed then perform support.try_new_address(q); end if;
end $$;

-- Sends the link that proves the old address, or the one that asks a colleague.
create function support.send_link(p_session text, p_request uuid, p_kind text, p_user uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_staff text := support.who(p_session);
  q support.requests := support.take_up(p_request);
  v_email text;
begin
  if q.state <> 'open' then perform support.refuse('This request is closed'); end if;
  if p_kind = 'new' then
    if q.new_email is null or q.new_email_read_at is not null then perform support.refuse('There is no new address to try'); end if;
  elsif p_kind = 'email' then
    p_user := q.user_id;
  elsif p_kind is distinct from 'colleague' or p_user = q.user_id or not support.led_before(q, p_user) then
    perform support.refuse('They didn''t run this workspace a week before the trouble');
  end if;
  v_email := support.email_at(p_user, support.before(q));
  if p_kind <> 'new' and v_email is null then perform support.refuse('We don''t know their old address any more'); end if;
  if (select count(*) from support.log l where l.request_id = q.id and l.action = 'link_sent'
         and l.at > now() - interval '1 day') >= 5 then
    perform support.refuse('Five of these went out today');
  end if;
  if p_kind = 'new' then
    perform support.try_new_address(q);
  else
    perform support.mail(q.id, p_kind, v_email, p_user, p.locale, p_kind, true)
       from auth.users u left join public.profiles p on p.user_id = u.id where u.id = p_user;
  end if;
  perform support.note(v_staff, q.company_id, q.id, 'link_sent', p_reason, jsonb_build_object('kind', p_kind));
end $$;

-- The two proofs that a person checks by hand.
create function support.record_proof(p_session text, p_request uuid, p_kind text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_staff text := support.who(p_session);
  q support.requests := support.take_up(p_request);
begin
  if q.state <> 'open' then perform support.refuse('This request is closed'); end if;
  if p_kind is null or p_kind not in ('card', 'number') then perform support.refuse('That proof isn''t made by hand'); end if;
  insert into support.proofs (request_id, kind, recorded_by) values (q.id, p_kind, v_staff) on conflict do nothing;
  perform support.note(v_staff, q.company_id, q.id, 'proof', p_reason, jsonb_build_object('kind', p_kind));
end $$;

-- What somebody said whom no email reaches, or how we tried. A no counts like one by email.
create function support.record_answer(p_session text, p_request uuid, p_email text, p_answer text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_staff text := support.who(p_session);
  q support.requests := support.take_up(p_request);
begin
  if q.state <> 'open' then perform support.refuse('This request is closed'); end if;
  if p_answer is null or p_answer not in ('fine', 'not_reached', 'no') then perform support.refuse('Pick what they said'); end if;
  -- A no counts at any time, whatever they said before.
  if p_answer = 'no' then
    if p_email is null or p_email <> all (support.unasked(q))
       and not exists (select 1 from support.addresses(q) a where a.email = p_email and (a.is_old or a.email = any (q.settled))) then
      perform support.refuse('They didn''t run this workspace before that day');
    end if;
    if support.says_no(q, p_email, true) then perform support.refuse('Their no is written down already'); end if;
    -- They said it by email or about the last request, and say it again.
    update support.objections o set made_at = now(), recorded_by = v_staff where o.request_id = q.id and o.email = p_email and o.cleared_at is null;
    if not found then insert into support.objections (request_id, email, is_old, recorded_by) values (q.id, p_email, true, v_staff); end if;
    -- Maybe it was somebody else on the phone.
    perform support.mail(q.id, 'no_written_down', a.email, a.user_id, a.locale) from support.addresses(q) a
      where a.email = p_email and a.email <> all (support.unasked(q)) and a.user_id is distinct from q.user_id;
  elsif p_email is null or p_email <> all (support.unasked(q)) then
    perform support.refuse('Nobody has to ask them');
  end if;
  perform support.note(v_staff, q.company_id, q.id, 'asked_them', p_reason, jsonb_build_object('to', p_email, 'answer', p_answer));
  if p_answer = 'no' then perform support.mail(q.id, 'alert_objected', null, null, null);
  else perform support.mail(q.id, 'alert_answered', null, null, null, 'object'); end if;
end $$;

-- Everybody is out, and whoever's sign-in was taken can't sign in anywhere.
create function support.keep_out(p_request support.requests) returns void
language plpgsql set search_path = '' as $$
declare
  v_lines text[];
begin
  update public.company_members m set signed_out_before = clock_timestamp() where m.company_id = p_request.company_id;
  update auth.users u set banned_until = now() + interval '10 years', updated_at = now()
   where u.id = any (p_request.taken_over) and not coalesce(u.banned_until > now() + interval '9 years', false);
  delete from auth.sessions s where s.user_id = any (p_request.taken_over);
  delete from public.account_deletions d where d.user_id = any (p_request.taken_over);
  -- Nobody is offered the workspace, and nobody takes it over.
  update public.ownership_transfers t set canceled_at = now()
   where t.company_id = p_request.company_id and t.accepted_at is null and t.declined_at is null and t.canceled_at is null;
  with gone as (delete from public.member_telephony_credentials t where t.company_id = p_request.company_id returning t.telnyx_credential_id)
  select array_agg(g.telnyx_credential_id) into v_lines from gone g where g.telnyx_credential_id is not null;
  if v_lines is not null then
    insert into support.work (request_id, kind, details) values (p_request.id, 'lines', jsonb_build_object('ids', v_lines));
  end if;
end $$;

create function support.lock(p_session text, p_request uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_staff text := support.who(p_session, 'fresh');
  q support.requests := support.take_up(p_request);
  v_again boolean := q.state = 'given_back';
begin
  if q.state = 'dropped' or q.given_back_at < now() - interval '7 days' then perform support.refuse('This request is closed'); end if;
  if q.state = 'open' and q.locked_at is not null then return; end if;
  if not exists (select 1 from support.proofs p where p.request_id = q.id) then perform support.refuse('One proof is needed first'); end if;
  if (select count(*) from support.log l where l.staff_email = v_staff and l.action = 'locked' and l.at > now() - interval '1 day') >= 5 then
    perform support.refuse('You locked five workspaces today, and that is the most');
  end if;
  update public.companies c set locked_at = now(), updated_at = now() where c.id = q.company_id and c.purged_at is null;
  if not found then perform support.refuse('This workspace was erased for good'); end if;
  -- One that was given back in the last seven days is taken up again, to take the records back.
  update support.requests r set state = 'open', given_back_at = null, locked_at = now(),
         told_at = case when v_again then null else r.told_at end
   where r.id = q.id returning * into q;
  perform support.keep_out(q);
  perform support.tell(q, v_again);
  perform support.note(v_staff, q.company_id, q.id, 'locked', p_reason);
end $$;

-- When an objection came from us or from somebody who ran the workspace before, one of us can't
-- set it aside alone without a third proof.
create function support.why_not_clear(p_request support.requests, p_objection support.objections, p_staff text) returns text
language sql stable set search_path = '' as $$
  select 'This came from somebody who ran it before. It takes a third proof, or somebody else in support'
   where p_objection.is_old
     -- We wrote it down, and then they signed in and said yes.
     and not (p_objection.recorded_by is not null and not p_objection.by_link and exists (select 1 from support.log l where l.request_id = p_request.id
                and l.action = 'said_yes' and l.details->>'to' = p_objection.email and l.at >= p_objection.made_at))
     and (p_staff = p_request.created_by
          or exists (select 1 from support.proofs p where p.request_id = p_request.id and p.recorded_by = p_staff))
     -- An address that is only in use since the trouble doesn't outweigh that.
     and not (support.surely_them(p_request) and p_objection.email <> 'support'
              and not exists (select 1 from support.addresses(p_request) a where a.is_old and a.email = p_objection.email))
     and not ((select count(*) from support.proofs p where p.request_id = p_request.id) >= 3
              and exists (select 1 from support.proofs p where p.request_id = p_request.id and (p.kind = 'second_step'
                -- The link at the address they had says nothing against the same person on the phone.
                or p.kind = 'email' and not (p_objection.recorded_by is not null
                     and exists (select 1 from support.addresses(p_request) a where a.email = p_objection.email and a.user_id = p_request.user_id)))));
$$;

-- Somebody looked into an objection, and it came from whoever got in. They hear of it, may
-- object again, and the time for that starts over.
create function support.clear_objection(p_session text, p_objection uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_staff text := support.who(p_session, 'fresh');
  q support.requests;
  o support.objections;
begin
  select r.* into q from support.requests r join support.objections x on x.request_id = r.id where x.id = p_objection for update of r;
  select * into o from support.objections x where x.id = p_objection and x.cleared_at is null;
  if o.id is null then perform support.refuse('There is no such objection'); end if;
  if support.why_not_clear(q, o, v_staff) is not null then perform support.refuse(support.why_not_clear(q, o, v_staff)); end if;
  update support.objections x set cleared_at = now(), cleared_by = v_staff where x.id = o.id;
  perform support.note(v_staff, q.company_id, q.id, 'objection_cleared', p_reason, jsonb_build_object('objection', p_objection));
  perform support.mail(q.id, 'alert_cleared', null, null, null, 'object');
  if o.is_old then
    update support.requests r set told_at = null where r.id = q.id;
    perform support.mail(q.id, 'objection_cleared', a.email, a.user_id, a.locale, 'object', true)
       from support.addresses(q) a where a.email = o.email;
  end if;
end $$;

-- Starts reading an older copy. The portal then starts the state machine with the answer.
create function support.preview(p_session text, p_request uuid, p_back_to timestamptz, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_staff text := support.who(p_session);
  q support.requests := support.take_up(p_request);
  v_run uuid;
begin
  perform support.refuse(w) from support.why_not_restore(q) w where w is not null;
  if p_back_to > q.broke_in_at then perform support.refuse('Pick a minute from before the trouble'); end if;
  if exists (select 1 from restore.runs r where r.id = q.run_id and r.state = 'applied') then
    perform support.refuse('The records came back already. Take that back first');
  end if;
  perform restore.drop(r.id) from restore.runs r where r.id = q.run_id and r.state in ('reading', 'compared');
  v_run := restore.start(q.company_id, p_back_to, q.broke_in_at, q.locked_at, q.taken_over);
  update support.requests r set run_id = v_run where r.id = q.id;
  perform support.note(v_staff, q.company_id, q.id, 'preview', p_reason, jsonb_build_object('run', v_run, 'back_to', p_back_to));
  return v_run;
end $$;

-- The run of a request, for a step that goes on with it.
create function support.run_of(p_request support.requests) returns uuid
language plpgsql set search_path = '' as $$
begin
  perform support.refuse(w) from support.why_not_restore(p_request) w where w is not null;
  if p_request.run_id is null then perform support.refuse('There is no preview yet'); end if;
  return p_request.run_id;
end $$;

-- Which customers the owner erased themselves since. Answers the ones we can't find.
create function support.erased_by_owner(p_session text, p_request uuid, p_who text[], p_reason text) returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  v_staff text := support.who(p_session);
  q support.requests := support.take_up(p_request);
  v_missing text[] := restore.erased_by_owner(support.run_of(q), p_who);
begin
  -- Without numbers nobody can approve it before it was compared again.
  if v_missing = '{}' then update restore.runs r set counts = null where r.id = q.run_id; end if;
  perform support.note(v_staff, q.company_id, q.id, 'erasures_asked', p_reason, jsonb_build_object('how_many', cardinality(p_who)));
  return v_missing;
end $$;

-- Use the old values of what we can't tell who changed.
create function support.use_old_values(p_session text, p_request uuid, p_use boolean, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_staff text := support.who(p_session);
  q support.requests := support.take_up(p_request);
  v_run uuid := support.run_of(q);
begin
  update restore.runs r set unsure_too = p_use, approved_at = null, counts = null where r.id = v_run and r.state = 'compared' and r.working_since is null;
  if not found then perform support.refuse('Wait until the preview is ready'); end if;
  perform support.note(v_staff, q.company_id, q.id, 'old_values', p_reason, jsonb_build_object('use', p_use));
  return v_run;
end $$;

create function support.approve(p_session text, p_request uuid, p_counts jsonb, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_staff text := support.who(p_session, 'fresh');
  q support.requests := support.take_up(p_request);
  v_run uuid := support.run_of(q);
begin
  perform restore.approve(v_run, p_counts);
  perform support.note(v_staff, q.company_id, q.id, 'restored', p_reason, jsonb_build_object('run', v_run));
  return v_run;
end $$;

-- The workspace is locked again before anything is taken back.
-- This needs no proof, and an objection doesn't stop it: whoever objected may be right.
create function support.take_back(p_session text, p_request uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_staff text := support.who(p_session, 'fresh');
  q support.requests := support.take_up(p_request);
  v_run uuid := q.run_id;
begin
  if q.state <> 'open' then perform support.refuse('This request is closed'); end if;
  if q.locked_at is null then perform support.refuse('Lock the account first'); end if;
  update restore.runs r set undo_asked_at = now() where r.id = v_run and r.state = 'applied' and r.undo_asked_at is null;
  if not found then perform support.refuse('There is nothing to take back'); end if;
  perform support.note(v_staff, q.company_id, q.id, 'taken_back', p_reason, jsonb_build_object('run', v_run));
  return v_run;
end $$;

-- The workspace opens again, and its people sign in anew.
create function support.open_up(p_request support.requests) returns void
language plpgsql set search_path = '' as $$
begin
  update public.companies c
     set locked_at = null, updated_at = now(),
         -- What was about to be erased waits as long as it was locked, and a week at least.
         purge_after = case when c.purge_after is not null and c.purged_at is null
                            then greatest(c.purge_after + (now() - p_request.locked_at), now() + interval '7 days') end
   where c.id = p_request.company_id and c.locked_at is not null;
  update public.company_members m set signed_out_before = clock_timestamp() where m.company_id = p_request.company_id;
  perform support.let_in(p_request.id, p_request.taken_over);
end $$;

-- Whether somebody can have this address. An account that nobody confirmed or uses gives way.
create function support.make_room(p_email text, p_user uuid) returns boolean
language plpgsql set search_path = '' as $$
begin
  delete from auth.users u where lower(u.email::text) = p_email and u.id <> p_user and u.email_confirmed_at is null
     and not exists (select 1 from public.company_members m where m.user_id = u.id);
  return not exists (select 1 from auth.users u where lower(u.email::text) = p_email and u.id <> p_user);
end $$;

-- One person's sign-in as it was before the trouble: their address, no password, nothing
-- that was added since.
create function support.clean_sign_in(p_user uuid, p_email text, p_before timestamptz, p_drop_second_step boolean) returns void
language plpgsql set search_path = '' as $$
declare
  u auth.users;
  v_moved boolean;
  v_old text := support.email_at(p_user, p_before);
begin
  select * into u from auth.users a where a.id = p_user for update;
  v_moved := lower(u.email::text) is distinct from p_email;
  update auth.users a
     set email = p_email, email_confirmed_at = coalesce(a.email_confirmed_at, now()), email_change = '', encrypted_password = '',
         banned_until = null, deleted_at = null, updated_at = now()
   where a.id = p_user;
  delete from auth.identities i where i.user_id = p_user and (i.created_at > p_before or (i.provider = 'email' and v_moved));
  delete from auth.mfa_factors f where f.user_id = p_user and (p_drop_second_step or f.created_at > p_before);
  delete from public.mfa_recovery_codes r where r.user_id = p_user
     and (r.created_at > p_before or not public.user_has_verified_mfa(p_user));
  update public.sign_in_proofs p set proved_at = null where p.user_id = p_user;
  delete from auth.sessions s where s.user_id = p_user;
  delete from sign_in.codes c where c.user_id = p_user;
  delete from sign_in.trips t where t.user_id = p_user;
  delete from sign_in.places l where l.user_id = p_user;
  -- The address of whoever got in isn't one of theirs.
  delete from public.former_sign_in_emails f where f.user_id = p_user and f.replaced_at > p_before;
  -- The one they had then stays, so that they can still prove it was theirs.
  if v_old is distinct from p_email and v_old is not null then
    insert into public.former_sign_in_emails (user_id, email, replaced_at) values (p_user, v_old, now()) on conflict do nothing;
  end if;
  delete from public.account_deletions d where d.user_id = p_user;
end $$;

-- Whoever joined since a moment, and whoever's sign-in was taken, comes back when the owner says
-- so. Whoever leads it only since then doesn't any more, and keys, apps and webhooks from then end.
create function support.send_away(p_request support.requests, p_since timestamptz, p_taken_over uuid[]) returns jsonb
language plpgsql set search_path = '' as $$
begin
  update public.company_members m set deactivated_at = now()
   where m.company_id = p_request.company_id and m.user_id <> p_request.user_id and m.deactivated_at is null
     and (m.user_id = any (p_taken_over) or greatest(m.created_at, m.rejoined_at) > p_since);
  update public.companies c set backup_owner_user_id = null, updated_at = now()
   where c.id = p_request.company_id and c.backup_owner_user_id is not null
     and (c.backup_owner_user_id = any (p_taken_over) or not support.led_at(c.id, c.backup_owner_user_id, p_since));
  update public.company_members m set role = 'member'
   where m.company_id = p_request.company_id and m.user_id <> p_request.user_id and m.role in ('owner', 'admin')
     and not support.led_at(m.company_id, m.user_id, p_since);
  return public.end_ways_in_since(p_request.company_id, p_since);
end $$;

create function support.give_back(p_session text, p_request uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_staff text := support.who(p_session, 'fresh');
  q support.requests := support.take_up(p_request);
  v_email text := support.return_address(q);
  v_before timestamptz := support.before(q);
  v_ended jsonb;
  v_user uuid;
  v_now text;
  v_then text;
  v_stuck uuid[] := '{}';
  v_sure boolean := support.surely_them(q);
begin
  perform support.refuse(w) from support.why_not_give_back(q) w where w is not null;

  -- No link from before this counts any more, and none goes out.
  update support.links l set expires_at = now() where l.request_id = q.id and l.expires_at > now();
  update support.work w set done_at = now() where w.request_id = q.id and w.kind = 'email' and w.done_at is null
     and w.details->>'template' not like 'alert%';
  -- Before their own address changes, because that is how we know the old ones.
  -- Nobody but the person has both the old address and the old second step, so then only who ran
  -- it before can still stop it.
  perform support.mail(q.id, 'given_back_told', a.email, a.user_id, a.locale, case when a.is_old or not v_sure then 'object' end, a.is_old)
     from support.addresses(q) a where (a.is_old or a.email = any (q.settled)) and a.email <> v_email;
  perform support.mail(q.id, 'alert_given_back', null, null, null, 'object');

  update support.requests r set address_before = coalesce(r.address_before, (select lower(u.email::text) from auth.users u where u.id = q.user_id)),
         first_given_at = coalesce(r.first_given_at, now())
   where r.id = q.id;
  foreach v_user in array q.taken_over loop
    v_now := (select lower(u.email::text) from auth.users u where u.id = v_user);
    v_then := case when v_user = q.user_id then v_email else coalesce(support.email_at(v_user, v_before), v_now) end;
    if support.make_room(v_then, v_user) then
      perform support.clean_sign_in(v_user, v_then, v_before, v_user = q.user_id and q.second_step_lost);
    else
      -- Somebody else uses the address they had, so nobody signs in with the one from since then.
      v_stuck := v_stuck || v_user;
      perform support.clean_sign_in(v_user, v_now, v_before, false);
    end if;
  end loop;
  v_ended := support.send_away(q, q.broke_in_at, q.taken_over);

  perform support.open_up(q);
  update auth.users u set banned_until = now() + interval '10 years' where u.id = any (v_stuck);
  update support.requests r set state = 'given_back', given_back_at = now() where r.id = q.id;
  perform support.mail(q.id, 'given_back', v_email, q.user_id, (select p.locale from public.profiles p where p.user_id = q.user_id));
  perform support.note(v_staff, q.company_id, q.id, 'given_back', p_reason, jsonb_build_object('ended', v_ended, 'proved', support.proved(q)));
end $$;

-- It wasn't their account, or nothing was wrong. Whoever has it now keeps it.
-- After we gave it back wrongly, the person's sign-in goes back to the address it had.
create function support.drop_request(p_session text, p_request uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_staff text := support.who(p_session, 'fresh');
  q support.requests := support.take_up(p_request);
  v_wrong text := (select lower(u.email::text) from auth.users u where u.id = q.user_id);
  v_had text := support.email_at(q.user_id, support.before(q));
begin
  if q.state <> 'open' then perform support.refuse('This request is closed'); end if;
  if exists (select 1 from restore.runs r where r.id = q.run_id and (r.state = 'applied' or r.working_since is not null)) then
    perform support.refuse('The records came back already. Take that back first');
  end if;
  perform restore.drop(r.id) from restore.runs r where r.id = q.run_id and r.state in ('reading', 'compared');
  -- What hasn't gone out yet says something that is over.
  delete from support.work w where w.request_id = q.id and w.kind = 'email' and w.done_at is null and w.details ? 'to';
  if q.address_before is not null then
    if not support.make_room(q.address_before, q.user_id) then
      perform support.refuse('The address they had has another account now. Write down another one and give it back to them');
    end if;
    perform support.clean_sign_in(q.user_id, q.address_before, q.first_given_at, false);
    -- It was theirs when we gave it away, and whatever came in since then goes.
    if not exists (select 1 from public.companies c where c.id = q.company_id and c.owner_user_id = q.user_id) then
      update public.company_members m set deactivated_at = null where m.company_id = q.company_id and m.user_id = q.user_id;
      perform public.apply_ownership(q.company_id, q.user_id);
    end if;
    perform support.send_away(q, q.first_given_at, '{}');
    -- What they signed in with meanwhile was theirs until the trouble, or never.
    update public.former_sign_in_emails f set replaced_at = q.broke_in_at where f.user_id = q.user_id and lower(f.email) = v_wrong and v_wrong = v_had;
    delete from public.former_sign_in_emails f where f.user_id = q.user_id and lower(f.email) = v_wrong and v_wrong is distinct from v_had;
    update support.links l set expires_at = now() where l.request_id = q.id and l.expires_at > now();
    update support.requests r set new_email = r.address_before where r.id = q.id;
    if support.is_address(q.address_before) then
      perform support.mail(q.id, 'given_back', q.address_before, q.user_id, (select p.locale from public.profiles p where p.user_id = q.user_id));
    else
      -- It was a deleted account, and is one again.
      update auth.users u set banned_until = now() + interval '100 years' where u.id = q.user_id;
    end if;
  end if;
  if q.locked_at is not null then
    perform support.open_up(q);
  else
    update public.companies c set purge_after = greatest(c.purge_after, now() + interval '7 days')
     where c.id = q.company_id and c.purge_after is not null and c.purged_at is null;
  end if;
  update support.requests r set state = 'dropped' where r.id = q.id;
  -- Only to whom we told anything.
  perform support.mail(q.id, 'dropped', a.email, a.user_id, a.locale) from support.addresses(q) a
    where exists (select 1 from support.work w where w.request_id = q.id and w.details->>'template' = 'asked' and w.details->>'to' = a.email)
      and a.email is distinct from q.address_before;
  perform support.note(v_staff, q.company_id, q.id, case when q.locked_at is null then 'dropped' else 'unlocked' end, p_reason);
end $$;

-- ---------------------------------------------------------------------------
-- 9. The pages behind the emails, and the server's part
-- ---------------------------------------------------------------------------
-- What a link still does. An objection also counts for a week after the workspace was given
-- back. Somebody whose objection was set aside can't make another one, unless they ran the
-- workspace before. They have three.
create function support.live_link(p_token_hash text) returns support.links
language sql stable set search_path = '' as $$
  select l.* from support.links l join support.requests q on q.id = l.request_id
   where l.token_hash = p_token_hash and l.expires_at > now()
     and (q.state = 'open' or (l.kind = 'object' and q.state = 'given_back' and q.given_back_at > now() - interval '7 days'))
     and (l.kind = 'email' or coalesce(
           (select bool_or(o.cleared_at is null) or (bool_or(o.is_old) and count(*) filter (where o.recorded_by is null) < 3)
              from support.objections o where o.request_id = q.id and o.email = l.email), true));
$$;

create function support.objected_with(l support.links) returns boolean
language sql stable set search_path = '' as $$
  select support.says_no(q, l.email, false) from support.requests q where q.id = l.request_id;
$$;

-- Somebody says yes to this request who said no to the one before it. What they said on the
-- phone stays until one of us settles it, because whoever reads their emails may press a link.
create function support.take_back_no(p_request support.requests, p_email text, p_signed_in boolean) returns void
language plpgsql set search_path = '' as $$
begin
  update support.objections o set cleared_at = now()
   where o.request_id = p_request.id and o.email = p_email and o.cleared_at is null and o.recorded_by is null and o.made_at < p_request.created_at;
  if found then
    insert into support.log (staff_email, company_id, request_id, action, details)
    values ('', p_request.company_id, p_request.id, 'no_taken_back', jsonb_build_object('to', p_email));
    perform support.mail(p_request.id, 'alert_cleared', null, null, null, 'object');
  end if;
  if p_signed_in and exists (select 1 from support.objections o
       where o.request_id = p_request.id and o.email = p_email and o.cleared_at is null and o.recorded_by is not null) then
    insert into support.log (staff_email, company_id, request_id, action, details)
    values ('', p_request.company_id, p_request.id, 'said_yes', jsonb_build_object('to', p_email));
  end if;
end $$;

create function public.api_read_support_link(p_token_hash text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('kind', l.kind, 'email', l.email, 'company_name', c.name, 'person', p.display_name,
           'used', l.used_at is not null, 'given_back', q.state = 'given_back', 'locked', public.workspace_locked(c.id),
           'objected', support.objected_with(l),
           'second_step', case when l.kind = 'email' and l.used_at is not null and l.email = support.email_at(q.user_id, support.before(q)) then
              exists (select 1 from support.old_second_step(q, q.user_id))
              and not exists (select 1 from support.proofs x where x.request_id = q.id and x.kind = 'second_step') else false end)
    from support.live_link(p_token_hash) l
    join support.requests q on q.id = l.request_id
    join public.companies c on c.id = q.company_id
    left join public.profiles p on p.user_id = q.user_id;
$$;

-- "I didn't ask for this." Nothing goes on until a person has looked, and a workspace that
-- was given back already is locked again.
create function public.api_support_object(p_token_hash text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  l support.links := support.live_link(p_token_hash);
  q support.requests;
begin
  -- A colleague whom we asked may say no too.
  if l.token_hash is null or l.kind not in ('object', 'colleague') then return false; end if;
  q := support.take_up(l.request_id);
  if support.objected_with(l) then return true; end if;
  update support.objections o set made_at = now(), by_link = true where o.request_id = q.id and o.email = l.email and o.cleared_at is null;
  if not found then
    insert into support.objections (request_id, email, by_link, is_old)
    values (q.id, l.email, true, l.email = 'support' or l.kind = 'colleague'
                           or l.email = any (q.settled)
                           or exists (select 1 from support.addresses(q) a where a.email = l.email and a.is_old));
  end if;
  if q.state = 'given_back' and not exists (select 1 from support.requests r where r.company_id = q.company_id and r.state = 'open') then
    update public.companies c set locked_at = now(), updated_at = now() where c.id = q.company_id and c.purged_at is null;
    update support.requests r set state = 'open', locked_at = now(), given_back_at = null, told_at = null
     where r.id = q.id returning * into q;
    perform support.keep_out(q);
    perform support.tell(q, true);
    insert into public.audit_log (company_id, action, target_type, target_id)
    values (q.company_id, 'support.locked', 'company', q.company_id::text);
  end if;
  insert into support.log (staff_email, company_id, request_id, action) values ('', q.company_id, q.id, 'objected');
  perform support.mail(q.id, 'alert_objected', null, null, null);
  return true;
end $$;

create function public.api_support_prove_email(p_token_hash text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  l support.links := support.live_link(p_token_hash);
  q support.requests;
begin
  if l.token_hash is null or l.kind <> 'email' then return false; end if;
  q := support.take_up(l.request_id);
  -- At the new address it proves nothing but that they read the emails there.
  if l.email = q.new_email then
    update support.links x set used_at = coalesce(x.used_at, now()) where x.token_hash = p_token_hash;
    update support.requests r set new_email_read_at = coalesce(r.new_email_read_at, now()) where r.id = q.id;
    return true;
  end if;
  if l.email is distinct from support.email_at(q.user_id, support.before(q)) then return false; end if;
  update support.links x set used_at = coalesce(x.used_at, now()) where x.token_hash = p_token_hash;
  insert into support.proofs (request_id, kind, strong, user_id) values (q.id, 'email', true, q.user_id) on conflict do nothing;
  -- They said no to the request before this one, and now it is them who ask.
  perform support.take_back_no(q, l.email, false);
  return true;
end $$;

-- The second step the account had before. The server checks the code with this secret, which
-- is sealed, and each half minute's code counts once. Ten wrong codes end it.
create function public.api_support_second_step(p_token_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  l support.links := support.live_link(p_token_hash);
  q support.requests;
  v_answer jsonb;
begin
  if l.token_hash is null or l.kind <> 'email' or l.used_at is null then return null; end if;
  q := support.take_up(l.request_id);
  if l.email is distinct from support.email_at(q.user_id, support.before(q)) then return null; end if;
  select jsonb_build_object('factor_id', s.factor_id, 'secret', s.secret) into v_answer from support.old_second_step(q, q.user_id) s
   where (select count(*) from support.log g where g.request_id = q.id and g.action = 'code_tried') < 10;
  if v_answer is not null then
    insert into support.log (staff_email, company_id, request_id, action) values ('', q.company_id, q.id, 'code_tried');
  end if;
  return v_answer;
end $$;

create function public.api_support_prove_second_step(p_token_hash text, p_factor uuid, p_step bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  l support.links := support.live_link(p_token_hash);
  q support.requests;
begin
  if l.token_hash is null or l.kind <> 'email' or l.used_at is null then return false; end if;
  q := support.take_up(l.request_id);
  if l.email is distinct from support.email_at(q.user_id, support.before(q)) then return false; end if;
  if not exists (select 1 from support.old_second_step(q, q.user_id) s where s.factor_id = p_factor) then return false; end if;
  insert into sign_in.used_steps as t (factor_id, step) values (p_factor, p_step)
  on conflict (factor_id) do update set step = excluded.step where t.step < excluded.step;
  if not found then return false; end if;
  insert into support.proofs (request_id, kind, strong, user_id) values (q.id, 'second_step', true, q.user_id) on conflict do nothing;
  return true;
end $$;

-- A colleague says it is really them. It spares the wait when they signed in with a second
-- step that they had a week before the trouble too.
create function public.api_support_vouch(p_token_hash text, p_user uuid, p_session uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  l support.links := support.live_link(p_token_hash);
  q support.requests;
begin
  if l.token_hash is null or l.kind <> 'colleague' or l.user_id is distinct from p_user then return false; end if;
  q := support.take_up(l.request_id);
  if p_user = q.user_id or not support.led_before(q, p_user)
     or not exists (select 1 from auth.sessions s where s.id = p_session and s.user_id = p_user) then return false; end if;
  update support.links x set used_at = coalesce(x.used_at, now()) where x.token_hash = p_token_hash;
  insert into support.proofs as p (request_id, kind, strong, user_id)
  select q.id, 'colleague', exists (
           select 1 from auth.sessions s join auth.mfa_factors f on f.id = s.factor_id and f.user_id = s.user_id
            where s.id = p_session and s.aal::text = 'aal2' and f.status = 'verified' and f.created_at <= support.before(q)), p_user
  on conflict (request_id, kind) do update set strong = true, user_id = excluded.user_id where excluded.strong and not p.strong;
  -- They said no to the request before this one, and yes to this one.
  perform support.take_back_no(q, l.email, true);
  return true;
end $$;

-- Which of these workspaces somebody asks for, or asked for until this week. Their numbers and
-- files stay until that is settled and the owner had time to pick a plan again.
create function public.api_asked_for(p_company_ids uuid[]) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(q.company_id), '{}') from support.requests q
   where q.company_id = any (p_company_ids) and (q.state = 'open' or q.given_back_at > now() - interval '7 days'
     or exists (select 1 from support.log l where l.request_id = q.id and l.action in ('dropped', 'unlocked') and l.at > now() - interval '7 days'));
$$;

-- What the server has to do next. An email gets its link here, so that no token is kept.
create function public.api_support_work(p_limit integer default 20) returns jsonb
language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  w record;
  v_token text;
  v_answer jsonb := '[]';
begin
  -- An email that failed ten times in five hours won't arrive.
  for w in select x.id from support.work x where x.kind = 'email' and x.done_at is null and x.tries >= 10 and x.next_at <= now() loop
    perform public.api_support_work_done(w.id, false);
  end loop;
  for w in
    update support.work x set tries = x.tries + 1, next_at = now() + make_interval(mins => 5 * (x.tries + 1))
     where x.id in (select y.id from support.work y where y.done_at is null and y.next_at <= now() and y.tries < 20
                     order by y.next_at limit p_limit for update skip locked)
    returning x.id, x.kind, x.details, x.request_id
  loop
    v_token := null;
    if w.details ? 'link' then
      v_token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
      insert into support.links (token_hash, request_id, kind, email, user_id, expires_at)
      values (encode(extensions.digest(v_token, 'sha256'), 'hex'), w.request_id, w.details->>'link',
              coalesce(w.details->>'to', 'support'), (w.details->>'user_id')::uuid,
              now() + case when w.details->>'link' = 'object' then interval '60 days' else interval '2 days' end);
    end if;
    v_answer := v_answer || (w.details || jsonb_build_object('id', w.id, 'kind', w.kind, 'token', v_token) || (
      select jsonb_build_object('company_name', c.name, 'timezone', c.timezone, 'request_id', q.id,
               'person', p.display_name,
               -- Not to an address that is new since the trouble.
               'asked_from', case when w.details ? 'is_old' or w.details->>'template' like 'alert%' then q.asked_from end, 'return_address', support.return_address(q),
               'free_at', support.free_at(q), 'closed', c.deleted_at is not null)
        from support.requests q join public.companies c on c.id = q.company_id
        left join public.profiles p on p.user_id = q.user_id where q.id = w.request_id));
  end loop;
  return v_answer;
end $$;

-- `p_reached` is false when it was an email that can't arrive.
create function public.api_support_work_done(p_id bigint, p_reached boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
declare
  w support.work;
begin
  update support.work x set done_at = now(), details = x.details || case when p_reached then '{}' else '{"failed": true}'::jsonb end
   where x.id = p_id and x.done_at is null returning * into w;
  if w.id is null then return; end if;
  if not p_reached then
    insert into support.log (staff_email, company_id, request_id, action, details)
    select '', q.company_id, q.id, 'not_reached', jsonb_build_object('to', w.details->'to') from support.requests q where q.id = w.request_id;
  end if;
  perform support.settle_told(w.request_id);
end $$;

-- The records are back, and now their files. Each is on the list of stored files from the same
-- moment, because the sweeps delete an attachment without one. No size means: not seen yet.
create function support.bring_files_back() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into storage.objects (bucket_id, name, version)
  select b.id, f.name, gen_random_uuid()::text
    from restore.rows x
    join (values ('message_attachments', 'mms-media'), ('scheduled_messages', 'mms-media'), ('attachments', 'attachments'),
                 ('calls', 'voicemails'), ('voicemail_greetings', 'voicemail-greetings')) b (table_name, id) using (table_name)
   cross join lateral (select regexp_replace(p, '^' || b.id || '/', '') from restore.files_of(x.table_name, x.put) p) f (name)
   where x.run_id = new.id and split_part(f.name, '/', 1) = new.company_id::text
  on conflict (bucket_id, name) do nothing;
  insert into support.work (request_id, kind, details)
  select q.id, 'files', '{"round": 0, "after": "", "found": 0}' from support.requests q where q.run_id = new.id;
  return null;
end $$;
create trigger bring_files_back after update of state on restore.runs
  for each row when (new.state = 'applied' and old.state <> 'applied') execute function support.bring_files_back();
-- `restore.apply` writes with the other triggers off.
alter table restore.runs enable always trigger bring_files_back;

-- The next files of a request that were not seen yet, as the bucket of stored files names them.
-- Round 0 asks the keeper Worker for them. The later ones look whether they arrived.
create function public.api_support_files(p_work bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('round', w.details->'round', 'company_id', q.company_id, 'files', array(
           select o.bucket_id || '/' || o.name from storage.objects o
            where o.metadata is null and o.bucket_id in ('mms-media', 'attachments', 'voicemails', 'voicemail-greetings')
              and starts_with(o.name, q.company_id || '/')
              and (o.bucket_id || '/' || o.name) collate "C" > w.details->>'after'
            order by (o.bucket_id || '/' || o.name) collate "C" limit 500))
    from support.work w join support.requests q on q.id = w.request_id
   where w.id = p_work and w.kind = 'files' and w.done_at is null;
$$;

-- What came of them: [{"file": …, "size": …, "type": …}] for those that are there. `p_after` is
-- the last one looked at, and null once there are no more. A file that isn't there a day later is
-- in no copy, and comes off the list. The sweeps then do what they always do.
create function public.api_support_files_seen(p_work bigint, p_seen jsonb, p_after text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  w support.work;
  v_company uuid;
  v_found integer;
  v_bytes bigint;
  v_lost integer := 0;
begin
  select * into w from support.work x where x.id = p_work and x.kind = 'files' and x.done_at is null for update;
  if w.id is null then return; end if;
  select q.company_id into v_company from support.requests q where q.id = w.request_id;
  with seen as (
    update storage.objects o set metadata = jsonb_build_object('size', s.size, 'contentLength', s.size, 'mimetype', s.type,
             'lastModified', now(), 'httpStatusCode', 200), updated_at = now()
      from jsonb_to_recordset(p_seen) s (file text, size bigint, type text)
     where o.bucket_id || '/' || o.name = s.file and o.metadata is null and starts_with(o.name, v_company || '/')
    returning s.size)
  select count(*), coalesce(sum(size), 0) into v_found, v_bytes from seen;
  update public.stored_files_total set stored_bytes = stored_bytes + v_bytes where v_bytes > 0;
  w.details := w.details || jsonb_build_object('found', (w.details->>'found')::integer + v_found, 'after', coalesce(p_after, ''));
  if p_after is null then
    if (w.details->>'round')::integer = 3 then
      -- Only rows without a file. Supabase's own database refuses a delete here without this.
      perform set_config('storage.allow_delete_query', 'true', true);
      delete from storage.objects o where o.metadata is null and starts_with(o.name, v_company || '/')
         and o.bucket_id in ('mms-media', 'attachments', 'voicemails', 'voicemail-greetings');
      get diagnostics v_lost = row_count;
      perform set_config('storage.allow_delete_query', '', true);
    end if;
    if (w.details->>'round')::integer = 3 or not exists (
         select 1 from storage.objects o where o.metadata is null and starts_with(o.name, v_company || '/')) then
      w.done_at := now();
      insert into support.log (staff_email, company_id, request_id, action, details)
      values ('', v_company, w.request_id, 'files_back', jsonb_build_object('found', w.details->'found', 'lost', v_lost));
    end if;
    w.details := w.details || jsonb_build_object('round', (w.details->>'round')::integer + 1, 'lost', v_lost);
  end if;
  update support.work x
     set details = w.details, done_at = w.done_at, tries = 0,
         next_at = now() + case when p_after is not null then interval '0'
                                else (array['10 minutes', '4 hours', '16 hours', '0'])[(w.details->>'round')::integer]::interval end
   where x.id = w.id;
end $$;

-- A request that is over is kept as long as a copy goes back. What was done stays in the log.
select pg_temp.reword('public.api_prune_not_me()', 'delete from public.not_me_links l where l.expires_at <= now();',
  'delete from public.not_me_links l where l.expires_at <= now();
  delete from support.requests q where q.state <> ''open'' and greatest(q.created_at, q.given_back_at) <= now() - interval ''97 days'';
  delete from support.sessions s where s.started_at <= now() - interval ''30 days'';
  delete from support.log l where l.at < now() - interval ''2 years'';
  select support.own_up(u.company_id) from (select distinct x.company_id from support.untold x where x.at < now() - interval ''3 days'') u
    where not exists (select 1 from support.requests q where q.company_id = u.company_id and q.state = ''open'' and q.locked_at is null);');

-- ---------------------------------------------------------------------------
-- 10. Who may run what
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'support_portal') then
    create role support_portal nologin noinherit nobypassrls;
  end if;
end $$;
alter role support_portal set search_path = '';
alter role support_portal set timezone = 'UTC';
alter role support_portal set statement_timeout = '15s';
alter role support_portal connection limit 5;

revoke all on all tables in schema support from public, anon, authenticated, service_role;
revoke all on all functions in schema support from public, anon, authenticated, service_role;
revoke all on function restore.check_asked(uuid) from public, anon, authenticated, service_role;
grant usage on schema support to support_portal;
grant execute on function
  support.challenge(text, text, text), support.add_passkey(text, text, text, text, text, bigint),
  support.passkey(text, text), support.sign_in(text, text, text, bigint, text, text), support.sign_out(text),
  support.find(text, text), support.waiting(text), support.company(text, uuid, text),
  support.workspace_name(text, uuid), support.changes(text, uuid, timestamptz), support.request(text, uuid, boolean),
  support.ask(text, uuid, uuid, text, text, timestamptz, text),
  support.correct(text, uuid, timestamptz, uuid[], text, boolean, text),
  support.send_link(text, uuid, text, uuid, text), support.record_proof(text, uuid, text, text),
  support.record_answer(text, uuid, text, text, text),
  support.lock(text, uuid, text), support.clear_objection(text, uuid, text),
  support.preview(text, uuid, timestamptz, text), support.erased_by_owner(text, uuid, text[], text),
  support.use_old_values(text, uuid, boolean, text), support.approve(text, uuid, jsonb, text),
  support.take_back(text, uuid, text), support.give_back(text, uuid, text),
  support.drop_request(text, uuid, text)
  to support_portal;

do $$
declare f text;
begin
  foreach f in array array[
    'public.workspace_locked(uuid)', 'public.api_read_support_link(text)', 'public.api_support_object(text)',
    'public.api_support_prove_email(text)', 'public.api_support_second_step(text)',
    'public.api_support_prove_second_step(text, uuid, bigint)', 'public.api_support_vouch(text, uuid, uuid)',
    'public.api_asked_for(uuid[])', 'public.api_support_work(integer)', 'public.api_support_work_done(bigint, boolean)',
    'public.api_support_files(bigint)', 'public.api_support_files_seen(bigint, jsonb, text)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

drop function pg_temp.reword(regprocedure, text, text);
