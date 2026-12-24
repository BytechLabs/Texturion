-- An owner who closed a workspace can undo it until the day it is erased, and gets back
-- what was there: the phone numbers and the month already paid for.

alter table public.companies
  add column plan_returns_on_reopen boolean not null default false;

comment on column public.companies.plan_returns_on_reopen is
  'Set when the workspace closes with a plan that would have renewed, so reopening it before the paid period ends starts that plan again.';

-- `phone_number_ids` are the numbers held until the erasure. The key keeps its name for the
-- API version that is still running while this one deploys.
create or replace function public.close_workspace(
  p_company_id uuid,
  p_window     interval default interval '30 days'
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted_at timestamptz;
  v_purge_after timestamptz;
  v_stripe_sub text;
  v_stripe_cus text;
  v_had_plan boolean;
  v_plan_returns boolean;
  v_users uuid[];
  v_numbers uuid[];
begin
  select c.deleted_at, c.purge_after, c.stripe_subscription_id, c.stripe_customer_id,
         c.subscription_status in ('active', 'past_due', 'unpaid'),
         -- A plan already set to end or to change is not put back: starting it again could
         -- charge for something the owner had turned off.
         c.subscription_status = 'active'
           and c.stripe_subscription_id is not null
           and not c.cancel_at_period_end
           and c.pending_plan_schedule_id is null
    into v_deleted_at, v_purge_after, v_stripe_sub, v_stripe_cus, v_had_plan, v_plan_returns
    from public.companies c
   where c.id = p_company_id
   for update;

  if not found then
    return jsonb_build_object('outcome', 'not_found');
  end if;
  if v_deleted_at is not null then
    -- Idempotent: a retried request must not extend the window, and must not
    -- re-run the external cleanup against a workspace already torn down.
    return jsonb_build_object('outcome', 'already', 'purge_after', v_purge_after);
  end if;

  v_purge_after := now() + p_window;
  update public.companies
     set deleted_at = now(),
         purge_after = v_purge_after,
         plan_returns_on_reopen = v_plan_returns,
         -- Everything that sends, rings or bills asks for an active plan, so a closed
         -- workspace reads as cancelled even while its paid month runs out.
         subscription_status = case when v_had_plan then 'canceled'
                                    else subscription_status end
   where id = p_company_id;

  update public.phone_numbers
     set status = 'suspended', suspended_at = now()
   where company_id = p_company_id and status = 'active';

  -- EVERY member, deactivated ones included: a closed workspace signs out
  -- everyone who could still reach it, and someone deactivated last week can.
  select coalesce(array_agg(m.user_id), '{}')
    into v_users
    from public.company_members m
   where m.company_id = p_company_id;

  select coalesce(array_agg(n.id), '{}')
    into v_numbers
    from public.phone_numbers n
   where n.company_id = p_company_id and n.status = 'suspended';

  return jsonb_build_object(
    'outcome', 'closed',
    'purge_after', v_purge_after,
    'user_ids', to_jsonb(v_users),
    'phone_number_ids', to_jsonb(v_numbers),
    'plan_returns', v_plan_returns,
    'stripe_subscription_id', v_stripe_sub,
    'stripe_customer_id', v_stripe_cus
  );
end $$;

revoke execute on function public.close_workspace(uuid, interval)
  from public, anon, authenticated;
grant execute on function public.close_workspace(uuid, interval) to service_role;

-- `p_plan_running` is Stripe's answer: the subscription is still alive. When it is not, the
-- 30 days the numbers are held count from the day the plan ended.
drop function public.reopen_workspace(uuid);
create function public.reopen_workspace(
  p_company_id    uuid,
  p_plan_running  boolean default false,
  p_plan_ended_at timestamptz default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted_at timestamptz;
  v_purge_after timestamptz;
  v_status public.subscription_status;
begin
  select c.deleted_at, c.purge_after, c.subscription_status
    into v_deleted_at, v_purge_after, v_status
    from public.companies c where c.id = p_company_id for update;

  if not found then
    return jsonb_build_object('outcome', 'not_found');
  end if;
  if v_deleted_at is null then
    return jsonb_build_object('outcome', 'not_closed');
  end if;
  -- The erasure may have started, and what came back would be half a workspace.
  if v_purge_after is null or v_purge_after <= now() then
    return jsonb_build_object('outcome', 'too_late');
  end if;

  update public.companies
     set deleted_at = null,
         purge_after = null,
         purge_receipt_email = null,
         purge_receipt_email_id = null,
         plan_returns_on_reopen = false,
         subscription_status = case when p_plan_running then 'active'
                                    else subscription_status end,
         cancel_at_period_end = cancel_at_period_end
                                and not (p_plan_running and plan_returns_on_reopen),
         canceled_at = case
           when p_plan_running then null
           when v_status = 'canceled' then greatest(
             coalesce(canceled_at, p_plan_ended_at, v_deleted_at),
             -- At least three days to pick a plan before the numbers go.
             now() - interval '27 days')
           else canceled_at
         end
   where id = p_company_id;
  return jsonb_build_object('outcome', 'reopened');
end $$;

revoke execute on function public.reopen_workspace(uuid, boolean, timestamptz)
  from public, anon, authenticated;
grant execute on function public.reopen_workspace(uuid, boolean, timestamptz) to service_role;

-- Stripe still calls the subscription active while a closed workspace's paid month runs out.
-- The workspace stays cancelled until it is reopened.
create or replace function public.companies_subscription_status_forward_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.subscription_status is distinct from old.subscription_status
     -- A new subscription starts its own lifecycle (a resubscribe after an
     -- expired checkout or a cancellation): only moves within one are checked.
     and new.stripe_subscription_id is not distinct from old.stripe_subscription_id and not (
       (old.subscription_status = 'incomplete' and new.subscription_status in ('active', 'incomplete_expired', 'canceled'))
    or (old.subscription_status = 'active' and new.subscription_status in ('past_due', 'unpaid', 'canceled'))
    or (old.subscription_status = 'past_due' and new.subscription_status in ('active', 'unpaid', 'canceled'))
    or (old.subscription_status = 'unpaid' and new.subscription_status in ('active', 'canceled'))
    or (old.subscription_status = 'canceled' and new.subscription_status in ('incomplete', 'active')
        and new.deleted_at is null)
  ) then
    new.subscription_status := old.subscription_status;
  end if;
  return new;
end $$;

-- A closed workspace has no members as far as a request is concerned. Its owner signs in
-- again and reopens it through a route that names no workspace here.
create or replace function public.api_authorize_request(
  p_user_id     uuid,
  p_session_id  uuid,
  p_company_id  uuid    default null,
  p_client      text    default null,
  p_user_agent  text    default null,
  p_country     text    default null,
  p_region      text    default null,
  p_city        text    default null,
  p_app_version text    default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client    text;
  v_version   text;
  v_revoked   timestamptz;
  v_seen      timestamptz;
  v_new       boolean := false;
  v_member    jsonb   := null;
  v_mfa       jsonb   := null;
begin
  if p_user_id is null then
    raise exception 'api_authorize_request: p_user_id is required';
  end if;

  v_client := coalesce(nullif(p_client, ''), 'unknown');
  if v_client not in ('web', 'android', 'ios') then
    v_client := 'unknown';
  end if;

  -- A header is attacker-controlled and this column feeds a CHECK. Anything
  -- unparseable becomes NULL — "we do not know" — rather than failing the
  -- request, because a malformed version must never cost somebody their
  -- session.
  v_version := nullif(p_app_version, '');
  if v_version is not null and v_version !~ '^[0-9]{1,4}(\.[0-9]{1,4}){0,3}$' then
    v_version := null;
  end if;

  if p_session_id is not null then
    select s.revoked_at, s.last_seen_at into v_revoked, v_seen
      from public.user_sessions s
     where s.session_id = p_session_id;

    if not found then
      if not exists (select 1 from auth.users u where u.id = p_user_id) then
        return jsonb_build_object('session_revoked', true, 'session_new', false,
                                  'member', null, 'mfa', null);
      end if;

      insert into public.user_sessions (
        session_id, user_id, client, user_agent, ip_country, ip_region, ip_city,
        app_version
      ) values (
        p_session_id, p_user_id, v_client, p_user_agent, p_country, p_region, p_city,
        v_version
      )
      on conflict (session_id) do nothing;
      v_new := found;
    elsif v_revoked is null and v_seen < now() - interval '2 minutes' then
      update public.user_sessions s
         set last_seen_at = now(),
             client       = case when v_client = 'unknown' then s.client else v_client end,
             user_agent   = coalesce(p_user_agent, s.user_agent),
             ip_country   = coalesce(p_country, s.ip_country),
             ip_region    = coalesce(p_region, s.ip_region),
             ip_city      = coalesce(p_city, s.ip_city),
             -- coalesce, so a request that omits the header does not erase a
             -- version we already learned. An UPGRADE overwrites, which is the
             -- direction that matters: the adoption curve has to be able to move.
             app_version  = coalesce(v_version, s.app_version)
       where s.session_id = p_session_id;
    end if;
  end if;

  if v_revoked is not null then
    return jsonb_build_object('session_revoked', true, 'session_new', false,
                              'member', null, 'mfa', null);
  end if;

  if p_company_id is not null then
    select jsonb_build_object('id', m.id, 'role', m.role) into v_member
      from public.company_members m
      join public.companies c on c.id = m.company_id
     where m.company_id = p_company_id
       and m.user_id = p_user_id
       and m.deactivated_at is null
       and c.deleted_at is null
     limit 1;
  end if;

  -- #314 the workspace's posture; #496 the person's. Computed together because
  -- the caller applies them together, and skipped entirely when no company was
  -- named: those routes are the ones that get somebody OUT of an MFA state
  -- (recovery, the factor list, signing a lost device out), and a gate with no
  -- exit is an outage with a good reason attached.
  if p_company_id is not null then
    v_mfa := public.company_mfa_posture(p_company_id)
             || jsonb_build_object(
                  'enrolled', public.user_has_verified_mfa(p_user_id));
  end if;

  return jsonb_build_object(
    'session_revoked', false,
    'session_new', v_new,
    'member', v_member,
    'mfa', v_mfa
  );
end $$;

-- The same for live updates: customers can still text a number that is being held.
create or replace function public.is_company_topic_member(topic_text text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    -- #581: the session that presented this token has not been revoked. An
    -- absent or unplaceable claim finds no row and is admitted (D66).
    not exists (
      select 1
      from public.user_sessions s
      where s.revoked_at is not null
        and s.session_id = substring(
              lower(auth.jwt() ->> 'session_id') from
              '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            )::uuid
    )
    -- #576: and it is as assured as its owner's enrolment demands.
    and not (
      public.user_has_verified_mfa(auth.uid())
      and (auth.jwt() ->> 'aal') is distinct from 'aal2'
    )
    and (
      exists (
        select 1
        from public.company_members cm
        join public.companies c on c.id = cm.company_id and c.deleted_at is null
        where cm.user_id = auth.uid()
          and cm.deactivated_at is null
          and topic_text = 'company:' || cm.company_id::text
      )
      or exists (
        -- The number topic, and (#302) its `:presence` sibling. ONE anchored
        -- pattern decides both, and the uuid it extracts runs the same access
        -- test — so the two cannot drift apart into a topic that is readable but
        -- should not be.
        --
        -- Anchored end to end (`^…$`), which also tightens what came before: the
        -- old rule matched the prefix with LIKE and the tail with a regex, so
        -- nothing said the two had to be adjacent.
        select 1
        from public.company_members cm
        join public.companies c on c.id = cm.company_id and c.deleted_at is null
        where cm.user_id = auth.uid()
          and cm.deactivated_at is null
          and topic_text ~* (
                '^company:' || cm.company_id::text ||
                ':number:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' ||
                '(:presence)?$'
              )
          and public.member_number_level(
                auth.uid(),
                (regexp_match(
                  topic_text,
                  ':number:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})'
                ))[1]::uuid
              ) <> 'none'
      )
    );
$$;
