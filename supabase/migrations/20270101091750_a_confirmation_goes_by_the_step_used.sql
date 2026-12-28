-- 'before' means that this session last used a second step its owner had before signing in.

create or replace function public.second_factor_timing(p_user_id uuid, p_session_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when count(*) = 0 then 'none'
           when bool_or(f.before and f.just_used) then 'before'
           when bool_or(f.before) then 'both'
           else 'during'
         end
    from (
      -- One the job has not seen yet counts as new.
      select coalesce(n.seen_at < a.created_at, false) as before,
             coalesce(f.id = a.factor_id, false) as just_used
        from auth.mfa_factors f
        left join public.second_factor_notices n on n.factor_id = f.id
        left join auth.sessions a on a.id = p_session_id and a.user_id = p_user_id
       where f.user_id = p_user_id
         and f.status = 'verified'
    ) f
$$;
