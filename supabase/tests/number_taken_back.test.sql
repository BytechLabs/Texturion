-- A number somebody gave up can be taken back while the carrier keeps it (D322).

begin;

insert into auth.users (id, email, raw_user_meta_data)
values ('32200000-0000-4000-8000-000000000001', 'owner@322.test', '{}'::jsonb);

insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at,
   subscription_status, plan, paid_extra_numbers)
values
  ('32200000-0000-4000-8000-322000000000', '322 Roofing',
   '32200000-0000-4000-8000-000000000001', 'US', '415', now(), 'active', 'starter', 0),
  ('32200000-0000-4000-8000-322000000009', 'Somebody else',
   '32200000-0000-4000-8000-000000000001', 'US', '415', now(), 'active', 'starter', 0);

insert into public.phone_numbers
  (id, company_id, status, provisioning_key, country, number_e164, released_at, kept_until)
values
  ('32200000-0000-4000-8000-322000000101', '32200000-0000-4000-8000-322000000000',
   'released', 'k322a', 'US', '+14155550101', now(), now() + interval '30 days'),
  ('32200000-0000-4000-8000-322000000102', '32200000-0000-4000-8000-322000000000',
   'released', 'k322b', 'US', '+14155550102', now(), now() + interval '30 days'),
  ('32200000-0000-4000-8000-322000000103', '32200000-0000-4000-8000-322000000000',
   'released', 'k322c', 'US', '+14155550103', now() - interval '31 days', now() - interval '1 day'),
  ('32200000-0000-4000-8000-322000000104', '32200000-0000-4000-8000-322000000000',
   'released', 'k322d', 'US', '+14155550104', now() - interval '40 days', null),
  ('32200000-0000-4000-8000-322000000105', '32200000-0000-4000-8000-322000000000',
   'released', 'k322e', 'US', '+14155550105', now(), now() + interval '30 days');

create function pg_temp.take_back(p_company text, p_number text) returns text language sql as $$
  select public.api_take_back_number(
    ('32200000-0000-4000-8000-322000000' || p_company)::uuid,
    ('32200000-0000-4000-8000-322000000' || p_number)::uuid,
    1);
$$;
create function pg_temp.number(p_number text) returns public.phone_numbers language sql as $$
  select * from public.phone_numbers
   where id = ('32200000-0000-4000-8000-322000000' || p_number)::uuid;
$$;

-- Nothing else brings a kept number back. First, while this connection has taken none back.
do $$
begin
  update public.phone_numbers set status = 'active' where id = '32200000-0000-4000-8000-322000000105';
  raise exception 'a kept number became active without its owner';
exception when check_violation then null;
end $$;

do $$
declare
  v_row public.phone_numbers;
begin
  if pg_temp.take_back('009', '101') is distinct from 'gone' then
    raise exception 'another workspace took the number back';
  end if;
  if pg_temp.take_back('000', '103') is distinct from 'gone' then
    raise exception 'a number came back after its month';
  end if;
  if pg_temp.take_back('000', '104') is distinct from 'gone' then
    raise exception 'a number the carrier has came back';
  end if;

  update public.companies set paused_at = now() where id = '32200000-0000-4000-8000-322000000000';
  if pg_temp.take_back('000', '101') is distinct from 'needs_plan' then
    raise exception 'a paused workspace got its number back';
  end if;
  update public.companies set paused_at = null where id = '32200000-0000-4000-8000-322000000000';

  if pg_temp.take_back('000', '101') is distinct from 'active' then
    raise exception 'the plan had room, and the number does not work';
  end if;
  v_row := pg_temp.number('101');
  if v_row.status is distinct from 'active' or v_row.released_at is not null or v_row.kept_until is not null then
    raise exception 'the number is not whole again: %', v_row;
  end if;
  if pg_temp.take_back('000', '101') is distinct from 'gone' then
    raise exception 'a working number was taken back';
  end if;

  -- The plan covers one number, and that one is back already.
  if pg_temp.take_back('000', '102') is distinct from 'suspended' then
    raise exception 'a number the plan does not cover came back working';
  end if;
  v_row := pg_temp.number('102');
  if v_row.status is distinct from 'suspended' or v_row.suspended_at is null or v_row.kept_until is not null then
    raise exception 'the number is not on hold: %', v_row;
  end if;
  if pg_temp.take_back('000', '105') is distinct from 'no_room' then
    raise exception 'a second number came back on hold';
  end if;
end $$;

do $$
begin
  update public.phone_numbers set status = 'active' where id = '32200000-0000-4000-8000-322000000104';
  raise exception 'a number the carrier has became active';
exception when check_violation then null;
end $$;
do $$
begin
  update public.phone_numbers set kept_until = now() where id = '32200000-0000-4000-8000-322000000101';
  raise exception 'a working number has a date to go back';
exception when check_violation then null;
end $$;

-- A sole proprietor is registered for one number.
update public.phone_numbers
   set status = 'released', kept_until = now() + interval '30 days'
 where id = '32200000-0000-4000-8000-322000000102';
insert into public.messaging_registrations (company_id, kind, status, sole_proprietor)
values ('32200000-0000-4000-8000-322000000000', 'brand', 'approved', true);
do $$
begin
  if pg_temp.take_back('000', '102') is distinct from 'sole_prop_cap' then
    raise exception 'a sole proprietor holds two numbers';
  end if;
end $$;

rollback;
