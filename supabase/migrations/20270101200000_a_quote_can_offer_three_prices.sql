-- D282: one quote can offer two or three prices, and the customer picks one.
create function public.quote_options_are_whole(p_options jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p_options) is distinct from 'array' then false
    else jsonb_array_length(p_options) between 2 and 3 and not exists (
      select 1 from jsonb_array_elements(p_options) o
      where jsonb_typeof(o -> 'name') is distinct from 'string'
        or char_length(btrim(o ->> 'name')) not between 1 and 60
        or jsonb_typeof(o -> 'amount_cents') is distinct from 'number'
        or (o ->> 'amount_cents') !~ '^[1-9][0-9]{0,8}$'
    ) end;
$$;

revoke execute on function public.quote_options_are_whole(jsonb) from public, anon, authenticated;
grant execute on function public.quote_options_are_whole(jsonb) to service_role;

alter table public.quotes
  add column options jsonb,
  add column chosen_option smallint,
  add constraint quotes_options_check check (options is null or public.quote_options_are_whole(options)),
  add constraint quotes_chosen_option_check check (
    chosen_option is null
    or (options is not null and status = 'accepted' and chosen_option between 0 and jsonb_array_length(options) - 1)
  );

comment on column public.quotes.options is
  'The two or three prices on offer, each a name and an amount. Null for a quote with one price. While it is open amount_cents is the lowest of them. Once the customer picks one, amount_cents and description are that one''s, so everything after a yes reads the same two columns as before.';
comment on column public.quotes.chosen_option is
  'Which of the options was accepted, counted from 0.';

-- A yes says which price it is for.
do $mig$
declare
  v_def text := pg_get_functiondef(
    'public.api_record_quote_decision(uuid, uuid, text, uuid, uuid, text, text, text)'::regprocedure);
  v_new text;
begin
  v_new := replace(v_def, 'p_country text)', 'p_country text, p_option smallint DEFAULT NULL::smallint)');
  v_new := replace(v_new, '  if not found then return false; end if;

  if p_link_id is not null and not exists (', '  if not found then return false; end if;

  if p_decision = ''accepted'' then
    if (quote.options is null) <> (p_option is null) then return false; end if;
    if p_option is not null then
      if p_option not between 0 and jsonb_array_length(quote.options) - 1 then return false; end if;
      quote.amount_cents := (quote.options -> p_option::integer ->> ''amount_cents'')::bigint;
      quote.description := quote.description || '': '' || btrim(quote.options -> p_option::integer ->> ''name'');
    end if;
  end if;

  if p_link_id is not null and not exists (');
  v_new := replace(v_new, 'set status = p_decision, decided_at = now(), updated_at = now(),',
    'set status = p_decision, decided_at = now(), updated_at = now(),
    amount_cents = quote.amount_cents, description = quote.description,
    chosen_option = case when p_decision = ''accepted'' then p_option end,');
  -- A no is to all of them, so what is kept of it says how far they went.
  v_new := replace(v_new, '''amount_cents'', quote.amount_cents,', '''amount_cents'', quote.amount_cents,
      ''highest_cents'', case when p_decision = ''declined'' then
        (select max((o ->> ''amount_cents'')::bigint) from jsonb_array_elements(quote.options) o) end,');
  if v_new not like '%p_option smallint%' or v_new not like '%quote.options is null%'
    or v_new not like '%chosen_option = case%' or v_new not like '%highest_cents%' then
    raise exception 'api_record_quote_decision is not the one this changes';
  end if;
  drop function public.api_record_quote_decision(uuid, uuid, text, uuid, uuid, text, text, text);
  execute v_new;

  v_def := pg_get_functiondef('public.api_withdraw_quote(uuid, uuid, uuid)'::regprocedure);
  v_new := replace(v_def, '''amount_cents'', withdrawn.amount_cents,', '''amount_cents'', withdrawn.amount_cents,
      ''highest_cents'', (select max((o ->> ''amount_cents'')::bigint) from jsonb_array_elements(withdrawn.options) o),');
  if v_new = v_def then raise exception 'api_withdraw_quote is not the one this changes'; end if;
  execute v_new;

  -- Taking a yes back puts every price on offer again.
  v_def := pg_get_functiondef('public.api_undo_quote_acceptance(uuid, uuid, uuid)'::regprocedure);
  v_new := replace(v_def, 'decision_version = q.decision_version + 1, updated_at = now()',
    'decision_version = q.decision_version + 1, updated_at = now(), chosen_option = null,
    amount_cents = case when q.chosen_option is null then q.amount_cents
      else (select min((o ->> ''amount_cents'')::bigint) from jsonb_array_elements(q.options) o) end,
    description = case when q.chosen_option is null then q.description
      else left(q.description, -char_length('': '' || btrim(q.options -> q.chosen_option::integer ->> ''name''))) end');
  if v_new not like '%chosen_option = null%' then
    raise exception 'api_undo_quote_acceptance is not the one this changes';
  end if;
  execute v_new;
end $mig$;

revoke execute on function
  public.api_record_quote_decision(uuid, uuid, text, uuid, uuid, text, text, text, smallint)
  from public, anon, authenticated;
grant execute on function
  public.api_record_quote_decision(uuid, uuid, text, uuid, uuid, text, text, text, smallint) to service_role;

-- What was offered goes when a customer's words are erased.
do $mig$
declare
  v_name regprocedure;
  v_def text;
  v_new text;
begin
  foreach v_name in array array[
    'public.api_finish_customer_erasure(uuid, uuid)'::regprocedure,
    'public.erase_purged_conversation_content(uuid, uuid)'::regprocedure
  ] loop
    v_def := pg_get_functiondef(v_name);
    v_new := replace(v_def, 'update public.quotes set description = ''Removed''',
      'update public.quotes set options = null, chosen_option = null, description = ''Removed''');
    if v_new = v_def then raise exception '% is not the one this changes', v_name; end if;
    execute v_new;
  end loop;
end $mig$;
