/** What decides whether a text was sent again. */
export interface SentText {
  id: string;
  direction: string;
  status: string | null;
  body: string;
  created_at: string;
  attachments?: readonly unknown[];
}

const SENT_AGAIN_WITHIN_MS = 24 * 60 * 60 * 1000;

/**
 * The texts that didn't go and were sent again, each with the text that stands
 * for it now: the last one with the same words, within a day. Left in the
 * conversation, a failed text still says "Send again", and the customer gets the
 * same price twice. A photo that didn't go stays: only its words were sent again.
 *
 * `vectors/resent-texts.json` holds the cases; `Timeline.kt` and
 * `Timeline.swift` run the same ones.
 */
export function resentTexts(messages: readonly SentText[]): ReadonlyMap<string, string> {
  const resent = new Map<string, string>();
  const latest = new Map<string, SentText>();
  const newestFirst = messages
    .filter((message) => message.direction === "outbound" && message.body.trim() !== "")
    .toSorted((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  for (const message of newestFirst) {
    const words = message.body.trim();
    const later = latest.get(words);
    const isRecent = later !== undefined && Date.parse(later.created_at) - Date.parse(message.created_at) <= SENT_AGAIN_WITHIN_MS;
    if (isRecent && message.status === "failed" && !message.attachments?.length) {
      resent.set(message.id, later.id);
    } else {
      latest.set(words, message);
    }
  }
  return resent;
}
