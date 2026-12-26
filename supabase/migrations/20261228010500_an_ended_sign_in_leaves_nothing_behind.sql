-- A password change ends a person's other sign-ins inside Supabase Auth, which knows
-- nothing about their alerts or their phone line in the app. A job finishes the work
-- signing a device out does: the device row is closed, its alerts registration goes,
-- and the phone line it could still be ringing on is replaced.
--
-- revoke_reason stays null: nobody pressed anything in the app.

-- Sign-ins that ended before this existed are closed without touching a phone line.
update public.user_sessions s
   set revoked_at = now()
 where s.revoked_at is null
   and not exists (select 1 from auth.sessions a where a.id = s.session_id);

create function public.api_close_ended_sessions(p_limit int default 500)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sessions uuid[];
  v_voice    text[];
begin
  with ended as (
    select s.session_id
      from public.user_sessions s
     where s.revoked_at is null
       and not exists (select 1 from auth.sessions a where a.id = s.session_id)
     limit greatest(p_limit, 0)
     for update skip locked
  ), closed as (
    update public.user_sessions s set revoked_at = now()
      from ended e where s.session_id = e.session_id
    returning s.session_id
  ) select coalesce(array_agg(session_id), '{}') into v_sessions from closed;

  delete from public.device_push_tokens d where d.session_id = any(v_sessions);
  delete from public.push_subscriptions p where p.session_id = any(v_sessions);

  -- One line per membership, shared by all of a person's devices (D130). Their other
  -- devices ask for a new one by themselves. A line made after this device was last
  -- heard from was never on it; last_seen_at is written every two minutes at most.
  with gone as (
    delete from public.member_telephony_credentials t
     where exists (
       select 1 from public.user_sessions s
        where s.session_id = any(v_sessions)
          and s.user_id = t.user_id
          and t.created_at < s.last_seen_at + interval '5 minutes'
     )
    returning t.telnyx_credential_id
  ) select coalesce(array_agg(telnyx_credential_id), '{}') into v_voice from gone;

  return jsonb_build_object(
    'sessions', cardinality(v_sessions),
    'voice_credentials', to_jsonb(v_voice)
  );
end $$;

revoke execute on function public.api_close_ended_sessions(int)
  from public, anon, authenticated;
grant execute on function public.api_close_ended_sessions(int) to service_role;
