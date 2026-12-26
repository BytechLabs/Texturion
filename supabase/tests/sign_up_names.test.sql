-- The name that arrives with a sign-up is one tidy line of at most 80 characters.
\set ON_ERROR_STOP on

begin;

do $$
declare
  v_id   uuid := 'b7b7b7b7-b7b7-4b7b-8b7b-b7b7b7b7b7b7';
  v_name text;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (v_id, 'tidy@example.com', jsonb_build_object('display_name',
    E'  Ana\u202E \n\t Silva\u200B ' || repeat('x', 500)));
  select display_name into v_name from public.profiles where user_id = v_id;
  if v_name is distinct from 'Ana Silva ' || repeat('x', 70) then
    raise exception 'SUN-1 FAILED: the sign-up name was stored as %', v_name;
  end if;

  update auth.users
     set raw_user_meta_data = jsonb_build_object('display_name', E'Zoë\r\nD''Arcy 👩‍🔧')
   where id = v_id;
  select display_name into v_name from public.profiles where user_id = v_id;
  if v_name is distinct from 'Zoë D''Arcy 👩‍🔧' then
    raise exception 'SUN-2 FAILED: the changed name was stored as %', v_name;
  end if;

  if public.tidy_display_name(null) is distinct from '' then
    raise exception 'SUN-3 FAILED: a missing name is not empty';
  end if;
  if exists (
    select 1 from public.profiles
     where display_name is distinct from public.tidy_display_name(display_name)
  ) then
    raise exception 'SUN-4 FAILED: a stored name was left untidy';
  end if;
  raise notice 'SUN PASSED: sign-up names are tidy';
end $$;

rollback;
