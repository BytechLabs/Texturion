-- A referral's free months, paid only for a business that is new and stays 30 days.

-- One inbox can sign up under many spellings: jo+2@gmail.com and j.o@gmail.com are both
-- jo@gmail.com.
create or replace function public.mailbox_of(p_email text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
           when domain in ('gmail.com', 'googlemail.com')
             then replace(name, '.', '') || '@gmail.com'
           else name || '@' || domain
         end
    from (
      select split_part(split_part(lower(trim(p_email)), '@', 1), '+', 1) as name,
             split_part(lower(trim(p_email)), '@', 2) as domain
    ) parts
$$;

revoke execute on function public.mailbox_of(text) from public, anon, authenticated;
grant execute on function public.mailbox_of(text) to service_role;

-- `referrer_owner_user_id` and `referrer_rewards_this_year` are for the API version that is
-- still running while this one deploys.
create or replace function public.referral_claim_facts(
  p_code             text,
  p_referee_company  uuid
) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'referrer_company_id', r.id,
    'referrer_owner_user_id', r.owner_user_id,
    'referrer_rewards_this_year', (
      select count(*) from public.referrals x
       where x.company_id = r.id and x.referrer_rewarded_at > now() - interval '1 year'),
    'referee_already_referred', exists(
      select 1 from public.referrals y where y.referee_company_id = p_referee_company),
    'referee_is_referrer', exists(
      select 1
        from public.companies n
        join auth.users nu on nu.id = n.owner_user_id
        left join auth.users ru on ru.id = r.owner_user_id
       where n.id = p_referee_company
         and (n.owner_user_id = r.owner_user_id
              or public.mailbox_of(nu.email) = public.mailbox_of(ru.email)
              or exists (
                select 1 from public.company_members m
                 where m.company_id = r.id
                   and m.user_id = n.owner_user_id
                   and m.deactivated_at is null))),
    'referee_was_customer', exists(
      select 1
        from public.companies n
        join auth.users nu on nu.id = n.owner_user_id
        join public.companies o on o.id <> n.id and o.stripe_customer_id is not null
        join auth.users ou on ou.id = o.owner_user_id
       where n.id = p_referee_company
         and public.mailbox_of(ou.email) = public.mailbox_of(nu.email)))
  from public.companies r
  where r.referral_code = p_code
    and r.deleted_at is null
  limit 1
$$;

-- The free months owed now, for one referral or for all of them. The referee's is due as
-- soon as the referral is earned. The referrer's waits 30 days, for a plan it can come off,
-- and for the yearly limit.
create or replace function public.referral_months_due(
  p_now          timestamptz,
  p_referral_id  uuid default null
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'referral_id', d.id,
           'referrer_subscription_id', d.referrer_subscription_id,
           'referee_subscription_id', d.referee_subscription_id,
           'referee_customer_id', d.stripe_customer_id,
           'referee_status', d.referee_status,
           'referrer_due', d.referrer_due,
           'referee_due', d.referee_due) order by d.qualified_at), '[]'::jsonb)
    from (
      select r.id, r.qualified_at,
             referee.stripe_customer_id,
             referrer.stripe_subscription_id as referrer_subscription_id,
             referee.stripe_subscription_id as referee_subscription_id,
             case
               when referee.deleted_at is not null then 'canceled'
               when referee.paused_at is not null then 'paused'
               else referee.subscription_status::text
             end as referee_status,
             (r.referrer_rewarded_at is null
               and r.created_at <= p_now - interval '30 days'
               and referrer.deleted_at is null
               and referrer.paused_at is null
               and referrer.subscription_status = 'active'
               and (select count(*) from public.referrals paid
                     where paid.company_id = r.company_id
                       and paid.referrer_rewarded_at > p_now - interval '1 year') < 12
             ) as referrer_due,
             (r.referee_rewarded_at is null
               and referee.deleted_at is null
               and referee.paused_at is null
               and referee.subscription_status = 'active'
             ) as referee_due
        from public.referrals r
        join public.companies referrer on referrer.id = r.company_id
        join public.companies referee on referee.id = r.referee_company_id
       where (p_referral_id is null or r.id = p_referral_id)
         and r.qualified_at is not null
         and r.voided_at is null
         and referee.stripe_customer_id is not null
    ) d
   where d.referrer_due or d.referee_due
$$;

revoke execute on function public.referral_months_due(timestamptz, uuid)
  from public, anon, authenticated;
grant execute on function public.referral_months_due(timestamptz, uuid) to service_role;

-- A referral that turned out not to count. One whose referrer was already paid is left alone.
create or replace function public.void_referral(p_referral_id uuid, p_reason text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.referrals
     set voided_at = now(), voided_reason = p_reason
   where id = p_referral_id
     and voided_at is null
     and referrer_rewarded_at is null
$$;

revoke execute on function public.void_referral(uuid, text) from public, anon, authenticated;
grant execute on function public.void_referral(uuid, text) to service_role;
