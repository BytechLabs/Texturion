-- Deleted files wait in the Trash for 30 days, uploads are measured against what a
-- workspace stores, and the conversation's file list leaves out deleted notes.
-- One transaction, rolled back.

\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email) values
  ('f1100000-0000-4000-8000-00000000000a', 'files-owner@test.local'),
  ('f1100000-0000-4000-8000-00000000000b', 'files-other@test.local');
insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at,
   subscription_status, plan)
values
  ('f1100000-0000-4000-8000-0000000000c1', 'Files Co',
   'f1100000-0000-4000-8000-00000000000a', 'US', '415', now(), 'active', 'starter'),
  ('f1100000-0000-4000-8000-0000000000c2', 'Other Files Co',
   'f1100000-0000-4000-8000-00000000000b', 'US', '415', now(), 'active', 'starter');
insert into public.company_members (company_id, user_id, role) values
  ('f1100000-0000-4000-8000-0000000000c1', 'f1100000-0000-4000-8000-00000000000a', 'owner');
insert into public.phone_numbers
  (id, company_id, provisioning_key, country, number_e164, status)
values ('f1100000-0000-4000-8000-0000000000f1', 'f1100000-0000-4000-8000-0000000000c1',
        'files-1', 'US', '+12125557301', 'active');
insert into public.contacts (id, company_id, phone_e164, name)
values ('f1100000-0000-4000-8000-0000000000d1', 'f1100000-0000-4000-8000-0000000000c1',
        '+12125559301', 'Files Customer');
insert into public.conversations (id, company_id, contact_id, phone_number_id)
values ('f1100000-0000-4000-8000-0000000000e1', 'f1100000-0000-4000-8000-0000000000c1',
        'f1100000-0000-4000-8000-0000000000d1', 'f1100000-0000-4000-8000-0000000000f1');
insert into public.messages (id, company_id, conversation_id, direction, body, sent_by_user_id)
values ('f1100000-0000-4000-8000-000000000101', 'f1100000-0000-4000-8000-0000000000c1',
        'f1100000-0000-4000-8000-0000000000e1', 'note', 'Photos of the job',
        'f1100000-0000-4000-8000-00000000000a');
insert into public.attachments
  (id, company_id, owner_type, owner_id, conversation_id, storage_path, preview_path,
   file_name, content_type, size_bytes, preview_bytes, uploaded_by_user_id, created_at)
values
  ('f1100000-0000-4000-8000-000000000201', 'f1100000-0000-4000-8000-0000000000c1', 'note',
   'f1100000-0000-4000-8000-000000000101', 'f1100000-0000-4000-8000-0000000000e1',
   'files/a.jpg', 'files/a-preview.jpg', 'a.jpg', 'image/jpeg', 1000, 100,
   'f1100000-0000-4000-8000-00000000000a', now() - interval '2 minutes'),
  ('f1100000-0000-4000-8000-000000000202', 'f1100000-0000-4000-8000-0000000000c1', 'note',
   'f1100000-0000-4000-8000-000000000101', 'f1100000-0000-4000-8000-0000000000e1',
   'files/b.pdf', null, 'b.pdf', 'application/pdf', 500, null,
   'f1100000-0000-4000-8000-00000000000a', now() - interval '1 minute');

-- DF-1. A deleted file is in the Trash with its details, once files are asked for.
do $$
declare
  co uuid := 'f1100000-0000-4000-8000-0000000000c1';
  file uuid := 'f1100000-0000-4000-8000-000000000201';
  item jsonb;
begin
  update public.attachments
     set deleted_at = now(), trashed_at = now(),
         deleted_by_user_id = 'f1100000-0000-4000-8000-00000000000a'
   where id = file;
  if exists (select 1 from public.api_list_trash(co, 50)) then
    raise exception 'DF-1 FAILED: a list that did not ask for files got one';
  end if;
  select t into item from public.api_list_trash(co, 50, null, null, null, true) t;
  if item ->> 'kind' is distinct from 'file' or item ->> 'id' is distinct from file::text
     or item ->> 'file_name' is distinct from 'a.jpg'
     or item ->> 'contact_name' is distinct from 'Files Customer'
     or item ->> 'deleted_by_user_id' is distinct from 'f1100000-0000-4000-8000-00000000000a'
     or (item ->> 'purge_after')::timestamptz is distinct from now() + interval '30 days' then
    raise exception 'DF-1 FAILED: the Trash row is wrong: %', item;
  end if;
  if exists (select 1 from public.api_list_trash('f1100000-0000-4000-8000-0000000000c2', 50, null, null, null, true)) then
    raise exception 'DF-1 FAILED: another workspace saw the file';
  end if;
  raise notice 'DF-1 PASSED: a deleted file is listed';
