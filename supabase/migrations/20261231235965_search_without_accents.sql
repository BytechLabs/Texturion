-- "fenetre" finds "Remplacer la fenêtre", also in tasks, files, saved replies and voicemails.
-- Customers and texts were found that way already.

-- Marked immutable so that an index can be made of it: it names its own dictionary.
create function public.unaccented(p_text text)
returns text
language sql
immutable strict parallel safe
set search_path to ''
as $function$
  select extensions.unaccent('extensions.unaccent'::regdictionary, p_text);
$function$;

-- What was typed, anywhere in the words. A % or _ is only that sign.
create function public.search_pattern(p_query text)
returns text
language sql
immutable strict parallel safe
set search_path to ''
as $function$
  select '%' || replace(replace(replace(public.unaccented(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%';
$function$;

revoke all on function public.unaccented(text), public.search_pattern(text) from public, anon, authenticated;
grant execute on function public.unaccented(text), public.search_pattern(text) to service_role;

drop index public.calls_transcript_trgm;
create index calls_transcript_unaccented on public.calls using gin (public.unaccented(voicemail_transcript) extensions.gin_trgm_ops)
  where voicemail_transcript is not null;

CREATE OR REPLACE FUNCTION public.search_text_snippet(p_text text, p_query text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE STRICT
 SET search_path TO ''
AS $function$
  select case when hit_position > 0 then
    (case when start_at > 1 then '…' else '' end) ||
    substr(p_text, start_at, 160) ||
    (case when length(p_text) >= start_at + 160 then '…' else '' end)
  else
    ts_headline('public.search_english', p_text, public.search_tsquery(p_query),
      'MaxFragments=1, MinWords=8, MaxWords=24')
  end
  from (select strpos(lower(public.unaccented(p_text)), lower(public.unaccented(p_query))) as hit_position) match
  cross join lateral (select greatest(1, hit_position - 40) as start_at) excerpt;
$function$;

CREATE OR REPLACE FUNCTION public.api_search_v2(p_company_id uuid, p_q text, p_conversation_limit integer, p_contact_limit integer, p_task_limit integer, p_attachment_limit integer, p_template_limit integer, p_cursor_ts timestamp with time zone DEFAULT NULL::timestamp with time zone, p_cursor_id uuid DEFAULT NULL::uuid, p_hidden_number_ids uuid[] DEFAULT NULL::uuid[], p_voicemail_limit integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'conversations',
    coalesce((
      select jsonb_agg(hit.row_json order by hit.matched_at desc, hit.cid desc)
      from (
        select c.id as cid, m.created_at as matched_at,
               jsonb_build_object(
                 'id', c.id,
                 'status', c.status,
                 'is_spam', c.is_spam,
                 'last_message_at', c.last_message_at,
                 'contact', jsonb_build_object(
                   'id', ct.id, 'name', ct.name, 'phone_e164', ct.phone_e164),
                 'matched_message_id', m.id,
                 'matched_at', m.created_at,
                 'direction', m.direction,
                 'snippet', ts_headline('public.search_english', m.body, public.search_tsquery(p_q),
                                        'MaxFragments=1, MinWords=8, MaxWords=24')
               ) as row_json
        from (
          select distinct on (m0.conversation_id)
                 m0.id, m0.conversation_id, m0.created_at, m0.body, m0.direction
          from public.messages m0
          where m0.company_id = p_company_id
            and m0.deleted_at is null
            and m0.reaction_to_message_id is null and to_tsvector('public.search_english'::regconfig, m0.body) @@ public.search_tsquery(p_q)
          order by m0.conversation_id, m0.created_at desc, m0.id desc
        ) m
        join public.conversations c on c.id = m.conversation_id and c.deleted_at is null
        join public.contacts ct on ct.id = c.contact_id
        where (p_cursor_ts is null
               or (m.created_at, c.id) < (p_cursor_ts, p_cursor_id))
          -- #106: never surface a conversation on a number hidden from the caller.
          and (p_hidden_number_ids is null
               or c.phone_number_id is null
               or not (c.phone_number_id = any(p_hidden_number_ids)))
        order by m.created_at desc, c.id desc
        limit greatest(p_conversation_limit, 0)
      ) hit
    ), '[]'::jsonb),
    'contacts',
    coalesce((
      select jsonb_agg(
               jsonb_build_object('id', k.id, 'name', k.name,
                                  'matched', details.field,
                                  'matched_line', substring(details.line
                                    from greatest(1, strpos(lower(public.unaccented(details.line)), lower(public.unaccented(p_q))) - 40) for 160),
                                  'phone_e164', k.phone_e164,
                 'conversation', (
                   select jsonb_build_object(
                     'id', cv.id, 'status', cv.status, 'last_message_at', cv.last_message_at
                   )
                   from public.conversations cv
                   where cv.company_id = p_company_id
                     and cv.contact_id = k.id
                     and cv.deleted_at is null
                     and not cv.is_spam
                     and (
                       p_hidden_number_ids is null or cv.phone_number_id is null
                       or not (cv.phone_number_id = any(p_hidden_number_ids))
                     )
                   order by cv.last_message_at desc nulls last, cv.id desc
                   limit 1
                 ))
               order by k.sim desc, k.id)
      from (
        select ct.id, ct.name, ct.phone_e164,
               ct.address, ct.business_name, ct.email, ct.notes, ct.custom_values,
               greatest(extensions.similarity(public.unaccented(coalesce(ct.name, '')), public.unaccented(p_q)),
                        extensions.similarity(ct.phone_e164, p_q)) as sim
        from public.contacts ct
        where ct.company_id = p_company_id
          and ct.deleted_at is null
          and ct.merged_into is null
          and public.contact_matches_search(ct, p_q)
        order by sim desc, ct.id
        limit greatest(p_contact_limit, 0)
      ) k
      left join lateral (
        select candidate.field, candidate.line
        from (
          values (1, 'address', k.address),
                 (3, 'business_name', k.business_name),
                 (4, 'email', k.email),
                 (5, 'notes', k.notes),
                 (6, 'custom_values', k.custom_values)
          union all
          select 2, 'address', a.address
          from public.contact_addresses a
          where a.company_id = p_company_id and a.contact_id = k.id
        ) candidate(priority, field, line)
        where public.unaccented(candidate.line) ilike public.search_pattern(p_q)
        order by candidate.priority, candidate.line
        limit 1
      ) details on true
    ), '[]'::jsonb),
    'tasks',
    coalesce((
      select jsonb_agg(k.row_json order by k.sim desc, k.created_at desc, k.id)
      from (
        select t.id, t.created_at,
               case when t.number = (substring(p_q from '(?i)^\s*#?(?:t-?)?([0-9]{1,9})\s*$'))::int
                    then 2::real
                    else greatest(extensions.word_similarity(public.unaccented(p_q), public.unaccented(t.title)),
                                  extensions.word_similarity(public.unaccented(p_q), public.unaccented(t.description))) end as sim,
               jsonb_build_object(
                 'id', t.id,
                 'number', t.number,
                 'title', t.title,
                 'conversation_id', t.conversation_id,
                 'done', (public.task_done_at(t) is not null),
                 'matched_at', t.created_at
               ) as row_json
        from public.tasks t
        left join public.messages m on m.id = t.message_id
        where t.company_id = p_company_id
          and t.deleted_at is null
          and (t.number = (substring(p_q from '(?i)^\s*#?(?:t-?)?([0-9]{1,9})\s*$'))::int
               or public.unaccented(t.title) ilike public.search_pattern(p_q)
               or public.unaccented(t.description) ilike public.search_pattern(p_q)
               or public.unaccented(p_q) operator(extensions.<%) public.unaccented(t.title)
               or public.unaccented(p_q) operator(extensions.<%) public.unaccented(t.description)
               or public.unaccented(t.addr_street) ilike public.search_pattern(p_q)
               or public.unaccented(t.addr_city) ilike public.search_pattern(p_q)
               or public.unaccented(t.addr_postal_code) ilike public.search_pattern(p_q))
          -- #106: hide a task whose conversation is on a hidden number.
          and (p_hidden_number_ids is null or not exists (
                select 1 from public.conversations cc
                 where cc.id = t.conversation_id
                   and cc.phone_number_id = any(p_hidden_number_ids)))
        order by sim desc, t.created_at desc, t.id
        limit greatest(p_task_limit, 0)
      ) k
    ), '[]'::jsonb),
    'attachments',
    coalesce((
      select jsonb_agg(k.row_json order by k.sim desc, k.created_at desc, k.id)
      from (
        select a.id, a.created_at,
               extensions.similarity(public.unaccented(coalesce(a.file_name, '')), public.unaccented(p_q)) as sim,
               jsonb_build_object(
                 'id', a.id,
                 'file_name', a.file_name,
                 'owner_type', a.owner_type,
                 'conversation_id', a.conversation_id,
                 'content_type', a.content_type,
                 'created_at', a.created_at
               ) as row_json
        from public.attachments a
        where a.company_id = p_company_id
          and a.deleted_at is null
          and not exists (select 1 from public.conversations tc
                           where tc.id = a.conversation_id and tc.deleted_at is not null)
          and (public.unaccented(a.file_name) ilike public.search_pattern(p_q)
               or public.unaccented(a.file_name) operator(extensions.%) public.unaccented(p_q))
          -- #106: hide an attachment whose conversation is on a hidden number.
          and (p_hidden_number_ids is null or not exists (
                select 1 from public.conversations cc
                 where cc.id = a.conversation_id
                   and cc.phone_number_id = any(p_hidden_number_ids)))
        order by sim desc, a.created_at desc, a.id
        limit greatest(p_attachment_limit, 0)
      ) k
    ), '[]'::jsonb),
    'templates',
    coalesce((
      select jsonb_agg(k.row_json order by k.sim desc, k.id)
      from (
        select t.id,
               greatest(extensions.similarity(public.unaccented(t.name), public.unaccented(p_q)),
                        extensions.word_similarity(public.unaccented(p_q), public.unaccented(t.body))) as sim,
               jsonb_build_object(
                 'id', t.id,
                 'name', t.name,
                 'snippet', public.search_text_snippet(t.body, p_q)
               ) as row_json
        from public.templates t
        where t.company_id = p_company_id
          -- #419: a soft-deleted saved reply must not resurface here.
          -- Search was the one reader outside the route, and it would
          -- have kept offering a template nobody could open.
          and t.deleted_at is null
          and (public.unaccented(t.name) ilike public.search_pattern(p_q)
               or public.unaccented(t.body) ilike public.search_pattern(p_q)
               or public.unaccented(t.name) operator(extensions.%) public.unaccented(p_q)
               or public.unaccented(p_q) operator(extensions.<%) public.unaccented(t.body))
        order by sim desc, t.id
        limit greatest(p_template_limit, 0)
      ) k
    ), '[]'::jsonb),
    -- Voicemail words. A call has its number, so the hidden ones are left out here too (#106).
    'voicemails',
    coalesce((
      select jsonb_agg(k.row_json order by k.sim desc, k.id)
      from (
        select c.id,
               extensions.word_similarity(public.unaccented(p_q), public.unaccented(c.voicemail_transcript)) as sim,
               jsonb_build_object(
                 'id', c.id,
                 'call_session_id', c.call_session_id,
                 'contact_id', c.contact_id,
                 'caller_e164', c.caller_e164,
                 'started_at', c.started_at,
                 'snippet', public.search_text_snippet(c.voicemail_transcript, p_q)
               ) as row_json
        from public.calls c
        where c.company_id = p_company_id
          and c.voicemail_transcript is not null
          and c.deleted_at is null
          and c.voicemail_deleted_at is null
          and (public.unaccented(c.voicemail_transcript) ilike public.search_pattern(p_q)
               or public.unaccented(p_q) operator(extensions.<%) public.unaccented(c.voicemail_transcript))
          and (p_hidden_number_ids is null
               or c.phone_number_id is null
               or not (c.phone_number_id = any(p_hidden_number_ids)))
        order by sim desc, c.started_at desc, c.id
        limit greatest(p_voicemail_limit, 0)
      ) k
    ), '[]'::jsonb)
  )
$function$;

-- The words as written, and once more without accents where that differs.
create or replace function public.task_search_text(t public.tasks)
returns text
language sql
stable
set search_path to ''
as $function$
  select concat_ws(E'\n', words.said, nullif(public.unaccented(words.said), words.said))
  from (
    select concat_ws(E'\n', t.title, t.description,
      concat_ws(', ', nullif(t.addr_street, ''), nullif(t.addr_city, '')),
      (select c.name from public.contacts c
        where c.company_id = t.company_id and c.deleted_at is null
          and c.id = coalesce(t.contact_id, (select v.contact_id from public.conversations v
            where v.company_id = t.company_id and v.id = t.conversation_id)))) as said
  ) words;
$function$;
