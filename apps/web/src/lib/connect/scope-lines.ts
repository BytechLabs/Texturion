/**
 * What an app asks to do, as the few lines the Allow page shows (D275).
 *
 * Fourteen permissions would be fourteen lines. They fold into at most seven
 * sentences, by what somebody would notice: what the app sees, what it adds
 * or changes, whether it texts a customer. A permission this page has no
 * words for is never left out of the list: then there is no list, and the
 * page offers no Allow.
 */
import type { MessageKey, Translate } from "@/i18n/translate";

/** The sign in front of a line. */
export type ScopeSign = "see" | "change" | "send" | "draft" | "told";

type Sentence = "seeTalk" | "seeWork" | "draft" | "change" | "send" | "sendNew" | "told";
type Thing = "texts" | "calls" | "voicemails" | "customers" | "tasks" | "planner" | "quotes";

/** Which sentence a permission belongs to, and what it adds to it. */
export const SCOPE_SAYS: Readonly<Record<string, { sentence: Sentence; things: readonly Thing[] }>> = Object.freeze({
  "conversations:read": { sentence: "seeTalk", things: ["texts"] },
  "messages:read": { sentence: "seeTalk", things: ["texts"] },
  "calls:read": { sentence: "seeTalk", things: ["calls", "voicemails"] },
  "contacts:read": { sentence: "seeWork", things: ["customers"] },
  "tasks:read": { sentence: "seeWork", things: ["tasks"] },
  "planner:read": { sentence: "seeWork", things: ["planner"] },
  "quotes:read": { sentence: "seeWork", things: ["quotes"] },
  "drafts:write": { sentence: "draft", things: [] },
  "contacts:write": { sentence: "change", things: ["customers"] },
  "tasks:write": { sentence: "change", things: ["tasks"] },
  "planner:write": { sentence: "change", things: ["planner"] },
  "messages:send": { sentence: "send", things: [] },
  "messages:send_new": { sentence: "sendNew", things: [] },
  "webhooks:manage": { sentence: "told", things: [] },
});

/**
 * The sentences in the order they are shown, each with its sign and its words.
 * A sentence that speaks to "you" has a second wording, `wordsOf`, for a reader
 * who is not the person the app works for.
 */
export const SENTENCES: readonly { id: Sentence; sign: ScopeSign; words: MessageKey; wordsOf?: MessageKey }[] = [
  { id: "seeTalk", sign: "see", words: "connect.see" },
  { id: "seeWork", sign: "see", words: "connect.see" },
  { id: "draft", sign: "draft", words: "connect.draft", wordsOf: "connect.draftOf" },
  { id: "change", sign: "change", words: "connect.change" },
  { id: "send", sign: "send", words: "connect.send" },
  { id: "sendNew", sign: "send", words: "connect.sendNew" },
  { id: "told", sign: "told", words: "connect.told" },
];

/** Things are named in this order, whatever order the app asked in. */
const THINGS: readonly { id: Thing; words: MessageKey }[] = [
  { id: "texts", words: "connect.texts" },
  { id: "calls", words: "connect.calls" },
  { id: "voicemails", words: "connect.voicemails" },
  { id: "customers", words: "connect.customers" },
  { id: "tasks", words: "connect.tasks" },
  { id: "planner", words: "connect.planner" },
  { id: "quotes", words: "connect.quotes" },
];

export interface ScopeLine {
  id: Sentence;
  sign: ScopeSign;
  text: string;
}

/** "a", "a and b", "a, b and c". */
function listed(words: readonly string[], t: Translate): string {
  if (words.length < 2) return words.join("");
  return t("connect.listAnd", { rest: words.slice(0, -1).join(", "), last: words.at(-1) ?? "" });
}

/** As many things as one "See" line names before it is two lines. */
const ONE_LINE_SEES = 4;

/**
 * The lines for what an app asks. Null when it asks for nothing, or for something this page cannot say.
 * `worksFor` names the person the app works for, when the reader is somebody else.
 */
export function scopeLines(scopes: readonly string[], t: Translate, worksFor?: string): ScopeLine[] | null {
  if (scopes.length === 0 || scopes.some((scope) => !Object.hasOwn(SCOPE_SAYS, scope))) return null;
  const named = scopes.map((scope) => SCOPE_SAYS[scope]);
  const seen = new Set(named.filter(({ sentence }) => sentence === "seeTalk" || sentence === "seeWork").flatMap(({ things }) => things));
  // A short list of what is seen is one sentence, under the first of the two.
  const asked = seen.size > ONE_LINE_SEES ? named : named.map((one) => (one.sentence === "seeWork" ? { ...one, sentence: "seeTalk" as const } : one));
  return SENTENCES.flatMap(({ id, sign, words, wordsOf }) => {
    const said = asked.filter(({ sentence }) => sentence === id);
    if (said.length === 0) return [];
    const things = THINGS.filter((thing) => said.some((one) => one.things.includes(thing.id))).map(({ words: word }) => t(word));
    const wording = worksFor !== undefined && wordsOf ? wordsOf : words;
    return [{ id, sign, text: t(wording, { things: listed(things, t), person: worksFor ?? "" }) }];
  });
}
