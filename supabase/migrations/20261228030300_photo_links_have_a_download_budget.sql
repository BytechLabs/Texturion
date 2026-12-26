-- A shared photo link has a download budget of its own, so one link cannot
-- use up the workspace's downloads for the month.

alter table public.public_links
  add column egress_bytes bigint not null default 0 check (egress_bytes >= 0);

comment on column public.public_links.egress_bytes is
  'Bytes of file downloads this link has made available, charged to the workspace.';

create function public.claim_public_link_egress(
  p_link_id          uuid,
  p_company_id       uuid,
  p_since            timestamptz,
  p_dedupe_since     timestamptz,
  p_objects          jsonb,
  p_limit_bytes      bigint,
  p_link_limit_bytes bigint
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link_used bigint;
  v_new       bigint;
  v_claim     jsonb;
begin
  if p_link_limit_bytes is null or p_link_limit_bytes < 0 then
    raise exception 'claim_public_link_egress: p_link_limit_bytes must be >= 0';
  end if;
  if p_dedupe_since is null then
    raise exception 'claim_public_link_egress: p_dedupe_since is required';
  end if;

  -- The lock claim_signed_url_egress_objects takes, held first so both
  -- budgets are measured against the same set of files.
  perform pg_advisory_xact_lock(hashtext('egress:' || p_company_id::text));

  select egress_bytes into v_link_used
    from public.public_links
   where id = p_link_id and company_id = p_company_id
   for update;
  if not found then
    raise exception 'claim_public_link_egress: unknown link';
  end if;

  select coalesce(sum(f.bytes), 0)::bigint into v_new
    from public.egress_claimable_objects(p_company_id, p_dedupe_since, p_objects) f;
  if v_new > 0 and v_link_used + v_new > p_link_limit_bytes then
    return jsonb_build_object('allowed', false);
  end if;

  v_claim := public.claim_signed_url_egress_objects(
    p_company_id, p_since, p_dedupe_since, p_objects, p_limit_bytes);
  if (v_claim ->> 'allowed')::boolean is not true then
    return jsonb_build_object('allowed', false);
  end if;

  update public.public_links
     set egress_bytes = egress_bytes + (v_claim ->> 'claimed_bytes')::bigint
   where id = p_link_id;
  return jsonb_build_object('allowed', true);
end $$;

revoke execute on function public.claim_public_link_egress(
  uuid, uuid, timestamptz, timestamptz, jsonb, bigint, bigint)
  from public, anon, authenticated;
grant execute on function public.claim_public_link_egress(
  uuid, uuid, timestamptz, timestamptz, jsonb, bigint, bigint)
  to service_role;
