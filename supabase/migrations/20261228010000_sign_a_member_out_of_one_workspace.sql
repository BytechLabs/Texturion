-- An admin decides who is signed in to their workspace, not to somebody else's.
--
-- A sign-in belongs to a person, who may work for several businesses. Ending it
-- outright is right when this workspace is the only one they use. Otherwise the
-- workspace stops accepting sign-ins older than signed_out_before.

alter table public.company_members add column signed_out_before timestamptz;

comment on column public.company_members.signed_out_before is
  'Sign-ins started before this moment no longer open this workspace.';

create function public.api_sign_member_out(p_company_id uuid, p_member_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user     uuid;
  v_sessions int;
  v_devices  int;
  v_voice    text[];
begin
  update public.company_members m
     set signed_out_before = clock_timestamp()
   where m.id = p_member_id
     and m.company_id = p_company_id
     and m.deactivated_at is null
  returning m.user_id into v_user;
  if v_user is null then
    return jsonb_build_object('outcome', 'not_found');
  end if;

  if not exists (
    select 1 from public.company_members m
     where m.user_id = v_user
       and m.company_id <> p_company_id
       and m.deactivated_at is null
  ) then
    return jsonb_build_object('outcome', 'only_workspace');
  end if;

  select count(*) into v_sessions from auth.sessions a where a.user_id = v_user;
  select (select count(*) from public.device_push_tokens d where d.user_id = v_user)
       + (select count(*) from public.push_subscriptions p where p.user_id = v_user)
    into v_devices;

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
