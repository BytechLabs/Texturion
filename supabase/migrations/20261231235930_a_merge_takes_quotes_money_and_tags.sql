-- After two records of one customer were merged, their quotes and the money they
-- owe still pointed at the record that went away, without a number and often
-- without a name. The tags of that record were lost too.
create or replace function public.transfer_contact_merge_records(
  p_company uuid, p_from uuid, p_into uuid, p_number text
) returns void language plpgsql set search_path = '' as $$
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

  -- These belong to a conversation, and the conversations have moved.
  update public.quotes set contact_id = p_into
   where company_id = p_company and contact_id = p_from;
  update public.payment_requests set contact_id = p_into
   where company_id = p_company and contact_id = p_from;
  update public.job_ratings set contact_id = p_into
   where company_id = p_company and contact_id = p_from;
end $$;

-- Copies the tags the customer didn't have yet, and says which, so undoing the
-- merge can take exactly those off again.
create function public.copy_tags_for_merge(p_company uuid, p_from uuid, p_into uuid)
returns jsonb language sql volatile security definer set search_path = '' as $$
  with added as (
    insert into public.contact_tags (company_id, contact_id, tag_id)
    select p_company, p_into, t.tag_id
      from public.contact_tags t
     where t.company_id = p_company and t.contact_id = p_from
    on conflict do nothing
    returning tag_id
  )
  select coalesce(jsonb_agg(tag_id), '[]'::jsonb) from added;
$$;

revoke execute on function public.copy_tags_for_merge(uuid, uuid, uuid)
  from public, anon, authenticated;

do $migration$
declare
  v_merge text := pg_get_functiondef('public.api_merge_contacts(uuid,uuid,uuid,uuid)'::regprocedure);
  v_undo text := pg_get_functiondef('public.api_unmerge_contact(uuid,uuid)'::regprocedure);
  v_delta constant text := 'merge_profile_delta = jsonb_build_object(';
  v_has_delta constant text := 'if source.merge_profile_delta is not null then';
begin
  if position(v_delta in v_merge) = 0 or position(v_has_delta in v_undo) = 0 then
    raise exception 'merging or undoing it is not what this changes';
  end if;
  execute replace(v_merge, v_delta,
    v_delta || E'\n    ''tags'', public.copy_tags_for_merge(p_company_id, p_from, p_into),');
  execute replace(v_undo, v_has_delta, v_has_delta || $$
    delete from public.contact_tags
     where company_id = p_company_id and contact_id = survivor.id
       and tag_id in (select value::uuid
                        from jsonb_array_elements_text(source.merge_profile_delta -> 'tags'));$$);
end $migration$;

-- The merges that were already made.
update public.quotes q set contact_id = c.contact_id
  from public.conversations c
 where c.id = q.conversation_id and c.company_id = q.company_id
   and c.contact_id is not null and q.contact_id is distinct from c.contact_id;
update public.payment_requests p set contact_id = c.contact_id
  from public.conversations c
 where c.id = p.conversation_id and c.company_id = p.company_id
   and c.contact_id is not null and p.contact_id is distinct from c.contact_id;
update public.job_ratings r set contact_id = c.contact_id
  from public.conversations c
 where c.id = r.conversation_id and c.company_id = r.company_id
   and c.contact_id is not null and r.contact_id is distinct from c.contact_id;
insert into public.contact_tags (company_id, contact_id, tag_id)
select t.company_id, k.merged_into, t.tag_id
  from public.contact_tags t join public.contacts k on k.id = t.contact_id
 where k.merged_into is not null
on conflict do nothing;
