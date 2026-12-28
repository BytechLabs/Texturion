-- Proof of who is asking, before something is deleted for good, a lot is deleted at once, or
-- somebody becomes an admin, who can delete.
--
-- The code that stands in front of closing a workspace is spent on one act. Deleting comes
-- in rows: somebody empties the Trash item by item, or clears out an inbox. So one proof
-- counts for ten minutes, for the sign-in that gave it. It says who is asking, so it holds in
-- every workspace of theirs. Codes belong to one sign-in too, so what another device asks for
-- or gets wrong stays its own.

set lock_timeout = '5s';

create table public.sign_in_proofs (
  user_id     uuid not null references auth.users(id) on delete cascade,
  -- No reference, so that signing out doesn't forget the wrong codes of the day.
  session_id  uuid not null,
  code_hash   text not null,
  expires_at  timestamptz not null,
  used_at     timestamptz,
  attempts    smallint not null default 0,
  wrong       smallint not null default 0,
  wrong_since timestamptz,
  proved_at   timestamptz,
  sent        smallint not null default 1,
  sent_since  timestamptz not null default now(),
  primary key (user_id, session_id)
);

alter table public.sign_in_proofs enable row level security;
revoke all on public.sign_in_proofs from public, anon, authenticated;
grant select, insert, update, delete on public.sign_in_proofs to service_role;

