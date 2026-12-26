-- The contact list for somebody who cannot see every line. "Last activity", and the
-- order it gives the list, come only from conversations on lines they can see.
-- Everyone else keeps api_sorted_contacts and its stored last_activity_at.

create function public.api_sorted_contacts_on_visible_lines(
  p_company uuid, p_hidden_number_ids uuid[], p_sort text, p_limit integer,
  p_q text default null, p_tag uuid default null, p_field text default null,
  p_value text default null, p_after_id uuid default null,
  p_after_name text default null, p_after_at timestamptz default null
) returns setof public.contacts
language sql stable security definer set search_path = ''
as $$
  with activity as (
    select cv.contact_id, max(cv.last_message_at) as latest
      from public.conversations cv
     where cv.company_id = p_company and cv.deleted_at is null
       and (cv.phone_number_id is null or not (cv.phone_number_id = any (p_hidden_number_ids)))
     group by cv.contact_id
  ), page as (
    select ct, a.latest, row_number() over (
      order by case when p_sort = 'name' then lower(ct.name) end asc nulls last,
               case when p_sort = 'name' then ct.id end asc,
               case when p_sort = 'recent' then a.latest
                    when p_sort = 'added' then ct.created_at end desc nulls last,
               ct.id desc) as position
      from public.contacts ct
      left join activity a on a.contact_id = ct.id
     where ct.company_id = p_company and ct.deleted_at is null and ct.merged_into is null
       and (p_q is null or public.contact_matches_search(ct, p_q))
       and (p_tag is null or exists (
         select 1 from public.contact_tags t
          where t.company_id = p_company and t.contact_id = ct.id and t.tag_id = p_tag))
       and (p_field is null or ct.custom_fields ->> p_field = p_value)
       and (p_after_id is null or case
         when p_sort = 'name' then
           case when p_after_name is null then ct.name is null and ct.id > p_after_id
                else ct.name is null or (lower(ct.name), ct.id) > (lower(p_after_name), p_after_id) end
         when p_sort = 'recent' then
           case when p_after_at is null then a.latest is null and ct.id < p_after_id
                else a.latest is null or (a.latest, ct.id) < (p_after_at, p_after_id) end
         else (ct.created_at, ct.id) < (p_after_at, p_after_id)
       end)
     order by position
     limit least(greatest(p_limit, 1), 101)
  )
  select (jsonb_populate_record(
           page.ct, jsonb_build_object('last_activity_at', page.latest))).*
    from page
   order by page.position
$$;

revoke execute on function public.api_sorted_contacts_on_visible_lines(
  uuid, uuid[], text, integer, text, uuid, text, text, uuid, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.api_sorted_contacts_on_visible_lines(
  uuid, uuid[], text, integer, text, uuid, text, text, uuid, text, timestamptz)
  to service_role;
