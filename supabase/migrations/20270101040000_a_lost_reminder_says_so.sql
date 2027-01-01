-- D276: which text reminded the customer, so that one that never arrived can say so.
alter table public.quotes
  add column reminder_message_id uuid references public.messages(id) on delete set null;
alter table public.payment_requests
  add column reminder_message_id uuid references public.messages(id) on delete set null;

select public.keep_in_company('public.quotes');
select public.keep_in_company('public.payment_requests');

comment on column public.quotes.reminder_message_id is
  'The last text that reminded the customer about this quote.';
comment on column public.payment_requests.reminder_message_id is
  'The last text that reminded the customer about this money.';

create index quotes_reminder_message_idx on public.quotes (reminder_message_id)
  where reminder_message_id is not null;
create index payment_requests_reminder_message_idx on public.payment_requests (reminder_message_id)
  where reminder_message_id is not null;

-- A quote whose text never arrived is back with the crew, so nothing more goes out by itself.
create function public.stop_reminders_after_a_lost_text() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.quotes q set next_reminder_at = null
  where q.next_reminder_at is not null
    and q.conversation_id = new.conversation_id
    and new.id in (q.message_id, q.reminder_message_id);
  return null;
end $$;

revoke execute on function public.stop_reminders_after_a_lost_text() from public, anon, authenticated;

create trigger messages_stop_reminders_after_a_lost_text
  after update of status on public.messages
  for each row when (new.status = 'failed' and old.status is distinct from 'failed' and new.direction = 'outbound')
  execute function public.stop_reminders_after_a_lost_text();
