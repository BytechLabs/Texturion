-- D329: a customer's history names whoever made each change, or nobody.
--
-- A customer's record keeps the last one who changed them, and the history
-- takes its name from there. D325 lets an app's name count only for the
-- statement that gives it. This is the same for the crew: what nobody signed
-- is nobody's, on the record and in the history, and whoever knows who is
-- asking says so.

-- The rule stands on a busy table. This takes it when nobody is using it, and
-- never stands in a queue for it, so no request waits behind this one or loses
-- its save.
do $$
begin
  for v_try in 1..3000 loop
    begin
      lock table public.contacts in access exclusive mode nowait;
      return;
    exception when lock_not_available then
      perform pg_sleep(0.02);
    end;
  end loop;
  raise exception 'The database was busy for a whole minute. Nothing changed, so start the release again.';
end $$;

-- ---------------------------------------------------------------------------
-- 1. The rule of the table
-- ---------------------------------------------------------------------------

-- A statement that speaks of the member who changed them leaves the same note
-- as one that speaks of an app. It runs only when the statement's own SET list
-- has the column, so naming the same member again counts, and naming nobody
-- does too.
--
-- It runs after `contacts_app_named_it`, by its name. When that one left no
-- note, the statement spoke of a member and of no app, so an app that stands
-- here did something else, earlier.
create function public.contacts_member_named_it()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.updated_by_named_at is not distinct from old.updated_by_named_at then
    new.updated_by_app_connection_id := null;
  end if;
  new.updated_by_named_at := greatest(
    clock_timestamp(), old.updated_by_named_at + interval '1 microsecond');
  return new;
end $$;
revoke execute on function public.contacts_member_named_it() from public, anon, authenticated, service_role;

create trigger contacts_member_named_it
  before update of updated_by_user_id
  on public.contacts
  for each row execute function public.contacts_member_named_it();

-- Whoever stands as the last one to change a customer stands there until the
-- next change. One that names nobody takes the name off: a text that arrives,
-- a purge, anything that forgot to say. What Loonext keeps for itself does not
-- count as a change, and neither does who did something else to them. A column
-- added later counts as one until it is listed.
--
-- It reads the note the two above leave, so its name must sort after theirs.
-- The history is written after it, so a name it finds on the record is one
-- that this very statement gave.
create function public.contacts_unnamed_change_names_nobody()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  kept constant text[] := array[
    'updated_at', 'last_activity_at', 'name_t9', 'custom_values',
    'lat', 'lng', 'geocoded_at', 'geocode_status', 'first_identification_sent_at',
    'created_by_user_id', 'deleted_by_user_id', 'merged_by'];
begin
  if num_nonnulls(new.updated_by_user_id, new.updated_by_app_connection_id) > 0
     and new.updated_by_named_at is not distinct from old.updated_by_named_at
     and (to_jsonb(new) - kept) is distinct from (to_jsonb(old) - kept) then
    new.updated_by_user_id := null;
    new.updated_by_app_connection_id := null;
  end if;
  return new;
end $$;
revoke execute on function public.contacts_unnamed_change_names_nobody() from public, anon, authenticated, service_role;

drop trigger contacts_unnamed_change_ends_app on public.contacts;
drop function public.contacts_unnamed_change_ends_app();
create trigger contacts_unnamed_change_names_nobody
  before update on public.contacts
  for each row execute function public.contacts_unnamed_change_names_nobody();

comment on column public.contacts.updated_by_user_id is
  'The member who made the last change, when that change named one (D329). Null when it named nobody. Never set together with updated_by_app_connection_id.';
comment on column public.contacts.updated_by_named_at is
  'D329: when a statement last said who changed this customer, a member, an app or nobody. Set by the table itself. A name counts only for a change in which this moved.';

-- ---------------------------------------------------------------------------
-- 2. Whoever knows who it is says so
-- ---------------------------------------------------------------------------

