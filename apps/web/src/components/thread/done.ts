import { DEFAULT_LOCALE } from "@loonext/shared";

import { makeTranslate } from '@/i18n/translate';
import type { Translate } from '@/i18n/translate';
import type { ConversationEvent, Message } from "@/lib/api/types";
import { formatTimestamp } from "@/lib/format/time";

/**
 * English, for a caller with no provider around it — the unit tests below call
 * every one of these directly. Every product call site passes the reader's own
 * `t`; see the note on `taskEventSentence`, which these mirror.
 */
const EN = makeTranslate(DEFAULT_LOCALE);

/**
 * Pure D14 done-state selectors (unit-tested directly): the strikethrough
 * flag, the aria labels for the toggle, the badge tooltip
 * ("Done · Sam · 2:14 PM"), and the APP-LAYOUT-V2 §4.3 auditable timeline
 * sentence for the message_done / message_undone events.
 */

/** §4.3: quote + truncate a message body for the done timeline line. */
const DONE_EXCERPT_MAX = 48;
export function doneEventExcerpt(body: string, t: Translate = EN): string {
  const clean = body.replaceAll(/\s+/g, " ").trim();
  // #189: MMS is not photos-only.
  if (clean === "") return t("thread.doneExcerptAttachment");
  const start =
    clean.length <= DONE_EXCERPT_MAX
      ? clean
      : `${clean.slice(0, DONE_EXCERPT_MAX).trimEnd()}…`;
  return t("trash.quoted", { text: start });
}

/**
 * §4.2/§4.3: the audited done/undone timeline sentence. The body is joined
 * LIVE from the message the event points at (`payload.message_id`) — never a
 * stored excerpt (D8 PII posture). A cache-miss (the message isn't loaded, or
 * was pruned) degrades to "a message" rather than inventing text.
 *
 *   Sam marked “Can you come Thursday?” done
 *   Sam marked “Can you come Thursday?” not done
 */
export function doneEventSentence(
  event: Pick<ConversationEvent, "type" | "payload">,
  actorName: string,
  messageBody: string | undefined,
  t: Translate = EN,
): string {
  const excerpt =
    messageBody === undefined
      ? t("thread.doneExcerptMessage")
      : doneEventExcerpt(messageBody, t);
  /*
   * Two whole sentences rather than one with the verb interpolated. "done" and
   * "not done" are a grammatical agreement in French, not a word swapped into a
   * slot, and a catalogue that hands the translator `{by} marked {excerpt}
   * {verb}` has handed them a sentence they cannot finish.
   */
  return event.type === "message_undone"
    ? t("thread.doneMarkedNotDone", { by: actorName, excerpt })
    : t("thread.doneMarkedDone", { by: actorName, excerpt });
}

/** A message is done exactly when done_at is set. */
export function isDone(message: Pick<Message, "done_at">): boolean {
  return message.done_at !== null;
}

/**
 * True for an outbound message that has never actually been sent — a `queued`
 * (still waiting to go out) or `failed` (send rejected) outbound. Marking such a
 * message "done" or promoting it to a task is nonsensical: nothing was ever
 * delivered to the customer, so there is no work to complete or track. Both the
 * per-message Done toggle and "Make a task" are withheld for these (message-
 * actions.tsx). Received inbound, sent/delivered outbound, and notes are all
 * unaffected.
 */
export function isUnsentOutbound(
  message: Pick<Message, "direction" | "status">,
): boolean {
  return (
    message.direction === "outbound" &&
    (message.status === "queued" || message.status === "failed")
  );
}

/** aria-pressed toggle label (D14): "Mark done" / "Mark not done". */
export function doneToggleLabel(done: boolean, t: Translate = EN): string {
  return done ? t("thread.markNotDone") : t("thread.markDone");
}

/**
 * #4 micro-polish: whether the done toggle should fire its signature check pop
 * (the app-check-cascade scale, in message-actions). TRUE only on the
 * not-done → done transition a user drives in-session — FALSE on mount (the
 * caller seeds `prev` to the current state), on undone (done → not-done), and
 * on any no-op re-render. This keeps already-done messages still as they
 * scroll into view; the pop is the reward for completing, and nothing else.
 * The caller still gates on prefersReducedMotion() and WAAPI availability.
 */
export function shouldPopDone(prevDone: boolean, nextDone: boolean): boolean {
  return nextDone && !prevDone;
}

/**
 * The badge tooltip: "Done · {name} · {time}". `memberName` resolves
 * done_by_user_id via the members list; an unresolvable id (deactivated
 * member cache miss, optimistic patch before /me settles) degrades to
 * "Done · {time}" rather than inventing a name.
 */
export function doneBadgeLabel(
  message: Pick<Message, "done_at" | "done_by_user_id">,
  memberName: (userId: string) => string | undefined,
  t: Translate = EN,
): string {
  if (message.done_at === null) return "";
  const time = formatTimestamp(message.done_at, { style: "long", t });
  const name =
    message.done_by_user_id === null
      ? undefined
      : memberName(message.done_by_user_id);
  return name
    ? t("thread.doneBadgeWithName", { name, time })
    : t("thread.doneBadge", { time });
}
