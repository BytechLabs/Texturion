-- Somebody who left and was invited back was still kept out of the numbers they were kept
-- out of last time, although the invite said they would have them.
create function public.api_forget_member_numbers(p_company_id uuid, p_user_id uuid) returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.number_access mine
  where mine.company_id = p_company_id
    and mine.principal_kind = 'user'
    and mine.principal = p_user_id::text
    -- A number's only rule stays: without any, everybody could open that number.
    and exists (
      select 1 from public.number_access other
      where other.phone_number_id = mine.phone_number_id and other.id <> mine.id
    );
$$;

revoke all on function public.api_forget_member_numbers(uuid, uuid) from public, anon, authenticated;
grant execute on function public.api_forget_member_numbers(uuid, uuid) to service_role;