-- Out of the Trash: whoever pressed Restore.
create or replace function public.api_restore_trash(
  p_company_id        uuid,
  p_user_id           uuid,
  p_kind              text,
  p_id                uuid,
  p_hidden_number_ids uuid[] default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conv   record;
  v_stamp  timestamptz;
  v_open   boolean;
  v_status public.conversation_status;
  v_scheduled_restored integer;
  v_scheduled_missed integer;
  v_task_id uuid;

begin
  if p_kind = 'file' then
    return public.restore_trashed_file(p_company_id, p_id, p_hidden_number_ids);
  end if;
  if (p_kind = 'contact' and public.customer_erasure_pending(p_id)) or (p_kind = 'conversation' and exists (
    select 1 from public.conversations c where c.id = p_id and public.customer_erasure_pending(c.contact_id)
  )) or (p_kind = 'call' and exists (
    select 1 from public.calls k left join public.conversations c on c.id = k.conversation_id
     where k.id = p_id and (public.customer_erasure_pending(k.contact_id) or public.customer_erasure_pending(c.contact_id))
  )) then return jsonb_build_object('outcome', 'not_found');
  elsif p_kind = 'contact' then
    update public.contacts set deleted_at = null, updated_by_user_id = p_user_id
     where id = p_id and company_id = p_company_id and deleted_at is not null
       and purged_at is null and merged_into is null;
    if not found then
      return jsonb_build_object('outcome', 'not_found');
    end if;
    return jsonb_build_object('outcome', 'restored', 'kind', 'contact', 'id', p_id);
  elsif p_kind = 'message' then
    select m.deleted_at into v_stamp
      from public.messages m
      join public.conversations c on c.company_id = m.company_id and c.id = m.conversation_id
     where m.id = p_id and m.company_id = p_company_id
       and m.deleted_at is not null and m.purged_at is null
       and (p_hidden_number_ids is null
            or not (c.phone_number_id = any (p_hidden_number_ids)))
     for update of m;
    if not found then return jsonb_build_object('outcome', 'not_found'); end if;
    if exists (select 1 from public.messages m
                 join public.conversations c on c.id = m.conversation_id
                where m.id = p_id and c.deleted_at is not null) then
      return jsonb_build_object('outcome', 'conversation_trashed');
    end if;
    update public.messages set deleted_at = null, deleted_by_user_id = null
     where id = p_id;
    perform public.restore_source_tasks(p_company_id, p_user_id, p_id, null, v_stamp);
    return jsonb_build_object('outcome', 'restored', 'kind', 'message', 'id', p_id);

  elsif p_kind = 'conversation' then
    select c.* into v_conv
      from public.conversations c
     where c.id = p_id and c.company_id = p_company_id
       and c.deleted_at is not null and c.purged_at is null
       and (p_hidden_number_ids is null
            or not (c.phone_number_id = any (p_hidden_number_ids)))
       for update;
    if not found then return jsonb_build_object('outcome', 'not_found'); end if;
    v_stamp := v_conv.deleted_at;
    v_status := coalesce(v_conv.deleted_prior_status, 'closed');

    -- One open conversation per (number, contact, phone). If a newer thread has
    -- taken that place while this one was in the Trash, this comes back CLOSED
    -- instead of breaking the threading invariant.
    v_open := v_status <> 'closed' and not exists (
      select 1 from public.conversations o
       where o.company_id = v_conv.company_id
         and o.phone_number_id = v_conv.phone_number_id
         and o.contact_id = v_conv.contact_id
         and o.contact_phone_e164 is not distinct from v_conv.contact_phone_e164
         and o.closed_at is null
         and o.id <> v_conv.id);

    update public.conversations
       set deleted_at = null, deleted_by_user_id = null, deleted_prior_status = null,
           status = case when v_open then v_status else 'closed' end,
           closed_at = case when v_open then null else coalesce(closed_at, now()) end
     where id = v_conv.id;

    update public.calls
       set deleted_at = null, deleted_by_user_id = null
     where conversation_id = v_conv.id and deleted_at = v_stamp and purged_at is null;

    -- Its jobs come back, and the history line saying they were deleted goes: they
    -- were hidden, not deleted.
    delete from public.task_events e
     using public.tasks t
     where e.task_id = t.id
       and t.conversation_id = v_conv.id
       and t.trashed_with_conversation_at = v_stamp
       and e.kind = 'deleted'
       and e.created_at = v_stamp;
    for v_task_id in
      update public.tasks t
         set deleted_at = null, trashed_with_conversation_at = null
       where t.company_id = p_company_id and t.conversation_id = v_conv.id
         and t.trashed_with_conversation_at = v_stamp
      returning t.id
    loop
      if exists (
        select 1 from public.tasks t
         where t.id = v_task_id and public.task_appointment_at(t) > now() and not t.reminders_off
           and public.task_done_at(t) is null
      ) then
        perform public.calendar_enqueue_reminder_replan(p_company_id, v_task_id, p_user_id);
      end if;
    end loop;

    with canceled as (
      update public.scheduled_messages s
         set trashed_with_conversation_at = null, canceled_by = null
       where s.company_id = p_company_id and s.conversation_id = v_conv.id
         and s.trashed_with_conversation_at = v_stamp and s.status = 'canceled'
      returning s.*
    ), restored as (
      insert into public.scheduled_messages (
        company_id, conversation_id, body, send_at, clock_timezone, clock_source,
        expires_at, inbound_watermark, origin, task_id, created_by, media
      )
      select s.company_id, s.conversation_id, s.body, s.send_at, s.clock_timezone, s.clock_source,
             s.expires_at, s.inbound_watermark, s.origin, s.task_id, s.created_by, s.media
        from canceled s
       where s.origin <> 'reminder' and s.send_at > now() and s.expires_at > now()
      returning id
    )
    select (select count(*) from restored),
           (select count(*) from canceled s where s.origin <> 'reminder'
              and (s.send_at <= now() or s.expires_at <= now()))
      into v_scheduled_restored, v_scheduled_missed;

    return jsonb_build_object(
      'outcome', 'restored', 'kind', 'conversation', 'id', v_conv.id,
      'status', case when v_open then v_status::text else 'closed' end,
      'scheduled_restored', v_scheduled_restored,
      'scheduled_missed', v_scheduled_missed);

  elsif p_kind = 'call' then
    select k.* into v_conv
      from public.calls k
     where k.id = p_id and k.company_id = p_company_id
       and k.deleted_at is not null and k.purged_at is null
       and (p_hidden_number_ids is null or k.phone_number_id is null
            or not (k.phone_number_id = any (p_hidden_number_ids)))
       for update;
    if not found then return jsonb_build_object('outcome', 'not_found'); end if;
    if exists (select 1 from public.conversations c
                where c.id = v_conv.conversation_id and c.deleted_at is not null) then
      return jsonb_build_object('outcome', 'conversation_trashed');
    end if;
    update public.calls set deleted_at = null, deleted_by_user_id = null
     where id = p_id;
    perform public.restore_source_tasks(p_company_id, p_user_id, null, p_id, v_conv.deleted_at);
    return jsonb_build_object('outcome', 'restored', 'kind', 'call', 'id', p_id);

  elsif p_kind = 'voicemail' then
    update public.calls k
       set voicemail_deleted_at = null, voicemail_deleted_by_user_id = null
     where k.id = p_id and k.company_id = p_company_id
       and k.voicemail_deleted_at is not null and k.purged_at is null
       and (p_hidden_number_ids is null or k.phone_number_id is null
            or not (k.phone_number_id = any (p_hidden_number_ids)));
    if not found then return jsonb_build_object('outcome', 'not_found'); end if;
    return jsonb_build_object('outcome', 'restored', 'kind', 'voicemail', 'id', p_id);
  end if;

  return jsonb_build_object('outcome', 'not_found');
end;
$$;

-- Another number as the main one. Called without a name, it names nobody.
create or replace function public.api_make_primary_contact_number(
  p_company_id uuid,
  p_contact_id uuid,
  p_phone_id   uuid,
  p_actor      uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  contact public.contacts%rowtype;
  alternate public.contact_phones%rowtype;
begin
  perform public.lock_contact_numbers(p_company_id);
  select * into contact from public.contacts
   where id = p_contact_id and company_id = p_company_id and deleted_at is null and merged_into is null
   for update;
  if not found then return jsonb_build_object('outcome', 'not_found'); end if;

  delete from public.contact_phones where id = p_phone_id and company_id = p_company_id and contact_id = p_contact_id
  returning * into alternate;
  if not found then return jsonb_build_object('outcome', 'not_found'); end if;

  update public.contacts set phone_e164 = alternate.phone_e164,
    primary_number_label = alternate.label, primary_number_source_id = alternate.merged_from_contact_id,
    updated_by_user_id = p_actor
   where id = p_contact_id;
  insert into public.contact_phones (company_id, contact_id, phone_e164, label, merged_from_contact_id)
  values (p_company_id, p_contact_id, contact.phone_e164, contact.primary_number_label, contact.primary_number_source_id);

  return jsonb_build_object('outcome', 'updated', 'previous_number', contact.phone_e164, 'phone_e164', alternate.phone_e164);
end;
$$;

-- Two customers merged: both were changed by whoever merged them.
create or replace function public.api_merge_contacts(
  p_company_id uuid,
  p_from       uuid,
  p_into       uuid,
  p_actor      uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from      public.contacts;
  v_into      public.contacts;
  v_moved     int := 0;
  v_closed    int := 0;
  v_optout    boolean := false;
  v_conv      record;
  v_saved     public.contacts;
begin
  if p_from = p_into then
    return jsonb_build_object('outcome', 'same_contact');
  end if;

  perform public.lock_contact_numbers(p_company_id);
  perform 1 from public.contacts where company_id = p_company_id and id in (p_from, p_into) order by id for update;
  select * into v_from from public.contacts
   where id = p_from and company_id = p_company_id;
  select * into v_into from public.contacts
   where id = p_into and company_id = p_company_id;

  if v_from.id is null or v_into.id is null or v_from.deleted_at is not null or v_into.deleted_at is not null then
    return jsonb_build_object('outcome', 'not_found');
  end if;

  -- Neither side may already be a tombstone. Merging into one would build a
  -- chain, and every reader would then need to follow it an unknown depth.
  if v_from.merged_into is not null or v_into.merged_into is not null or exists (
    select 1 from public.contacts where company_id = p_company_id and merged_into = p_from
  ) then
    return jsonb_build_object('outcome', 'already_merged');
  end if;

  -- ---- Conversations -----------------------------------------------------
  -- Moved one at a time so a collision on the open-thread index is handled
  -- rather than aborting the whole merge. A bulk UPDATE would fail the first
  -- time a customer had an open thread under both records, which is exactly
  -- the case somebody is merging to fix.
  for v_conv in
    select id, phone_number_id, closed_at
      from public.conversations
     where company_id = p_company_id and contact_id = p_from
  loop
    if v_conv.closed_at is null and exists (
      select 1 from public.conversations c
       where c.company_id = p_company_id
         and c.contact_id = p_into
         and c.phone_number_id = v_conv.phone_number_id
         and c.closed_at is null
    ) then
      -- The survivor already has an open thread on this number. Close the
      -- one arriving: its history stays whole and readable, and the crew is
      -- left with one thread to answer rather than two.
      update public.conversations
         set contact_id = p_into,
             status = 'closed',
             closed_at = now(),
             updated_at = now()
       where id = v_conv.id;
      v_closed := v_closed + 1;
    else
      update public.conversations
         set contact_id = p_into, updated_at = now()
       where id = v_conv.id;
    end if;
    v_moved := v_moved + 1;
  end loop;

  -- Tasks, notes, tags, attachments and events all hang off the CONVERSATION,
  -- so they moved with it. Only calls, and a standalone task linked to the
  -- contact itself (#689), address a contact directly.
  update public.calls set contact_id = p_into
   where company_id = p_company_id and contact_id = p_from;

  -- #693: and the repeats made for them.
  update public.task_series set contact_id = p_into
   where company_id = p_company_id and contact_id = p_from;

  -- #690: and what notes and tasks point at them.
  delete from public.record_references r
   where r.company_id = p_company_id and r.target_contact_id = p_from
     and exists (select 1 from public.record_references k
                  where k.source_kind = r.source_kind and k.source_id = r.source_id
                    and k.target_contact_id = p_into);
  update public.record_references set target_contact_id = p_into
   where company_id = p_company_id and target_contact_id = p_from;

  -- #689: so does a standalone task linked straight to the contact.
  update public.tasks set contact_id = p_into
   where company_id = p_company_id and contact_id = p_from;

  -- ---- Opt-out union ------------------------------------------------------
  -- If either number is opted out, both are afterwards. Written as a manual
  -- opt-out attributed to the merge; see the header for why it is never
  -- recorded as a carrier STOP.
  if exists (
    select 1 from public.opt_outs
     where company_id = p_company_id
       and phone_e164 in (v_from.phone_e164, v_into.phone_e164)
       and revoked_at is null
  ) then
    v_optout := true;
    insert into public.opt_outs (company_id, phone_e164, source, created_by)
    select p_company_id, n.phone, 'manual'::public.opt_out_source, p_actor
      from (values (v_from.phone_e164), (v_into.phone_e164)) as n(phone)
    on conflict (company_id, phone_e164) do update
      set revoked_at = null, updated_at = now();
  end if;

  -- ---- The tombstone ------------------------------------------------------
  update public.contacts
     set merged_into = p_into, phone_e164 = null, merged_phone_e164 = v_from.phone_e164,
         merged_at = now(),
         merged_by = p_actor,
         updated_by_user_id = p_actor,
         updated_at = now()
   where id = p_from;

  perform set_config('loonext.activity_quiet', 'on', true);
  -- The survivor inherits anything it was missing. A merge should never lose a
  -- fact, and an empty field on the survivor is not a decision anybody made.
  update public.contacts
     set name = coalesce(nullif(btrim(coalesce(name, '')), ''), v_from.name),
         address = coalesce(nullif(btrim(coalesce(address, '')), ''), v_from.address),
         -- Both wrote something. Keeping one and discarding the other would
         -- silently lose what somebody typed about this customer.
         notes = nullif(concat_ws(E'\n\n',
           case when btrim(coalesce(notes, '')) <> '' then notes end,
           case when btrim(coalesce(v_from.notes, '')) <> '' then v_from.notes end,
           public.contact_merge_leftovers(v_from, v_into)
         ), ''),
         email = coalesce(email, v_from.email),
         business_name = coalesce(business_name, v_from.business_name),
         timezone = coalesce(timezone, v_from.timezone),
         locale = coalesce(locale, v_from.locale),
         custom_fields = v_from.custom_fields || custom_fields,
         consent_source = coalesce(consent_source, v_from.consent_source),
         consent_at = coalesce(consent_at, v_from.consent_at),
         updated_by_user_id = p_actor,
         updated_at = now()
   where id = p_into returning * into v_saved;

  perform public.transfer_contact_merge_records(p_company_id, p_from, p_into, v_from.phone_e164);
  update public.contacts set updated_by_user_id = p_actor, merge_profile_delta = jsonb_build_object(
    'tags', public.copy_tags_for_merge(p_company_id, p_from, p_into),
    'before', public.contact_merge_profile(to_jsonb(v_into)), 'after', public.contact_merge_profile(to_jsonb(v_saved))
  ) where id = p_from;

  return jsonb_build_object(
    'outcome', 'merged',
    'moved', v_moved,
    'closed', v_closed,
    'opted_out', v_optout,
    'from_phone', v_from.phone_e164,
    'into_phone', v_into.phone_e164);
end;
$$;

-- And taken apart again.
drop function public.api_unmerge_contact(uuid, uuid);
create function public.api_unmerge_contact(
  p_company_id uuid,
  p_contact_id uuid,
  p_actor      uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  source public.contacts%rowtype;
  survivor public.contacts%rowtype;
  before_merge jsonb;
  after_merge jsonb;
  profile jsonb;
  restored public.contacts%rowtype;
  number text;
  number_owner uuid;
  replacement_id uuid;
begin
  perform public.lock_contact_numbers(p_company_id);
  select * into source from public.contacts where id = p_contact_id and company_id = p_company_id for update;
  if not found or source.purged_at is not null or public.customer_erasure_pending(p_contact_id) then
    return jsonb_build_object('outcome', 'not_found');
  end if;
  if source.merged_into is null then return jsonb_build_object('outcome', 'not_merged'); end if;

  select * into survivor from public.contacts where id = source.merged_into and company_id = p_company_id for update;
  if not found or survivor.purged_at is not null then return jsonb_build_object('outcome', 'not_found'); end if;
  number := coalesce(source.merged_phone_e164, source.phone_e164);
  number_owner := public.contact_owning_number(p_company_id, number);
  if number_owner is not null and number_owner <> survivor.id then
    return jsonb_build_object('outcome', 'number_taken', 'existing_contact_id', number_owner);
  end if;

  if survivor.primary_number_source_id = p_contact_id then
    select id into replacement_id from public.contact_phones where company_id = p_company_id and contact_id = survivor.id
      and merged_from_contact_id is distinct from p_contact_id and phone_e164 <> number
    order by (merged_from_contact_id is not null), created_at, id limit 1;
    if replacement_id is null or (public.api_make_primary_contact_number(p_company_id, survivor.id, replacement_id, p_actor)->>'outcome') <> 'updated' then
      return jsonb_build_object('outcome', 'replacement_number_required');
    end if;
  end if;

  delete from public.contact_phones where company_id = p_company_id and contact_id = survivor.id
    and phone_e164 = number;
  update public.contact_phones set contact_id = p_contact_id, merged_from_contact_id = null
   where company_id = p_company_id and contact_id = survivor.id and merged_from_contact_id = p_contact_id;
  delete from public.contact_addresses copied using public.contact_addresses original
   where copied.company_id = p_company_id and copied.contact_id = survivor.id and copied.merged_from_address_id = original.id
     and original.company_id = p_company_id and original.contact_id = p_contact_id
     and copied.address = original.address and copied.label is not distinct from original.label and not copied.is_primary;
  -- The one that came from the customer's own field, unless somebody has changed it since.
  delete from public.contact_addresses copied
   where copied.company_id = p_company_id and copied.contact_id = survivor.id and copied.merged_from_address_id = p_contact_id
     and copied.address = source.address and copied.label is null and not copied.is_primary;
  update public.contact_addresses copied set merged_from_address_id = null
   where copied.company_id = p_company_id and copied.contact_id = survivor.id and copied.merged_from_address_id in (
     select original.id from public.contact_addresses original where original.company_id = p_company_id and original.contact_id = p_contact_id
     union all select p_contact_id
   );

  if source.merge_profile_delta is not null then
    delete from public.contact_tags
     where company_id = p_company_id and contact_id = survivor.id
       and tag_id in (select value::uuid
                        from jsonb_array_elements_text(source.merge_profile_delta -> 'tags'));
    before_merge := source.merge_profile_delta -> 'before';
    after_merge := source.merge_profile_delta -> 'after';
    profile := public.undo_contact_merge_profile(before_merge, after_merge, public.contact_merge_profile(to_jsonb(survivor)));
    restored := jsonb_populate_record(null::public.contacts, profile);
    update public.contacts set name = restored.name, address = restored.address, notes = restored.notes,
      email = restored.email, business_name = restored.business_name, timezone = restored.timezone, locale = restored.locale,
      custom_fields = public.undo_contact_merge_profile(before_merge->'custom_fields', after_merge->'custom_fields', survivor.custom_fields),
      updated_by_user_id = p_actor
     where id = survivor.id;
  end if;

  update public.contacts set phone_e164 = number, merged_phone_e164 = null, merge_profile_delta = null,
    merged_into = null, merged_at = null, merged_by = null, updated_by_user_id = p_actor, updated_at = now()
   where id = p_contact_id;
  return jsonb_build_object('outcome', 'unmerged', 'phone', number);
end;
$$;
revoke all on function public.api_unmerge_contact(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.api_unmerge_contact(uuid, uuid, uuid) to service_role;

-- What a file changes about a customer who was there already: whoever imported
-- it. A file that says what is known already changes nothing and names nobody.
drop function public.api_merge_import_contact_details(uuid, jsonb, boolean, boolean);
create function public.api_merge_import_contact_details(
  p_company         uuid,
  p_rows            jsonb,
  p_replace         boolean,
  p_may_create_tags boolean,
  p_actor           uuid default null
) returns table (contact_id uuid, kept boolean, refused_phones text[], refused_tags text[])
language plpgsql
security definer
set search_path = ''
as $$
declare
  entry jsonb;
  customer public.contacts%rowtype;
  detail record;
  applied jsonb;
  custom jsonb;
  next_address text;
  phone text;
  tag_name text;
  tag record;
begin
  perform public.lock_contact_numbers(p_company);
  for entry in select value from jsonb_array_elements(p_rows) order by value->>'contact_id'
  loop
    contact_id := (entry->>'contact_id')::uuid;
    select * into customer from public.contacts c
    where c.id = contact_id and c.company_id = p_company and c.deleted_at is null
      and c.merged_into is null for update;
    if not found then continue; end if;

    kept := false;
    refused_phones := '{}';
    refused_tags := '{}';
    applied := '{}'::jsonb;
    for detail in
      select key, value from jsonb_each_text(coalesce(entry->'profile', '{}'))
      where key in ('name', 'address', 'notes', 'email', 'business_name')
        and nullif(btrim(value), '') is not null
    loop
      if not p_replace and nullif(btrim(to_jsonb(customer)->>detail.key), '') is not null then
        kept := kept or (to_jsonb(customer)->>detail.key is distinct from detail.value);
      elsif to_jsonb(customer)->>detail.key is distinct from detail.value then
        applied := applied || jsonb_build_object(detail.key, detail.value);
      end if;
    end loop;

    custom := coalesce(entry->'profile'->'custom_fields', '{}');
    if not p_replace and exists (
      select from jsonb_each_text(custom) incoming
      where customer.custom_fields ? incoming.key
        and customer.custom_fields->>incoming.key is distinct from incoming.value
    ) then
      kept := true;
    end if;
    custom := case when p_replace then customer.custom_fields || custom else custom || customer.custom_fields end;
    next_address := coalesce(applied->>'address', customer.address);
    if applied <> '{}'::jsonb or custom is distinct from customer.custom_fields then
      update public.contacts c set
        name = coalesce(applied->>'name', c.name),
        address = next_address,
        notes = coalesce(applied->>'notes', c.notes),
        email = coalesce(applied->>'email', c.email),
        business_name = coalesce(applied->>'business_name', c.business_name),
        custom_fields = custom,
        updated_by_user_id = p_actor,
        lat = case when next_address is distinct from c.address then null else c.lat end,
        lng = case when next_address is distinct from c.address then null else c.lng end,
        geocoded_at = case when next_address is distinct from c.address then null else c.geocoded_at end,
        geocode_status = case when next_address is distinct from c.address then 'pending' else c.geocode_status end
      where c.id = contact_id and c.company_id = p_company;
    end if;

    for phone in select distinct value from jsonb_array_elements_text(coalesce(entry->'other_phones', '[]')) order by value
    loop
      if phone = customer.phone_e164 or exists (
        select from public.contact_phones cp where cp.contact_id = customer.id and cp.phone_e164 = phone
      ) then continue; end if;
      if (select count(*) from public.contact_phones cp where cp.contact_id = customer.id) >= 8 then
        refused_phones := array_append(refused_phones, phone);
        continue;
      end if;
      begin
        insert into public.contact_phones (company_id, contact_id, phone_e164)
        values (p_company, customer.id, phone);
      exception when unique_violation then
        refused_phones := array_append(refused_phones, phone);
      end;
    end loop;

    for tag_name in select distinct value from jsonb_array_elements_text(coalesce(entry->'tags', '[]')) order by value
    loop
      select * into tag from public.api_find_or_create_tag(p_company, tag_name, p_may_create_tags);
      if tag.id is null or tag.refused then
        refused_tags := array_append(refused_tags, tag_name);
      else
        insert into public.contact_tags (company_id, contact_id, tag_id)
        values (p_company, customer.id, tag.id)
        on conflict do nothing;
      end if;
    end loop;
    return next;
  end loop;
end;
$$;
revoke execute on function public.api_merge_import_contact_details(uuid, jsonb, boolean, boolean, uuid)
  from public, anon, authenticated;
grant execute on function public.api_merge_import_contact_details(uuid, jsonb, boolean, boolean, uuid)
  to service_role;

-- A customer who calls comes back from the Trash, and nobody of the crew did
-- it. A call the crew makes changes nothing about the customer.
create or replace function public.api_thread_call(
  p_company_id        uuid,
  p_phone_number_id   uuid,
  p_caller_e164       text,
  p_call_session_id   text,
  p_outcome           text,
  p_forward_seconds   integer,
  p_create_if_missing boolean,
  p_direction         text default 'inbound'
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now        timestamptz := now();
  v_contact_id uuid;
  v_conv       public.conversations%rowtype;
  v_inserted   boolean := false;
  v_inbound    boolean := coalesce(nullif(p_direction, ''), 'inbound') = 'inbound';
begin
  if p_caller_e164 is null or length(p_caller_e164) = 0 then
    return '{}'::jsonb;
  end if;

  -- #291: one of an EXISTING contact's other numbers? Asked BEFORE the
  -- create branch, so a call from a landline the crew recorded resolves to the
  -- customer it belongs to even on the paths that may not create a contact.
  select cp.contact_id into v_contact_id
    from public.contact_phones cp
   where cp.company_id = p_company_id
     and cp.phone_e164 = p_caller_e164;

  if v_contact_id is not null then
    if v_inbound then
      -- A call is inbound contact, the same as a text: clear the soft delete and
      -- stamp consent once, whichever of their numbers it came from.
      update public.contacts
         set deleted_at = null where id = v_contact_id and company_id = p_company_id;
    elsif exists (
      select 1 from public.contacts ct
       where ct.id = v_contact_id and ct.company_id = p_company_id and ct.deleted_at is not null
    ) then
      -- A call the crew makes leaves a customer in the Trash where they are,
      -- the same on this number as on their main one below.
      return '{}'::jsonb;
    end if;
  elsif p_create_if_missing then
    insert into public.contacts as ct (company_id, phone_e164)
    values (p_company_id, p_caller_e164)
    on conflict (company_id, phone_e164) do update
      set deleted_at = case when v_inbound then null else ct.deleted_at end
    returning ct.id into v_contact_id;
  else
    select ct.id into v_contact_id
      from public.contacts ct
     where ct.company_id = p_company_id
       and ct.phone_e164 = p_caller_e164
       and ct.deleted_at is null;
    if not found then
      return '{}'::jsonb;
    end if;
  end if;

  v_contact_id := public.live_contact_id(v_contact_id);

  if v_inbound then
    perform public.record_inbound_call_consent(p_company_id, v_contact_id, p_caller_e164, p_call_session_id);
  end if;

  select conv.* into v_conv
    from public.conversations conv
   where conv.company_id = p_company_id
     and conv.phone_number_id = p_phone_number_id
     and conv.contact_id = v_contact_id
     and conv.closed_at is null
   for update;

  if not found then
    if not p_create_if_missing then
      return '{}'::jsonb;
    end if;

    select conv.* into v_conv
      from public.conversations conv
     where conv.company_id = p_company_id
       and conv.phone_number_id = p_phone_number_id
       and conv.contact_id = v_contact_id
       and conv.contact_phone_e164 = p_caller_e164
       and conv.closed_at is not null
       and conv.deleted_at is null
       and not conv.is_spam
     order by conv.closed_at desc
     limit 1
     for update;

    if found and v_conv.closed_at >= v_now - interval '30 days' then
      update public.conversations
         set status = 'new', closed_at = null
       where id = v_conv.id
      returning * into v_conv;
    else
      insert into public.conversations
        (company_id, contact_id, phone_number_id, contact_phone_e164, status)
      values (p_company_id, v_contact_id, p_phone_number_id, p_caller_e164, 'new')
      -- The arbiter names the index exactly; the old three columns match no
      -- index now and would raise on every first call from a customer.
      on conflict (company_id, phone_number_id, contact_id, contact_phone_e164)
        where closed_at is null
      do nothing
      returning * into v_conv;

      if v_conv.id is null then
        select conv.* into v_conv
          from public.conversations conv
         where conv.company_id = p_company_id
           and conv.phone_number_id = p_phone_number_id
           and conv.contact_id = v_contact_id
       and conv.contact_phone_e164 = p_caller_e164
           and conv.closed_at is null
         for update;
        if not found then
          raise exception 'api_thread_call: lost conversation race for company %', p_company_id;
        end if;
      end if;
    end if;
  end if;

  if not exists (
    select 1 from public.conversation_events e
     where e.company_id = p_company_id
       and e.conversation_id = v_conv.id
       and e.type = 'call_completed'
       and e.payload->>'call_session_id' = p_call_session_id
  ) then
    insert into public.conversation_events
      (company_id, conversation_id, actor_user_id, type, payload)
    values
      (p_company_id, v_conv.id, null, 'call_completed',
       jsonb_build_object(
         'call_session_id', p_call_session_id,
         'outcome', p_outcome,
         'forward_seconds', coalesce(p_forward_seconds, 0),
         'caller', p_caller_e164,
         'direction', coalesce(nullif(p_direction, ''), 'inbound')));
    update public.conversations
       set last_message_at = greatest(coalesce(last_message_at, v_now), v_now)
     where id = v_conv.id;
    v_inserted := true;
  end if;

  return jsonb_build_object(
    'contact_id', v_contact_id,
    'conversation_id', v_conv.id,
    'event_inserted', v_inserted);
end;
$$;
