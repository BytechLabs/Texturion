-- Proof before deleting for good, and before deleting a lot at once.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
  ('de1e1111-0000-4000-8000-000000000001', 'delete-owner@example.test');
insert into public.companies
  (id, name, owner_user_id, country, requested_area_code, aup_accepted_at)
values ('de1e2222-0000-4000-8000-000000000002', 'Delete Co',
        'de1e1111-0000-4000-8000-000000000001', 'US', '415', now());
insert into public.company_members (company_id, user_id, role)
values ('de1e2222-0000-4000-8000-000000000002',
        'de1e1111-0000-4000-8000-000000000001', 'owner')
on conflict do nothing;

create temp table t as select
  'de1e2222-0000-4000-8000-000000000002'::uuid as company,
  'de1e1111-0000-4000-8000-000000000001'::uuid as person,
  'de1e3333-0000-4000-8000-000000000003'::uuid as here,
  'de1e4444-0000-4000-8000-000000000004'::uuid as elsewhere;

-- 1. The right code proves it for this sign-in, for ten minutes.
do $$
declare r t%rowtype; v_code text; begin
  select * into r from t;
  if public.api_sign_in_proved(r.person, r.here) then
    raise exception 'proved before any code was given';
  end if;
  v_code := public.api_issue_proof_code(r.person, r.here);
  if v_code !~ '^\d{6}$' then raise exception 'not six digits: %', v_code; end if;
  if public.api_sign_in_proved(r.person, r.here) then
    raise exception 'asking for a code counted as giving one';
  end if;
  if public.api_prove_sign_in(r.person, r.here, 'nope') then
    raise exception 'a wrong code was accepted';
  end if;
  if public.api_sign_in_proved(r.person, r.here) then
    raise exception 'a wrong code left a proof behind';
  end if;
  if public.api_prove_sign_in(r.person, r.elsewhere, v_code) then
    raise exception 'another sign-in used the code';
  end if;
  if not public.api_prove_sign_in(r.person, r.here, v_code) then
    raise exception 'the right code was refused';
  end if;
  if not public.api_sign_in_proved(r.person, r.here) then
    raise exception 'the right code proved nothing';
  end if;
  if public.api_sign_in_proved(r.person, r.elsewhere)
     or public.api_sign_in_proved(r.person, null) then
    raise exception 'one sign-in proved it for another';
  end if;
  if public.api_prove_sign_in(r.person, r.here, v_code) then
    raise exception 'a code was good twice';
  end if;

  update public.sign_in_proofs set proved_at = now() - interval '11 minutes';
  perform public.api_issue_proof_code(r.person, r.here);
  if public.api_sign_in_proved(r.person, r.here) then
    raise exception 'a new code lengthened an old proof';
  end if;
  v_code := public.api_issue_proof_code(r.person, r.here);
  update public.sign_in_proofs set expires_at = now() - interval '1 second';
  if public.api_prove_sign_in(r.person, r.here, v_code) then
    raise exception 'an old code was accepted';
  end if;
end $$;

