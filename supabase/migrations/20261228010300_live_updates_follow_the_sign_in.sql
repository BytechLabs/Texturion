-- Joining live updates asks what a request asks: the sign-in still exists, it has
-- not been signed out of this workspace, and it meets the workspace's two-factor
-- rule as well as the person's own.
--
-- An absent or unreadable session_id claim is still admitted (D66), except where
-- the member has been signed out of the workspace.

create or replace function public.is_company_topic_member(topic_text text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with token as (
    select claim.session_id,
           a.created_at as started_at,
           a.id is not null as known,
           coalesce(auth.jwt() ->> 'aal', '') = 'aal2' as second_factor
      from (
        select substring(
                 lower(auth.jwt() ->> 'session_id') from
                 '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
               )::uuid as session_id
      ) claim
      left join auth.sessions a on a.id = claim.session_id and a.user_id = auth.uid()
  )
  select exists (
    select 1
      from token t
      join public.company_members cm on cm.user_id = auth.uid() and cm.deactivated_at is null
      join public.companies c on c.id = cm.company_id and c.deleted_at is null
     where (t.session_id is null or t.known)
       and not exists (
         select 1 from public.user_sessions s
          where s.session_id = t.session_id and s.revoked_at is not null
       )
       and (cm.signed_out_before is null
            or coalesce(t.started_at >= cm.signed_out_before, false))
       and (
         t.second_factor
         or not (
           public.user_has_verified_mfa(auth.uid())
           or coalesce((public.company_mfa_posture(c.id) ->> 'enforcing')::boolean, false)
         )
       )
       and (
         topic_text = 'company:' || cm.company_id::text
         -- One anchored pattern for the number topic and its `:presence` sibling
         -- (#302), so neither can be readable without the other's access test.
         or (
           topic_text ~* (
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
       )
  );
$$;
