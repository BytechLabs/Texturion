-- D266: how many alerts about texts went out by email today, for everybody
-- together. One row, for the current day in UTC.

create table public.alert_email_days (
  day date primary key,
  emails integer not null
);

alter table public.alert_email_days enable row level security;
revoke all on public.alert_email_days from public, anon, authenticated;
grant select, delete on public.alert_email_days to service_role;

-- Adds to today's number and returns it.
create function public.api_count_alert_emails(p_count integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'utc')::date;
  total integer;
begin
  insert into public.alert_email_days as d (day, emails) values (today, p_count)
  on conflict (day) do update set emails = d.emails + excluded.emails
  returning d.emails into total;
  -- The first alert of a day clears the days before it.
  if total = p_count then
    delete from public.alert_email_days d where d.day < today;
  end if;
  return total;
end;
$$;

revoke execute on function public.api_count_alert_emails(integer) from public, anon, authenticated;
grant execute on function public.api_count_alert_emails(integer) to service_role;
