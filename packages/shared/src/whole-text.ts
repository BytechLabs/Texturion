/** Half of an emoji, and the character with number zero. */
const BROKEN = /[\0\p{Surrogate}]/gu;

/**
 * Text that every reader can take. Postgres refuses to keep half an emoji or a zero
 * character, and an iPhone refuses a whole answer that holds half an emoji.
 */
export function wholeText(text: string): string {
  return text.replaceAll(BROKEN, "");
}

/** The first `most` characters. An emoji on the edge is left out, never cut in two. */
export function firstOf(text: string, most: number): string {
  const cut = text.slice(0, most);
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}

/** The two in JSON, where they are written as escapes. */
const BROKEN_IN_JSON = /\\u(?:0000|d[89a-f][\da-f]{2})/i;

/** Reads JSON, with every text in it whole. Throws like JSON.parse. */
export function parseWhole(json: string): unknown {
  if (!BROKEN_IN_JSON.test(json)) return JSON.parse(json);
  return JSON.parse(json, (_key, value: unknown) => (typeof value === "string" ? wholeText(value) : value));
}

/** The same JSON, with every text in it whole. */
export function mendJson(json: string): string {
  return BROKEN_IN_JSON.test(json) ? JSON.stringify(parseWhole(json)) : json;
}
