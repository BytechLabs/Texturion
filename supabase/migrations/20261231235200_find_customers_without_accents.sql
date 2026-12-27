-- "cote" finds Jean Côté, and "montreal" the customers on a street in Montréal.
-- Accents are taken off both what is written on the customer and what is searched for.
create or replace function public.contact_matches_search(ct public.contacts, q text)
returns boolean language sql stable set search_path = ''
as $$
  select extensions.unaccent(concat_ws(E'\n',
           ct.name, ct.address, ct.business_name, ct.email, ct.notes, ct.custom_values)) ilike search.pattern
      or ct.phone_e164 ilike search.pattern
      or extensions.unaccent(coalesce(ct.name, '')) operator(extensions.%) search.plain
      or exists (
        select 1 from public.contact_addresses a where a.company_id = ct.company_id
          and a.contact_id = ct.id and extensions.unaccent(a.address) ilike search.pattern
      )
      or (length(search.digits) >= 3 and (
        ct.phone_e164 like '%' || search.digits || '%'
        or exists (
          select 1 from public.contact_phones p where p.company_id = ct.company_id
            and p.contact_id = ct.id and p.phone_e164 like '%' || search.digits || '%'
        )
      ))
  from (
    select typed.plain,
      '%' || replace(replace(replace(typed.plain, '\', '\\'), '%', '\%'), '_', '\_') || '%' as pattern,
      regexp_replace(q, '[^0-9]', '', 'g') as digits
    from (select extensions.unaccent(q) as plain) typed
  ) search;
$$;

revoke all on function public.contact_matches_search(public.contacts, text) from public, anon, authenticated;

-- The export of a searched list holds the customers the list shows.
create function public.api_contacts_matching(p_company uuid, p_q text)
returns setof public.contacts
language sql stable security definer set search_path = ''
as $$
  select ct.* from public.contacts ct
   where ct.company_id = p_company and public.contact_matches_search(ct, p_q);
$$;

revoke all on function public.api_contacts_matching(uuid, text) from public, anon, authenticated;
grant execute on function public.api_contacts_matching(uuid, text) to service_role;
