-- Loonext global-search assertion suite (D29 — migration
-- 20260704020000_global_search.sql): trigram indexes for the new arms,
-- api_search_v2 privilege posture, and every arm company-scoped with the
-- promised hit shapes (note direction on conversation hits, derived task
-- done, fuzzy description/filename matching, template snippet).
-- psql-runnable: every test is a DO block that RAISEs EXCEPTION on failure.
-- Run with:
--   docker exec -i supabase_db_Loonext psql -U postgres -d postgres \
--     -v ON_ERROR_STOP=1 -f - < supabase/tests/global_search.test.sql
-- The whole suite runs in one transaction and ROLLS BACK: it never pollutes
-- the local database.

\set ON_ERROR_STOP on

begin;

-- ===========================================================================
-- G1. Indexes: the five trigram GIN indexes exist; the tasks/attachments
--     ones are partial on the live-row predicate (deleted_at IS NULL);
--     templates has no soft-delete, so its indexes are full.
-- ===========================================================================
do $$
declare
  bad text := '';
  def text;
begin
  for def in
    select x.tbl || '.' || x.name
    from (values ('tasks', 'tasks_title_trgm'),
                 ('tasks', 'tasks_description_trgm'),
                 ('attachments', 'attachments_file_name_trgm'),
                 ('templates', 'templates_name_trgm'),
                 ('templates', 'templates_body_trgm')) as x(tbl, name)
    where not exists (select 1 from pg_indexes
      where schemaname = 'public' and tablename = x.tbl and indexname = x.name)
  loop
    bad := bad || ' missing:' || def;
  end loop;

  for def in
    select x.name
    from (values ('tasks_title_trgm'), ('tasks_description_trgm'),
                 ('attachments_file_name_trgm')) as x(name)
    where not exists (select 1 from pg_indexes
      where schemaname = 'public' and indexname = x.name
        and indexdef ilike '%using gin%'
        and indexdef ilike '%gin_trgm_ops%'
        and indexdef ilike '%WHERE (deleted_at IS NULL)%')
  loop
    bad := bad || ' not-partial-trgm-gin:' || def;
  end loop;

  for def in
    select x.name
    from (values ('templates_name_trgm'), ('templates_body_trgm')) as x(name)
    where not exists (select 1 from pg_indexes
      where schemaname = 'public' and indexname = x.name
        and indexdef ilike '%using gin%'
        and indexdef ilike '%gin_trgm_ops%'
        and indexdef not ilike '%WHERE%')
  loop
    bad := bad || ' template-index-wrong:' || def;
  end loop;

  if bad is distinct from '' then
    raise exception 'G1 FAILED:%', bad;
  end if;
  raise notice 'G1 PASSED: trigram GIN indexes exist with the right predicates';
end $$;

-- ===========================================================================
-- G2. Privileges: api_search_v2 is service-role-only (deny-by-default,
--     SPEC §6) — anon/authenticated cannot execute it.
-- ===========================================================================
do $$
declare
  foid oid;
