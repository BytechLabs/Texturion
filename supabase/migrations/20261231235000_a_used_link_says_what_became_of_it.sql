-- People open the link of an address change twice. The page then says where the change
-- stands, and "this link no longer works" is left for the ones that really don't.

create table sign_in.used_links (
  token_hash text primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  new_email  text not null,
  expires_at timestamptz not null
);
create index used_links_user_idx on sign_in.used_links (user_id);
alter table sign_in.used_links enable row level security;
revoke all on sign_in.used_links from public, anon, authenticated, service_role;

create function sign_in.keep_used_link() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from sign_in.used_links where expires_at < now();
  insert into sign_in.used_links (token_hash, user_id, new_email, expires_at)
  select old.token_hash, u.id, u.email_change, old.expires_at from auth.users u
  where u.id = old.user_id and u.email_change <> ''
  on conflict do nothing;
  return null;
end $$;

create trigger keep_used_link after delete on sign_in.codes
for each row when (old.kind in ('email_change_old', 'email_change_new') and old.expires_at > now())
execute function sign_in.keep_used_link();

-- 'half' while the other address still has to agree, 'changed' once both have.
create function sign_in.became_of_link(p_token text) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when u.email = l.new_email then 'changed'
    when u.email_change = l.new_email and exists (
      select 1 from sign_in.codes c
      where c.user_id = u.id and c.kind in ('email_change_old', 'email_change_new') and c.expires_at > now()
    ) then 'half'
  end
  from sign_in.used_links l join auth.users u on u.id = l.user_id
  where l.token_hash = p_token and l.expires_at > now()
$$;

revoke all on function sign_in.keep_used_link(), sign_in.became_of_link(text)
from public, anon, authenticated, service_role;
grant execute on function sign_in.became_of_link(text) to auth_server;
