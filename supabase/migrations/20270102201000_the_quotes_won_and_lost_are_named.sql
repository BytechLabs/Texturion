-- The report says how many quotes were won, and nobody could see which. It names them now, and the lost ones with the
-- reason the customer gave, from the same rows as the counts. Somebody who said no to one quote while another waits for
-- an answer isn't lost, and a "lost" tag holds until a quote is sent after it. The ones somebody only marked as quoted
-- come first in open_items, because no other list has them. Changed in place, so the rest stays as it is today.
do $$
declare
  f constant regprocedure := 'public.api_pipeline_report'::regproc::oid::regprocedure;
  v_text text := pg_get_functiondef(f);
  v_change text[];
begin
  foreach v_change slice 1 in array array[
    ['and t.pipeline_stage in (''won'', ''lost'')', $add$
       and (t.pipeline_stage = 'won' or not exists (
         select 1 from public.quotes waiting
          where waiting.company_id = p_company_id and waiting.conversation_id = ct.conversation_id
            and waiting.status in ('sent', 'viewed') and waiting.expires_at > now() and waiting.sent_at > ct.created_at))$add$],
    ['and q.decided_at is not null', $add$
       and (q.status = 'accepted' or not exists (
         select 1 from public.quotes waiting
          where waiting.company_id = p_company_id and waiting.conversation_id = q.conversation_id
            and waiting.status in ('sent', 'viewed') and waiting.expires_at > now()))$add$],
    ['''open_items_total'', (select count(*) from open_items),', $add$
    'decided', (select coalesce(jsonb_agg(to_jsonb(d) order by d.at desc, d.conversation_id), '[]'::jsonb)
      from (
        select w.conversation_id, case when w.won_at is null then 'lost' else 'won' end as outcome,
               coalesce(answer.decided_at, w.won_at, w.lost_at) as at,
               jsonb_build_object('id', contact.id, 'name', contact.name, 'phone_e164', contact.phone_e164) as contact,
               answer.description, answer.decline_reason, answer.amount_cents, answer.highest_cents, answer.currency
          from windowed w
          join public.conversations c on c.company_id = p_company_id and c.id = w.conversation_id
          join public.contacts contact on contact.company_id = c.company_id and contact.id = c.contact_id
          -- None when somebody only marked the conversation.
          left join lateral (
            select q.decided_at, q.description, q.decline_reason, q.amount_cents, q.currency,
                   case when q.status = 'declined' then
                     (select max((o ->> 'amount_cents')::bigint) from jsonb_array_elements(q.options) o) end as highest_cents
              from public.quotes q
             where q.company_id = p_company_id and q.conversation_id = w.conversation_id
               and q.status = case when w.won_at is null then 'declined' else 'accepted' end
             order by q.decided_at desc nulls last, q.id limit 1
          ) answer on true
         where w.won_at is not null or w.lost_at is not null
         order by 3 desc, 1 limit 200
      ) d),$add$]
  ] loop
    if (length(v_text) - length(replace(v_text, v_change[1], ''))) / length(v_change[1]) <> 1 then
      raise exception '% does not hold "%" once', f, v_change[1];
    end if;
    v_text := replace(v_text, v_change[1], v_change[1] || v_change[2]);
  end loop;
  v_change := array['order by opened_at, id limit 5', 'order by id = conversation_id desc, opened_at, id limit 50'];
  if strpos(v_text, v_change[1]) = 0 then
    raise exception '% does not hold "%"', f, v_change[1];
  end if;
  execute replace(v_text, v_change[1], v_change[2]);
end $$;
