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

-- D374: the notes on a task, and the line a hit was found by.
do $$
declare
  owner_id uuid := gen_random_uuid();
  co uuid := gen_random_uuid();
  other uuid := gen_random_uuid();
  furnace uuid := gen_random_uuid();
  deck uuid := gen_random_uuid();
  q text; want text; line text; hit jsonb;
begin
  insert into auth.users(id, email) values (owner_id, 'notes-owner@example.test');
  insert into public.companies(id, name, owner_user_id, country, requested_area_code, aup_accepted_at)
  values (co, 'Notes test', owner_id, 'CA', '416', now()), (other, 'Other notes test', owner_id, 'CA', '416', now());
  insert into public.tasks(id, company_id, created_by_user_id, title, description, addr_street, addr_city, addr_postal_code) values
    (furnace, co, owner_id, 'Service the furnace', E'Yearly visit\n- [ ] Change the filter', '14 Birch Lane', 'Napa', '94558'),
    (deck, co, owner_id, 'Price for the deck', '', null, null, null);
  insert into public.task_comments(company_id, task_id, author_user_id, body, deleted_at) values
    (co, furnace, owner_id, E'Nobody home.\nModel Élan GX-4471, ask for the seal at the counter', null),
    (co, furnace, owner_id, 'Wrong house, secretword', now());

  for q, want, line in select * from (values
    ('gx-4471', 'Service the furnace', 'Model Élan GX-4471, ask for the seal at the counter'),
    ('elan', 'Service the furnace', 'Model Élan GX-4471, ask for the seal at the counter'),
    ('filter', 'Service the furnace', 'Change the filter'),
    ('birch', 'Service the furnace', '14 Birch Lane, Napa, 94558'),
    ('94558', 'Service the furnace', '14 Birch Lane, Napa, 94558'),
    ('furnace', 'Service the furnace', null),
    ('furnaces', 'Service the furnace', null),
    ('secretword', null, null)) v loop
    hit := public.api_search_v2(co, q, 5, 5, 5, 5, 5)#>'{tasks,0}';
    if hit->>'title' is distinct from want or hit->>'matched_line' is distinct from line then
      raise exception 'TS-1: "%" finds % by "%"', q, hit->>'title', hit->>'matched_line';
    end if;
    if exists (select 1 from public.tasks t where t.company_id = co and public.task_search_text(t) ilike '%' || q || '%')
       is distinct from (want is not null and q is distinct from 'furnaces') then
      raise exception 'TS-1: the list of tasks answers "%" in another way', q;
    end if;
  end loop;

  if public.api_search_v2(other, 'gx-4471', 5, 5, 5, 5, 5)->'tasks' is distinct from '[]'::jsonb then
    raise exception 'TS-2: another workspace''s note was found';
  end if;
  -- A note that has the words comes before a title that nearly has them.
  insert into public.task_comments(company_id, task_id, author_user_id, body) values (co, furnace, owner_id, 'Ask for the docks key');
  insert into public.tasks(company_id, created_by_user_id, title) values (co, owner_id, 'Dock');
  if public.api_search_v2(co, 'docks', 5, 5, 5, 5, 5)#>>'{tasks,0,title}' is distinct from 'Service the furnace' then
    raise exception 'TS-3: %', public.api_search_v2(co, 'docks', 5, 5, 5, 5, 5)->'tasks';
  end if;
  insert into public.tasks(company_id, created_by_user_id, title, description) values (co, owner_id, 'Yearly visit', 'Look at the deck');
  if public.api_search_v2(co, 'deck', 5, 5, 5, 5, 5)#>>'{tasks,0,title}' is distinct from 'Price for the deck' then
    raise exception 'TS-3: a description came before the title that says it';
  end if;
  if public.search_line('key', repeat('a very long way round ', 10) || 'to the key') is distinct from '…way round a very long way round to the key' then
    raise exception 'TS-4: the line is cut at "%"', public.search_line('key', repeat('a very long way round ', 10) || 'to the key');
  end if;
  if public.search_line('key', repeat('x', 60) || 'key') is distinct from '…' || repeat('x', 40) || 'key' then
    raise exception 'TS-4: one long word';
  end if;
  update public.tasks set deleted_at = now() where id = furnace;
  if public.api_search_v2(co, 'gx-4471', 5, 5, 5, 5, 5)->'tasks' is distinct from '[]'::jsonb then
    raise exception 'TS-5: a task in the trash was found by its note';
  end if;
end;
$$;

rollback;
