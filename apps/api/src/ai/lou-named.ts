/**
 * Which words the person typed are a word of somebody's name in their records (D267).
 *
 * An answer that looked nothing up is Lou's own knowledge, and a question about somebody in
 * the records is never answered from that: "Has Avery settled the bill?" has to be looked up.
 * Whether "Avery" is somebody is the database's to say, so it is asked, once, and only when
 * an answer came back with nothing looked up. It is read as the person asking, like every
 * other read: a name they may not see is no name here.
 */
import { louSql } from "./lou-reader";
import type { LouQuery, LouReader } from "./lou-reader";
import { LOU_NAME_WORDS, louNameWords } from "./lou-words";

/** What parts a name into its words: "Stone, Avery" and "Stone-Reed" give each word. */
const BETWEEN_WORDS = "[[:space:][:punct:]]+";

export function louNamedSql(words: readonly string[]): LouQuery {
  return louSql`
    with names as (
      select regexp_split_to_table(lower(concat_ws(' ', c.name, c.business_name)), ${BETWEEN_WORDS}) as word
        from contacts c
      union all
      select regexp_split_to_table(lower(p.display_name), ${BETWEEN_WORDS}) as word
        from profiles p
    )
    select distinct word
      from names
     where word = any(${[...words]}::text[])
     limit ${LOU_NAME_WORDS}`;
}

/** The words of what the person typed that are in a customer's, a business's or a member's name. Throws when it could not be read. */
export async function louNamed(reader: LouReader, typed: readonly string[], own: readonly string[]): Promise<string[]> {
  const words = louNameWords(typed, own);
  if (words.length === 0) return [];
  const rows = await reader.read(louNamedSql(words));
  return rows.flatMap((row) => (typeof row.word === "string" ? [row.word] : []));
}