create function public.api_issue_proof_code(
  p_user_id    uuid,
  p_session_id uuid
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bytes bytea := extensions.gen_random_bytes(3);
  v_code  text;
begin
  v_code := lpad(
    ((get_byte(v_bytes, 0) * 65536 + get_byte(v_bytes, 1) * 256 + get_byte(v_bytes, 2))
     % 1000000)::text, 6, '0');

  delete from public.sign_in_proofs p
   where p.user_id = p_user_id
     and p.expires_at < now() - interval '1 day';

  -- Null once this sign-in had twenty codes in a day. A new code brings five new tries. It does not forget the wrong ones of the day, and it
  -- does not lengthen a proof already given.
  insert into public.sign_in_proofs as p (user_id, session_id, code_hash, expires_at)
  values (
    p_user_id, p_session_id,
    encode(extensions.digest(p_user_id::text || p_session_id::text || v_code, 'sha256'), 'hex'),
    now() + interval '10 minutes'
  )
  on conflict (user_id, session_id) do update
     set code_hash = excluded.code_hash,
         expires_at = excluded.expires_at,
         used_at = null,
         attempts = 0,
         sent = case when p.sent_since > now() - interval '1 day' then p.sent + 1 else 1 end,
         sent_since = case when p.sent_since > now() - interval '1 day'
                           then p.sent_since else now() end
   where p.sent < 20 or p.sent_since <= now() - interval '1 day';
  if not found then
    return null;
  end if;
  return v_code;
end;
$$;

create function public.api_prove_sign_in(
  p_user_id    uuid,
  p_session_id uuid,
  p_code       text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row         public.sign_in_proofs;
  v_wrong_today integer;
begin
  -- One at a time for one person, so guesses made at once add up like one after the other.
  perform pg_advisory_xact_lock(hashtextextended('sign_in_proofs' || p_user_id::text, 0));

  select * into v_row
    from public.sign_in_proofs p
   where p.user_id = p_user_id and p.session_id = p_session_id
     for update;
  if not found then
    return false;
  end if;

  select coalesce(sum(p.wrong), 0) into v_wrong_today
    from public.sign_in_proofs p
   where p.user_id = p_user_id
     and p.wrong_since > now() - interval '1 day';

  if v_row.used_at is null
     and v_row.expires_at > now()
     and v_row.attempts < 5
     -- Ten wrong ones a day for a sign-in, thirty for a person.
     and (v_row.wrong < 10 or v_row.wrong_since <= now() - interval '1 day')
     and v_wrong_today < 30
     and v_row.code_hash = encode(
           extensions.digest(p_user_id::text || p_session_id::text || p_code, 'sha256'), 'hex')
  then
    update public.sign_in_proofs p
       set used_at = now(), proved_at = now(), wrong = 0, wrong_since = null
     where p.user_id = p_user_id and p.session_id = p_session_id;
    return true;
  end if;

  update public.sign_in_proofs p
     set attempts = least(p.attempts + 1, 5),
         wrong = case when p.wrong_since > now() - interval '1 day'
                      then least(p.wrong + 1, 10) else 1 end,
         wrong_since = case when p.wrong_since > now() - interval '1 day'
                            then p.wrong_since else now() end
   where p.user_id = p_user_id and p.session_id = p_session_id;
  return false;
end;
$$;

create function public.api_sign_in_proved(
  p_user_id    uuid,
  p_session_id uuid
) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.sign_in_proofs p
     where p.user_id = p_user_id and p.session_id = p_session_id
       and p.proved_at > now() - interval '10 minutes'
  );
$$;

-- How much one person has deleted in the last hour and the last day, whatever it was.
create table public.delete_counts (
  company_id uuid not null,
  user_id    uuid not null,
  hour_since timestamptz not null default now(),
  this_hour  integer not null default 0 check (this_hour >= 0),
  day_since  timestamptz not null default now(),
  this_day   integer not null default 0 check (this_day >= 0),
  primary key (company_id, user_id),
  foreign key (company_id, user_id)
    references public.company_members(company_id, user_id) on delete cascade
);

alter table public.delete_counts enable row level security;
revoke all on public.delete_counts from public, anon, authenticated;
grant select, insert, update, delete on public.delete_counts to service_role;

-- Counts what is about to be deleted, or answers false and counts nothing when it would go
-- past a limit without proof. One row, locked, so many requests at once add up like one
-- after the other.
create function public.api_count_deletes(
  p_company_id uuid,
  p_user_id    uuid,
  p_count      integer,
  p_hour_limit integer,
  p_day_limit  integer,
  p_proved     boolean
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row   public.delete_counts;
  v_count integer := greatest(p_count, 0);
begin
  insert into public.delete_counts (company_id, user_id)
  values (p_company_id, p_user_id)
  on conflict do nothing;

  select * into v_row
    from public.delete_counts d
   where d.company_id = p_company_id and d.user_id = p_user_id
     for update;
  if v_row.hour_since <= now() - interval '1 hour' or v_row.this_hour = 0 then
    v_row.hour_since := now();
    v_row.this_hour := 0;
  end if;
  if v_row.day_since <= now() - interval '1 day' or v_row.this_day = 0 then
    v_row.day_since := now();
    v_row.this_day := 0;
  end if;

  if not p_proved
     and (v_row.this_hour + v_count > p_hour_limit or v_row.this_day + v_count > p_day_limit) then
    return false;
  end if;

  update public.delete_counts d
     set hour_since = v_row.hour_since, this_hour = v_row.this_hour + v_count,
         day_since = v_row.day_since, this_day = v_row.this_day + v_count
   where d.company_id = p_company_id and d.user_id = p_user_id;
  return true;
end;
$$;

-- An authenticator stands for its owner alone once it has been there for a week, before
-- this sign-in began. Until then the code from the email is asked for as well.
create or replace function public.second_factor_timing(p_user_id uuid, p_session_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when count(*) = 0 then 'none'
           -- The one this sign-in used last is an older one.
           when bool_or(f.before and f.just_used) then 'before'
           when bool_or(f.before) then 'both'
           else 'during'
         end
    from (
      -- One the job has not seen yet counts as new.
      select coalesce(
               n.seen_at < a.created_at and n.seen_at < now() - interval '7 days', false
             ) as before,
             coalesce(f.id = a.factor_id, false) as just_used
        from auth.mfa_factors f
        left join public.second_factor_notices n on n.factor_id = f.id
        left join auth.sessions a on a.id = p_session_id and a.user_id = p_user_id
       where f.user_id = p_user_id
         and f.status = 'verified'
    ) f
$$;

comment on function public.second_factor_timing(uuid, uuid) is
  'Whether this sign-in used an authenticator that was there a week and before it began (before), has only newer ones (during), has an older one and did not use it last (both), or has none.';

revoke all on function public.api_issue_proof_code(uuid, uuid) from public, anon, authenticated;
revoke all on function public.api_prove_sign_in(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.api_sign_in_proved(uuid, uuid) from public, anon, authenticated;
revoke all on function public.api_count_deletes(uuid, uuid, integer, integer, integer, boolean)
  from public, anon, authenticated;
grant execute on function public.api_issue_proof_code(uuid, uuid) to service_role;
grant execute on function public.api_prove_sign_in(uuid, uuid, text) to service_role;
grant execute on function public.api_sign_in_proved(uuid, uuid) to service_role;
grant execute on function public.api_count_deletes(uuid, uuid, integer, integer, integer, boolean) to service_role;
