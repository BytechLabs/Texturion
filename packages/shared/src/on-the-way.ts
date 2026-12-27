/**
 * Who told a customer they are on their way, read from the conversation (D245).
 *
 * "On my way" writes no status on the task (#520): the text itself is the record.
 * So the text is what the line under the customer's name reads, and the office,
 * a crew mate and the same phone after a restart all see that somebody is
 * driving. It also keeps the button from offering to send it twice.
 *
 * `vectors/on-the-way.json` holds the cases; `OnMyWay.kt` and `OnMyWay.swift`
 * are ports of this and answer the same ones.
 */
import { copyFor, LOCALES } from "./locale";
import { ON_MY_WAY_PRESETS, onMyWayText } from "./on-my-way";

const MINUTE = 60_000;

/** They said "about", so nobody is late yet, and the visit is still ahead. */
const LATE_ARRIVAL_MINUTES = 15;

/** Until then it is about this visit; after it, about one that is over. */
const SAID_FOR_MINUTES = 240;

export interface OnTheWay {
  /** Whoever sent it. */
  by: string;
  /** When they said they would be there, to five minutes. */
  there_at: string;
  /** Still on the road, going by what they said. */
  driving: boolean;
}

interface SaidText {
  direction: string;
  body: string;
  created_at: string;
  sent_by_user_id?: string | null;
  status?: string | null;
}

const SENTENCES = LOCALES.flatMap((locale) =>
  ON_MY_WAY_PRESETS.map((minutes) => ({ minutes, words: onMyWayText(minutes, copyFor(locale).onMyWay) })),
);

/** The last "On my way" from the crew. Null when nobody sent one, or that visit is long over. */
export function onTheWay(texts: readonly SaidText[], now: string): OnTheWay | null {
  let last: { by: string; there: number; at: number } | null = null;
  for (const text of texts) {
    const by = text.sent_by_user_id;
    const at = Date.parse(text.created_at);
    if (text.direction !== "outbound" || text.status === "failed" || !by || (last && at <= last.at)) continue;
    const said = SENTENCES.find(({ words }) => text.body.includes(words));
    if (said) last = { by, at, there: at + said.minutes * MINUTE };
  }
  if (!last) return null;
  const past = Date.parse(now) - last.there;
  if (past > SAID_FOR_MINUTES * MINUTE) return null;
  const step = 5 * MINUTE;
  return {
    by: last.by,
    there_at: new Date(Math.round(last.there / step) * step).toISOString().replace(".000Z", "Z"),
    driving: isDriving(last.there, Date.parse(now)),
  };
}

/** Whether somebody who said they'd be there at `there` is still on the road. */
export function isDriving(there: number, now: number): boolean {
  return now - there <= LATE_ARRIVAL_MINUTES * MINUTE;
}
