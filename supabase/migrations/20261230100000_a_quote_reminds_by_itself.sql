-- D274: a quote can remind the customer by itself while they haven't answered.
alter table public.quotes
  add column auto_remind boolean not null default false,
  add column next_reminder_at timestamptz,
  add column reminding_at timestamptz;

comment on column public.quotes.auto_remind is
  'Whoever wrote the quote asked for the customer to be reminded about it.';
comment on column public.quotes.next_reminder_at is
  'When the next reminder goes out by itself. Null when none is coming.';
comment on column public.quotes.reminding_at is
  'When a reminder was last picked up to go out. It is picked up again if that came to nothing.';

create index quotes_next_reminder_idx on public.quotes (next_reminder_at)
  where next_reminder_at is not null;
create index quotes_conversation_reminder_idx on public.quotes (conversation_id)
  where next_reminder_at is not null;

-- The reminders due now, each handed to one run. A run that came to nothing
-- leaves its quote to a later one.
create function public.api_claim_due_quote_reminders(p_now timestamptz, p_limit integer, p_lease_seconds integer)
returns setof public.quotes
language sql
security definer
set search_path = ''
as $$
  update public.quotes q
  set reminding_at = p_now
  where q.id in (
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
  returning q.*;
$$;

revoke execute on function public.api_claim_due_quote_reminders(timestamptz, integer, integer)
  from public, anon, authenticated;
grant execute on function public.api_claim_due_quote_reminders(timestamptz, integer, integer) to service_role;

-- A customer who wrote or called is talking to the crew, so nothing chases them.
create function public.stop_quote_reminders() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.quotes q set next_reminder_at = null
  where q.conversation_id = new.conversation_id and q.next_reminder_at is not null;
  return null;
end $$;

revoke execute on function public.stop_quote_reminders() from public, anon, authenticated;

create trigger messages_stop_quote_reminders
  after insert on public.messages
  for each row when (new.direction = 'inbound')
  execute function public.stop_quote_reminders();

create trigger calls_stop_quote_reminders
  after insert or update of conversation_id on public.calls
  for each row when (new.direction = 'inbound' and new.conversation_id is not null)
  execute function public.stop_quote_reminders();

-- A reminder that went out by itself says so on the text.
alter table public.messages drop constraint messages_automation_check;
alter table public.messages add constraint messages_automation_check
  check (automation in ('away_reply', 'help_reply', 'off_ramp', 'emergency_ack',
    'missed_call_text', 'job_rating', 'reminder', 'quote_reminder')) not valid;
alter table public.messages validate constraint messages_automation_check;

do $mig$
declare
  v_def text;
  v_new text;
begin
  v_def := pg_get_functiondef('public.gate_outbound_send(uuid, uuid, uuid, text, text, integer)'::regprocedure);
  v_new := replace(v_def, 'p_segments_estimate integer)',
    'p_segments_estimate integer, p_automation text DEFAULT NULL::text)');
  v_new := replace(v_new,
$n$     sent_by_user_id, idempotency_key)
  values
    (p_company_id, p_conversation_id, 'outbound', coalesce(p_body, ''), 'queued',
     p_segments_estimate, p_sender_user_id, p_idempotency_key)$n$,
$n$     sent_by_user_id, idempotency_key, automated, automation)
  values
    (p_company_id, p_conversation_id, 'outbound', coalesce(p_body, ''), 'queued',
     p_segments_estimate, p_sender_user_id, p_idempotency_key, p_automation is not null, p_automation)$n$);
  if v_new not like '%p_automation text%' or v_new not like '%p_automation is not null%' then
    raise exception 'gate_outbound_send: an anchor was not found';
  end if;
  drop function public.gate_outbound_send(uuid, uuid, uuid, text, text, integer);
  execute v_new;

  v_def := pg_get_functiondef('public.api_gate_public_link_send(uuid, uuid, uuid, text, text, integer, jsonb)'::regprocedure);
  v_new := replace(v_def, 'p_links jsonb)', 'p_links jsonb, p_automation text DEFAULT NULL::text)');
  v_new := replace(v_new, 'p_idempotency_key, p_segments_estimate
  )', 'p_idempotency_key, p_segments_estimate, p_automation
  )');
  if v_new not like '%p_automation text%' or v_new not like '%p_segments_estimate, p_automation%' then
    raise exception 'api_gate_public_link_send: an anchor was not found';
  end if;
  drop function public.api_gate_public_link_send(uuid, uuid, uuid, text, text, integer, jsonb);
  execute v_new;
end $mig$;

revoke execute on function public.gate_outbound_send(uuid, uuid, uuid, text, text, integer, text)
  from public, anon, authenticated;
grant execute on function public.gate_outbound_send(uuid, uuid, uuid, text, text, integer, text) to service_role;
revoke execute on function public.api_gate_public_link_send(uuid, uuid, uuid, text, text, integer, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.api_gate_public_link_send(uuid, uuid, uuid, text, text, integer, jsonb, text)
  to service_role;
