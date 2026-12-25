-- The comparison form never changes the record of somebody who unsubscribed,
-- or of an address email no longer reaches. Whoever fills it in has not shown
-- that the address is theirs.
--
-- Its daily limit counts requests. Counting new rows left a repeated address
-- outside the limit. One connection may use only part of the day.

create table public.marketing_claim_days (
  day     date not null,
  -- The caller's network, or '' when the edge did not say. Rows last a day.
  network text not null,
  claims  int not null default 0 check (claims >= 0),
  primary key (day, network)
);

comment on table public.marketing_claim_days is
  'Comparison-form requests per connection for the current day. Earlier days are deleted by the next request.';

alter table public.marketing_claim_days enable row level security;
revoke all on table public.marketing_claim_days
  from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.marketing_claim_days
  to service_role;

drop function if exists public.api_claim_marketing_contact(text, text, text, int, text);

create function public.api_claim_marketing_contact(
  p_email        text,
  p_source       text,
  p_consent_text text,
  p_cap          int default 50,
  p_locale       text default 'en',
  p_network      text default null,
  p_network_cap  int default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email        text := lower(trim(p_email));
  v_network      text := coalesce(p_network, '');
  v_day          date := (now() at time zone 'utc')::date;
  v_today        int;
  v_from_network int;
  v_token        uuid;
begin
  if v_email = '' or position('@' in v_email) = 0
     or p_locale is null or p_locale not in ('en', 'fr-CA') then
    return jsonb_build_object('ok', false, 'reason', 'validation_failed');
  end if;

  perform pg_advisory_xact_lock(hashtext('marketing_contact_claim'));

  delete from public.marketing_claim_days where day < v_day;
  select coalesce(sum(claims), 0),
         coalesce(sum(claims) filter (where network = v_network and v_network <> ''), 0)
    into v_today, v_from_network
    from public.marketing_claim_days
   where day = v_day;
  if v_today >= greatest(p_cap, 1) or v_from_network >= p_network_cap then
    return jsonb_build_object('ok', false, 'reason', 'daily_cap');
  end if;
  insert into public.marketing_claim_days as d (day, network, claims)
  values (v_day, v_network, 1)
  on conflict (day, network) do update set claims = d.claims + 1;

  if exists (
    select 1 from public.email_suppressions
     where email = v_email and cleared_at is null
  ) then
    return jsonb_build_object('ok', false, 'reason', 'suppressed');
  end if;

  insert into public.marketing_contacts as c
    (email, consent_source, consent_text, consent_locale)
  values (v_email, p_source, p_consent_text, p_locale)
  on conflict (email) do update
     set consent_source = excluded.consent_source,
         consent_text   = excluded.consent_text,
         consent_locale = excluded.consent_locale
   where c.unsubscribed_at is null
  returning unsubscribe_token into v_token;
  if v_token is null then
    return jsonb_build_object('ok', false, 'reason', 'unsubscribed');
  end if;

  return jsonb_build_object('ok', true, 'token', v_token);
end;
$$;

revoke execute on function public.api_claim_marketing_contact(text, text, text, int, text, text, int)
  from public, anon, authenticated;
grant execute on function public.api_claim_marketing_contact(text, text, text, int, text, text, int)
  to service_role;
