-- Marking spam closes a conversation, and saying it isn't spam left it closed. "Undo" on a
-- slip took a customer out of the inbox, and one marked by mistake weeks ago stayed among the
-- closed ones with everything they had written since. A conversation now comes back as it was.

alter table public.conversations
  add column spam_prior_status public.conversation_status,
  add column awaiting_reply_was timestamptz,
  add column awaiting_stopped_at timestamptz;

comment on column public.conversations.spam_prior_status is
  'The status it was open with when it was marked as spam. Null when it was closed already.';
comment on column public.conversations.awaiting_reply_was is
  'What awaiting_reply_since held when somebody claimed or closed the conversation or called it spam.';
comment on column public.conversations.awaiting_stopped_at is
  'When awaiting_reply_was was set. Only an undo soon after puts it back.';

create function public.conversation_leaves_spam()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_first timestamptz;
  v_last timestamptz;
begin
  if new.is_spam and not old.is_spam then
    new.spam_prior_status := case when old.closed_at is null then old.status end;
    return new;
  end if;
  if new.is_spam or not old.is_spam then
    return new;
  end if;
  new.spam_prior_status := null;

  -- What they wrote while it was spam moved nothing (thread_inbound_message), so it counts now.
  select max(m.created_at), min(m.created_at) filter (where m.created_at > old.closed_at)
    into v_last, v_first
    from public.messages m
   where m.company_id = new.company_id and m.conversation_id = new.id
     and m.direction = 'inbound' and m.deleted_at is null;
  new.last_message_at := greatest(new.last_message_at, v_last);

  -- Closed anew in the same change, it stays closed.
  if new.closed_at is null or new.closed_at is distinct from old.closed_at or new.deleted_at is not null
     or (old.spam_prior_status is null and v_first is null)
     or exists (
       select 1 from public.conversations o
        where o.company_id = new.company_id and o.contact_id = new.contact_id
          and o.phone_number_id is not distinct from new.phone_number_id
          and o.contact_phone_e164 is not distinct from new.contact_phone_e164
          and o.closed_at is null and o.id <> new.id
     ) then
    return new;
  end if;
  new.status := case when v_first is null then old.spam_prior_status else 'new' end;
  new.closed_at := null;
  if v_first is not null and new.assigned_user_id is null then
    new.awaiting_reply_since := v_first;
  end if;
  return new;
end $$;
revoke all on function public.conversation_leaves_spam() from public, anon, authenticated;

create trigger conversations_leave_spam
  before update of is_spam on public.conversations
  for each row execute function public.conversation_leaves_spam();

-- Both looked only at changes that name the column, and here the status moves with the flag:
-- somebody who left the crew isn't given the conversation back, and the move is written down.
drop trigger conversations_release_reopened on public.conversations;
create trigger conversations_release_reopened
  before update on public.conversations
  for each row
  when (old.closed_at is not null and new.closed_at is null and new.assigned_user_id is not null)
  execute function public.release_reopened_conversation();
drop trigger state_transition_conversation on public.conversations;
create trigger state_transition_conversation
  after update on public.conversations
  for each row
  when (old.status is distinct from new.status)
  execute function public.state_transition_capture('conversation', 'status', 'id', 'company_id');

-- "Undo" also puts back that the customer waits for an answer. It is told from a customer
-- who writes again later by the time since the slip.
create or replace function public.stop_lead_response_clock_on_conversation()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.awaiting_reply_since is null then
    if new.awaiting_stopped_at > now() - interval '10 minutes'
       and (old.closed_at is not null or old.is_spam or old.assigned_user_id is not null)
       and new.status = 'new' and new.closed_at is null and not new.is_spam
       and new.assigned_user_id is null
       and not exists (
         select 1 from public.messages m
          where m.company_id = new.company_id and m.conversation_id = new.id
            and m.direction = 'outbound' and not m.automated and m.deleted_at is null
            and m.created_at >= new.awaiting_reply_was
       ) then
      new.awaiting_reply_since := new.awaiting_reply_was;
      new.awaiting_reply_was := null;
      new.awaiting_stopped_at := null;
    end if;
    return new;
  end if;

  -- Somebody claimed it, closed it, or called it spam. Each is a human acting
  -- on this thread; none of them need a crew-wide alarm afterwards.
  if (old.assigned_user_id is null and new.assigned_user_id is not null)
     or (old.closed_at is null and new.closed_at is not null)
     or (old.is_spam = false and new.is_spam = true) then
    new.awaiting_reply_was := new.awaiting_reply_since;
    new.awaiting_stopped_at := now();
    new.awaiting_reply_since := null;
    new.chase_level := 0;
  end if;

  return new;
end;
$$;
