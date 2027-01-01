-- Undoing a merge gives each customer their own conversations back.
--
-- Two customers merged by mistake came apart again without what was theirs: every
-- conversation, call, task, quote and payment stayed with the other one, so the
-- next text could go to the wrong person. A conversation carries the number it is
-- with, so it goes back with its number, one started since the merge included.
-- That also works for merges made before this file. What hangs off the customer
-- alone is noted when merging.
--
-- Merging also closed the arriving conversation when both had one open. That was
-- needed while a customer had one number. Now each number has its own, and closing
-- hid a question nobody had answered.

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
  v_own       jsonb;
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
    select id, phone_number_id, contact_phone_e164, closed_at
      from public.conversations
     where company_id = p_company_id and contact_id = p_from
  loop
    if v_conv.closed_at is null and exists (
      select 1 from public.conversations c
       where c.company_id = p_company_id
         and c.contact_id = p_into
         and c.phone_number_id = v_conv.phone_number_id
         and c.contact_phone_e164 is not distinct from v_conv.contact_phone_e164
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

  -- What hangs off the customer and not off a conversation. Undoing the merge
  -- finds the conversations by their number, and these by what is noted here.
  v_own := jsonb_build_object(
    'calls', (select coalesce(jsonb_agg(id), '[]') from public.calls
               where company_id = p_company_id and contact_id = p_from and conversation_id is null),
    'task_series', (select coalesce(jsonb_agg(id), '[]') from public.task_series
               where company_id = p_company_id and contact_id = p_from),
    'tasks', (select coalesce(jsonb_agg(id), '[]') from public.tasks
               where company_id = p_company_id and contact_id = p_from),
    'record_references', (select coalesce(jsonb_agg(id), '[]') from public.record_references
               where company_id = p_company_id and target_contact_id = p_from),
    'consent', v_into.consent_source is null and v_from.consent_source is not null);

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
    'own', v_own,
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

create or replace function public.api_unmerge_contact(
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
  numbers text[];
  threads uuid[];
  own jsonb;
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

  -- Every number that came with them, and the conversations on those numbers.
  select array_agg(phone_e164) || number into numbers from public.contact_phones
   where company_id = p_company_id and contact_id = survivor.id and merged_from_contact_id = p_contact_id;
  numbers := coalesce(numbers, array[number]);
  select coalesce(array_agg(id), '{}') into threads from public.conversations
   where company_id = p_company_id and contact_id = survivor.id and contact_phone_e164 = any (numbers);
  own := coalesce(source.merge_profile_delta -> 'own', '{}');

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
  -- Only now: until the line above, whatever is given to them goes to the
  -- customer they were merged into.
  perform set_config('loonext.activity_quiet', 'on', true);
  update public.conversations set contact_id = p_contact_id, updated_at = now() where id = any (threads);
  update public.calls set contact_id = p_contact_id
   where company_id = p_company_id and contact_id = survivor.id
     and (conversation_id = any (threads) or (conversation_id is null and caller_e164 = any (numbers))
          or own -> 'calls' ? id::text);
  update public.tasks set contact_id = p_contact_id
   where company_id = p_company_id and contact_id = survivor.id
     and (conversation_id = any (threads) or own -> 'tasks' ? id::text);
  update public.task_series set contact_id = p_contact_id
   where company_id = p_company_id and contact_id = survivor.id
     and (conversation_id = any (threads) or own -> 'task_series' ? id::text);
  update public.record_references set target_contact_id = p_contact_id
   where company_id = p_company_id and target_contact_id = survivor.id and own -> 'record_references' ? id::text;
  update public.quotes set contact_id = p_contact_id
   where company_id = p_company_id and contact_id = survivor.id and conversation_id = any (threads);
  update public.payment_requests set contact_id = p_contact_id
   where company_id = p_company_id and contact_id = survivor.id and conversation_id = any (threads);
  update public.job_ratings set contact_id = p_contact_id
   where company_id = p_company_id and contact_id = survivor.id and conversation_id = any (threads);
  -- Their yes to being texted was never the other customer's.
  if (own ->> 'consent')::boolean then
    update public.contacts set consent_source = null, consent_at = null, updated_by_user_id = p_actor
     where id = survivor.id and consent_source = source.consent_source
       and consent_at is not distinct from source.consent_at;
  end if;
  perform set_config('loonext.activity_quiet', 'off', true);
  return jsonb_build_object('outcome', 'unmerged', 'phone', number, 'moved', cardinality(threads));
end;
$$;
