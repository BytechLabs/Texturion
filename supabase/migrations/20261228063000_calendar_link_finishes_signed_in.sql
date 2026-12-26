-- Finishing a calendar connection is a signed-in request. The provider sends the
-- browser back to the app, and the app finishes as the person signed in there.
-- This hands the pending connection only to the member who started it, in the
-- workspace they started it in, while they may still edit tasks.

create or replace function public.calendar_member_may_edit(
  p_company_id uuid,
  p_user_id    uuid
) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- The roles that carry conversations.note (packages/shared capabilities.ts).
  select exists (
    select 1 from public.company_members m
     where m.company_id = p_company_id and m.user_id = p_user_id
       and m.deactivated_at is null
       and m.role in ('owner', 'admin', 'member')
  );
$$;

revoke execute on function public.calendar_member_may_edit(uuid, uuid)
  from public, anon, authenticated;

create or replace function public.api_take_calendar_oauth_state(
  p_company_id uuid,
  p_user_id    uuid,
  p_provider   text,
  p_state_hash text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_state public.oauth_states%rowtype;
begin
  update public.oauth_states s
     set consumed_at = now()
   where s.state_hash = lower(p_state_hash)
     and s.company_id = p_company_id
     and s.user_id = p_user_id
     and s.provider = p_provider
     and s.consumed_at is null
     and s.expires_at > now()
     and exists (
       select 1 from public.companies c
        where c.id = s.company_id and c.deleted_at is null
     )
     and public.calendar_member_may_edit(s.company_id, s.user_id)
  returning * into v_state;

  if not found then
    return jsonb_build_object('outcome', 'invalid');
  end if;
  return jsonb_build_object('outcome', 'consumed', 'state', to_jsonb(v_state));
end $$;

revoke execute on function public.api_take_calendar_oauth_state(uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.api_take_calendar_oauth_state(uuid, uuid, text, text)
  to service_role;
