-- The same press of Create, sent again with its key, answers with the task it already made.
-- The key belongs to one person in one workspace, so nobody else's can match it.
create function public.api_create_task_once(p_request jsonb, p_idempotency_key text) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  input record;
  v_key_hash bytea;
  v_request_hash bytea := sha256(convert_to(p_request::text, 'UTF8'));
  v_row public.tasks;
  v_task jsonb;
  v_task_id uuid;
  v_result jsonb;
begin
  select * into input from jsonb_to_record(p_request) as request(
    p_company_id uuid, p_message_id uuid, p_call_id uuid, p_title text,
    p_description text, p_assigned_user_id uuid, p_assignee_ids uuid[],
    p_due_at timestamptz, p_due_on date, p_actor_user_id uuid,
    p_addr_street text, p_addr_unit text, p_addr_city text, p_addr_state text,
    p_addr_postal_code text, p_addr_country text, p_addr_provenance text,
    p_contact_id uuid, p_conversation_id uuid, p_priority text,
    independent_source boolean, label_ids uuid[], repeat jsonb);
  if input.p_company_id is null or input.p_actor_user_id is null or p_idempotency_key is null then
    raise exception 'A company, a person and a key are required';
  end if;

  v_key_hash := sha256(convert_to('user:' || input.p_actor_user_id::text || ':' || p_idempotency_key, 'UTF8'));
  -- A second press can arrive while the first is still saving. It waits here.
  perform pg_advisory_xact_lock(hashtextextended(
    'task_once:' || input.p_company_id::text || ':' || encode(v_key_hash, 'hex'), 0));

  select * into v_row from public.tasks t
   where t.company_id = input.p_company_id and t.create_key_hash = v_key_hash;
  if found then
    if v_row.create_request_hash is distinct from v_request_hash or v_row.deleted_at is not null then
      return jsonb_build_object('outcome', 'key_conflict');
    end if;
    return jsonb_build_object('outcome', 'replayed', 'task',
      to_jsonb(v_row) - array['create_key_hash', 'create_request_hash']);
  end if;

  begin
    if input.independent_source then
      v_result := public.api_create_linked_task(p_request);
    else
      v_result := public.create_task_with_date(
        p_company_id => input.p_company_id, p_message_id => input.p_message_id,
        p_title => input.p_title, p_description => input.p_description,
        p_assigned_user_id => input.p_assigned_user_id, p_due_at => input.p_due_at,
        p_actor_user_id => input.p_actor_user_id, p_due_on => input.p_due_on,
        p_addr_street => input.p_addr_street, p_addr_unit => input.p_addr_unit,
        p_addr_city => input.p_addr_city, p_addr_state => input.p_addr_state,
        p_addr_postal_code => input.p_addr_postal_code, p_addr_country => input.p_addr_country,
        p_addr_provenance => input.p_addr_provenance, p_call_id => input.p_call_id,
        p_contact_id => input.p_contact_id, p_conversation_id => input.p_conversation_id,
        p_priority => input.p_priority, p_assignee_ids => input.p_assignee_ids);
    end if;
    if v_result->>'outcome' is distinct from 'created' then
      return v_result;
    end if;
    v_task := v_result->'task';
    v_task_id := (v_task->>'id')::uuid;

    if cardinality(input.label_ids) > 0 then
      v_result := public.api_set_task_tags(input.p_company_id, v_task_id, input.p_actor_user_id, input.label_ids);
      if v_result->>'outcome' is distinct from 'updated' then
        raise sqlstate 'LNX01';
      end if;
    end if;

    if input.repeat is not null then
      v_result := public.api_set_task_repeat(input.p_company_id, v_task_id, input.p_actor_user_id, input.repeat);
      if v_result->'task' is null then
        raise sqlstate 'LNX01';
      end if;
      v_task := v_result->'task';
    end if;
  exception when sqlstate 'LNX01' then
    -- A refused label or repeat takes the task with it, so the next press starts clean.
    return v_result;
  end;

  update public.tasks set create_key_hash = v_key_hash, create_request_hash = v_request_hash
   where company_id = input.p_company_id and id = v_task_id;
  return jsonb_build_object('outcome', 'created', 'task',
    v_task - array['create_key_hash', 'create_request_hash']);
end
$$;

revoke all on function public.api_create_task_once(jsonb, text) from public, anon, authenticated;
grant execute on function public.api_create_task_once(jsonb, text) to service_role;
