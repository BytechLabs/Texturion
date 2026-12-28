-- D237: one person's numbers, set on that person and on their invite.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
  ('3b000000-0000-4000-8000-00000000000a', 'pn-owner@test.local'),
  ('3b000000-0000-4000-8000-00000000000b', 'pn-sam@test.local'),
  ('3b000000-0000-4000-8000-00000000000c', 'pn-mia@test.local'),
  ('3b000000-0000-4000-8000-00000000000d', 'pn-new@test.local');
insert into public.companies (id, name, owner_user_id, country, requested_area_code, aup_accepted_at, subscription_status)
values ('3b000000-0000-4000-8000-0000000000c1', 'Numbers Co', '3b000000-0000-4000-8000-00000000000a',
        'US', '415', now(), 'active');
insert into public.company_members (company_id, user_id, role) values
  ('3b000000-0000-4000-8000-0000000000c1', '3b000000-0000-4000-8000-00000000000a', 'owner'),
  ('3b000000-0000-4000-8000-0000000000c1', '3b000000-0000-4000-8000-00000000000b', 'member'),
  ('3b000000-0000-4000-8000-0000000000c1', '3b000000-0000-4000-8000-00000000000c', 'member');
insert into public.phone_numbers (id, company_id, number_e164, status, country, provisioning_key) values
  ('3b000000-0000-4000-8000-0000000000f1', '3b000000-0000-4000-8000-0000000000c1', '+14155550311', 'active', 'US', 'pn-1'),
  ('3b000000-0000-4000-8000-0000000000f2', '3b000000-0000-4000-8000-0000000000c1', '+14155550312', 'active', 'US', 'pn-2');

create function pg_temp.puts(p_user text, p_number text, p_level text) returns text language sql as $$
  select public.api_set_member_number('3b000000-0000-4000-8000-0000000000c1',
    ('3b000000-0000-4000-8000-00000000000' || p_user)::uuid,
    ('3b000000-0000-4000-8000-0000000000' || p_number)::uuid, p_level)
$$;
create function pg_temp.has(p_user text, p_number text, p_level text, p_why text) returns void language plpgsql as $$
declare v text := public.member_number_level(
  ('3b000000-0000-4000-8000-00000000000' || p_user)::uuid, ('3b000000-0000-4000-8000-0000000000' || p_number)::uuid);
begin
  if v is distinct from p_level then raise exception '% FAILED: % has % on %', p_why, p_user, v, p_number; end if;
end $$;
create function pg_temp.rules(p_number text) returns bigint language sql as $$
  select count(*) from public.number_access
  where phone_number_id = ('3b000000-0000-4000-8000-0000000000' || p_number)::uuid
$$;

do $$
begin
  -- Hiding an open number from one person leaves it open to everybody else, later joiners too.
  if pg_temp.puts('b', 'f1', 'none') is distinct from 'ok' then raise exception 'PN-1 FAILED'; end if;
  perform pg_temp.has('b', 'f1', 'none', 'PN-1');
  perform pg_temp.has('c', 'f1', 'text', 'PN-1');
  perform pg_temp.has('b', 'f2', 'text', 'PN-1');
  if (select level from public.number_access_for('3b000000-0000-4000-8000-0000000000c1', 'member')
      where phone_number_id = '3b000000-0000-4000-8000-0000000000f1') is distinct from 'text' then
    raise exception 'PN-1 FAILED: somebody new would not see it';
  end if;

  -- Giving it back leaves the number as it was: no rules at all.
  perform pg_temp.puts('b', 'f1', 'note');
  perform pg_temp.has('b', 'f1', 'note', 'PN-2');
  perform pg_temp.puts('b', 'f1', 'text');
  if pg_temp.rules('f1') is distinct from 0 then raise exception 'PN-2 FAILED: % rules left', pg_temp.rules('f1'); end if;

  -- A number for one person: taking it from them never opens it to the rest.
  insert into public.number_access (company_id, phone_number_id, principal_kind, principal, level)
  values ('3b000000-0000-4000-8000-0000000000c1', '3b000000-0000-4000-8000-0000000000f2', 'user',
          '3b000000-0000-4000-8000-00000000000b', 'text');
  perform pg_temp.puts('b', 'f2', 'none');
  perform pg_temp.has('b', 'f2', 'none', 'PN-3');
  perform pg_temp.has('c', 'f2', 'none', 'PN-3');
  perform pg_temp.puts('c', 'f2', 'note');
  perform pg_temp.has('c', 'f2', 'note', 'PN-3');
  perform pg_temp.has('b', 'f2', 'none', 'PN-3');

  -- An open number says so instead of reading as hidden.
  if (select level || ' ' || decided_by from public.member_number_access_explained(
        '3b000000-0000-4000-8000-00000000000b', '3b000000-0000-4000-8000-0000000000c1')
      where phone_number_id = '3b000000-0000-4000-8000-0000000000f1') is distinct from 'text unruled' then
    raise exception 'PN-4 FAILED';
  end if;

  if pg_temp.puts('a', 'f1', 'none') is distinct from 'has_every_number'
     or pg_temp.puts('d', 'f1', 'none') is distinct from 'person_not_found'
     or public.api_set_member_number('3b000000-0000-4000-8000-0000000000c1', '3b000000-0000-4000-8000-00000000000b',
          gen_random_uuid(), 'none') is distinct from 'number_not_found' then
    raise exception 'PN-5 FAILED';
  end if;

  -- What the inviter chose is there when they join, and a number that is gone is skipped.
  insert into public.invites (id, company_id, invited_by, email, role, numbers)
  values ('3b000000-0000-4000-8000-0000000000e1', '3b000000-0000-4000-8000-0000000000c1',
          '3b000000-0000-4000-8000-00000000000a', 'pn-new@test.local', 'member',
          jsonb_build_object('3b000000-0000-4000-8000-0000000000f1', 'none',
                             '3b000000-0000-4000-8000-0000000000f2', 'text', gen_random_uuid(), 'none'));
  insert into public.company_members (company_id, user_id, role)
  values ('3b000000-0000-4000-8000-0000000000c1', '3b000000-0000-4000-8000-00000000000d', 'member');
  perform public.api_apply_invite_numbers('3b000000-0000-4000-8000-0000000000e1', '3b000000-0000-4000-8000-00000000000d');
  perform pg_temp.has('d', 'f1', 'none', 'PN-6');
  perform pg_temp.has('d', 'f2', 'text', 'PN-6');
  perform pg_temp.has('c', 'f1', 'text', 'PN-6');

  -- Invited back, what they were kept out of last time is gone, for them alone. A number's
  -- only rule stays, or that number would open to everybody.
  delete from public.number_access where phone_number_id = '3b000000-0000-4000-8000-0000000000f2';
  insert into public.number_access (company_id, phone_number_id, principal_kind, principal, level)
  values ('3b000000-0000-4000-8000-0000000000c1', '3b000000-0000-4000-8000-0000000000f2', 'user',
          '3b000000-0000-4000-8000-00000000000d', 'text');
  perform public.api_forget_member_numbers('3b000000-0000-4000-8000-0000000000c1', '3b000000-0000-4000-8000-00000000000d');
  perform pg_temp.has('d', 'f1', 'text', 'PN-7');
  perform pg_temp.has('d', 'f2', 'text', 'PN-7');
  perform pg_temp.has('b', 'f2', 'none', 'PN-7');
  raise notice 'PN PASSED';
end $$;
rollback;
