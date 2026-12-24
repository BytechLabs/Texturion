begin;

insert into auth.users (id, email)
values ('8f100000-0000-4000-8000-00000000000c', 'export-zips@test.local');

insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at)
values
  ('8f100000-0000-4000-8000-0000000000d3', 'Zip Painting',
   '8f100000-0000-4000-8000-00000000000c', 'US', '415', now()),
  ('8f100000-0000-4000-8000-0000000000d4', 'Other Painting',
   '8f100000-0000-4000-8000-00000000000c', 'US', '415', now());

insert into public.phone_numbers (id, company_id, status, provisioning_key, country, number_e164)
values
  ('8f100000-0000-4000-8000-0000000000e3', '8f100000-0000-4000-8000-0000000000d3',
   'active', 'export-zips-line', 'US', '+14155550177'),
  ('8f100000-0000-4000-8000-0000000000e4', '8f100000-0000-4000-8000-0000000000d4',
   'active', 'export-zips-other', 'US', '+14155550178');

insert into public.contacts (id, company_id, phone_e164, name)
values ('8f100000-0000-4000-8000-0000000000c1', '8f100000-0000-4000-8000-0000000000d3', '+14155550179', 'Maria Alvarez');

insert into public.calls
  (company_id, phone_number_id, contact_id, caller_e164, call_session_id, outcome, created_at,
   voicemail_path, voicemail_seconds, voicemail_deleted_at)
values
  ('8f100000-0000-4000-8000-0000000000d3', '8f100000-0000-4000-8000-0000000000e3',
   '8f100000-0000-4000-8000-0000000000c1', '+14155550179',
   'export-zips-known', 'voicemail', now() - interval '1 hour', 'zips/known.mp3', 10, null),
  ('8f100000-0000-4000-8000-0000000000d3', '8f100000-0000-4000-8000-0000000000e3',
   null, '+14155550180',
   'export-zips-stranger', 'voicemail', now() - interval '1 hour', 'zips/stranger.mp3', 20, null),
  ('8f100000-0000-4000-8000-0000000000d3', '8f100000-0000-4000-8000-0000000000e3',
   null, null,
   'export-zips-deleted', 'voicemail', now() - interval '1 hour', 'zips/deleted.mp3', 20, now()),
  ('8f100000-0000-4000-8000-0000000000d3', '8f100000-0000-4000-8000-0000000000e3',
   null, null,
   'export-zips-later', 'voicemail', now(), 'zips/later.mp3', 20, null),
  ('8f100000-0000-4000-8000-0000000000d4', '8f100000-0000-4000-8000-0000000000e4',
   null, null,
   'export-zips-other', 'voicemail', now() - interval '1 hour', 'zips/other.mp3', 20, null);

do $$
declare
  company constant uuid := '8f100000-0000-4000-8000-0000000000d3';
  cutoff constant timestamptz := now() - interval '30 minutes';
  found text[];
  sizes bigint[];
begin
  select array_agg(folder || '=' || storage_path order by folder) into found
  from public.api_workspace_export_zip_files(company, cutoff, 1, 1);
  if found is distinct from array['+14155550180=zips/stranger.mp3', 'Maria Alvarez=zips/known.mp3'] then
    raise exception 'EZ-1 FAILED: wrong files or folders: %', found;
  end if;
  raise notice 'EZ-1 PASSED: files are filed under their customer, without deleted, later or foreign ones';

  sizes := public.api_workspace_export_zip_sizes(company, cutoff, 1000000, 500);
  if sizes is distinct from array[240000]::bigint[] then
    raise exception 'EZ-2 FAILED: expected one zip of 240000 bytes, got %', sizes;
  end if;
  sizes := public.api_workspace_export_zip_sizes(company, '2000-01-01', 1000000, 500);
  if sizes is distinct from array[0]::bigint[] then
    raise exception 'EZ-2 FAILED: a workspace with no files still needs one zip, got %', sizes;
  end if;
  raise notice 'EZ-2 PASSED: small workspaces get one zip';

  sizes := public.api_workspace_export_zip_sizes(company, cutoff, 100000, 500);
  if cardinality(sizes) is distinct from 3 or (select sum(s) from unnest(sizes) s) is distinct from 240000 then
    raise exception 'EZ-3 FAILED: expected three zips adding up to 240000 bytes, got %', sizes;
  end if;
  select array_agg(f.storage_path order by f.storage_path) into found
  from generate_series(1, 3) zip
  cross join lateral public.api_workspace_export_zip_files(company, cutoff, zip, 3) f;
  if found is distinct from array['zips/known.mp3', 'zips/stranger.mp3'] then
    raise exception 'EZ-3 FAILED: split zips lost or repeated a file: %', found;
  end if;
  raise notice 'EZ-3 PASSED: every file is in exactly one of the zips';

  if has_function_privilege('authenticated', 'public.workspace_export_files(uuid, timestamptz)', 'execute')
    or has_function_privilege('authenticated', 'public.api_workspace_export_zip_files(uuid, timestamptz, integer, integer)', 'execute') then
    raise exception 'EZ-4 FAILED: a signed-in user can list a workspace''s files';
  end if;
  raise notice 'EZ-4 PASSED: only the server can list a workspace''s files';
end
$$;

rollback;
