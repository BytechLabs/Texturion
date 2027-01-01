-- D275: a customer's record says when an app added or changed it.
--
-- "Who did it" was always a member of the crew, or nobody. A workspace's bot
-- has no member behind it, so what it adds or changes would be recorded as
-- nobody's, or as the work of whoever happened to make the bot. From here a
-- record names the app's connection instead, and the connection is always one
-- of the same workspace.
--
-- The last one to change a record is a member or an app, never both: naming
-- one clears the other. And an app stands as the last one only until the next
-- change: a statement that changes the customer and does not name the app
-- takes the app's name off the record, so neither a list nor the history ever
-- puts down to an app what somebody else did after it.

-- Two busy tables are altered here. Waiting long for them would hold every
-- request behind this one, so it gives up instead and is run again.
set lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. A customer's record
-- ---------------------------------------------------------------------------
alter table public.contacts
  add column created_by_app_connection_id uuid,
  add column updated_by_app_connection_id uuid,
  add column updated_by_named_at timestamptz,
  add constraint contacts_created_by_app_connection_fkey
    foreign key (created_by_app_connection_id, company_id)
    references public.app_connections (id, company_id) on delete restrict,
  add constraint contacts_updated_by_app_connection_fkey
    foreign key (updated_by_app_connection_id, company_id)
    references public.app_connections (id, company_id) on delete restrict,
  add constraint contacts_created_by_one
    check (num_nonnulls(created_by_user_id, created_by_app_connection_id) <= 1),
  add constraint contacts_updated_by_one
    check (num_nonnulls(updated_by_user_id, updated_by_app_connection_id) <= 1);

comment on column public.contacts.created_by_app_connection_id is
  'D275: the connected app that added this customer, when no member did. Never set together with created_by_user_id.';
comment on column public.contacts.updated_by_app_connection_id is
  'D275: the connected app that changed this customer last, when no member did. Never set together with updated_by_user_id.';
comment on column public.contacts.updated_by_named_at is
  'D325: when a statement last named an app, or took one away, as the one who changed this customer. Set by the table itself. An app stays named only through a change in which this moved.';

-- Who added them. Newly naming a member where an app stood takes the app
-- away, and the other way round. Newly naming both at once is refused by the
-- table. Taking a name away names nobody.
create or replace function public.contacts_one_added_it()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.created_by_user_id is not null
     and new.created_by_user_id is distinct from old.created_by_user_id
     and new.created_by_app_connection_id is not distinct from old.created_by_app_connection_id then
    new.created_by_app_connection_id := null;
  elsif new.created_by_app_connection_id is not null
     and new.created_by_app_connection_id is distinct from old.created_by_app_connection_id
     and new.created_by_user_id is not distinct from old.created_by_user_id then
    new.created_by_user_id := null;
  end if;
  return new;
end $$;
revoke execute on function public.contacts_one_added_it() from public, anon, authenticated, service_role;

create trigger contacts_one_added_it
  before update of created_by_user_id, created_by_app_connection_id
  on public.contacts
  for each row execute function public.contacts_one_added_it();

-- Who changed them last, by the same rule.
create or replace function public.contacts_one_changed_it()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.updated_by_user_id is not null
     and new.updated_by_user_id is distinct from old.updated_by_user_id
     and new.updated_by_app_connection_id is not distinct from old.updated_by_app_connection_id then
    new.updated_by_app_connection_id := null;
  elsif new.updated_by_app_connection_id is not null
     and new.updated_by_app_connection_id is distinct from old.updated_by_app_connection_id
     and new.updated_by_user_id is not distinct from old.updated_by_user_id then
    new.updated_by_user_id := null;
  end if;
  return new;
end $$;
revoke execute on function public.contacts_one_changed_it() from public, anon, authenticated, service_role;

create trigger contacts_one_changed_it
  before update of updated_by_user_id, updated_by_app_connection_id
  on public.contacts
  for each row execute function public.contacts_one_changed_it();

