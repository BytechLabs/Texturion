/**
 * Merge-field substitution (FEATURE-GAPS Step 0a / D6-adjacent fast-follow #6).
 *
 * A single canonical substitution function shared by:
 *  - the SERVER send path (applied at send time, server-side truth), and
 *  - the WEB composer/template preview (so what the owner sees is exactly what
 *    ships).
 *
 * Supported tokens (curly-brace delimited, matched case-insensitively):
 *   {first_name}     — the first whitespace-delimited token of the contact name.
 *   {business_name}  — the company name.
 *   {address}        — the contact's service address (#274).
 *   {my_name}        — the crew member sending it (#274).
 *   {our_number}     — the workspace number to reply to, formatted (#274).
 *   {job_day}        — the day of the next scheduled visit, e.g. "Tuesday".
 *   {job_time}       — the time of it, e.g. "2:00 PM".
 *
 * #274 added the last five. The two originals covered the greeting and nothing
 * else, so a crew's most-repeated messages — "on my way to {address}",
 * "confirming {job_day} at {job_time}" — were still typed by hand every time.
 *
 * WHY THESE FIVE AND NOT MORE. Every one resolves from something the product
 * already holds. A token whose value does not exist yet would render as nothing
 * forever, which is worse than its absence: the picker would promise a
 * substitution that never happens, and the graceful-degradation contract would
 * hide the fact that it never happens.
 *
 * DEGRADE GRACEFULLY (Step 0a): an unknown token, or a supported token whose
 * value is null/empty, is dropped CLEANLY — the literal `{first_name}` never
 * reaches the wire, and no stray double-spaces or dangling punctuation are left
 * behind. The values come from the contact + company already loaded on the send
 * path; this function performs NO I/O.
 */

/** The values a caller supplies for substitution. All optional/nullable. */
export interface MergeFieldValues {
  /** Full contact name; the first token becomes {first_name}. */
  contactName?: string | null;
  /** Company name → {business_name}. */
  businessName?: string | null;
  /** #274: the contact's service address → {address}. */
  contactAddress?: string | null;
  /** #274: the sending crew member's display name → {my_name}. */
  senderName?: string | null;
  /**
   * #274: the workspace number to reply to → {our_number}.
   *
   * Pre-formatted by the caller, through `formatNanpNumber` in this same
   * package. It is pre-formatted rather than formatted here so this module
   * stays a pure substituter — but it goes through ONE shared function,
   * because the number lands inside a customer's message and a preview
   * formatted differently from the wire defeats the point of previewing.
   */
  ourNumber?: string | null;
  /** #274: the day of the next scheduled visit → {job_day}, e.g. "Tuesday". */
  jobDay?: string | null;
  /** #274: the time of it → {job_time}, e.g. "2:00 PM". */
  jobTime?: string | null;
}

/** The literal tokens this substituter understands. */
export const MERGE_FIELD_TOKENS = [
  "first_name",
  "business_name",
  "address",
  "my_name",
  "our_number",
  "job_day",
  "job_time",
] as const;

export type MergeFieldToken = (typeof MERGE_FIELD_TOKENS)[number];

/** {token} where token is one of the supported names OR any [a-z_] word. */
const TOKEN_PATTERN = /\{([a-z_][a-z0-9_]*)\}/gi;

/** First whitespace-delimited token of a name, or "" when there is none. */
function firstName(contactName: string | null | undefined): string {
  if (!contactName) return "";
  const trimmed = contactName.trim();
  if (trimmed.length === 0) return "";
  const [first] = trimmed.split(/\s+/);
  return first ?? "";
}

/**
 * Resolve one token to its replacement string. A supported token with a
 * present, non-empty value returns that value; a supported token with an
 * empty/absent value, and every UNKNOWN token, resolves to "" (dropped).
 */
function resolveToken(token: string, values: MergeFieldValues): string {
  switch (token) {
    case "first_name": {
      return firstName(values.contactName);
    }
    case "business_name": {
      return (values.businessName ?? "").trim();
    }
    case "address": {
      // #274: one line, whatever the contact stored. Newlines are collapsed
      // because this lands mid-sentence ("on my way to {address}") and a
      // multi-line address there would break the message in two.
      return (values.contactAddress ?? "").replaceAll(/\s*\n+\s*/g, ", ").trim();
    }
    case "my_name": {
      return firstName(values.senderName);
    }
    case "our_number": {
      return (values.ourNumber ?? "").trim();
    }
    case "job_day": {
      return (values.jobDay ?? "").trim();
    }
    case "job_time": {
      return (values.jobTime ?? "").trim();
    }
    default: {
      // Unknown token: drop it (never render the literal braces).
      return "";
    }
  }
}

