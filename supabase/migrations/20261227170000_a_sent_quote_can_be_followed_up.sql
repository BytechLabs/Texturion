-- D221: a sent quote can be followed up, and replaced by another one.
alter table public.quotes
  add column reminded_at timestamptz,
  add column replaces_quote_id uuid references public.quotes (id) on delete set null;

comment on column public.quotes.reminded_at is
  'When the customer was last texted a reminder about this quote.';
comment on column public.quotes.replaces_quote_id is
  'The quote this one stands in for. That one is withdrawn when this one goes out.';

create index quotes_replaces_quote_id_idx on public.quotes (replaces_quote_id)
  where replaces_quote_id is not null;

-- The history names the money, so a withdrawal carries it as a sent quote does.
create or replace function public.api_withdraw_quote(p_company_id uuid, p_quote_id uuid, p_actor uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  withdrawn public.quotes%rowtype;
begin
  update public.quotes q
  set status = 'withdrawn', decided_at = now(), updated_at = now()
  where q.company_id = p_company_id and q.id = p_quote_id
    and q.status in ('sent', 'viewed') and q.expires_at > now()
    and exists (select 1 from public.conversations c
      where c.company_id = q.company_id and c.id = q.conversation_id
        and c.deleted_at is null and c.purged_at is null)
  returning * into withdrawn;
  if not found then return false; end if;

  update public.public_links
  set revoked_at = now(), revoke_reason = 'quote withdrawn'
  where company_id = p_company_id and subject_type = 'quote' and subject_id = p_quote_id
    and purpose in ('quote_view', 'quote_accept', 'quote_decline') and revoked_at is null;

  insert into public.conversation_events (company_id, conversation_id, actor_user_id, type, payload)
  values (p_company_id, withdrawn.conversation_id, p_actor, 'quote_withdrawn',
    jsonb_build_object('quote_id', p_quote_id, 'amount_cents', withdrawn.amount_cents,
      'currency', withdrawn.currency, 'description', withdrawn.description));
  return true;
end $$;

-- However the new one goes out, at once or on a retry, the customer never holds two live prices.
create function public.withdraw_replaced_quote() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.api_withdraw_quote(new.company_id, new.replaces_quote_id, new.created_by);
  return null;
end $$;

revoke execute on function public.withdraw_replaced_quote() from public, anon, authenticated;

create trigger withdraw_replaced_quote
after update of status on public.quotes
for each row when (old.status = 'draft' and new.status = 'sent' and new.replaces_quote_id is not null)
execute function public.withdraw_replaced_quote();

create or replace function public.api_public_quote_withdrawal(p_token_hash text) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('contact_locale', contact.locale, 'company_locale', company.locale,
    'replaced', exists (select 1 from public.quotes newer
      where newer.replaces_quote_id = q.id and newer.status in ('sent', 'viewed', 'accepted', 'declined')))
  from public.public_links l
  join public.quotes q on q.company_id = l.company_id and q.id = l.subject_id
  join public.companies company on company.id = q.company_id and company.deleted_at is null
  join public.conversations c on c.company_id = q.company_id and c.id = q.conversation_id
    and c.deleted_at is null and c.purged_at is null
  left join public.contacts contact on contact.company_id = q.company_id and contact.id = q.contact_id
  left join public.public_links source on source.id = l.source_link_id
  where l.token_hash = p_token_hash and l.purpose = 'quote_view' and l.subject_type = 'quote'
    and l.expires_at > now() and q.status = 'withdrawn'
    and (l.revoke_reason = 'quote withdrawn' or source.revoke_reason = 'quote withdrawn');
$$;
