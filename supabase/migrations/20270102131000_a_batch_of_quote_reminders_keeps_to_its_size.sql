-- A batch of quote reminders keeps to its size however the database runs it, as the other
-- batches do since 20270102130000. It is chosen first, once. What is due stays the same.
create or replace function public.api_claim_due_quote_reminders(p_now timestamptz, p_limit integer, p_lease_seconds integer)
returns setof public.quotes
language sql
security definer
set search_path to ''
as $$
  with batch as materialized (
    select due.id
    from public.quotes due
    join public.conversations c on c.id = due.conversation_id and c.company_id = due.company_id
      and c.deleted_at is null and c.purged_at is null
    where due.next_reminder_at <= p_now
      and due.status in ('sent', 'viewed') and due.expires_at > p_now
      and (due.reminding_at is null or due.reminding_at <= p_now - make_interval(secs => p_lease_seconds))
    order by due.next_reminder_at
    limit p_limit
    for update of due skip locked
  )
  update public.quotes q
  set reminding_at = p_now
  from batch
  where q.id = batch.id
  returning q.*;
$$;
