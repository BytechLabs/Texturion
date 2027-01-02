-- A workspace with years of work in it: 20,000 customers, as many tasks, 290,000 texts.
-- Search read every customer and every task of the workspace for each letter somebody
-- typed, two reports read every conversation there ever was for the last 30 days, and
-- "For you" read every finished task to find the open ones, and the trash looked up fifty
-- lines by reading all of it. Each now reads only what it needs, and answers the same.

-- ---------------------------------------------------------------- search
-- Everything a customer is found by, without accents, in one index.
create index contacts_words_trgm on public.contacts using gin (
  public.unaccented(coalesce(name, '') || E'\n' || coalesce(address, '') || E'\n' ||
    coalesce(business_name, '') || E'\n' || coalesce(email, '') || E'\n' ||
    coalesce(notes, '') || E'\n' || coalesce(custom_values, '')) extensions.gin_trgm_ops)
  where deleted_at is null;
create index contacts_name_unaccented_trgm on public.contacts using gin (
  public.unaccented(coalesce(name, '')) extensions.gin_trgm_ops)
  where deleted_at is null;
create index contact_addresses_unaccented_trgm on public.contact_addresses using gin (
  public.unaccented(address) extensions.gin_trgm_ops);
create index tasks_words_trgm on public.tasks using gin (
  public.unaccented(title || E'\n' || coalesce(description, '') || E'\n' || coalesce(addr_street, '') || E'\n' ||
    coalesce(addr_city, '') || E'\n' || coalesce(addr_postal_code, '')) extensions.gin_trgm_ops)
  where deleted_at is null;

-- These held the words with their accents, which no search asks for any more.
drop index public.tasks_description_trgm, public.tasks_address_search_trgm_idx, public.contact_addresses_search_trgm_idx;

create function public.contact_ids_matching(p_company uuid, p_q text)
returns setof uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_plain   text := public.unaccented(p_q);
  v_pattern text := public.search_pattern(p_q);
  v_digits  text := regexp_replace(p_q, '[^0-9]', '', 'g');
begin
  -- One or two letters are in nearly everything: there the index only costs time.
  if v_pattern !~ '[[:alnum:]]{3}' then
    return query
      select ct.id from public.contacts ct
       where ct.company_id = p_company and ct.deleted_at is null and public.contact_matches_search(ct, p_q);
    return;
  end if;
  return query
    select ct.id from public.contacts ct
     where ct.company_id = p_company and ct.deleted_at is null
       and public.unaccented(coalesce(ct.name, '') || E'\n' || coalesce(ct.address, '') || E'\n' ||
             coalesce(ct.business_name, '') || E'\n' || coalesce(ct.email, '') || E'\n' ||
             coalesce(ct.notes, '') || E'\n' || coalesce(ct.custom_values, '')) ilike v_pattern
    union
    select ct.id from public.contacts ct
     where ct.company_id = p_company and ct.deleted_at is null
       and public.unaccented(coalesce(ct.name, '')) operator(extensions.%) v_plain
    union
    select ct.id from public.contacts ct
     where ct.company_id = p_company and ct.deleted_at is null and ct.phone_e164 ilike v_pattern
    union
    select a.contact_id from public.contact_addresses a
     where a.company_id = p_company and public.unaccented(a.address) ilike v_pattern;
  if length(v_digits) >= 3 then
    return query
      select ct.id from public.contacts ct
       where ct.company_id = p_company and ct.deleted_at is null and ct.phone_e164 like '%' || v_digits || '%'
      union
      select p.contact_id from public.contact_phones p
       where p.company_id = p_company and p.phone_e164 like '%' || v_digits || '%';
  end if;
end $$;
comment on function public.contact_ids_matching(uuid, text) is
  'The customers contact_matches_search() says yes to, found through the indexes. Ids may come twice: use it with "in".';
revoke all on function public.contact_ids_matching(uuid, text) from public, anon, authenticated;
grant execute on function public.contact_ids_matching(uuid, text) to service_role;

create function public.task_ids_matching(p_company uuid, p_q text)
returns setof uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_plain   text := public.unaccented(p_q);
  v_pattern text := public.search_pattern(p_q);
  v_number  integer := (substring(p_q from '(?i)^\s*#?(?:t-?)?([0-9]{1,9})\s*$'))::integer;
