-- An admin decides who is signed in to their workspace, not to somebody else's.
--
-- A sign-in belongs to a person, who may work for several businesses. Ending it
-- outright is right when this workspace is the only one they use. Otherwise the
-- workspace stops accepting sign-ins older than signed_out_before.

alter table public.company_members add column signed_out_before timestamptz;

comment on column public.company_members.signed_out_before is
  'Sign-ins started before this moment no longer open this workspace.';

-- Every request looks up the caller's memberships by person, not by workspace.
create index company_members_user_idx on public.company_members (user_id);

create function public.api_sign_member_out(p_company_id uuid, p_member_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before   timestamptz;
  v_user     uuid;
  v_sessions int;
  v_devices  int;
  v_voice    text[];
begin
  select m.user_id, m.signed_out_before into v_user, v_before
    from public.company_members m
   where m.id = p_member_id
     and m.company_id = p_company_id
     and m.deactivated_at is null
     for update;
  if v_user is null then
    return jsonb_build_object('outcome', 'not_found');
  end if;
  update public.company_members m set signed_out_before = clock_timestamp()
   where m.id = p_member_id;

  if not exists (
    select 1 from public.company_members m
     where m.user_id = v_user
       and m.company_id <> p_company_id
       and m.deactivated_at is null
  ) then
    return jsonb_build_object('outcome', 'only_workspace');
  end if;

  -- Only the sign-ins this workspace still accepted, so pressing it twice says 0.
  with ended as (
    select a.id from auth.sessions a
     where a.user_id = v_user and (v_before is null or a.created_at >= v_before)
  )
  select (select count(*) from ended),
         (select count(*) from public.device_push_tokens d join ended e on e.id = d.session_id)
       + (select count(*) from public.push_subscriptions p join ended e on e.id = p.session_id)
    into v_sessions, v_devices;

  with gone as (
    delete from public.member_telephony_credentials t
     where t.company_id = p_company_id and t.user_id = v_user
    returning t.telnyx_credential_id
  ) select coalesce(array_agg(telnyx_credential_id), '{}') into v_voice from gone;

  return jsonb_build_object(
    'outcome', 'signed_out',
    'sessions', v_sessions,
    'devices', v_devices,
    'voice_credentials', to_jsonb(v_voice)
  );
end $$;

revoke execute on function public.api_sign_member_out(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.api_sign_member_out(uuid, uuid) to service_role;