-- 2. Wrong codes: five for a code, ten a day for a sign-in, thirty for a person.
do $$
declare r t%rowtype; v_code text; v_theirs text; v_session uuid; i integer; begin
  select * into r from t;
  delete from public.sign_in_proofs;
  v_theirs := public.api_issue_proof_code(r.person, r.here);

  v_code := public.api_issue_proof_code(r.person, r.elsewhere);
  for i in 1..5 loop
    perform public.api_prove_sign_in(r.person, r.elsewhere, 'nope');
  end loop;
  if public.api_prove_sign_in(r.person, r.elsewhere, v_code) then
    raise exception 'a sixth try was allowed';
  end if;
  v_code := public.api_issue_proof_code(r.person, r.elsewhere);
  for i in 1..4 loop
    perform public.api_prove_sign_in(r.person, r.elsewhere, 'nope');
  end loop;
  if public.api_prove_sign_in(r.person, r.elsewhere, v_code) then
    raise exception 'an eleventh wrong one a day was allowed';
  end if;
  if not public.api_prove_sign_in(r.person, r.here, v_theirs) then
    raise exception 'wrong codes on one device stopped the right one on another';
  end if;

  update public.sign_in_proofs set wrong_since = now() - interval '25 hours';
  v_code := public.api_issue_proof_code(r.person, r.elsewhere);
  if not public.api_prove_sign_in(r.person, r.elsewhere, v_code) then
    raise exception 'yesterday''s wrong codes still counted';
  end if;

  for i in 1..30 loop
    v_session := gen_random_uuid();
    perform public.api_issue_proof_code(r.person, v_session);
    perform public.api_prove_sign_in(r.person, v_session, 'nope');
  end loop;
  v_code := public.api_issue_proof_code(r.person, r.here);
  if public.api_prove_sign_in(r.person, r.here, v_code) then
    raise exception 'more than thirty wrong ones a day over many sign-ins';
  end if;

  update public.sign_in_proofs set sent = 1 where session_id = r.elsewhere;
  for i in 2..20 loop
    if public.api_issue_proof_code(r.person, r.elsewhere) is null then
      raise exception 'code % of the day was not sent', i;
    end if;
  end loop;
  if public.api_issue_proof_code(r.person, r.elsewhere) is not null then
    raise exception 'more than twenty codes a day for one sign-in';
  end if;
  if public.api_issue_proof_code(r.person, r.here) is null then
    raise exception 'one sign-in used up the codes of another';
  end if;
  update public.sign_in_proofs set sent_since = now() - interval '25 hours';
  if public.api_issue_proof_code(r.person, r.elsewhere) is null then
    raise exception 'a new day did not start a new count';
  end if;

  update public.sign_in_proofs set expires_at = now() - interval '25 hours';
  perform public.api_issue_proof_code(r.person, r.here);
  if (select count(*) from public.sign_in_proofs) is distinct from 1 then
    raise exception 'old codes were kept';
  end if;
end $$;

-- 3. Deletes add up over an hour and over a day, and past a limit only proof lets them through.
do $$
declare
  r t%rowtype;
  v_deleted integer;
begin
  select * into r from t;
  if not public.api_count_deletes(r.company, r.person, 30, 50, 150, false)
     or not public.api_count_deletes(r.company, r.person, 20, 50, 150, false) then
    raise exception 'refused at the limit rather than past it';
  end if;
  if public.api_count_deletes(r.company, r.person, 1, 50, 150, false) then
    raise exception 'one more than the limit went through';
  end if;
  select this_hour into v_deleted from public.delete_counts where company_id = r.company;
  if v_deleted is distinct from 50 then
    raise exception 'a refused delete was counted: %', v_deleted;
  end if;
  if not public.api_count_deletes(r.company, r.person, 60, 50, 150, true)
     or public.api_count_deletes(r.company, r.person, 1, 50, 150, false) then
    raise exception 'the proof did not count, or made the count start again';
  end if;

  update public.delete_counts set hour_since = now() - interval '61 minutes';
  if not public.api_count_deletes(r.company, r.person, 40, 50, 150, false) then
    raise exception 'a new hour did not start a new count';
  end if;
  update public.delete_counts set hour_since = now() - interval '61 minutes';
  if public.api_count_deletes(r.company, r.person, 1, 50, 150, false) then
    raise exception 'an hour at a time went past the day''s limit';
  end if;
  update public.delete_counts set day_since = now() - interval '25 hours';
  if not public.api_count_deletes(r.company, r.person, 50, 50, 150, false) then
    raise exception 'a new day did not start a new count';
  end if;
end $$;

-- 4. Nobody signed in to the database as a person can reach any of it.
do $$
declare v_role text; v_name text; begin
  foreach v_role in array array['anon', 'authenticated'] loop
    foreach v_name in array array[
      'public.api_issue_proof_code(uuid,uuid)',
      'public.api_prove_sign_in(uuid,uuid,text)',
      'public.api_sign_in_proved(uuid,uuid)',
      'public.api_count_deletes(uuid,uuid,integer,integer,integer,boolean)'
    ] loop
      if has_function_privilege(v_role, v_name, 'execute') then
        raise exception '% can run %', v_role, v_name;
      end if;
    end loop;
    foreach v_name in array array['public.delete_counts', 'public.sign_in_proofs'] loop
      if has_table_privilege(v_role, v_name, 'select') then
        raise exception '% can read %', v_role, v_name;
      end if;
    end loop;
  end loop;
end $$;

rollback;
