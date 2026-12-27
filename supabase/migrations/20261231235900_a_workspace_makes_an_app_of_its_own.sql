-- A workspace makes an app of its own (D275): the app, its one connection and
-- its one token, in a single step, and the two later steps that give it more or
-- replace what it carries.
--
-- An app of a workspace's own has no Allow page. Somebody who runs the workspace
-- ticks what it may do and presses Create, and that press is the permission. So
-- these functions are that press, and they are the only way:
--
--   * `company_app_create` makes the app, the connection and the token together.
--     An app never exists without its connection, or a token without both.
--   * `company_app_change` is the only way such an app gets more: other
--     permissions, other numbers, a later end. It writes the stamp of who did it.
--   * `company_app_token_replace` ends the token it carried and keeps the new
--     one, in the same step, so there is never a moment with two.
--   * `company_app_rename` gives it another name.
--
-- Each asks that the person runs the workspace, and each writes a line in the
-- workspace's history, as removing one does. As with Allow, who pressed is told
-- by the server; the database bounds what a press can make.
--
-- An app of a workspace's own ends in one way: it is removed. Its connection is
-- not disconnected by itself, so there is never an app left that can neither
-- work nor be changed.
--
-- Nothing calls these yet.

-- The server no longer writes an app itself. It can remove one.
revoke insert, update on table public.company_apps from service_role;
grant update (removed_at, removed_by) on table public.company_apps to service_role;