begin
  if v_number is not null then
    return query select t.id from public.tasks t
      where t.company_id = p_company and t.deleted_at is null and t.number = v_number;
  end if;
  if v_pattern !~ '[[:alnum:]]{3}' then
    return query select t.id from public.tasks t
      where t.company_id = p_company and t.deleted_at is null
        and (public.unaccented(t.title) ilike v_pattern
             or public.unaccented(t.description) ilike v_pattern
             or v_plain operator(extensions.<%) public.unaccented(t.title)
             or v_plain operator(extensions.<%) public.unaccented(t.description)
             or public.unaccented(t.addr_street) ilike v_pattern
             or public.unaccented(t.addr_city) ilike v_pattern
             or public.unaccented(t.addr_postal_code) ilike v_pattern);
    return;
  end if;
  return query
    select t.id from public.tasks t
     where t.company_id = p_company and t.deleted_at is null
       and public.unaccented(t.title || E'\n' || coalesce(t.description, '') || E'\n' || coalesce(t.addr_street, '') || E'\n' ||
             coalesce(t.addr_city, '') || E'\n' || coalesce(t.addr_postal_code, '')) ilike v_pattern
    union
    -- A word written nearly right. An address has to be written as it is, so it is left out.
    select t.id from public.tasks t
     where t.company_id = p_company and t.deleted_at is null
       and v_plain operator(extensions.<%) public.unaccented(t.title || E'\n' || coalesce(t.description, '') || E'\n' ||
             coalesce(t.addr_street, '') || E'\n' || coalesce(t.addr_city, '') || E'\n' || coalesce(t.addr_postal_code, ''))
       and (v_plain operator(extensions.<%) public.unaccented(t.title)
            or v_plain operator(extensions.<%) public.unaccented(t.description));
end $$;
comment on function public.task_ids_matching(uuid, text) is
  'The tasks a search finds by number, title, notes or address. Ids may come twice: use it with "in".';
revoke all on function public.task_ids_matching(uuid, text) from public, anon, authenticated;
grant execute on function public.task_ids_matching(uuid, text) to service_role;

-- Functions are changed where they stand, so nothing another migration did is lost.
create function pg_temp.swap(p_name text, p_from text, p_to text) returns void language plpgsql as $$
declare v_text text; v_new text;
begin
  select pg_get_functiondef(p.oid) into strict v_text
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = p_name;
  v_new := replace(v_text, p_from, p_to);
  if v_new = v_text then raise exception '% does not read the way this expects', p_name; end if;
  execute v_new;
end $$;

select pg_temp.swap(f, 'public.contact_matches_search(ct, p_q)', 'ct.id in (select public.contact_ids_matching(p_company, p_q))')
  from unnest(array['api_sorted_contacts', 'api_sorted_contacts_on_visible_lines']) f;
select pg_temp.swap('api_search_v2', 'public.contact_matches_search(ct, p_q)',
  'ct.id in (select public.contact_ids_matching(p_company_id, p_q))');
select pg_temp.swap('api_search_v2', $old$(t.number = (substring(p_q from '(?i)^\s*#?(?:t-?)?([0-9]{1,9})\s*$'))::int
               or public.unaccented(t.title) ilike public.search_pattern(p_q)
               or public.unaccented(t.description) ilike public.search_pattern(p_q)
               or public.unaccented(p_q) operator(extensions.<%) public.unaccented(t.title)
               or public.unaccented(p_q) operator(extensions.<%) public.unaccented(t.description)
               or public.unaccented(t.addr_street) ilike public.search_pattern(p_q)
               or public.unaccented(t.addr_city) ilike public.search_pattern(p_q)
               or public.unaccented(t.addr_postal_code) ilike public.search_pattern(p_q))$old$,
  't.id in (select public.task_ids_matching(p_company_id, p_q))');

-- --------------------------------------------------------------- reports
-- A lead that came in during those days said something during those days.
create function public.report_active_conversations(p_company_id uuid, p_since timestamptz, p_until timestamptz)
returns setof uuid
language sql
stable
set search_path = ''
as $$
  select m.conversation_id from public.messages m
   where m.company_id = p_company_id and m.created_at >= p_since and m.created_at < p_until
  union
  select k.conversation_id from public.calls k
   where k.company_id = p_company_id and k.started_at >= p_since and k.started_at < p_until
     and k.conversation_id is not null
