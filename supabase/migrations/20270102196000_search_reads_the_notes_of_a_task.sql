-- Search finds what was written on a task.
--
-- A model number, a gate code or a measurement goes into a note on the task, and no search
-- looked there: not the box over everything, and not the one over the tasks. Both do now, and
-- a hit says which line it was found by.

create index task_comments_words_trgm on public.task_comments using gin (
  public.unaccented(body) extensions.gin_trgm_ops)
  where deleted_at is null;

-- The line a search found something by, without what makes it a list or a tick box. Null when
-- the words stand in none of them, as with a word that was written nearly right.
create function public.search_line(p_q text, variadic p_texts text[])
returns text
language sql
stable
set search_path = ''
as $$
  select case when found.cut = 1 then left(found.line, 160)
              -- From the start of a word.
              else '…' || regexp_replace(substring(found.line from found.cut for 40), '^\S*\s+', '')
                   || substring(found.line from found.cut + 40 for 120) end
    from (
      select plain.line,
             greatest(1, strpos(lower(public.unaccented(plain.line)), lower(public.unaccented(p_q))) - 40) as cut
        from unnest(p_texts) with ordinality as given(words, place)
       cross join lateral regexp_split_to_table(given.words, '[\r\n]+') with ordinality as split(line, number)
       cross join lateral (
         select btrim(regexp_replace(split.line, '^\s*(?:[-*]\s+)?(?:\[[ xX]\]\s*)?', '')) as line
       ) plain
       where public.unaccented(plain.line) ilike public.search_pattern(p_q)
       order by given.place, split.number
       limit 1
    ) found
$$;
comment on function public.search_line(text, text[]) is
  'The first line with these words in it, at most 160 characters of it, from 40 before the words.';
revoke all on function public.search_line(text, text[]) from public, anon, authenticated;
grant execute on function public.search_line(text, text[]) to service_role;

-- Changed where they stand, so nothing another migration did is lost.
create function pg_temp.swap(p_name text, p_from text, p_to text) returns void language plpgsql as $$
declare v_text text; v_new text;
begin
  select pg_get_functiondef(p.oid) into strict v_text
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = p_name;
  v_new := replace(v_text, p_from, p_to);
  if v_new = v_text then raise exception '% does not read the way this expects', p_name; end if;
  execute v_new;
end $$;

-- The index needs three letters in a row. Shorter than that, a note would be in nearly
-- every answer, so those keep finding titles and addresses only.
select pg_temp.swap('task_ids_matching', $old$            or v_plain operator(extensions.<%) public.unaccented(t.description));
end $old$, $new$            or v_plain operator(extensions.<%) public.unaccented(t.description))
    union
    select n.task_id from public.task_comments n
     where n.company_id = p_company and n.deleted_at is null and public.unaccented(n.body) ilike v_pattern;
end $new$);
comment on function public.task_ids_matching(uuid, text) is
  'The tasks a search finds by number, title, description, address or a note on them. Ids may come twice, and may be of a task in the trash: use it with "in" on tasks that are there.';

select pg_temp.swap('task_search_text', $old$            where v.company_id = t.company_id and v.id = t.conversation_id)))) as said$old$,
  $new$            where v.company_id = t.company_id and v.id = t.conversation_id))),
      (select string_agg(n.body, E'\n') from public.task_comments n
        where n.company_id = t.company_id and n.task_id = t.id and n.deleted_at is null)) as said$new$);

-- The postal code too, as the box over everything has it.
select pg_temp.swap('task_search_text', $old$nullif(t.addr_city, ''))$old$, $new$nullif(t.addr_city, ''), nullif(t.addr_postal_code, ''))$new$);

-- The title comes first, then the description. Words that stand in the address or in a note count for more than a title that is nearly
-- right, and for less than one that has them. Before, an address came last of all.
select pg_temp.swap('api_search_v2', $old$else greatest(extensions.word_similarity(public.unaccented(p_q), public.unaccented(t.title)),
                                  extensions.word_similarity(public.unaccented(p_q), public.unaccented(t.description))) end as sim,$old$,
  $new$else coalesce((select words.sim from (select greatest(
                                  extensions.word_similarity(public.unaccented(p_q), public.unaccented(t.title)),
                                  least(extensions.word_similarity(public.unaccented(p_q), public.unaccented(t.description)), 0.97)) as sim) words
                                  where words.sim >= 0.6), 0.95::real) end as sim,$new$);
-- Said only for the few that are shown, and not where the title has the words.
select pg_temp.swap('api_search_v2', $old$    'tasks',
    coalesce((
      select jsonb_agg(k.row_json order by$old$, $new$    'tasks',
    coalesce((
      select jsonb_agg(k.row_json || jsonb_build_object('matched_line', (
               select case when public.unaccented(t.title) not ilike public.search_pattern(p_q)
                 then public.search_line(p_q, t.description,
                   concat_ws(', ', nullif(t.addr_street, ''), nullif(t.addr_city, ''), nullif(t.addr_postal_code, '')),
                   (select string_agg(n.body, E'\n' order by n.created_at desc, n.id) from public.task_comments n
                     where n.company_id = t.company_id and n.task_id = t.id and n.deleted_at is null)) end
                 from public.tasks t where t.id = k.id)) order by$new$);
drop function pg_temp.swap(text, text, text);