end $$;

-- DF-2. While its note is in the Trash the file waits with it, out of the list.
do $$
declare
  co uuid := 'f1100000-0000-4000-8000-0000000000c1';
  usr uuid := 'f1100000-0000-4000-8000-00000000000a';
  file uuid := 'f1100000-0000-4000-8000-000000000201';
begin
  update public.messages set deleted_at = now() where id = 'f1100000-0000-4000-8000-000000000101';
  if exists (select 1 from public.api_list_trash(co, 50, null, null, null, true) t where t ->> 'kind' = 'file')
     or public.api_restore_trash(co, usr, 'file', file) ->> 'outcome' is distinct from 'not_found' then
    raise exception 'DF-2 FAILED: a file came back without its note';
  end if;
  update public.messages set deleted_at = null where id = 'f1100000-0000-4000-8000-000000000101';
  raise notice 'DF-2 PASSED: a file waits for its note';
end $$;

-- DF-3. Restore puts it back; another workspace cannot; a file deleted along with its
--       task is not in the Trash on its own.
do $$
declare
  co uuid := 'f1100000-0000-4000-8000-0000000000c1';
  usr uuid := 'f1100000-0000-4000-8000-00000000000a';
  file uuid := 'f1100000-0000-4000-8000-000000000201';
  r jsonb;
begin
  if public.api_restore_trash('f1100000-0000-4000-8000-0000000000c2', usr, 'file', file)
       ->> 'outcome' is distinct from 'not_found' then
    raise exception 'DF-3 FAILED: another workspace restored the file';
  end if;
  -- Restore first, then read: one statement would read the row as it was before.
  r := public.api_restore_trash(co, usr, 'file', file);
  if r ->> 'outcome' is distinct from 'restored'
     or exists (select 1 from public.attachments where id = file
                 and (deleted_at is not null or trashed_at is not null or deleted_by_user_id is not null)) then
    raise exception 'DF-3 FAILED: the file was not restored';
  end if;
  update public.attachments set deleted_at = now() where id = file;
  if public.api_restore_trash(co, usr, 'file', file) ->> 'outcome' is distinct from 'not_found'
     or exists (select 1 from public.api_list_trash(co, 50, null, null, null, true)) then
    raise exception 'DF-3 FAILED: a file deleted with its owner was in the Trash';
  end if;
  update public.attachments set deleted_at = null where id = file;
  raise notice 'DF-3 PASSED: restore';
end $$;

-- DF-4. After 30 days it is due. Its stored paths are kept while another file uses
--       them, and purging leaves an audit row.
do $$
declare
  co uuid := 'f1100000-0000-4000-8000-0000000000c1';
  file uuid := 'f1100000-0000-4000-8000-000000000201';
  twin uuid := 'f1100000-0000-4000-8000-000000000203';
  r jsonb;
begin
  update public.attachments
     set deleted_at = now() - interval '29 days', trashed_at = now() - interval '29 days'
   where id = file;
  if exists (select 1 from public.api_trash_due(50) d where d.id = file) then
    raise exception 'DF-4 FAILED: the file was due before 30 days';
  end if;
  update public.attachments
     set deleted_at = now() - interval '31 days', trashed_at = now() - interval '31 days'
   where id = file;
  if not exists (select 1 from public.api_trash_due(50) d where d.id = file and d.kind = 'file') then
    raise exception 'DF-4 FAILED: the file was not due after 30 days';
  end if;
  if (select count(*) from public.api_attachment_paths_in_use(array['files/a.jpg'])) is distinct from 1 then
    raise exception 'DF-4 FAILED: a file in the Trash must keep its stored copy';
  end if;

  insert into public.attachments
    (id, company_id, owner_type, owner_id, conversation_id, storage_path, file_name, size_bytes)
  values (twin, co, 'note', 'f1100000-0000-4000-8000-000000000101',
          'f1100000-0000-4000-8000-0000000000e1', 'files/a.jpg', 'copy.jpg', 1000);
  if (select array_agg(p.path) from public.api_trash_object_paths('file', file) p)
       is distinct from array['files/a-preview.jpg'] then
    raise exception 'DF-4 FAILED: a stored copy another file uses was offered for removal';
  end if;

  r := public.api_purge_trash_item('file', file);
  if r ->> 'outcome' is distinct from 'purged'
     or exists (select 1 from public.attachments where id = file)
     or not exists (select 1 from public.attachments where id = twin)
     or not exists (select 1 from public.audit_log
                     where company_id = co and action = 'record.purged'
                       and target_type = 'file' and target_id = file::text) then
    raise exception 'DF-4 FAILED: the purge';
  end if;
  if public.api_purge_trash_item('file', twin) ->> 'outcome' is distinct from 'not_found' then
    raise exception 'DF-4 FAILED: a file that is not in the Trash was purged';
  end if;
  delete from public.attachments where id = twin;
  raise notice 'DF-4 PASSED: purge after 30 days';