-- A statement that speaks of the app that changed them leaves a note of it on
-- the row. It runs only when the statement's own SET list has the column, so
-- the note tells such a statement from every other one.
create or replace function public.contacts_app_named_it()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Always later than the last time, also twice within one moment.
  new.updated_by_named_at := greatest(
    clock_timestamp(), old.updated_by_named_at + interval '1 microsecond');
  return new;
end $$;
revoke execute on function public.contacts_app_named_it() from public, anon, authenticated, service_role;

create trigger contacts_app_named_it
  before update of updated_by_app_connection_id
  on public.contacts
  for each row execute function public.contacts_app_named_it();

-- An app is the last one to change a customer only until the next change. A
-- statement that changes anything of the customer without speaking of the app
-- takes the app's name off: a restore, an import, a merge, a purge, a text
-- that arrives. What the system keeps for itself does not count as a change.
-- A column added later counts as one until it is listed here.
--
-- Triggers run in the order of their names, and this one reads the note the
-- one above leaves, so its name must sort after `contacts_app_named_it`.
create or replace function public.contacts_unnamed_change_ends_app()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  kept constant text[] := array[
    'updated_at', 'last_activity_at', 'name_t9', 'custom_values',
    'lat', 'lng', 'geocoded_at', 'geocode_status'];
begin
  if new.updated_by_app_connection_id is not null
     and new.updated_by_named_at is not distinct from old.updated_by_named_at
     and (to_jsonb(new) - kept) is distinct from (to_jsonb(old) - kept) then
    new.updated_by_app_connection_id := null;
  end if;
  return new;
end $$;
revoke execute on function public.contacts_unnamed_change_ends_app() from public, anon, authenticated, service_role;

create trigger contacts_unnamed_change_ends_app
  before update on public.contacts
  for each row execute function public.contacts_unnamed_change_ends_app();

-- ---------------------------------------------------------------------------
-- 2. A record's history
-- ---------------------------------------------------------------------------
alter table public.record_activity
  add column actor_app_connection_id uuid,
  add constraint record_activity_actor_app_connection_fkey
    foreign key (actor_app_connection_id, company_id)
    references public.app_connections (id, company_id) on delete restrict,
  drop constraint record_activity_actor_type_check,
  add constraint record_activity_actor_type_check
    check (actor_type in ('member', 'customer', 'automation', 'system', 'app')),
  add constraint record_activity_actor_app_check
    check ((actor_type = 'app') = (actor_app_connection_id is not null));

comment on column public.record_activity.actor_app_connection_id is
  'D275: the connected app that did this. Set exactly when actor_type is app.';

-- What one app did, newest first: the list on the app's own page.
create index record_activity_app_idx
  on public.record_activity (company_id, actor_app_connection_id, occurred_at desc, id desc)
  where actor_app_connection_id is not null;

-- The one writer takes the app too. A member named beside an app is the
-- member's: an app never acts as somebody.
drop function public.record_activity_add(
  uuid, text, uuid, text, uuid, text, jsonb, text, uuid, uuid, uuid, timestamptz, text, boolean);