-- A name is what an owner tells two apps apart by, so two names that look the
-- same are the same name.
--
-- It is kept in one spelling: an accent typed as its own character joins its
-- letter, and every kind of space (tab, no-break, narrow, wide) is one plain
-- space, with none at either end and never two in a row. Nobody is refused for
-- the space their keyboard types.
create or replace function public.app_name_as_kept(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select btrim(regexp_replace(normalize(p_name, NFC),
    '[ \t\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]+', ' ', 'g'));
$$;
revoke execute on function public.app_name_as_kept(text) from public, anon, authenticated;
grant execute on function public.app_name_as_kept(text) to service_role;

-- It is told from another without regard to capitals, to the form a letter is
-- drawn in (a ligature, a wide or bold letter, a one-dot leader), to which
-- short hyphen was typed, or to a joiner or picture-style mark, which a script
-- or an emoji may be written with and which is not always seen. Two names this
-- makes one are refused as too like each other; neither is changed.
create or replace function public.app_name_as_compared(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(translate(normalize(p_name, NFKC), U&'\2010\2011\2012\2212\200C\200D\FE0F', '----'));
$$;
revoke execute on function public.app_name_as_compared(text) from public, anon, authenticated;
grant execute on function public.app_name_as_compared(text) to service_role;

drop index public.company_apps_live_name_idx;
create unique index company_apps_live_name_idx
  on public.company_apps (company_id, public.app_name_as_compared(name)) where removed_at is null;

-- And it holds nothing that only hides. In the order of the lines below:
--   characters never seen in a name: direction marks and overrides, the
--     zero-width space, the soft hyphen, fillers, blanks, tags, characters with
--     no meaning or a private one;
--   a space the one spelling would not have kept;
--   an accent with no letter to sit on, or a pile of them on one letter;
--   a non-joiner anywhere but between two letters of a script written with one;
--   a joiner anywhere but there, or between two pictures;
--   a picture-style mark on anything but a character that has a picture form,
--     or a digit that a keycap follows.
-- What stays: accents, every alphabet, emoji and the joiners that scripts and
-- emoji are written with. Which names are somebody else's, and which letters of
-- another alphabet look like these, is the server's to say
-- (packages/shared/src/registered-apps.ts).
alter table public.company_apps
  add constraint company_apps_name_hides_nothing check (
    name !~ '[\u00AD\u034F\u061C\u070F\u08E2\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B\u200E\u200F\u2028-\u202E\u2060-\u206F\u2800\u3164\uE000-\uF8FF\uFDD0-\uFDEF\uFE00-\uFE0E\uFEFF\uFFA0\uFFF0-\uFFFC\uFFFE\uFFFF\U00013430-\U0001343F\U00016FE4\U0001BCA0-\U0001BCA3\U0001D159\U0001D173-\U0001D17A\U000E0000-\U000E0FFF\U000F0000-\U0010FFFF]'
    and name !~ '[\t\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]|  '
    and name !~ '^[\u0300-\u036F\u0483-\u0489\u1AB0-\u1AFF\u1DC0-\u1DFF\u20D0-\u20DC\u20E1\u20E5-\u20FF\uFE20-\uFE2F]|[\u0300-\u036F\u0483-\u0489\u1AB0-\u1AFF\u1DC0-\u1DFF\u20D0-\u20DC\u20E1\u20E5-\u20FF\uFE20-\uFE2F]{5}'
    and name !~ '(?<![\u0600-\u0DFF\u1000-\u109F\u1780-\u17FF\u1800-\u18AF\uFB50-\uFDCF\uFDF0-\uFDFF\uFE70-\uFEFC])\u200C|\u200C(?![\u0600-\u0DFF\u1000-\u109F\u1780-\u17FF\u1800-\u18AF\uFB50-\uFDCF\uFDF0-\uFDFF\uFE70-\uFEFC])'
    and name !~ '(?<![\u0600-\u0DFF\u1000-\u109F\u1780-\u17FF\u1800-\u18AF\uFB50-\uFDCF\uFDF0-\uFDFF\uFE70-\uFEFC\u00A9\u00AE\u203C-\u2BFF\u3030\u303D\u3297\u3299\U0001F000-\U0001FAFF\uFE0F])\u200D|\u200D(?![\u0600-\u0DFF\u1000-\u109F\u1780-\u17FF\u1800-\u18AF\uFB50-\uFDCF\uFDF0-\uFDFF\uFE70-\uFEFC\u00A9\u00AE\u203C-\u2BFF\u3030\u303D\u3297\u3299\U0001F000-\U0001FAFF])'
    and name !~ '(?<![\u00A9\u00AE\u203C-\u2BFF\u3030\u303D\u3297\u3299\U0001F000-\U0001FAFF0-9#*])\uFE0F|[0-9#*]\uFE0F(?!\u20E3)');

-- One token at work for one app, held by the table as well as by the step that
-- replaces it.
create unique index app_tokens_one_live_for_an_app_idx
  on public.app_tokens (connection_id) where kind = 'app' and ended_at is null;
-- Nor a number for a connection: the press that allows it writes it. The server
-- can still take one away.
revoke insert on table public.app_connection_numbers from service_role;

-- ---------------------------------------------------------------------------
-- More rules for a workspace's own app. It never manages webhooks through the
-- API (its one address is set on its own page), and it never drafts for a
-- person to confirm, which is what an app for one person does. Its connection
-- ends only when the app is removed. The rules for an app that works for one
-- person are as they were.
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
  if new.company_app_id is not null then
    if new.scopes && array['webhooks:manage', 'drafts:write'] then
      raise exception 'a workspace''s own app does not manage webhooks or write drafts'
        using errcode = 'check_violation';
    end if;
    -- Its connection ends when its app is removed: told by the app's own row,
    -- which says so before the connection is ended (company_apps_removed).
    if tg_op = 'UPDATE' and old.disconnected_at is null and new.disconnected_at is not null
       and not exists (select 1 from public.company_apps a
                        where a.id = new.company_app_id and a.removed_at is not null) then
      raise exception 'a workspace''s own app ends when it is removed' using errcode = 'check_violation';
    end if;
  end if;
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

-- The numbers of one press: every number, or a list of some of the workspace's
-- own, and not both. Returns the list without repeats.
create or replace function public.app_numbers_of_a_press(p_all_numbers boolean, p_number_ids uuid[])
returns uuid[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_numbers uuid[] := coalesce(p_number_ids, '{}');
begin
  if p_all_numbers is null then
    raise exception 'every number, or a list of some' using errcode = 'check_violation';
  end if;
  if array_ndims(v_numbers) is distinct from 1 and cardinality(v_numbers) <> 0 then
    raise exception 'the numbers are one list' using errcode = 'check_violation';
  end if;
  if (p_all_numbers and cardinality(v_numbers) <> 0) or cardinality(v_numbers) > 200
     or array_position(v_numbers, null) is not null then
    raise exception 'every number, or a list of some, and not both' using errcode = 'check_violation';
  end if;
  return array(select distinct number_id from unnest(v_numbers) as chosen(number_id));
end $$;
revoke execute on function public.app_numbers_of_a_press(boolean, uuid[]) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. Create: the app, its connection and its token.
-- ---------------------------------------------------------------------------

create or replace function public.company_app_create(
  p_company_id  uuid,
  p_person_id   uuid,
  p_name        text,
  p_scopes      text[],
  p_all_numbers boolean,
  p_number_ids  uuid[],
  p_expires_at  timestamptz,
  p_token_hash  text,
  p_shown       text
) returns table (
  company_app_id uuid,
  connection_id  uuid
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now        timestamptz := clock_timestamp();
  v_numbers    uuid[] := public.app_numbers_of_a_press(p_all_numbers, p_number_ids);
  v_app        uuid;
  v_name       text;
  v_connection uuid;
begin
  if p_company_id is null or p_person_id is null or not public.app_hash_well_formed(p_token_hash) then
    raise exception 'this press on Create is incomplete' using errcode = 'check_violation';
  end if;
  if not public.app_rules_member(p_company_id, p_person_id, true)
     or not exists (select 1 from public.companies w where w.id = p_company_id and w.deleted_at is null) then
    raise exception 'only somebody who runs the workspace makes an app for it' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.app_tokens t where t.token_hash = p_token_hash) then
    raise exception 'this token is already kept' using errcode = 'check_violation';
  end if;
  -- The same count of new connections in a day as a press on Allow, taken in
  -- turn with one, so making and removing apps cannot go on without end.
  perform pg_advisory_xact_lock(hashtextextended('app_connections:' || p_person_id::text, 0));
  if (select count(*) from public.app_connections c
       where c.connected_by = p_person_id and c.connected_at > v_now - interval '1 day')
     >= public.app_limit_highest('new_connections') then
    raise exception 'this person has connected too many apps today' using errcode = 'check_violation';
  end if;

  insert into public.company_apps (company_id, name, created_by)
  values (p_company_id, p_name, p_person_id)
  returning id, name into v_app, v_name;

  insert into public.app_connections (company_id, company_app_id, connected_by, scopes, all_numbers, expires_at)
  values (p_company_id, v_app, p_person_id, p_scopes, p_all_numbers, p_expires_at)
  returning id into v_connection;

  insert into public.app_connection_numbers (connection_id, company_id, phone_number_id)
  select v_connection, p_company_id, number_id from unnest(v_numbers) as chosen(number_id);

  insert into public.app_tokens (connection_id, company_id, kind, audience, token_hash, shown, issued_at)
  values (v_connection, p_company_id, 'app', 'public_api', p_token_hash, p_shown, v_now);

  insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
  values (p_company_id, p_person_id, 'company_app.created', 'company_app', v_app::text, '{}'::jsonb,
          jsonb_build_object('name', v_name, 'scopes', to_jsonb(p_scopes), 'all_numbers', p_all_numbers,
                             'numbers', cardinality(v_numbers), 'expires_at', p_expires_at));

  return query select v_app, v_connection;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Change what it may do, its numbers or its end. The list given is the whole
--    list from now on.
-- ---------------------------------------------------------------------------

create or replace function public.company_app_change(
  p_company_id     uuid,
  p_company_app_id uuid,
  p_person_id      uuid,
  p_scopes         text[],
  p_all_numbers    boolean,
  p_number_ids     uuid[],
  p_expires_at     timestamptz
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now        timestamptz := clock_timestamp();
  v_numbers    uuid[] := public.app_numbers_of_a_press(p_all_numbers, p_number_ids);
  v_before     public.app_connections;
  v_name       text;
begin
  if not public.app_rules_member(p_company_id, p_person_id, true)
     or not exists (select 1 from public.companies w where w.id = p_company_id and w.deleted_at is null) then
    raise exception 'only somebody who runs the workspace changes its app' using errcode = 'check_violation';
  end if;
  select c.* into v_before
    from public.app_connections c
   where c.company_app_id = p_company_app_id and c.company_id = p_company_id and c.disconnected_at is null
   for update;
  select a.name into v_name
    from public.company_apps a
   where a.id = p_company_app_id and a.company_id = p_company_id and a.removed_at is null;
  if v_before.id is null or v_name is null then
    raise exception 'this app is not there to be changed' using errcode = 'check_violation';
  end if;
  if p_expires_at is not null and p_expires_at <= v_now then
    raise exception 'an app is changed with time left' using errcode = 'check_violation';
  end if;

  update public.app_connections c
     set scopes = p_scopes,
         all_numbers = p_all_numbers,
         expires_at = p_expires_at,
         granted_by = p_person_id,
         granted_at = v_now
   where c.id = v_before.id;
  delete from public.app_connection_numbers n where n.connection_id = v_before.id;
  insert into public.app_connection_numbers (connection_id, company_id, phone_number_id)
  select v_before.id, p_company_id, number_id from unnest(v_numbers) as chosen(number_id);

  insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
  values (p_company_id, p_person_id, 'company_app.changed', 'company_app', p_company_app_id::text,
          jsonb_build_object('name', v_name, 'scopes', to_jsonb(v_before.scopes),
                             'all_numbers', v_before.all_numbers, 'expires_at', v_before.expires_at),
          jsonb_build_object('name', v_name, 'scopes', to_jsonb(p_scopes), 'all_numbers', p_all_numbers,
                             'numbers', cardinality(v_numbers), 'expires_at', p_expires_at));
  return v_before.id;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Replace its token. The one it carried stops in the same step.
-- ---------------------------------------------------------------------------

create or replace function public.company_app_token_replace(
  p_company_id     uuid,
  p_company_app_id uuid,
  p_person_id      uuid,
  p_token_hash     text,
  p_shown          text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now        timestamptz := clock_timestamp();
  v_connection uuid;
  v_name       text;
begin
  if not public.app_hash_well_formed(p_token_hash) then
    raise exception 'this press on Replace is incomplete' using errcode = 'check_violation';
  end if;
  if not public.app_rules_member(p_company_id, p_person_id, true)
     or not exists (select 1 from public.companies w where w.id = p_company_id and w.deleted_at is null) then
    raise exception 'only somebody who runs the workspace replaces its app''s token' using errcode = 'check_violation';
  end if;
  select c.id into v_connection
    from public.app_connections c
   where c.company_app_id = p_company_app_id and c.company_id = p_company_id and c.disconnected_at is null
   for update;
  select a.name into v_name
    from public.company_apps a
   where a.id = p_company_app_id and a.company_id = p_company_id and a.removed_at is null;
  if v_connection is null or v_name is null then
    raise exception 'this app is not there to be given a token' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.app_tokens t where t.token_hash = p_token_hash) then
    raise exception 'this token is already kept' using errcode = 'check_violation';
  end if;

  update public.app_tokens t
     set ended_at = v_now, ended_because = 'replaced'
   where t.connection_id = v_connection and t.ended_at is null;
  insert into public.app_tokens (connection_id, company_id, kind, audience, token_hash, shown, issued_at)
  values (v_connection, p_company_id, 'app', 'public_api', p_token_hash, p_shown, v_now);

  insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
  values (p_company_id, p_person_id, 'company_app.token_replaced', 'company_app', p_company_app_id::text,
          '{}'::jsonb, jsonb_build_object('name', v_name));
  return v_connection;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Another name.
-- ---------------------------------------------------------------------------

create or replace function public.company_app_rename(
  p_company_id     uuid,
  p_company_app_id uuid,
  p_person_id      uuid,
  p_name           text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before text;
  v_name   text;
begin
  if not public.app_rules_member(p_company_id, p_person_id, true)
     or not exists (select 1 from public.companies w where w.id = p_company_id and w.deleted_at is null) then
    raise exception 'only somebody who runs the workspace renames its app' using errcode = 'check_violation';
  end if;
  select a.name into v_before
    from public.company_apps a
   where a.id = p_company_app_id and a.company_id = p_company_id and a.removed_at is null
   for update;
  if v_before is null then
    raise exception 'this app is not there to be renamed' using errcode = 'check_violation';
  end if;
  v_name := public.app_name_as_kept(p_name);
  if v_before is not distinct from v_name then
    return;
  end if;
  update public.company_apps a set name = v_name where a.id = p_company_app_id;
  insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
  values (p_company_id, p_person_id, 'company_app.renamed', 'company_app', p_company_app_id::text,
          jsonb_build_object('name', v_before), jsonb_build_object('name', v_name));
end $$;

-- ---------------------------------------------------------------------------
-- Removing one is the server's update, as it was. It names somebody who runs
-- the workspace. Its connection ends in the same step, after the app's row says
-- it is removed, and the workspace's history gets its line.
--
-- The rule of the table is as it was written, but for two things. A name is
-- kept in its one spelling. And the connection is ended after the row is
-- written, where it used to be before, so that the connection's own rule can go
-- by what the app's row says.
-- ---------------------------------------------------------------------------

create or replace function public.company_apps_rules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.name is distinct from old.name then
    new.name := public.app_name_as_kept(new.name);
  end if;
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
    -- Its connection ends in the same step, once this row says it is removed
    -- (company_apps_removed, below).
    new.removed_at := now();
  end if;
  return new;
end $$;
revoke execute on function public.company_apps_rules() from public, anon, authenticated;

create or replace function public.company_apps_removed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.app_rules_member(new.company_id, new.removed_by, true) then
    raise exception 'only somebody who runs the workspace removes its app' using errcode = 'check_violation';
  end if;
  update public.app_connections c
     set disconnected_at = now(), disconnected_by = new.removed_by
   where c.company_app_id = new.id and c.disconnected_at is null;
  insert into public.audit_log (company_id, actor_user_id, action, target_type, target_id, before, after)
  values (new.company_id, new.removed_by, 'company_app.removed', 'company_app', new.id::text,
          jsonb_build_object('name', new.name), '{}'::jsonb);
  return null;
end $$;
revoke execute on function public.company_apps_removed() from public, anon, authenticated;
create trigger company_apps_removed
  after update on public.company_apps
  for each row
  when (old.removed_at is null and new.removed_at is not null)
  execute function public.company_apps_removed();

revoke execute on function
  public.company_app_create(uuid, uuid, text, text[], boolean, uuid[], timestamptz, text, text),
  public.company_app_change(uuid, uuid, uuid, text[], boolean, uuid[], timestamptz),
  public.company_app_token_replace(uuid, uuid, uuid, text, text),
  public.company_app_rename(uuid, uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function
  public.company_app_create(uuid, uuid, text, text[], boolean, uuid[], timestamptz, text, text),
  public.company_app_change(uuid, uuid, uuid, text[], boolean, uuid[], timestamptz),
  public.company_app_token_replace(uuid, uuid, uuid, text, text),
  public.company_app_rename(uuid, uuid, uuid, text)
  to service_role;
