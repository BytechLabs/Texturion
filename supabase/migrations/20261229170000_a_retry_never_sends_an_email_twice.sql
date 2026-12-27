-- D266: Amazon has no key that keeps a retry from sending an email twice, as
-- Resend does. So an email that may be tried again is written down here first.

create table public.email_sends (
  -- A hash of the email's own key and the address it goes to.
  key text primary key,
  -- The email service's id. Null while it is being sent.
  message_id text,
  created_at timestamptz not null default now()
);

alter table public.email_sends enable row level security;
revoke all on public.email_sends from public, anon, authenticated;
grant select, delete on public.email_sends to service_role;

-- Null when the caller has to send the email, its id when it was already sent,
-- and '' while another attempt is sending it. A key counts for a day, as
-- Resend's did. After a minute an attempt that never reported back may be
-- repeated: for a bill or a security notice, twice is better than not at all.
create function public.api_claim_email_send(p_key text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  sent_id text;
begin
  delete from public.email_sends s
  where s.created_at < now() - interval '1 day'
     or (s.key = p_key and s.message_id is null and s.created_at < now() - interval '1 minute');

  insert into public.email_sends (key) values (p_key) on conflict do nothing;
  if found then
    return null;
  end if;

  select s.message_id into sent_id from public.email_sends s where s.key = p_key;
  return coalesce(sent_id, '');
end;
$$;

-- Without an id the email was refused, and the next attempt may send it at once.
create function public.api_finish_email_send(p_key text, p_message_id text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.email_sends s where s.key = p_key and p_message_id is null;
  update public.email_sends s set message_id = p_message_id where s.key = p_key;
$$;

revoke execute on function public.api_claim_email_send(text) from public, anon, authenticated;
revoke execute on function public.api_finish_email_send(text, text) from public, anon, authenticated;
grant execute on function public.api_claim_email_send(text) to service_role;
grant execute on function public.api_finish_email_send(text, text) to service_role;
