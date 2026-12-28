\set ON_ERROR_STOP on
begin;

do $$
declare
  owner_id uuid := gen_random_uuid();
  company uuid := gen_random_uuid();
  maria uuid := gen_random_uuid();
  gone uuid := gen_random_uuid();
  found text;
begin
  insert into auth.users(id, email) values (owner_id, 'search-owner@example.test');
  insert into public.companies(id, name, owner_user_id, country, requested_area_code, aup_accepted_at)
  values (company, 'Search test', owner_id, 'CA', '416', now());
  insert into public.contacts(id, company_id, name, phone_e164, deleted_at) values
    (maria, company, 'María Alvarez', '+14165550141', null), (gone, company, 'Dropped Customer', '+14165550142', now());
  insert into public.tasks(company_id, created_by_user_id, title, description, addr_street, addr_city, contact_id) values
    (company, owner_id, 'Fit the faucet', 'Gate code 4471', '14 Birch Lane', 'Napa', maria),
    (company, owner_id, 'Paint the hall', '', null, null, gone);

  foreach found in array array['faucet', 'gate code', '14 birch lane, napa', 'alvarez', 'maria', 'maría'] loop
    if (select array_agg(t.title) from public.tasks t
        where t.company_id = company and public.task_search_text(t) ilike '%' || found || '%')
      is distinct from array['Fit the faucet'] then raise exception 'Searching for % did not find the faucet', found; end if;
  end loop;
  if exists (select 1 from public.tasks t where t.company_id = company and public.task_search_text(t) ilike '%dropped%')
  then raise exception 'Search used the name of a deleted customer'; end if;
end;
$$;

rollback;