end $$;

-- DF-5. The upload claim counts stored files once, the Trash included, and refuses the
--       upload that would pass the ceiling.
do $$
declare
  co uuid := 'f1100000-0000-4000-8000-0000000000c1';
  usr uuid := 'f1100000-0000-4000-8000-00000000000a';
  note uuid := 'f1100000-0000-4000-8000-000000000101';
  conv uuid := 'f1100000-0000-4000-8000-0000000000e1';
begin
  -- b.pdf (500) is live; make it wait in the Trash: it still counts.
  update public.attachments set deleted_at = now(), trashed_at = now()
   where id = 'f1100000-0000-4000-8000-000000000202';
  if (public.claim_attachment_storage(co, 'note', note, conv, 'files/c.pdf', 'c.pdf',
        'application/pdf', 501, usr, 1000) ->> 'allowed')::boolean then
    raise exception 'DF-5 FAILED: an upload past the ceiling was taken';
  end if;
  if not (public.claim_attachment_storage(co, 'note', note, conv, 'files/c.pdf', 'c.pdf',
        'application/pdf', 500, usr, 1000) ->> 'allowed')::boolean then
    raise exception 'DF-5 FAILED: an upload that fits was refused';
  end if;
  -- A second row on a stored file adds nothing.
  if not (public.claim_attachment_storage(co, 'note', note, conv, 'files/c.pdf', 'again.pdf',
        'application/pdf', 500, usr, 1000) ->> 'allowed')::boolean then
    raise exception 'DF-5 FAILED: a second copy of a stored file was counted again';
  end if;
  if (public.claim_attachment_storage(co, 'note', note, conv, 'files/d.pdf', 'd.pdf',
        'application/pdf', 1, usr, 1000) ->> 'allowed')::boolean then
    raise exception 'DF-5 FAILED: a full workspace took another file';
  end if;
  raise notice 'DF-5 PASSED: the claim';
end $$;

-- DF-6. The conversation's files leave out a deleted note's, and page newest first.
do $$
declare
  co uuid := 'f1100000-0000-4000-8000-0000000000c1';
  conv uuid := 'f1100000-0000-4000-8000-0000000000e1';
  first record;
begin
  if (select count(*) from public.api_conversation_files(co, conv, 50)) is distinct from 2 then
    raise exception 'DF-6 FAILED: want the two live files';
  end if;
  select * into first from public.api_conversation_files(co, conv, 1);
  if (select count(*) from public.api_conversation_files(co, conv, 50, first.created_at, first.id))
       is distinct from 1 then
    raise exception 'DF-6 FAILED: the second page is wrong';
  end if;
  if exists (select 1 from public.api_conversation_files('f1100000-0000-4000-8000-0000000000c2', conv, 50)) then
    raise exception 'DF-6 FAILED: another workspace saw the files';
  end if;
  update public.messages set deleted_at = now() where id = 'f1100000-0000-4000-8000-000000000101';
  if exists (select 1 from public.api_conversation_files(co, conv, 50)) then
    raise exception 'DF-6 FAILED: a deleted note still showed its files';
  end if;
  raise notice 'DF-6 PASSED: the conversation files';
end $$;

-- DF-7. The Trash can show a photo that is waiting in it, and nothing else.
do $$
declare
  co uuid := 'f1100000-0000-4000-8000-0000000000c1';
  other uuid := 'f1100000-0000-4000-8000-0000000000c2';
  note uuid := 'f1100000-0000-4000-8000-000000000101';
  photo uuid := 'f1100000-0000-4000-8000-000000000204';
  pdf uuid := 'f1100000-0000-4000-8000-000000000202';