begin
  -- Resolved BY NAME rather than by a hard-coded argument list (#409). The
  -- literal signature broke the moment a new search arm added a parameter,
  -- which is a fragile way to assert something that has nothing to do with
  -- the arity — and it failed as "function does not exist", which reads like
  -- the function was deleted rather than extended.
  --
  -- Asserting there is exactly ONE also catches the real hazard: `create or
  -- replace` does not replace a function whose argument list differs, it
  -- builds an overload, and an ambiguous api_search_v2 breaks every search in
  -- the product.
  select p.oid into foid
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'api_search_v2';
  if foid is null then
    raise exception 'G2 FAILED: api_search_v2 does not exist';
  end if;
  if (select count(*) from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = 'api_search_v2') is distinct from 1 then
    raise exception 'G2 FAILED: api_search_v2 is overloaded — calls become ambiguous';
  end if;
  if has_function_privilege('anon', foid, 'execute') then
    raise exception 'G2 FAILED: anon can execute api_search_v2';
  end if;
  if has_function_privilege('authenticated', foid, 'execute') then
    raise exception 'G2 FAILED: authenticated can execute api_search_v2';
  end if;
  if not has_function_privilege('service_role', foid, 'execute') then
    raise exception 'G2 FAILED: service_role cannot execute api_search_v2';
  end if;
  raise notice 'G2 PASSED: api_search_v2 executable by service_role only';
end $$;

-- ===========================================================================
-- Shared fixtures: TWO companies (isolation), each with a conversation,
-- messages (inbound + note), tasks (live open / live done via the source
-- message's done_at / soft-deleted), note attachments (live + soft-deleted),
-- and a template.
-- ===========================================================================
do $$
declare
  owner_id uuid := '31111111-1111-4111-8111-111111111111';
  cid_a uuid; cid_b uuid;
  num_a uuid; num_b uuid;
  ct_a uuid; ct_b uuid;
  cv_a uuid; cv_b uuid;
  m_a1 uuid; m_a2 uuid; m_a3 uuid;  -- inbound / note / inbound(done source)
  m_b1 uuid; m_b2 uuid;             -- inbound / note
  t_a1 uuid; t_a2 uuid;             -- open task / done task (t_a3 is soft-deleted)
  t_b1 uuid;
  at_a1 uuid; at_b1 uuid;           -- live note attachments (at_a2 soft-deleted)
  tpl_a uuid; tpl_b uuid;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (owner_id, 'owner@globalsearch.test', '{"display_name":"GS Owner"}'::jsonb);

  cid_a := (public.api_create_company(owner_id, 'Search Co A', 'US', '212', true)->>'id')::uuid;
  cid_b := (public.api_create_company(owner_id, 'Search Co B', 'US', '415', true)->>'id')::uuid;

  insert into public.phone_numbers (company_id, status, provisioning_key, country, number_e164)
  values (cid_a, 'active', 'gs-key-a', 'US', '+12125551000') returning id into num_a;
  insert into public.phone_numbers (company_id, status, provisioning_key, country, number_e164)
  values (cid_b, 'active', 'gs-key-b', 'US', '+14155551000') returning id into num_b;

  insert into public.contacts (company_id, phone_e164, name)
  values (cid_a, '+14165550201', 'Pat Rivera') returning id into ct_a;
  insert into public.contacts (company_id, phone_e164, name)
  values (cid_b, '+14165550301', 'Sam Bravo') returning id into ct_b;
  update public.contacts
     set address = '81 Elmwood Avenue', notes = repeat('Previous visit complete. ', 9) || 'Use the solarium gate',
         business_name = 'Balsam Electrical', email = 'pat@spruce.example'
   where id = ct_a;
  insert into public.contact_addresses (company_id, contact_id, address)
  values (cid_a, ct_a, '12 Foxglove Lane'), (cid_b, ct_b, '42 Foxglove Lane');

  insert into public.conversations
    (company_id, contact_id, phone_number_id, status, last_message_at)
  values (cid_a, ct_a, num_a, 'open', '2026-07-03T12:10:00Z') returning id into cv_a;
  insert into public.conversations
    (company_id, contact_id, phone_number_id, status, last_message_at)
  values (cid_b, ct_b, num_b, 'open', '2026-07-03T12:00:00Z') returning id into cv_b;

  -- Company A messages: an inbound text, a NOTE (direction='note', status
  -- null — the messages_note_status constraint), and a second inbound that
  -- becomes the done task's source.
  insert into public.messages (company_id, conversation_id, direction, body, status, created_at)
  values (cid_a, cv_a, 'inbound', 'Please send the invoice for the deck job', 'received',
          '2026-07-03T12:00:00Z') returning id into m_a1;
  insert into public.messages (company_id, conversation_id, direction, body, status, sent_by_user_id, created_at)
  values (cid_a, cv_a, 'note', 'Customer prefers morning gutter visits and furnace filters', null, owner_id,
          '2026-07-03T12:05:00Z') returning id into m_a2;
  insert into public.messages (company_id, conversation_id, direction, body, status, created_at)
  values (cid_a, cv_a, 'inbound', 'Thanks again for the spring cleanup', 'received',
          '2026-07-03T12:10:00Z') returning id into m_a3;

  -- Company B messages: same searchable words as A — isolation must be by
  -- company_id, not by luck of vocabulary.
  insert into public.messages (company_id, conversation_id, direction, body, status, created_at)
  values (cid_b, cv_b, 'inbound', 'Please send the invoice for the patio job', 'received',
          '2026-07-03T12:00:00Z') returning id into m_b1;
  insert into public.messages (company_id, conversation_id, direction, body, status, sent_by_user_id, created_at)
  values (cid_b, cv_b, 'note', 'B-side note', null, owner_id,
          '2026-07-03T12:01:00Z') returning id into m_b2;

  -- Tasks. Completion DERIVES from the source message's done_at (D17):
  -- t_a2's source message is marked done below; t_a1 stays open. t_a3 shares
  -- t_a1's message (allowed: the partial-unique counts live rows only) and is
  -- soft-deleted — it must never surface.
  insert into public.tasks (company_id, message_id, conversation_id, title, description, created_by_user_id, created_at)
  values (cid_a, m_a1, cv_a, 'Send the invoice', 'Replace the busted furnace filter first', owner_id,
          '2026-07-03T13:00:00Z') returning id into t_a1;
  insert into public.tasks (company_id, message_id, conversation_id, title, description, created_by_user_id, created_at)
  values (cid_a, m_a3, cv_a, 'Schedule spring cleanup', '', owner_id,
          '2026-07-03T13:05:00Z') returning id into t_a2;
  insert into public.tasks (company_id, message_id, conversation_id, title, description, created_by_user_id, created_at, deleted_at)
  values (cid_a, m_a1, cv_a, 'Send the invoice reminder', '', owner_id,
          '2026-07-03T13:10:00Z', now());
  insert into public.tasks (company_id, message_id, conversation_id, title, description, created_by_user_id)
  values (cid_b, m_b1, cv_b, 'Send the invoice', '', owner_id) returning id into t_b1;
  update public.tasks set addr_street = '11 Woodbine Road' where id = t_a1;

  update public.messages set done_at = now(), done_by_user_id = owner_id where id = m_a3;

  -- Note-borne attachments (D19 generic table): one live, one soft-deleted.
  insert into public.attachments
    (company_id, owner_type, owner_id, conversation_id, storage_path, file_name, content_type, size_bytes, uploaded_by_user_id)
  values (cid_a, 'note', m_a2, cv_a,
          'attachments/' || cid_a || '/note/' || m_a2 || '/x-invoice.pdf',
          'invoice.pdf', 'application/pdf', 1234, owner_id)
  returning id into at_a1;
  insert into public.attachments
    (company_id, owner_type, owner_id, conversation_id, storage_path, file_name, content_type, size_bytes, uploaded_by_user_id, deleted_at)
  values (cid_a, 'note', m_a2, cv_a,
          'attachments/' || cid_a || '/note/' || m_a2 || '/x-invoice-old.pdf',
          'invoice-old.pdf', 'application/pdf', 1234, owner_id, now());
  insert into public.attachments
    (company_id, owner_type, owner_id, conversation_id, storage_path, file_name, content_type, size_bytes, uploaded_by_user_id)
  values (cid_b, 'note', m_b2, cv_b,
          'attachments/' || cid_b || '/note/' || m_b2 || '/x-invoice.pdf',
          'invoice.pdf', 'application/pdf', 1234, owner_id)
  returning id into at_b1;

  insert into public.templates (company_id, name, body, created_by)
  values (cid_a, 'Quote follow-up',
          repeat('Earlier text. ', 20) || 'Just checking in on the quote we sent over. Any questions?', owner_id)
  returning id into tpl_a;
  insert into public.templates (company_id, name, body, created_by)
  values (cid_b, 'Quote follow-up', 'Invoice attached for your records.', owner_id)
  returning id into tpl_b;

  create temporary table gs_fixture as
  select cid_a, cid_b, cv_a, cv_b, m_a1, m_a2, t_a1, t_a2, t_b1,
         at_a1, at_b1, tpl_a, tpl_b;
end $$;

do $$
declare
  f record;
  example record;
  results jsonb;
  hit jsonb;
begin
  select * into f from gs_fixture;
  for example in
    select * from (values
      ('Elmwood', 'address'), ('Foxglove', 'address'), ('solarium', 'notes'),
      ('Balsam', 'business_name'), ('spruce', 'email')
    ) as examples(query, field)
  loop
    results := public.api_search_v2(f.cid_a, example.query, 0, 10, 0, 0, 0)->'contacts';
    hit := results->0;
    if jsonb_array_length(results) is distinct from 1
       or hit->>'name' is distinct from 'Pat Rivera'
       or hit->>'matched' is distinct from example.field
       or strpos(coalesce(hit->>'matched_line', ''), example.query) = 0 then
      raise exception 'Contact detail search missed %', example.query;
    end if;
  end loop;
end $$;

-- ===========================================================================
-- G3. Conversations arm: hits now expose the matched message's `direction`
--     — an inbound hit says 'inbound'; a note-only match says 'note' (so the
--     palette can label notes). Snippets stay highlighted.
-- ===========================================================================
do $$
declare
  f record;
  r jsonb;
begin
  select * into f from gs_fixture;

  r := public.api_search_v2(f.cid_a, 'invoice', 10, 10, 10, 10, 10);
  if jsonb_array_length(r->'conversations') is distinct from 1
     or (r->'conversations'->0->>'id')::uuid is distinct from f.cv_a then
    raise exception 'G3 FAILED: invoice conversation hit wrong: %', r->'conversations';
  end if;
  if r->'conversations'->0->>'direction' is distinct from 'inbound' then
    raise exception 'G3 FAILED: inbound hit direction wrong: %',
      r->'conversations'->0->>'direction';
  end if;
  if (r->'conversations'->0->>'matched_message_id')::uuid is distinct from f.m_a1 then
    raise exception 'G3 FAILED: wrong matched message';
  end if;

  -- 'gutter' lives only in the note — the hit must be labeled direction='note'.
  r := public.api_search_v2(f.cid_a, 'gutter', 10, 10, 10, 10, 10);
  if jsonb_array_length(r->'conversations') is distinct from 1
     or r->'conversations'->0->>'direction' is distinct from 'note'
     or (r->'conversations'->0->>'matched_message_id')::uuid is distinct from f.m_a2 then
    raise exception 'G3 FAILED: note hit not exposed as direction=note: %',
      r->'conversations';
  end if;
  if r->'conversations'->0->>'snippet' not like '%<b>%' then
    raise exception 'G3 FAILED: snippet not highlighted';
  end if;

  r := public.api_search_v2(f.cid_a, 'furn', 10, 10, 10, 10, 10);
  if (r->'conversations'->0->>'matched_message_id')::uuid is distinct from f.m_a2
     or coalesce(r->'conversations'->0->>'snippet', '') not like '%<b>furnace</b>%' then
    raise exception 'G3 FAILED: prefix search missed the furnace note or its highlight';
  end if;

  r := public.api_search_v2(f.cid_a, '"morning gutt"', 10, 10, 10, 10, 10);
  if jsonb_array_length(r->'conversations') is distinct from 0
     or public.search_tsquery('"morning gutt') is distinct from websearch_to_tsquery('english', '"morning gutt')
     or public.search_tsquery('invoice the') is distinct from websearch_to_tsquery('english', 'invoice the') then
    raise exception 'G3 FAILED: prefix search changed a phrase or a query ending in a stop word';
  end if;

  raise notice 'G3 PASSED: conversation hits expose direction (inbound + note)';
end $$;

-- ===========================================================================
-- G4. Tasks arm: live rows only (soft-deleted excluded), title substring
--     match, FUZZY match on the description (trigram word similarity), and
--     `done` derived from the source message's done_at (D17 join read).
-- ===========================================================================
do $$
declare
  f record;
  r jsonb;
  hit jsonb;
begin
  select * into f from gs_fixture;

  -- Title substring: only the live A task — the soft-deleted 'Send the
  -- invoice reminder' and company B's identical title never surface.
  r := public.api_search_v2(f.cid_a, 'invoice', 10, 10, 10, 10, 10);
  if jsonb_array_length(r->'tasks') is distinct from 1 then
    raise exception 'G4 FAILED: expected 1 task hit, got %', r->'tasks';
  end if;
  hit := r->'tasks'->0;
  if (hit->>'id')::uuid is distinct from f.t_a1
     or hit->>'title' is distinct from 'Send the invoice'
     or (hit->>'conversation_id')::uuid is distinct from f.cv_a
     or (hit->>'done')::boolean is distinct from false
     or (hit->>'matched_at') is null then
    raise exception 'G4 FAILED: task hit shape wrong: %', hit;
  end if;

  -- Fuzzy description: 'furnac' (typo) matches 'furnace' inside the
  -- description via trigram word similarity — no substring, no title match.
  r := public.api_search_v2(f.cid_a, 'furnac', 10, 10, 10, 10, 10);
  if jsonb_array_length(r->'tasks') is distinct from 1
     or (r->'tasks'->0->>'id')::uuid is distinct from f.t_a1 then
    raise exception 'G4 FAILED: fuzzy description match missed: %', r->'tasks';
  end if;

  r := public.api_search_v2(f.cid_a, 'Woodbine', 0, 0, 10, 0, 0);
  if (r->'tasks'->0->>'id')::uuid is distinct from f.t_a1 then
    raise exception 'G4 FAILED: task street address did not match';
  end if;

  -- Derived done: t_a2's source message is done → the hit says done=true.
  r := public.api_search_v2(f.cid_a, 'cleanup', 10, 10, 10, 10, 10);
  if jsonb_array_length(r->'tasks') is distinct from 1
     or (r->'tasks'->0->>'id')::uuid is distinct from f.t_a2
     or (r->'tasks'->0->>'done')::boolean is distinct from true then
    raise exception 'G4 FAILED: derived done wrong: %', r->'tasks';
  end if;

  raise notice 'G4 PASSED: tasks arm — live-only, fuzzy description, derived done';
end $$;

-- ===========================================================================
-- G5. Attachments arm: fuzzy file_name (misspelled 'invoise' finds
--     invoice.pdf), soft-deleted rows excluded, hit carries owner_type /
--     conversation_id / content_type for the deep link.
-- ===========================================================================
do $$
declare
  f record;
  r jsonb;
  hit jsonb;
begin
  select * into f from gs_fixture;

  r := public.api_search_v2(f.cid_a, 'invoise', 10, 10, 10, 10, 10);
  if jsonb_array_length(r->'attachments') is distinct from 1 then
    raise exception 'G5 FAILED: fuzzy filename expected 1 hit, got %', r->'attachments';
  end if;
  hit := r->'attachments'->0;
  if (hit->>'id')::uuid is distinct from f.at_a1
     or hit->>'file_name' is distinct from 'invoice.pdf'
     or hit->>'owner_type' is distinct from 'note'
     or (hit->>'conversation_id')::uuid is distinct from f.cv_a
     or hit->>'content_type' is distinct from 'application/pdf'
     or (hit->>'created_at') is null then
    raise exception 'G5 FAILED: attachment hit shape wrong: %', hit;
  end if;

  -- Substring match too; still exactly one (the soft-deleted invoice-old.pdf
  -- never surfaces; B''s invoice.pdf is another company).
  r := public.api_search_v2(f.cid_a, 'invoice', 10, 10, 10, 10, 10);
  if jsonb_array_length(r->'attachments') is distinct from 1
     or (r->'attachments'->0->>'id')::uuid is distinct from f.at_a1 then
    raise exception 'G5 FAILED: substring filename match wrong: %', r->'attachments';
  end if;

  raise notice 'G5 PASSED: attachments arm — fuzzy filename, live-only, deep-link fields';
end $$;

-- ===========================================================================
-- G6. Templates arm: name match and body match, each hit carrying a body
--     snippet (left 160 — the list-snippet convention).
-- ===========================================================================
do $$
declare
  f record;
  r jsonb;
begin
  select * into f from gs_fixture;

  r := public.api_search_v2(f.cid_a, 'follow', 10, 10, 10, 10, 10);
  if jsonb_array_length(r->'templates') is distinct from 1
     or (r->'templates'->0->>'id')::uuid is distinct from f.tpl_a
     or r->'templates'->0->>'name' is distinct from 'Quote follow-up' then
    raise exception 'G6 FAILED: template name match wrong: %', r->'templates';
  end if;

  -- 'checking' lives only in the body; the snippet must carry it.
  r := public.api_search_v2(f.cid_a, 'checking', 10, 10, 10, 10, 10);
  if jsonb_array_length(r->'templates') is distinct from 1
     or (r->'templates'->0->>'id')::uuid is distinct from f.tpl_a then
    raise exception 'G6 FAILED: template body match wrong: %', r->'templates';
  end if;
  if coalesce(r->'templates'->0->>'snippet', '') not like '…%checking%'
     or length(r->'templates'->0->>'snippet') > 160 then
    raise exception 'G6 FAILED: template snippet wrong: %', r->'templates'->0;
  end if;

  raise notice 'G6 PASSED: templates arm — name + body match with snippet';
end $$;

-- ===========================================================================
-- G7. Cross-company isolation: company B (which owns rows with the SAME
--     searchable words) sees only its own hits in every arm; a company that
--     owns nothing sees empty arms everywhere.
-- ===========================================================================
do $$
declare
  f record;
  r jsonb;
begin
  select * into f from gs_fixture;

  r := public.api_search_v2(f.cid_b, 'invoice', 10, 10, 10, 10, 10);
  if jsonb_array_length(r->'conversations') is distinct from 1
     or (r->'conversations'->0->>'id')::uuid is distinct from f.cv_b then
    raise exception 'G7 FAILED: B conversations leaked/missed: %', r->'conversations';
  end if;
  if jsonb_array_length(r->'tasks') is distinct from 1
     or (r->'tasks'->0->>'id')::uuid is distinct from f.t_b1 then
    raise exception 'G7 FAILED: B tasks leaked/missed: %', r->'tasks';
  end if;
  if jsonb_array_length(r->'attachments') is distinct from 1
     or (r->'attachments'->0->>'id')::uuid is distinct from f.at_b1 then
    raise exception 'G7 FAILED: B attachments leaked/missed: %', r->'attachments';
  end if;
  if jsonb_array_length(r->'templates') is distinct from 1
     or (r->'templates'->0->>'id')::uuid is distinct from f.tpl_b then
    raise exception 'G7 FAILED: B templates leaked/missed: %', r->'templates';
  end if;

  -- A company that owns nothing: every arm empty.
  r := public.api_search_v2(gen_random_uuid(), 'invoice', 10, 10, 10, 10, 10);
  if jsonb_array_length(r->'conversations') is distinct from 0
     or jsonb_array_length(r->'contacts') is distinct from 0
     or jsonb_array_length(r->'tasks') is distinct from 0
     or jsonb_array_length(r->'attachments') is distinct from 0
     or jsonb_array_length(r->'templates') is distinct from 0 then
    raise exception 'G7 FAILED: cross-tenant leak: %', r;
  end if;

  raise notice 'G7 PASSED: every arm is company-scoped';
end $$;

-- ===========================================================================
-- G8. First-page-only arms: a 0 limit (what the Worker passes on cursored
--     pages, the p_contact_limit pattern) suppresses that arm while the
--     conversations arm keeps paginating.
-- ===========================================================================
do $$
declare
  f record;
  r jsonb;
begin
  select * into f from gs_fixture;

  r := public.api_search_v2(f.cid_a, 'invoice', 10, 0, 0, 0, 0);
  if jsonb_array_length(r->'conversations') is distinct from 1 then
    raise exception 'G8 FAILED: conversations arm suppressed by other limits';
  end if;
  if jsonb_array_length(r->'contacts') is distinct from 0
     or jsonb_array_length(r->'tasks') is distinct from 0
     or jsonb_array_length(r->'attachments') is distinct from 0
     or jsonb_array_length(r->'templates') is distinct from 0 then
    raise exception 'G8 FAILED: 0 limits not honored: %', r;
  end if;

  raise notice 'G8 PASSED: 0-limit suppression for first-page-only arms';
end $$;

-- ===========================================================================
-- G9. LIKE-metacharacter escaping (20260704040000_search_escape.sql): the four
--     new ilike arms treat `%`, `_`, and `\` in the query as LITERAL text, not
--     wildcards. Exercised on the attachments arm because its only fuzzy path
--     is similarity() on file_name — which scores 0 for these one-/three-char
--     queries against the decoys — so the ONLY way a row surfaces is the
--     (now-escaped) ilike substring match, isolating the fix.
--
--     Six files in one company: one carries a literal '50%', a decoy carries
--     '5000' (a wildcard '%50%%' would false-match it), one carries an
--     underscore, a decoy carries a plain letter there, one carries a
--     backslash, and one is arbitrary. Before the fix a bare '%' or '_' dumped
--     ALL six and '50%' matched the 5000 decoy; after, each query returns only
--     the row that literally contains the metacharacter.
-- ===========================================================================
do $$
declare
  owner_id uuid := '32222222-2222-4222-8222-222222222222';
  cid uuid; num uuid; ct uuid; cv uuid; m uuid;
  r jsonb;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (owner_id, 'owner@searchesc.test', '{"display_name":"Esc Owner"}'::jsonb);
  cid := (public.api_create_company(owner_id, 'Esc Co', 'US', '212', true)->>'id')::uuid;
  insert into public.phone_numbers (company_id, status, provisioning_key, country, number_e164)
  values (cid, 'active', 'esc-key', 'US', '+12125559000') returning id into num;
  insert into public.contacts (company_id, phone_e164, name)
  values (cid, '+14165559201', 'Esc Contact') returning id into ct;
  insert into public.conversations (company_id, contact_id, phone_number_id, status, last_message_at)
  values (cid, ct, num, 'open', '2026-07-03T12:00:00Z') returning id into cv;
  insert into public.messages (company_id, conversation_id, direction, body, status, sent_by_user_id, created_at)
  values (cid, cv, 'note', 'esc note', null, owner_id, '2026-07-03T12:00:00Z') returning id into m;

  insert into public.attachments
    (company_id, owner_type, owner_id, conversation_id, storage_path, file_name, content_type, size_bytes, uploaded_by_user_id)
  values
    (cid, 'note', m, cv, 'p/pct.pdf',   'report 50% off.pdf',    'application/pdf', 1, owner_id),
    (cid, 'note', m, cv, 'p/dec.pdf',   'report 5000 units.pdf', 'application/pdf', 1, owner_id),
    (cid, 'note', m, cv, 'p/us.pdf',    'under_score.pdf',       'application/pdf', 1, owner_id),
    (cid, 'note', m, cv, 'p/ux.pdf',    'underXscore.pdf',       'application/pdf', 1, owner_id),
    (cid, 'note', m, cv, 'p/bs.pdf',
      'C' || chr(92) || 'Users' || chr(92) || 'home.pdf',        'application/pdf', 1, owner_id),
    (cid, 'note', m, cv, 'p/plain.pdf', 'quarterly-summary.pdf', 'application/pdf', 1, owner_id);

  -- A bare '%' is a wildcard pre-fix (would match all six). Escaped, it matches
  -- only the file whose name literally contains a percent sign.
  r := public.api_search_v2(cid, '%', 0, 0, 0, 10, 0);
  if jsonb_array_length(r->'attachments') is distinct from 1
     or r->'attachments'->0->>'file_name' is distinct from 'report 50% off.pdf' then
    raise exception 'G9 FAILED: bare %% not escaped: %', r->'attachments';
  end if;

  -- A bare '_' is a single-char wildcard pre-fix. Escaped, only the underscore
  -- file surfaces — not underXscore.pdf.
  r := public.api_search_v2(cid, '_', 0, 0, 0, 10, 0);
  if jsonb_array_length(r->'attachments') is distinct from 1
     or r->'attachments'->0->>'file_name' is distinct from 'under_score.pdf' then
    raise exception 'G9 FAILED: bare _ not escaped: %', r->'attachments';
  end if;

  -- '50%' must match the literal-'50%' file and NOT the '5000' row that a
  -- trailing-wildcard '%50%%' would have false-matched, nor any arbitrary row.
  r := public.api_search_v2(cid, '50%', 0, 0, 0, 10, 0);
  if jsonb_array_length(r->'attachments') is distinct from 1
     or r->'attachments'->0->>'file_name' is distinct from 'report 50% off.pdf' then
    raise exception 'G9 FAILED: 50%% gave false positives: %', r->'attachments';
  end if;

  -- A single backslash: escaped to a literal, it finds the one file whose name
  -- contains a backslash (pre-fix a trailing '\' broke the pattern entirely).
  r := public.api_search_v2(cid, chr(92), 0, 0, 0, 10, 0);
  if jsonb_array_length(r->'attachments') is distinct from 1
     or r->'attachments'->0->>'file_name' is distinct from 'C' || chr(92) || 'Users' || chr(92) || 'home.pdf' then
    raise exception 'G9 FAILED: backslash not findable: %', r->'attachments';
  end if;

  raise notice 'G9 PASSED: ilike arms escape %%, _, and \\ as literals';
end $$;

-- ===========================================================================
-- G10 (#106). p_hidden_number_ids denies EVERY conversation-anchored arm
--     (conversations, tasks, attachments) — a restricted member can't discover
--     hidden-number content through search; templates (not number-anchored)
--     are untouched. Filtering in SQL keeps the keyset window full of visible
--     hits, so the cursor never truncates.
-- ===========================================================================
do $$
declare
  f record;
  num uuid;
  r_open jsonb; r_hidden jsonb;
begin
  select * into f from gs_fixture;
  select phone_number_id into num from public.conversations where id = f.cv_a;

  -- Baseline: 'invoice' hits the conversation, the task, and the attachment.
  r_open := public.api_search_v2(f.cid_a, 'invoice', 10, 10, 10, 10, 10);
  if jsonb_array_length(r_open->'conversations') = 0
     or jsonb_array_length(r_open->'tasks') = 0
     or jsonb_array_length(r_open->'attachments') = 0 then
    raise exception 'G10 FAILED: baseline arms unexpectedly empty: %', r_open;
  end if;

  -- Hiding the conversation's number empties all three anchored arms; the
  -- template hit (Quote follow-up body has 'invoice' in B, but A's template is
  -- name-matched only — assert templates arm is simply untouched by the filter).
  r_hidden := public.api_search_v2(
    f.cid_a, 'invoice', 10, 10, 10, 10, 10, null, null, array[num]::uuid[]);
  if jsonb_array_length(r_hidden->'conversations') is distinct from 0
     or jsonb_array_length(r_hidden->'tasks') is distinct from 0
     or jsonb_array_length(r_hidden->'attachments') is distinct from 0 then
    raise exception 'G10 FAILED: hidden number still surfaces in search: %', r_hidden;
  end if;
  -- Templates are not number-anchored, so the deny list must not touch them.
  if jsonb_array_length(r_hidden->'templates')
     is distinct from jsonb_array_length(r_open->'templates') then
    raise exception 'G10 FAILED: templates arm changed under the deny filter';
  end if;

  raise notice 'G10 PASSED: p_hidden_number_ids denies conversation/task/attachment arms';
end $$;

-- ===========================================================================
-- G11. Phone numbers written the way people write them. The stored value is
--      E.164 (+14165550201), but a number is read, spoken, texted and DISPLAYED
--      BY THIS PRODUCT with punctuation. Matching the stored string as a bare
--      substring found the digits-only spellings and nothing else, so a number
--      copied out of the app and pasted back into search returned no results.
--
--      A number the company does not hold still finds nothing: the digits arm
--      widens which spellings match, never which contacts.
-- ===========================================================================
do $$
declare
  f record;
  r jsonb;
  q text;
begin
  select * into f from gs_fixture;

  foreach q in array array[
    '+14165550201',
    '14165550201',
    '4165550201',
    '416-555-0201',
    '(416) 555-0201',
    '416 555 0201',
    '555-0201',
    '0201'
  ] loop
    r := public.api_search_v2(f.cid_a, q, 0, 10, 0, 0, 0);
    if jsonb_array_length(r->'contacts') is distinct from 1
       or r->'contacts'->0->>'phone_e164' is distinct from '+14165550201' then
      raise exception 'G11 FAILED: % did not find the contact: %', q, r;
    end if;
  end loop;

  -- A formatted number belonging to nobody here matches nobody here.
  r := public.api_search_v2(f.cid_a, '(519) 000-0000', 0, 10, 0, 0, 0);
  if jsonb_array_length(r->'contacts') is distinct from 0 then
    raise exception 'G11 FAILED: an unrelated number matched: %', r;
  end if;

  -- A name search must be unaffected by the digits arm.
  r := public.api_search_v2(f.cid_a, 'Pat Rivera', 0, 10, 0, 0, 0);
  if jsonb_array_length(r->'contacts') is distinct from 1 then
    raise exception 'G11 FAILED: name search regressed: %', r;
  end if;

  raise notice 'G11 PASSED: a phone number matches however it is written';
end $$;

do $$
declare
  f record;
  contact_id uuid;
  hidden_number_id uuid;
  result jsonb;
begin
  select * into f from gs_fixture;
  select c.contact_id, c.phone_number_id into contact_id, hidden_number_id
    from public.conversations c where c.id = f.cv_a;

  insert into public.contacts (company_id, phone_e164, name, merged_into, merged_at)
    values (f.cid_a, '+14165550197', 'Pat Rivera', contact_id, now());

  result := public.api_search_v2(f.cid_a, 'Pat Rivera', 0, 10, 0, 0, 0);
  if jsonb_array_length(result->'contacts') is distinct from 1
     or (result->'contacts'->0->>'id')::uuid is distinct from contact_id
     or (result->'contacts'->0->'conversation'->>'id')::uuid is distinct from f.cv_a then
    raise exception 'Contact search did not return the live contact with its thread: %', result;
  end if;

  result := public.api_search_v2(
    f.cid_a, 'Pat Rivera', 0, 10, 0, 0, 0, null, null, array[hidden_number_id]);
  if (result->'contacts'->0->'conversation') is distinct from 'null'::jsonb then
    raise exception 'Contact search exposed a thread on a hidden number: %', result;
  end if;
end $$;

do $$
declare
  f record;
  first_id uuid := '55000000-0000-4000-8000-000000000111';
  second_id uuid := '55000000-0000-4000-8000-000000000112';
  unnamed_id uuid := '55000000-0000-4000-8000-000000000113';
  thread_number uuid;
  new_thread uuid;
  last_at timestamptz := '2026-11-12 13:30:00+00';
  created timestamptz := '2026-10-01 12:00:00+00';
  marker text := 'Aurora Survey';
  result jsonb;
begin
  select * into f from gs_fixture;
  select phone_number_id into thread_number from public.conversations where id = f.cv_a;
  insert into public.contacts (id, company_id, phone_e164, name, business_name, created_at)
  values (first_id, f.cid_a, '+14165550401', 'Zoë', marker, created),
         (second_id, f.cid_a, '+14165550402', 'ZOË', marker, created),
         (unnamed_id, f.cid_a, '+14165550403', null, marker, created);
  insert into public.conversations (company_id, contact_id, phone_number_id, last_message_at)
  values (f.cid_a, first_id, thread_number, last_at)
  returning id into new_thread;
  insert into public.conversations (company_id, contact_id, phone_number_id, last_message_at)
  values (f.cid_a, second_id, thread_number, last_at);
  insert into public.contact_phones (company_id, contact_id, phone_e164)
  values (f.cid_a, first_id, '+14165550409');
  insert into public.contacts (company_id, phone_e164, business_name, merged_into, merged_at)
  values (f.cid_a, '+14165550404', marker, first_id, now());

  if (select array_agg(c.id) from public.api_sorted_contacts(f.cid_a, 'name', 3, marker) c)
       is distinct from array[first_id, second_id, unnamed_id]
     or (select c.id from public.api_sorted_contacts(f.cid_a, 'name', 1, marker,
       p_after_id => first_id, p_after_name => 'Zoë') c) is distinct from second_id
     or (select c.id from public.api_sorted_contacts(f.cid_a, 'name', 1, marker,
       p_after_id => second_id, p_after_name => 'ZOË') c) is distinct from unnamed_id then
    raise exception 'Name sort lost a tie or ordered an unnamed contact ahead of a name';
  end if;
  if (select array_agg(c.id) from public.api_sorted_contacts(f.cid_a, 'recent', 3, marker) c)
       is distinct from array[second_id, first_id, unnamed_id]
     or (select c.id from public.api_sorted_contacts(f.cid_a, 'recent', 1, marker,
       p_after_id => second_id, p_after_at => last_at) c) is distinct from first_id
     or (select c.id from public.api_sorted_contacts(f.cid_a, 'recent', 1, marker,
       p_after_id => first_id, p_after_at => last_at) c) is distinct from unnamed_id then
    raise exception 'Activity sort lost a timestamp tie or did not page past active contacts';
  end if;
  if (select array_agg(c.id) from public.api_sorted_contacts(f.cid_a, 'added', 3, marker) c)
       is distinct from array[unnamed_id, second_id, first_id]
     or (select c.id from public.api_sorted_contacts(f.cid_a, 'added', 1, marker,
       p_after_id => unnamed_id, p_after_at => created) c) is distinct from second_id then
    raise exception 'Added sort lost a creation time tie';
  end if;

  result := public.api_search_v2(f.cid_a, marker, 0, 10, 0, 0, 0);
  if (select array_agg((item->>'id')::uuid order by item->>'id') from jsonb_array_elements(result->'contacts') item)
       is distinct from array[first_id, second_id, unnamed_id]
     or exists (select 1 from public.api_sorted_contacts(f.cid_b, 'name', 3, marker)) then
    raise exception 'Global and list search diverged or exposed a different workspace';
  end if;

  result := public.api_search_v2(f.cid_a, '(416) 555-0409', 0, 10, 0, 0, 0);
  if (select array_agg((item->>'id')::uuid) from jsonb_array_elements(result->'contacts') item)
       is distinct from array[first_id]
     or (select array_agg(c.id) from public.api_sorted_contacts(f.cid_a, 'added', 10, '(416) 555-0409') c)
       is distinct from array[first_id] then
    raise exception 'Global and list search should find the same owner for a formatted alternate number';
  end if;

  update public.conversations set deleted_at = now() where id = new_thread;
  if (select c.last_activity_at from public.contacts c where c.id = first_id) is not null then
    raise exception 'A trashed conversation still drives contact activity';
  end if;
end $$;

do $$
declare
  f record;
  note_id uuid;
  accent_id uuid;
  result jsonb;
begin
  select * into f from gs_fixture;
  select id into note_id from public.messages
   where company_id = f.cid_a and conversation_id = f.cv_a and direction = 'note';

  insert into public.messages (company_id, conversation_id, direction, body, status, deleted_at)
  values (f.cid_a, f.cv_a, 'inbound', 'Furnace service', 'received', now());
  insert into public.messages (company_id, conversation_id, direction, body, status, reaction_to_message_id, reaction_emoji)
  values (f.cid_a, f.cv_a, 'inbound', 'Liked furnace service', 'received', note_id, '👍');
  insert into public.messages (company_id, conversation_id, direction, body, status)
  values (f.cid_b, f.cv_b, 'inbound', 'Furnace service', 'received');

  if (select array_agg(id) from public.api_find_thread_messages(f.cid_a, f.cv_a, 'furn'))
       is distinct from array[note_id]
     or exists (select 1 from public.api_find_thread_messages(f.cid_a, f.cv_b, 'furn')) then
    raise exception 'Find in thread missed the note or returned hidden or unrelated messages';
  end if;

  insert into public.messages (company_id, conversation_id, direction, body, status)
  values (f.cid_a, f.cv_a, 'inbound',
    repeat('Earlier message. ', 20) || 'The café espresso machine needs a filter.', 'received')
  returning id into accent_id;
  result := public.api_search_v2(f.cid_a, '"cafe espresso"', 10, 0, 0, 0, 0);
  if (result->'conversations'->0->>'matched_message_id')::uuid is distinct from accent_id
     or coalesce(result->'conversations'->0->>'snippet', '') not like '%café%'
     or (select array_agg(id) from public.api_find_thread_messages(f.cid_a, f.cv_a, '"cafe espresso"'))
       is distinct from array[accent_id]
     or exists (select 1 from public.api_find_thread_messages(f.cid_a, f.cv_a, '"espresso cafe"')) then
    raise exception 'Accent folding lost the original spelling or changed phrase matching';
  end if;
end $$;

-- Accents are for reading: "cote" finds Jean Côté, in the list, in the global search and
-- in the export, and so does his other address (20261231235200).
do $$
declare
  company uuid := (select cid_b from gs_fixture);
  person uuid := gen_random_uuid();
  typed text;
  listed uuid[];
begin
  insert into public.contacts (id, company_id, phone_e164, name, address, business_name, notes, custom_fields)
  values (person, company, '+15145550187', 'Jean Côté', '12 rue Saint-André, Montréal',
          'Rénovations Lévesque', 'Clé chez Hélène', '{"system":"Électrique"}');
  insert into public.contact_addresses (company_id, contact_id, address, is_primary)
  values (company, person, '4 chemin de l’Église', false);

  foreach typed in array array['cote', 'COTE', 'Côté', 'saint-andre', 'montreal', 'levesque', 'renovations',
                               'helene', 'electrique', 'l''eglise', 'l’Église', '555-0187'] loop
    select array_agg(id) into listed from public.api_sorted_contacts(company, 'name', 50, typed);
    if listed is distinct from array[person] then
      raise exception 'Searching the list for % found %', typed, listed;
    end if;
    select array_agg(id) into listed from public.api_contacts_matching(company, typed);
    if listed is distinct from array[person] then
      raise exception 'The export of a search for % holds %', typed, listed;
    end if;
  end loop;
  if (public.api_search_v2(company, 'cote', 0, 10, 0, 0, 0) -> 'contacts' -> 0 ->> 'id')::uuid is distinct from person then
    raise exception 'The global search misses a name when its accents are left out';
  end if;

  -- And the same in tasks and saved replies, with the words shown around what was found.
  insert into public.tasks (company_id, created_by_user_id, title, description)
  select company, owner_user_id, 'Remplacer la fenêtre', 'Après l’évier bouché' from public.companies where id = company;
  insert into public.templates (company_id, name, body) values (company, 'Arrivée', 'Le technicien arrivera bientôt');
  if public.api_search_v2(company, 'fenetre', 0, 0, 10, 0, 0) -> 'tasks' -> 0 ->> 'title' is distinct from 'Remplacer la fenêtre'
     or jsonb_array_length(public.api_search_v2(company, 'evier', 0, 0, 10, 0, 0) -> 'tasks') is distinct from 1
     or public.api_search_v2(company, 'arrivee', 0, 0, 0, 0, 10) -> 'templates' -> 0 ->> 'name' is distinct from 'Arrivée'
     or public.api_search_v2(company, 'bientot', 0, 0, 0, 0, 10) -> 'templates' -> 0 ->> 'snippet'
          is distinct from 'Le technicien arrivera bientôt' then
    raise exception 'Tasks or saved replies are missed when their accents are left out';
  end if;

  -- A sign that means "anything" to the database is still only that sign.
  if exists (select 1 from public.api_contacts_matching(company, 'c%t'))
     or exists (select 1 from public.api_contacts_matching((select cid_a from gs_fixture), 'cote')) then
    raise exception 'The search takes a sign for a wildcard, or reaches another company';
  end if;
end $$;

rollback;

select 'ALL GLOBAL SEARCH TESTS PASSED' as result;
