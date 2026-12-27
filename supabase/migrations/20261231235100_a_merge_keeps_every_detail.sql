-- Two customers become one, and nothing either of them had is lost.
--
-- A merge keeps the surviving customer's own address, email address and business name.
-- The other customer's were left on the row nobody sees any more. Now the address joins
-- the survivor's other addresses, and the rest joins their notes, which the merge
-- already puts together. Undoing the merge takes both away again.

-- The address in the customer's own field has no row in contact_addresses, so its copy
-- is marked with the customer it came from. A row of contact_addresses with the same
-- address is still the one that is copied.
create or replace function public.transfer_contact_merge_records(p_company uuid, p_from uuid, p_into uuid, p_number text)
returns void
language plpgsql set search_path = ''
as $$
begin
  update public.contact_phones set contact_id = p_into, merged_from_contact_id = p_from
   where company_id = p_company and contact_id = p_from;

  insert into public.contact_phones (company_id, contact_id, phone_e164, merged_from_contact_id, label)
  select p_company, p_into, p_number, p_from, primary_number_label from public.contacts where id = p_from;

  insert into public.contact_addresses (company_id, contact_id, label, address, is_primary, merged_from_address_id)
  select distinct on (lower(btrim(source.address))) p_company, p_into, source.label, source.address, false, source.id
    from (
      select a.id, a.label, a.address, a.is_primary
        from public.contact_addresses a where a.company_id = p_company and a.contact_id = p_from
      union all
      select merged.id, null, merged.address, false
        from public.contacts merged join public.contacts survivor on survivor.id = p_into
       where merged.id = p_from and btrim(merged.address) <> ''
         and lower(btrim(merged.address)) is distinct from lower(btrim(survivor.address))
    ) source
   where not exists (select 1 from public.contact_addresses kept
                     where kept.company_id = p_company and kept.contact_id = p_into
                       and lower(btrim(kept.address)) = lower(btrim(source.address)))
   order by lower(btrim(source.address)), source.is_primary desc, source.id = p_from, source.id;
end;
$$;

-- What the merged customer had that the survivor has something else for, one to a line.
-- An email address and a business name say what they are. The company's own fields go by
-- the name the company gave them, except a yes or no, which is not in anybody's words.
create function public.contact_merge_leftovers(p_from public.contacts, p_into public.contacts)
returns text
language sql stable set search_path = ''
as $$
  select nullif(concat_ws(E'\n',
    case when lower(btrim(p_from.business_name)) <> lower(btrim(p_into.business_name)) then nullif(btrim(p_from.business_name), '') end,
    case when lower(btrim(p_from.email)) <> lower(btrim(p_into.email)) then nullif(btrim(p_from.email), '') end,
    (select string_agg(field.label || ': ' || btrim(p_from.custom_fields ->> field.key), E'\n' order by field.position, field.created_at)
       from public.contact_field_defs field
      where field.company_id = p_from.company_id and field.kind <> 'checkbox'
        and btrim(p_from.custom_fields ->> field.key) <> ''
        and lower(btrim(p_from.custom_fields ->> field.key)) <> lower(btrim(p_into.custom_fields ->> field.key)))
  ), '');
$$;

revoke all on function public.contact_merge_leftovers(public.contacts, public.contacts)
  from public, anon, authenticated, service_role;

create or replace function public.api_merge_contacts(p_company_id uuid, p_from uuid, p_into uuid, p_actor uuid default null)
returns jsonb
language plpgsql security definer set search_path = ''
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
         updated_at = now()
   where id = p_into returning * into v_saved;

  perform public.transfer_contact_merge_records(p_company_id, p_from, p_into, v_from.phone_e164);
  update public.contacts set merge_profile_delta = jsonb_build_object(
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

create or replace function public.api_unmerge_contact(p_company_id uuid, p_contact_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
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
    if replacement_id is null or (public.api_make_primary_contact_number(p_company_id, survivor.id, replacement_id)->>'outcome') <> 'updated' then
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
    before_merge := source.merge_profile_delta -> 'before';
    after_merge := source.merge_profile_delta -> 'after';
    profile := public.undo_contact_merge_profile(before_merge, after_merge, public.contact_merge_profile(to_jsonb(survivor)));
    restored := jsonb_populate_record(null::public.contacts, profile);
    update public.contacts set name = restored.name, address = restored.address, notes = restored.notes,
      email = restored.email, business_name = restored.business_name, timezone = restored.timezone, locale = restored.locale,
      custom_fields = public.undo_contact_merge_profile(before_merge->'custom_fields', after_merge->'custom_fields', survivor.custom_fields)
     where id = survivor.id;
  end if;

  update public.contacts set phone_e164 = number, merged_phone_e164 = null, merge_profile_delta = null,
    merged_into = null, merged_at = null, merged_by = null, updated_at = now()
   where id = p_contact_id;
  return jsonb_build_object('outcome', 'unmerged', 'phone', number);
end;
$$;

revoke all on function public.transfer_contact_merge_records(uuid, uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.api_merge_contacts(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.api_unmerge_contact(uuid, uuid) from public, anon, authenticated;
grant execute on function public.api_merge_contacts(uuid, uuid, uuid, uuid) to service_role;
grant execute on function public.api_unmerge_contact(uuid, uuid) to service_role;
