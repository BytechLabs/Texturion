-- A customer who says yes on the phone never opens the link. Somebody who heard it can record it.

alter table public.quotes
  add column decided_by_user_id uuid references auth.users(id) on delete set null;

comment on column public.quotes.decided_by_user_id is
  'Who here recorded the answer. Null when the customer answered from the link.';

create or replace function public.api_record_quote_decision(
  p_company_id uuid,
  p_quote_id uuid,
  p_decision text,
  p_actor uuid,
  p_link_id uuid,
  p_name text,
  p_reason text,
  p_country text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  quote public.quotes%rowtype;
begin
  if p_decision is null or p_decision not in ('accepted', 'declined')
    or (p_actor is null) = (p_link_id is null) then
    return false;
  end if;
  -- From the link they sign with their name. Somebody here who heard it signs for nobody.
  if p_decision = 'accepted' and p_link_id is not null
    and (p_name is null or char_length(btrim(p_name)) not between 1 and 120) then
    return false;
  end if;
  if p_decision = 'declined' and p_actor is not null
    and (p_reason is null or char_length(btrim(p_reason)) not between 1 and 500) then
    return false;
  end if;

  select q.* into quote
  from public.quotes q
  join public.companies company on company.id = q.company_id and company.deleted_at is null
  join public.conversations c on c.company_id = q.company_id and c.id = q.conversation_id
    and c.deleted_at is null and c.purged_at is null
  where q.company_id = p_company_id and q.id = p_quote_id
    and q.status in ('sent', 'viewed') and q.expires_at > now()
  for update of q for share of company, c;
  if not found then return false; end if;

  if p_link_id is not null and not exists (
    select 1 from public.public_links l
    where l.id = p_link_id and l.company_id = p_company_id
      and l.subject_type = 'quote' and l.subject_id = p_quote_id
      and l.purpose = case p_decision when 'accepted' then 'quote_accept' else 'quote_decline' end
      and l.uses = 1 and l.revoked_at is null and l.expires_at > now()
      and (l.source_link_id is null or exists (
        select 1 from public.public_links source
        where source.id = l.source_link_id and source.revoked_at is null and source.expires_at > now()
          and (source.source_link_id is null or exists (
            select 1 from public.public_links root
            where root.id = source.source_link_id and root.revoked_at is null and root.expires_at > now()
          ))
      ))
  ) then return false; end if;

  update public.quotes
  set status = p_decision, decided_at = now(), updated_at = now(),
    decided_by_name = case when p_decision = 'accepted' and p_link_id is not null then btrim(p_name) end,
    decided_by_user_id = p_actor,
    decline_reason = case when p_decision = 'declined' then nullif(btrim(p_reason), '') end
  where id = p_quote_id and company_id = p_company_id;

  update public.public_links set revoked_at = now(), revoke_reason = 'quote ' || p_decision
  where company_id = p_company_id and subject_type = 'quote' and subject_id = p_quote_id
    and purpose in ('quote_accept', 'quote_decline') and revoked_at is null;

  insert into public.conversation_events (company_id, conversation_id, actor_user_id, type, payload)
  values (p_company_id, quote.conversation_id, p_actor,
    case p_decision when 'accepted' then 'quote_accepted'::public.conversation_event_type
      else 'quote_declined'::public.conversation_event_type end,
    jsonb_build_object('quote_id', p_quote_id, 'amount_cents', quote.amount_cents,
      'currency', quote.currency, 'description', quote.description, 'ip_country', p_country));
  return true;
end $$;

-- They can say yes on the phone without ever opening it, and undoing that must not say they did.
create or replace function public.quotes_transition_guard() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status and not (
       (old.status = 'draft' and new.status in ('sent'))
    or (old.status = 'sent' and new.status in ('viewed', 'accepted', 'declined', 'expired', 'withdrawn'))
    or (old.status = 'viewed' and new.status in ('accepted', 'declined', 'expired', 'withdrawn'))
    or (old.status = 'accepted' and new.status in ('sent', 'viewed'))
  ) then
    raise exception 'quote % cannot go from % to %', old.id, old.status, new.status using errcode = 'check_violation';
  end if;
  return new;
end $$;

alter function public.state_transition_expected(text, text, text) rename to state_transition_expected_before_yes_on_the_phone;

create function public.state_transition_expected(p_machine text, p_from text, p_to text)
returns boolean
language sql immutable set search_path = '' as $$
  select public.state_transition_expected_before_yes_on_the_phone(p_machine, p_from, p_to) or exists (
    select 1 from (values
      ('quote', 'accepted', 'sent')
    ) e(machine, from_state, to_state)
    where e.machine = p_machine and e.from_state = p_from and e.to_state = p_to
  );
$$;

revoke execute on function public.state_transition_expected(text, text, text) from public, anon, authenticated;

create or replace function public.api_undo_quote_acceptance(p_company_id uuid, p_quote_id uuid, p_actor uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  offer public.quotes%rowtype;
  made uuid;
begin
  select q.* into offer from public.quotes q
  where q.company_id = p_company_id and q.id = p_quote_id for update;

  update public.quotes q
  set status = case when q.viewed_at is null and offer.decided_by_user_id is not null then 'sent' else 'viewed' end,
    viewed_at = case when offer.decided_by_user_id is null then coalesce(q.viewed_at, now()) else q.viewed_at end,
    decided_by_name = null, decided_by_user_id = null, decided_at = null,
    decision_version = q.decision_version + 1, updated_at = now()
  where q.company_id = p_company_id and q.id = p_quote_id
    and q.status = 'accepted' and q.expires_at > now()
    and exists (select 1 from public.conversations c
      where c.company_id = q.company_id and c.id = q.conversation_id
        and c.deleted_at is null and c.purged_at is null)
    and exists (select 1 from public.public_links l
      where l.company_id = q.company_id and l.subject_type = 'quote' and l.subject_id = q.id
        and l.purpose = 'quote_view' and l.source_link_id is null and l.expires_at > now()
        and (l.revoked_at is null or l.revoke_reason = 'quote accepted'));
  if not found then return false; end if;

  update public.public_links
  set revoked_at = null, revoke_reason = null
  where company_id = p_company_id and subject_type = 'quote' and subject_id = p_quote_id
    and purpose = 'quote_view' and expires_at > now() and revoke_reason = 'quote accepted';

  update public.public_links set revoked_at = now(), revoke_reason = 'quote acceptance reverted'
  where company_id = p_company_id and subject_type = 'quote' and subject_id = p_quote_id
    and purpose in ('quote_accept', 'quote_decline') and revoked_at is null;

  insert into public.conversation_events (company_id, conversation_id, actor_user_id, type, payload)
  values (p_company_id, offer.conversation_id, p_actor, 'quote_acceptance_reverted',
    jsonb_build_object('quote_id', p_quote_id));

  -- The task the yes made goes with it, unless somebody has done something with it.
  select t.id into made from public.tasks t
  where t.company_id = p_company_id and t.message_id = offer.message_id
    and t.created_at >= offer.decided_at and t.deleted_at is null and t.done_at is null
    and t.title = left(offer.description, 200) and t.description = ''
    and t.due_on is null and t.due_at is null and t.visit_at is null
    and not exists (select 1 from public.task_schedule_blocks b where b.task_id = t.id)
    and not exists (select 1 from public.task_assignees a where a.task_id = t.id)
    and not exists (select 1 from public.task_comments k where k.task_id = t.id)
    and not exists (select 1 from public.attachments f
      where f.owner_type = 'task' and f.owner_id = t.id and f.deleted_at is null);
  if made is not null then
    perform public.delete_task(p_company_id, made, p_actor);
  end if;
  return true;
end $$;