/** Marks where a token was dropped until the line around it is tidied. */
const DROPPED = "\uE000";

/**
 * A line that began with a dropped token, up to the first word that is left.
 * The word's first letter is captured when it is safe to make it a capital:
 * a web address keeps its own letters.
 */
const DROPPED_OPENING =
  /^[ \t]*\uE000[ \t\uE000,.:;!?–—-]*(?=[^\s\uE000])(\p{Ll}(?=[\p{L}'’-]*(?:[,;!?]|\.?(?:\s|$))))?/gmu;

/**
 * Collapse the whitespace/punctuation artifacts left when a token resolves to
 * "" — so "Hi {first_name}, thanks" with no name becomes "Hi, thanks", not
 * "Hi , thanks", and "Call {business_name}" becomes "Call" not "Call ". When
 * the token opened the line, what followed it goes too: "{first_name}, we're on
 * our way" becomes "We're on our way", not ", we're on our way".
 *
 * Only runs when at least one token was dropped, so text with no empty tokens
 * is returned byte-for-byte unchanged.
 */
function tidyDroppedTokens(text: string): string {
  return (
    text
      .replaceAll(DROPPED_OPENING, (_match, letter: string | undefined) =>
        (letter ?? "").toUpperCase(),
      )
      .replaceAll(DROPPED, "")
      // " ," / " ." / " !" etc. left by a dropped token before punctuation.
      .replaceAll(/[ \t]+([,.;:!?])/g, "$1")
      // Collapse runs of intra-line spaces/tabs to a single space.
      .replaceAll(/[ \t]{2,}/g, " ")
      // Trim trailing spaces/tabs at end of each line.
      .replaceAll(/[ \t]+$/gm, "")
      // Trim leading spaces/tabs at start of each line.
      .replaceAll(/^[ \t]+/gm, "")
  );
}

/**
 * Substitute all {tokens} in `text` from `values`. Pure and side-effect free.
 * Unknown or empty tokens are dropped and the resulting whitespace is tidied.
 */
export function applyMergeFields(
  text: string,
  values: MergeFieldValues,
): string {
  if (!text.includes("{")) return text;

  let anyDropped = false;
  const substituted = text.replace(TOKEN_PATTERN, (_match, rawToken: string) => {
    const token = rawToken.toLowerCase();
    const replacement = resolveToken(token, values);
    if (replacement.length > 0) return replacement;
    anyDropped = true;
    return DROPPED;
  });

  return anyDropped ? tidyDroppedTokens(substituted) : substituted;
}

/**
 * True when `text` contains at least one {token} applyMergeFields would act on.
 * This matches TOKEN_PATTERN (ANY {token}), not just the KNOWN tokens: an
 * unknown token like {foo} is still stripped by applyMergeFields, so gating the
 * preview on known-only tokens hid a preview while the sent text silently
 * changed. Now the preview shows whenever the composed text will differ.
 */
export function hasMergeFields(text: string): boolean {
  if (!text.includes("{")) return false;
  TOKEN_PATTERN.lastIndex = 0;
  const result = TOKEN_PATTERN.test(text);
  TOKEN_PATTERN.lastIndex = 0;
  return result;
}

/**
 * #274 — which supported tokens `text` actually uses.
 *
 * Exists so a caller can resolve ONLY what a message asks for. Three of the new
 * tokens cost a read to resolve ({my_name} needs the member, {job_day} and
 * {job_time} need the conversation's next visit), and paying for those on every
 * send — the overwhelming majority of which carry no tokens at all — would be a
 * tax on the common path for a feature used by a minority of messages.
 *
 * Returns supported tokens only. An unknown token is dropped by
 * applyMergeFields and needs nothing fetched for it.
 */
export function mergeFieldsNeeded(text: string): Set<MergeFieldToken> {
  const found = new Set<MergeFieldToken>();
  if (!text.includes("{")) return found;
  const supported = new Set<string>(MERGE_FIELD_TOKENS);
  TOKEN_PATTERN.lastIndex = 0;
  let match = TOKEN_PATTERN.exec(text);
  while (match !== null) {
    const token = match[1].toLowerCase();
    if (supported.has(token)) found.add(token as MergeFieldToken);
    match = TOKEN_PATTERN.exec(text);
  }
  TOKEN_PATTERN.lastIndex = 0;
  return found;
}

/**
 * #274 — the tokens an editor offers, in the order it offers them.
 *
 * # Why the list lives here and not in each editor
 *
 * It was duplicated in three template editors, and duplicated lists drift. The
 * failure is not cosmetic: a token offered on one client and not another means
 * a crew member writes a template on a phone that the laptop cannot maintain,
 * and a token whose NAME differs across clients means two people describing
 * the same field to each other do not realise they mean the same thing.
 *
 * Order is deliberate: greeting first, because that is what most templates
 * start with; then the two facts about the job; then the two about us.
 *
 * `nameKey` is a catalogue key, "First name" or "Prénom", so each reader sees it in
 * their own language. `token` never is: the server matches on it.
 */
export const MERGE_FIELD_VARIABLES = [
  { token: "first_name", nameKey: "thread.mergeFirstName" },
  { token: "address", nameKey: "thread.mergeAddress" },
  { token: "job_day", nameKey: "thread.mergeJobDay" },
  { token: "job_time", nameKey: "thread.mergeJobTime" },
  { token: "my_name", nameKey: "thread.mergeMyName" },
  { token: "business_name", nameKey: "thread.mergeBusinessName" },
  { token: "our_number", nameKey: "thread.mergeOurNumber" },
] as const satisfies readonly { token: MergeFieldToken; nameKey: string }[];

export type MergeFieldNameKey = (typeof MERGE_FIELD_VARIABLES)[number]["nameKey"];

/**
 * A template as a list shows it: "Hi [first name], ..." for "Hi {first_name}, ...".
 * A token nobody supports stays as it was typed, since it needs fixing.
 */
export function nameMergeFields(
  text: string,
  nameOf: (key: MergeFieldNameKey) => string,
): string {
  return text.replace(TOKEN_PATTERN, (typed, rawToken: string) => {
    const token = rawToken.toLowerCase();
    const field = MERGE_FIELD_VARIABLES.find((variable) => variable.token === token);
    if (!field) return typed;
    return inBrackets(nameOf(field.nameKey));
  });
}

function inBrackets(name: string): string {
  return `[${name.charAt(0).toLowerCase()}${name.slice(1)}]`;
}

/** What a message box shows for each {token} its message can carry. */
export type MessageWords = ReadonlyMap<string, string>;

/**
 * The business's own name, and "[day]" or "[jour]" for the parts that differ from one
 * customer to the next.
 */
export function messageWords(
  tokens: readonly MergeFieldToken[],
  businessName: string,
  nameOf: (key: MergeFieldNameKey) => string,
): MessageWords {
  return new Map(
    MERGE_FIELD_VARIABLES.filter((field) => tokens.includes(field.token)).map((field) => [
      field.token,
      (field.token === "business_name" && businessName.trim()) || inBrackets(nameOf(field.nameKey)),
    ]),
  );
}

interface TokenInBox {
  typed: string;
  start: number;
  end: number;
}

function fillBox(stored: string, words: MessageWords): { text: string; tokens: TokenInBox[] } {
  const tokens: TokenInBox[] = [];
  let text = "";
  let from = 0;
  for (const match of stored.matchAll(TOKEN_PATTERN)) {
    const shown = words.get(match[1].toLowerCase());
    if (shown === undefined) continue;
    text += stored.slice(from, match.index);
    tokens.push({ typed: match[0], start: text.length, end: text.length + shown.length });
    text += shown;
    from = match.index + match[0].length;
  }
  return { text: text + stored.slice(from), tokens };
}

/** A stored message as its box shows it. A token the message can't carry stays as it was typed. */
export function messageInBox(stored: string, words: MessageWords): string {
  return fillBox(stored, words).text;
}

/**
 * What to store after one edit to the box that showed `before`. A token outside the edit
 * stays a token, and typing "[day]" makes one. A business name somebody types is kept as
 * typed: a number can have its own name, and the message says what the box says.
 */
export function messageFromBox(shown: string, before: string, words: MessageWords): string {
  const was = fillBox(before, words);
  const shortest = Math.min(shown.length, was.text.length);
  let head = 0;
  while (head < shortest && shown[head] === was.text[head]) head += 1;
  let tail = 0;
  while (
    tail < shortest - head &&
    shown[shown.length - 1 - tail] === was.text[was.text.length - 1 - tail]
  ) {
    tail += 1;
  }
  const editEnd = shown.length - tail;

  /** The text from one place to another, with a bracketed word the edit touched as its token. */
  const store = (from: number, to: number) =>
    shown.slice(from, to).replaceAll(BRACKETED_PATTERN, (typed, at: number) => {
      const start = from + at;
      const isTouched = start < editEnd && start + typed.length > head;
      if (!isTouched) return typed;
      return bracketedToken(typed, words) ?? typed;
    });

  let stored = "";
  let from = 0;
  for (const token of was.tokens) {
    const isAfterEdit = token.start >= was.text.length - tail;
    if (token.end > head && !isAfterEdit) continue;
    const moved = isAfterEdit ? shown.length - was.text.length : 0;
    stored += store(from, token.start + moved) + token.typed;
    from = token.end + moved;
  }
  return stored + store(from, shown.length);
}

const BRACKETED_PATTERN = /\[[^[\]]+\]/g;

function bracketedToken(typed: string, words: MessageWords): string | null {
  for (const [token, shown] of words) {
    if (shown.startsWith("[") && shown.toLowerCase() === typed.toLowerCase()) return `{${token}}`;
  }
  return null;
}

/**
 * #274 — stand-in values so a preview SHOWS each token working.
 *
 * A preview is the only place somebody finds out what a token does. Left
 * unresolved, {address} would render as nothing — which is exactly what a
 * broken token looks like, and the graceful-degradation contract means it
 * would look broken in precisely the same way as a token that genuinely has no
 * value. So the editor's preview supplies samples, and every client uses THESE
 * samples: a preview that differs per client is a preview that is teaching two
 * different things about one message.
 *
 * Obvious placeholders, not plausible data. "18 Rosewood Ave" reads as an
 * example; a real-looking address in a preview gets mistaken for the
 * customer's own and shipped without a second look.
 */
export const MERGE_FIELD_SAMPLES: Readonly<
  Omit<MergeFieldValues, "businessName" | "ourNumber">
> = {
  contactName: "Dana",
  contactAddress: "18 Rosewood Ave",
  senderName: "Sam",
  jobDay: "Tuesday",
  jobTime: "2:00 PM",
};

/**
 * #274 — the tokens a CLIENT cannot resolve honestly, and why.
 *
 * `{job_day}` and `{job_time}` come from the conversation's next open
 * due-dated task. A composer could look that up in its own cache and usually be
 * right — and "usually right" is the worst possible property for a preview,
 * because the whole reason a preview exists is that it is exactly what ships.
 * The moment a teammate completes or reschedules that task on another device,
 * a cached answer here is confidently wrong.
 *
 * Duplicating the server's query on three clients would also make it a
 * hand-ported QUERY rather than a hand-ported pure function, which is a much
 * worse thing to keep in sync.
 *
 * So a composer resolves everything it genuinely knows and SAYS that these two
 * fill in on send. Silently dropping them would show the sender a message
 * different from the one the customer receives, which is the one failure a
 * preview must never have.
 *
 * The editor is a different case: it has no real contact, so it previews with
 * samples and every token is honestly a sample.
 */
export const SERVER_ONLY_TOKENS: readonly MergeFieldToken[] = [
  "job_day",
  "job_time",
];

/** True when `text` uses a token only the send path can resolve. */
export function hasServerOnlyTokens(text: string): boolean {
  const needed = mergeFieldsNeeded(text);
  return SERVER_ONLY_TOKENS.some((token) => needed.has(token));
}

/**
 * The note a composer preview appends when it cannot show the whole truth.
 *
 * One sentence, in the product's voice, from one place — three clients writing
 * their own would each be describing the same mechanism slightly differently.
 */
export const SERVER_ONLY_TOKENS_NOTE = "thread.serverOnlyTokensNote";
