-- A phone or browser gets a workspace's alerts only while its own sign-in could
-- open that workspace.
--
-- Read when the alert goes out rather than stored on the row, so finishing the
-- second step, turning the workspace rule on, or changing a password each take
-- effect on the next alert without the device registering again.

create function public.session_workspaces(p_user_id uuid, p_session_id uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(m.company_id), '{}')
    from auth.sessions a
    join public.company_members m on m.user_id = a.user_id and m.deactivated_at is null
    join public.companies c on c.id = m.company_id and c.deleted_at is null
   where a.id = p_session_id
     and a.user_id = p_user_id
     and not exists (
       select 1 from public.user_sessions s
        where s.session_id = a.id and s.revoked_at is not null
     )
     and (m.signed_out_before is null or a.created_at >= m.signed_out_before)
     and (
       coalesce(a.aal::text, 'aal1') = 'aal2'
       or not (
         public.user_has_verified_mfa(a.user_id)
         or coalesce((public.company_mfa_posture(c.id) ->> 'enforcing')::boolean, false)
       )
     )
$$;

revoke execute on function public.session_workspaces(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.session_workspaces(uuid, uuid) to service_role;

-- Computed columns, so a sender filters in the query it already makes. A row with
-- no session on it matches no workspace; the apps register again when they open.
create function public.push_workspaces(r public.device_push_tokens)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$ select public.session_workspaces(r.user_id, r.session_id) $$;

create function public.push_workspaces(r public.push_subscriptions)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$ select public.session_workspaces(r.user_id, r.session_id) $$;

revoke execute on function public.push_workspaces(public.device_push_tokens)
  from public, anon, authenticated;
revoke execute on function public.push_workspaces(public.push_subscriptions)
  from public, anon, authenticated;
grant execute on function public.push_workspaces(public.device_push_tokens) to service_role;
grant execute on function public.push_workspaces(public.push_subscriptions) to service_role;