create function public.record_activity_add(
  p_company_id              uuid,
  p_record_type             text,
  p_record_id               uuid,
  p_kind                    text,
  p_actor_user_id           uuid,
  p_actor_type              text,
  p_payload                 jsonb,
  p_source_type             text,
  p_source_id               uuid,
  p_conversation_id         uuid,
  p_phone_number_id         uuid,
  p_at                      timestamptz,
  p_dedupe                  text,
  p_refresh                 boolean default false,
  p_actor_app_connection_id uuid default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_app uuid := case when p_actor_user_id is null then p_actor_app_connection_id end;
begin
  if p_record_id is null then
    return;
  end if;
  insert into public.record_activity
    (company_id, record_type, record_id, kind, actor_type, actor_id,
     actor_app_connection_id, payload,
     source_type, source_id, conversation_id, phone_number_id, occurred_at,
     dedupe_key)
  values
    (p_company_id, p_record_type, p_record_id, p_kind,
     case when p_actor_user_id is not null then 'member'
          when v_app is not null then 'app'
          -- Only a connection makes an app: the word alone names nobody.
          when p_actor_type = 'app' then 'system'
          else p_actor_type end,
     p_actor_user_id, v_app, coalesce(p_payload, '{}'::jsonb), p_source_type, p_source_id,
     p_conversation_id, p_phone_number_id, coalesce(p_at, now()), p_dedupe)
  on conflict (company_id, record_type, record_id, dedupe_key)
    where dedupe_key is not null
  do update set payload = excluded.payload, kind = excluded.kind
    where p_refresh;
end $$;

revoke execute on function public.record_activity_add(
  uuid, text, uuid, text, uuid, text, jsonb, text, uuid, uuid, uuid, timestamptz, text, boolean, uuid)
  from public, anon, authenticated;
grant execute on function public.record_activity_add(
  uuid, text, uuid, text, uuid, text, jsonb, text, uuid, uuid, uuid, timestamptz, text, boolean, uuid)
  to service_role;

create or replace function public.record_activity_contact_created(k public.contacts)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.record_activity_add(k.company_id, 'contact', k.id, 'created',
    k.created_by_user_id, 'system', '{}'::jsonb, 'contact', k.id, null, null,
    k.created_at, 'contact:' || k.id || ':created',
    p_actor_app_connection_id => k.created_by_app_connection_id);
end $$;

create or replace function public.record_activity_on_contact()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  f record;
begin
  if tg_op = 'INSERT' then
    perform public.record_activity_contact_created(new);
    return null;
  end if;

  if current_setting('loonext.activity_quiet', true) is distinct from 'on' then
    for f in
      select * from (values
        ('name', old.name, new.name),
        ('email', old.email, new.email),
        ('business_name', old.business_name, new.business_name),
        ('address', old.address, new.address),
        ('notes', old.notes, new.notes),
        ('timezone', old.timezone, new.timezone),
        ('locale', old.locale, new.locale),
        ('phone', old.phone_e164, new.phone_e164)
      ) as v(field, before_value, after_value)
      where v.before_value is distinct from v.after_value
    loop
      perform public.record_activity_add(new.company_id, 'contact', new.id, 'edited',
        new.updated_by_user_id, 'system',
        jsonb_build_object('field', f.field,
                           'from', left(f.before_value, 500),
                           'to', left(f.after_value, 500)),
        'contact', new.id, null, null, null, null,
        -- An app still named here was named by this very statement:
        -- `contacts_unnamed_change_ends_app` took any other away before.
        p_actor_app_connection_id => new.updated_by_app_connection_id);
    end loop;
    if new.custom_fields is distinct from old.custom_fields
       or new.custom_values is distinct from old.custom_values then
      perform public.record_activity_add(new.company_id, 'contact', new.id, 'edited',
        new.updated_by_user_id, 'system', jsonb_build_object('field', 'custom_fields'),
        'contact', new.id, null, null, null, null,
        p_actor_app_connection_id => new.updated_by_app_connection_id);
    end if;
  end if;

  if old.deleted_at is null and new.deleted_at is not null then
    perform public.record_activity_add(new.company_id, 'contact', new.id, 'deleted',
      new.deleted_by_user_id, 'system', '{}'::jsonb, 'contact', new.id, null, null,
      null, null);
  elsif old.deleted_at is not null and new.deleted_at is null then
    perform public.record_activity_add(new.company_id, 'contact', new.id, 'restored',
      new.updated_by_user_id, 'system', '{}'::jsonb, 'contact', new.id, null, null,
      null, null);
  end if;

  if old.merged_into is null and new.merged_into is not null then
    perform public.record_activity_add(new.company_id, 'contact', new.id, 'merged',
      new.merged_by, 'system',
      jsonb_build_object('role', 'merged_away', 'other_id', new.merged_into,
        'other_name', (select k.name from public.contacts k where k.id = new.merged_into)),
      'contact', new.merged_into, null, null, null, null);
    perform public.record_activity_add(new.company_id, 'contact', new.merged_into,
      'merged', new.merged_by, 'system',
      jsonb_build_object('role', 'survivor', 'other_id', new.id,
        'other_name', new.name),
      'contact', new.id, null, null, null, null);
  elsif old.merged_into is not null and new.merged_into is null then
    perform public.record_activity_add(new.company_id, 'contact', new.id, 'unmerged',
      new.updated_by_user_id, 'system', jsonb_build_object('other_id', old.merged_into),
      'contact', old.merged_into, null, null, null, null);
    perform public.record_activity_add(new.company_id, 'contact', old.merged_into,
      'unmerged', new.updated_by_user_id, 'system',
      jsonb_build_object('other_id', new.id, 'other_name', new.name),
      'contact', new.id, null, null, null, null);
  end if;
  return null;
end $$;

-- The history a screen reads says which app, so the server can give its name.
create or replace function public.api_record_activity(
  p_company_id        uuid,
  p_record_type       text,
  p_record_id         uuid,
  p_hidden_number_ids uuid[] default null,
  p_category          text default null,
  p_limit             int default 50,
  p_before_ts         timestamptz default null,
  p_before_id         uuid default null
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_visible boolean;
  v_items   jsonb;
  v_hidden  uuid[] := coalesce(p_hidden_number_ids, '{}'::uuid[]);
begin
  if p_record_type = 'contact' then
    select true into v_visible from public.contacts k
     where k.company_id = p_company_id and k.id = p_record_id and k.deleted_at is null;
  elsif p_record_type = 'conversation' then
    select true into v_visible from public.conversations c
     where c.company_id = p_company_id and c.id = p_record_id
       and c.deleted_at is null and not (c.phone_number_id = any(v_hidden));
  elsif p_record_type = 'call' then
    select true into v_visible from public.calls k
     where k.company_id = p_company_id and k.id = p_record_id
       and k.deleted_at is null and not (k.phone_number_id = any(v_hidden));
  elsif p_record_type = 'task' then
    select true into v_visible
      from public.tasks t
      left join public.conversations c on c.id = t.conversation_id
     where t.company_id = p_company_id and t.id = p_record_id
       and t.deleted_at is null
       and (c.phone_number_id is null or not (c.phone_number_id = any(v_hidden)));
  end if;
  if v_visible is not true then
    return jsonb_build_object('outcome', 'not_found');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', a.id, 'kind', a.kind, 'category', a.category,
           'occurred_at', a.occurred_at, 'actor_type', a.actor_type,
           'actor_id', a.actor_id,
           'actor_app_connection_id', a.actor_app_connection_id, 'payload', a.payload,
           'source_type', a.source_type, 'source_id', a.source_id,
           'conversation_id', a.conversation_id)
         order by a.occurred_at desc, a.id desc), '[]'::jsonb)
    into v_items
    from (
      select a.*
        from public.record_activity a
       where a.company_id = p_company_id
         and a.record_type = p_record_type
         and a.record_id = p_record_id
         and (p_category is null or a.category = p_category)
         and (a.phone_number_id is null or not (a.phone_number_id = any(v_hidden)))
         -- A trashed or spam thread is not part of the relationship.
         and (a.conversation_id is null or p_record_type = 'conversation'
              or not exists (select 1 from public.conversations c
                              where c.id = a.conversation_id
                                and (c.deleted_at is not null or coalesce(c.is_spam, false))))
         -- A text moved to the Trash is gone from the timeline until it is restored.
         and not (a.source_type = 'message' and exists (
               select 1 from public.messages m
               where m.id = a.source_id and m.deleted_at is not null))
         and (p_before_ts is null
              or (a.occurred_at, a.id) < (p_before_ts, p_before_id))
       order by a.occurred_at desc, a.id desc
       limit greatest(1, least(coalesce(p_limit, 50), 201))
    ) a;

  return jsonb_build_object('outcome', 'ok', 'items', v_items);
end $$;

reset lock_timeout;
