-- A name that arrives with a sign-up follows the rule the profile form has: one line,
-- 80 characters at most (apps/api/src/routes/me.ts).

create function public.tidy_display_name(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  -- Control characters become spaces. Invisible marks that reorder or hide text go;
  -- the joiners U+200C and U+200D stay, because some scripts and emoji need them.
  select btrim(left(btrim(regexp_replace(
    regexp_replace(
      regexp_replace(coalesce(p_name, ''), '[\u0001-\u001F\u007F-\u009F\u2028\u2029]', ' ', 'g'),
      '[\u00AD\u061C\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]', '', 'g'
    ),
    '\s+', ' ', 'g'
  )), 80));
$$;

revoke execute on function public.tidy_display_name(text) from public, anon, authenticated;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- A locale-only change must leave profile names edited in the app intact.
  if tg_op = 'UPDATE' and
     new.raw_user_meta_data->>'display_name' is not distinct from old.raw_user_meta_data->>'display_name' and
     exists (select 1 from public.profiles where user_id = new.id) then
    return new;
  end if;

  insert into public.profiles (user_id, display_name)
  values (new.id, public.tidy_display_name(new.raw_user_meta_data->>'display_name'))
  on conflict (user_id) do update set display_name = excluded.display_name;
  return new;
end $$;

update public.profiles
   set display_name = public.tidy_display_name(display_name)
 where display_name is distinct from public.tidy_display_name(display_name);
