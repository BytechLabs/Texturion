-- D302: Amazon is the only one that sends email. An email it refuses, which
-- nobody else would try again, waits here and is sent later.

create table public.waiting_emails (
  id uuid primary key default gen_random_uuid(),
  -- The email as it goes to Amazon: sender, one recipient, subject and text.
  message jsonb not null,
  tries integer not null default 0,
  next_try_at timestamptz not null default now() + interval '5 minutes',
  created_at timestamptz not null default now()
);

create index waiting_emails_next_try_at_idx on public.waiting_emails (next_try_at);

alter table public.waiting_emails enable row level security;
revoke all on public.waiting_emails from public, anon, authenticated;
grant select, insert, delete on public.waiting_emails to service_role;

-- The emails whose turn it is. Each waits twice as long for the try after this
-- one, up to 4 hours. After 3 days it is old news, and goes.
create function public.api_claim_waiting_emails(p_limit integer)
returns table (id uuid, message jsonb)
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.waiting_emails w where w.created_at < now() - interval '3 days';

  return query
  update public.waiting_emails w
     set tries = w.tries + 1,
         next_try_at = now() + least(interval '10 minutes' * (2 ^ least(w.tries, 5)), interval '4 hours')
   where w.id in (
     select due.id from public.waiting_emails due
      where due.next_try_at <= now()
      order by due.next_try_at
      limit p_limit
      for update skip locked
   )
  returning w.id, w.message;
end;
$$;

revoke execute on function public.api_claim_waiting_emails(integer) from public, anon, authenticated;
grant execute on function public.api_claim_waiting_emails(integer) to service_role;

-- Nothing reads Resend's delivery reports any more, and each names an address.
delete from public.webhook_events where provider = 'resend';
