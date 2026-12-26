-- A workspace keeps up to 25 voicemail greetings. Both ways of recording one,
-- the app and the phone call, insert here, so the count is kept here.
-- A workspace already over it keeps what it has and cannot add more.
create or replace function public.voicemail_greetings_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.companies where id = new.company_id for update;
  if (select count(*) from public.voicemail_greetings
       where company_id = new.company_id) >= 25 then
    raise exception 'workspace % already has 25 voicemail greetings', new.company_id
      using errcode = 'LX025';
  end if;
  return new;
end $$;

create trigger voicemail_greetings_limit
  before insert on public.voicemail_greetings
  for each row execute function public.voicemail_greetings_limit();

revoke execute on function public.voicemail_greetings_limit()
  from public, anon, authenticated;
