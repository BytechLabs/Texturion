-- The switch for asking Lou questions
-- (supabase/migrations/20261230090000_the_crew_can_ask_lou.sql).
--
-- One transaction, rolled back. Fixtures use an 'f7' id prefix.

\set ON_ERROR_STOP on

begin;

insert into auth.users (id, email, encrypted_password, email_confirmed_at,
                        created_at, updated_at, aud, role)
values ('f7000000-0000-4000-8000-000000000001', 'asklou@test.local', '', now(),
        now(), now(), 'authenticated', 'authenticated')
on conflict (id) do nothing;

insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at,
   subscription_status, plan)
values ('f7000000-0000-4000-8000-0000000000c1', 'Ace Plumbing',
        'f7000000-0000-4000-8000-000000000001', 'CA', '613', now(), 'active', 'pro');

do $$
declare
  v_company constant uuid := 'f7000000-0000-4000-8000-0000000000c1';
  v_row     jsonb;
begin
  v_row := public.upsert_company_ai_settings(v_company, true, true);
  if v_row -> 'ask_lou' is distinct from 'true'::jsonb then
    raise exception 'AL-1: a new workspace started with % instead of on', v_row -> 'ask_lou';
  end if;

  v_row := public.upsert_company_ai_settings(v_company, true, true, p_ask_lou => false);
  if v_row -> 'ask_lou' is distinct from 'false'::jsonb then
    raise exception 'AL-2: turning it off left it %', v_row -> 'ask_lou';
  end if;

  -- An app that doesn't know the switch leaves it out.
  v_row := public.upsert_company_ai_settings(v_company, false, false, false, null, false);
  if v_row -> 'ask_lou' is distinct from 'false'::jsonb then
    raise exception 'AL-3: an older app saving other switches turned it back on';
  end if;
  raise notice 'AL PASSED: on at first, off stays off';
end $$;

rollback;
