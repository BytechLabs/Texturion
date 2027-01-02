-- D338: work that was quoted and is done says what it still has to be asked for, until somebody asks or says it's settled.
alter table public.payment_requests
  add column quote_id uuid references public.quotes (id) on delete set null;
select public.keep_in_company('public.payment_requests');
create index payment_requests_quote_idx on public.payment_requests (quote_id) where quote_id is not null;
comment on column public.payment_requests.quote_id is 'The quote this asks for. Null when somebody typed an amount of their own.';

alter table public.quotes add column settled_at timestamptz;
comment on column public.quotes.settled_at is 'Somebody said nothing more has to be asked for.';

/* What is left to ask for, for each quote they said yes to whose work is done. Null arguments mean the whole workspace. */
create function public.api_work_to_bill(p_company_id uuid, p_conversation_id uuid default null, p_task_id uuid default null)
returns table (
  quote_id uuid, task_id uuid, conversation_id uuid, contact_id uuid, phone_number_id uuid,
  amount_cents bigint, currency text, description text, done_at timestamptz
)
language sql stable security definer set search_path to '' as $$
  select q.id, t.id, q.conversation_id, q.contact_id, c.phone_number_id,
         q.amount_cents - asked.cents, q.currency, q.description, public.task_done_at(t)
    from public.quotes q
    join public.conversations c on c.company_id = q.company_id and c.id = q.conversation_id
     and c.deleted_at is null and c.purged_at is null
    join public.tasks t on t.company_id = q.company_id and t.message_id = q.message_id
     and t.deleted_at is null and t.purged_at is null and not t.independent_source
    cross join lateral (
      select coalesce(sum(p.amount_cents), 0)::bigint as cents
        from public.payment_requests p
       where p.company_id = q.company_id and p.conversation_id = q.conversation_id
         -- A text that never went out asked for nothing. An amount somebody let go was theirs to let go.
         and (p.status <> 'cancelled' or p.cancelled_by is not null)
         -- Apps from before this don't say which quote they ask for.
         and (p.quote_id = q.id or (p.quote_id is null and p.created_at >= q.decided_at))) asked
   where q.company_id = p_company_id and q.status = 'accepted' and q.settled_at is null
     and (p_conversation_id is null or q.conversation_id = p_conversation_id)
     and (p_task_id is null or t.id = p_task_id)
     and public.task_done_at(t) is not null
     and q.amount_cents > asked.cents
   order by public.task_done_at(t), q.id
$$;
revoke all on function public.api_work_to_bill(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.api_work_to_bill(uuid, uuid, uuid) to service_role;

-- Work finished before this was paid one way or another. Nobody gets a list of old jobs to chase. Settled at the
-- moment it was done, because nobody said "nothing left to bill".
update public.quotes q set settled_at = public.task_done_at(t)
  from public.tasks t
 where q.status = 'accepted' and t.company_id = q.company_id and t.message_id = q.message_id
   and public.task_done_at(t) is not null;

create function pg_temp.reword(p_function regprocedure, p_old text, p_new text)
returns void language plpgsql as $$
declare
  v_text text := pg_get_functiondef(p_function);
begin
  if (length(v_text) - length(replace(v_text, p_old, ''))) / length(p_old) <> 1 then
    raise exception '% does not hold the expected line once', p_function;
  end if;
  execute replace(v_text, p_old, p_new);
end $$;

-- A yes that is taken back and given again is a new one.
select pg_temp.reword('public.api_undo_quote_acceptance(uuid, uuid, uuid)',
  'decided_by_name = null, decided_by_user_id = null, decided_at = null,',
  'decided_by_name = null, decided_by_user_id = null, decided_at = null, settled_at = null,');

drop function pg_temp.reword(regprocedure, text, text);

-- Another device with the same work on its screen hears that it is settled.
create or replace trigger quotes_update_broadcast
  after update on public.quotes
  for each row
  when ((new.amount_cents, new.description, new.expires_at, new.status, new.viewed_at, new.auto_remind, new.next_reminder_at, new.settled_at)
    is distinct from
    (old.amount_cents, old.description, old.expires_at, old.status, old.viewed_at, old.auto_remind, old.next_reminder_at, old.settled_at))
  execute function public.broadcast_quote_changed();