$$;
comment on function public.report_active_conversations(uuid, timestamptz, timestamptz) is
  'The conversations with a text or a call in that time. A report about a time never needs the others.';
revoke all on function public.report_active_conversations(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.report_active_conversations(uuid, timestamptz, timestamptz) to service_role;

select pg_temp.swap('api_response_time_stats',
  'and opening.opened_at >= p_since and opening.opened_at < p_until',
  'and c.id in (select public.report_active_conversations(p_company_id, p_since, p_until))
      and opening.opened_at >= p_since and opening.opened_at < p_until');
-- Whether somebody is a new customer needs their older conversations too, but nobody else's.
select pg_temp.swap('api_lead_source_report', $old$  openings as materialized ($old$, $new$  active as materialized (
    select c.id, coalesce(c.contact_id, c.id) as who
    from visible c
    where c.id in (select public.report_active_conversations(p_company_id, p_since, p_until))
  ),
  openings as materialized ($new$);
select pg_temp.swap('api_lead_source_report', $old$    where opening.opened_at < p_until
  ),$old$, $new$    where opening.opened_at < p_until and coalesce(c.contact_id, c.id) in (select who from active)
  ),$new$);
select pg_temp.swap('api_lead_source_report', $old$from visible c left join openings o on o.id = c.id
$old$, $new$from visible c left join openings o on o.id = c.id
    where c.id in (select id from active)
$new$);

-- --------------------------------------------------------------- for you
-- A finished task carries when it was finished, unless a text carries it for the task.
-- So a task with that written on it is finished, and only the others need the slow look.
create index tasks_maybe_open_idx on public.tasks (company_id, assigned_user_id)
  where deleted_at is null and done_at is null;
select pg_temp.swap('api_for_you_by_line', 'and public.task_done_at(t) is null',
  'and t.done_at is null and public.task_done_at(t) is null');

-- ---------------------------------------------------------------- trash
-- The tasks made from a deleted text or call, and the count of a conversation's texts,
-- were read for everything in the trash to show fifty of them. Now only for those fifty.
create index tasks_source_message_idx on public.tasks (message_id) where message_id is not null;
create index tasks_any_source_call_idx on public.tasks (source_call_id) where source_call_id is not null;
select pg_temp.swap('api_list_trash', $old$,
             'message_count', (select count(*) from public.messages m
                                where m.conversation_id = c.id and m.deleted_at is null
                                  and m.purged_at is null)
           ) as detail$old$, ') as detail');
select pg_temp.swap('api_list_trash', $old$,
             'linked_tasks', public.trash_source_task_refs(m.company_id, m.id, null, m.deleted_at))$old$, ')');
select pg_temp.swap('api_list_trash', $old$,
             'linked_tasks', public.trash_source_task_refs(k.company_id, null, k.id, k.deleted_at))$old$, ')');
select pg_temp.swap('api_list_trash', $old$    from items i
   where p_cursor_ts is null or (i.deleted_at, i.id) < (p_cursor_ts, p_cursor_id)
   order by i.deleted_at desc, i.id desc
   limit greatest(p_limit, 0)$old$, $new$           || case i.kind
                when 'conversation' then jsonb_build_object('message_count',
                  (select count(*) from public.messages m
                    where m.conversation_id = i.id and m.deleted_at is null and m.purged_at is null))
                when 'message' then jsonb_build_object('linked_tasks',
                  public.trash_source_task_refs(p_company_id, i.id, null, i.deleted_at))
                when 'call' then jsonb_build_object('linked_tasks',
                  public.trash_source_task_refs(p_company_id, null, i.id, i.deleted_at))
                else '{}'::jsonb end
    from (
      select * from items
       where p_cursor_ts is null or (deleted_at, id) < (p_cursor_ts, p_cursor_id)
       order by deleted_at desc, id desc
       limit greatest(p_limit, 0)
    ) i
   order by i.deleted_at desc, i.id desc$new$);

drop function pg_temp.swap(text, text, text);