begin
  update public.messages set deleted_at = null where id = note;
  insert into public.attachments
    (id, company_id, owner_type, owner_id, conversation_id, storage_path, preview_path,
     file_name, content_type, size_bytes, preview_bytes)
  values (photo, co, 'note', note, 'f1100000-0000-4000-8000-0000000000e1', 'files/e.jpg',
          'files/e-preview.jpg', 'e.jpg', 'image/jpeg', 1000, 100);
  if exists (select 1 from public.api_trashed_photo(co, photo, null)) then
    raise exception 'DF-7 FAILED: a photo that is not in the Trash was given';
  end if;

  update public.attachments set deleted_at = now(), trashed_at = now() where id = photo;
  if (select p.preview_path from public.api_trashed_photo(co, photo, null) p)
       is distinct from 'files/e-preview.jpg' then
    raise exception 'DF-7 FAILED: a photo in the Trash was not given';
  end if;
  if exists (select 1 from public.api_trashed_photo(other, photo, null)) then
    raise exception 'DF-7 FAILED: another workspace was given the photo';
  end if;
  if exists (select 1 from public.api_trashed_photo(co, photo,
              array['f1100000-0000-4000-8000-0000000000f1'::uuid])) then
    raise exception 'DF-7 FAILED: a hidden number gave its photo';
  end if;
  if not exists (select 1 from public.api_list_trash(co, 50, null, null, null, true) t
                  where t ->> 'id' = pdf::text)
     or exists (select 1 from public.api_trashed_photo(co, pdf, null)) then
    raise exception 'DF-7 FAILED: a file that is not a photo was given';
  end if;

  update public.attachments set quarantined_at = now() where id = photo;
  if exists (select 1 from public.api_trashed_photo(co, photo, null)) then
    raise exception 'DF-7 FAILED: a reported photo was given';
  end if;
  update public.attachments set quarantined_at = null where id = photo;

  update public.messages set deleted_at = now() where id = note;
  if exists (select 1 from public.api_trashed_photo(co, photo, null)) then
    raise exception 'DF-7 FAILED: a photo was given while its note is in the Trash';
  end if;
  raise notice 'DF-7 PASSED: a photo in the Trash';
end $$;

-- DF-8. A customer's files: everything from their conversations and their tasks, once each.
do $$
declare
  co uuid := 'f1100000-0000-4000-8000-0000000000c1';
  conv uuid := 'f1100000-0000-4000-8000-0000000000e1';
  first record;
begin
  update public.messages set deleted_at = null where id = 'f1100000-0000-4000-8000-000000000101';
  if (select count(*) from public.api_files(co, array[conv], '{}', 50)) is distinct from 2 then
    raise exception 'DF-8 FAILED: want the two live files';
  end if;
  select * into first from public.api_files(co, array[conv], '{}', 1);
  if (select count(*) from public.api_files(co, array[conv], '{}', 50, first.created_at, first.id))
       is distinct from 1 then
    raise exception 'DF-8 FAILED: the second page is wrong';
  end if;
  if exists (select 1 from public.api_files('f1100000-0000-4000-8000-0000000000c2', array[conv], '{}', 50)) then
    raise exception 'DF-8 FAILED: another workspace saw the files';
  end if;
  update public.messages set deleted_at = now() where id = 'f1100000-0000-4000-8000-000000000101';
  if exists (select 1 from public.api_files(co, array[conv], '{}', 50)) then
    raise exception 'DF-8 FAILED: a deleted note still showed its files';
  end if;
  raise notice 'DF-8 PASSED: a customer''s files';
end $$;

-- DF-9. Only the API may call any of this.
do $$
declare
  fn regprocedure;
begin
  for fn in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in (
       'trashed_files', 'restore_trashed_file', 'trashed_file_paths', 'purge_trashed_file',
       'api_list_trash', 'api_trashed_photo', 'api_conversation_files', 'api_files', 'claim_attachment_storage')
  loop
    if has_function_privilege('anon', fn, 'execute')
       or has_function_privilege('authenticated', fn, 'execute') then
      raise exception 'DF-9 FAILED: % is open to signed-in browsers', fn;
    end if;
  end loop;
  raise notice 'DF-9 PASSED: service role only';
end $$;

rollback;
