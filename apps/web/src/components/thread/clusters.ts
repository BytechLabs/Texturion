import { resentTexts } from "@loonext/shared";
import { format, isSameDay, isSameYear, subDays } from "date-fns";

import { makeTranslate } from "@/i18n/translate";
import type { Translate } from "@/i18n/translate";
import type { ConversationEvent, Message } from "@/lib/api/types";
import { browserTimezone, getFormatter } from "@/lib/format/time";

/**
 * Pure builder for the conversation (G5, D245): texts and the crew's notes group
 * into clusters (same sender within 3 minutes), a heading says when each stretch
 * of talk began ("Today 8:27 AM"), and the calls sit where they happened.
 * Unit-tested directly.
 */

export const CLUSTER_GAP_MS = 3 * 60_000;
const english = makeTranslate("en");
/** After this long a new time heading starts, so no text needs a time of its own. */
export const TIME_GAP_MS = 60 * 60_000;

/** What sits among the texts: the calls, and a file of theirs that could not be kept. The rest is behind the line under the name (D245). */
const AMONG_THE_TEXTS: ReadonlySet<string> = new Set(["call_completed", "media_refused"]);

function sessionOf(event: ConversationEvent): string | null {
  const id = event.payload.call_session_id;
  return typeof id === "string" ? id : null;
}

/** The events drawn among the texts. A call that ended in a voicemail is only the voicemail. */
export function eventsAmongTexts(events: readonly ConversationEvent[]): ConversationEvent[] {
  const voicemails = new Set(events.filter((event) => event.payload.kind === "voicemail").map(sessionOf));
  return events.filter((event) =>
    AMONG_THE_TEXTS.has(event.type) &&
    !(event.payload.kind === undefined && event.payload.outcome === "voicemail" && voicemails.has(sessionOf(event))),
  );
}

export interface DividerItem {
  kind: "divider";
  key: string;
  label: string;
}

export interface ClusterItem {
  kind: "cluster";
  key: string;
  direction: Message["direction"];
  /** Who sent it; null for inbound (the contact). */
  senderUserId: string | null;
  /** #725: a machine wrote this run, so it is named for the automation, not the person. */
  automated: boolean;
  automation: string | null;
  /** The text of ours before it came from the same automation, which is named there. */
  named: boolean;
  /** The text of ours before it was an automation's, so this one says who wrote it, you as well. */
  followsAutomation: boolean;
  messages: Message[];
}

export interface EventItem {
  kind: "event";
  key: string;
  /** A call carries the time a heading would have said: one line, not two. */
  when: string | null;
  event: ConversationEvent;
}

export type ThreadItem = DividerItem | ClusterItem | EventItem;

export function dayDividerLabel(date: Date, now: Date = new Date(), t: Translate = english, month: "short" | "long" = "short"): string {
  if (isSameDay(date, now)) return t("thread.dayToday");
  if (isSameDay(date, subDays(now, 1))) return t("thread.dayYesterday");
  const sameYear = isSameYear(date, now);
  if (t.locale !== "en") {
    return getFormatter(t.locale, browserTimezone(), { day: "numeric", month, year: sameYear ? undefined : "numeric" }).format(date);
  }
  if (month === "long") return format(date, sameYear ? "MMMM d" : "MMMM d, yyyy");
  return format(date, sameYear ? "MMM d" : "MMM d yyyy");
}

interface Entry {
  at: number;
  id: string;
  message?: Message;
  event?: ConversationEvent;
}

function senderKey(message: Message): string {
  // Inbound is always "the contact"; our texts and notes cluster per author.
  if (message.direction === "inbound") return "inbound";
  // An automated text is written in the owner's name; it is still not theirs.
  if (message.automated) return `${message.direction}:automation:${message.automation ?? ""}`;
  return `${message.direction}:${message.sent_by_user_id ?? "system"}`;
}

function headingLabel(date: Date, now: Date, t: Translate): string {
  const time = getFormatter(t.locale, browserTimezone(), { hour: "numeric", minute: "2-digit" }).format(date);
  return `${dayDividerLabel(date, now, t)} ${time}`;
}

/**
 * Build the render list from chronology: `messages` and `events` may arrive
 * in any order; output is ascending (created_at, id) with a heading for each
 * new day and each long silence. A call between two texts breaks the cluster.
 * A text that didn't go and was sent again is only the one sent last.
 */
export function buildThreadItems(
  messages: readonly Message[],
  events: readonly ConversationEvent[],
  now: Date = new Date(),
  t: Translate = english,
): ThreadItem[] {
  const resent = resentTexts(messages);
  const entries: Entry[] = [
    ...messages.filter((message) => !resent.has(message.id)).map((message) => ({
      at: Date.parse(message.created_at),
      id: message.id,
      message,
    })),
    ...eventsAmongTexts(events).map((event) => ({
      at: Date.parse(event.created_at),
      id: event.id,
      event,
    })),
  ].toSorted((a, b) => (a.at === b.at ? (a.id < b.id ? -1 : 1) : a.at - b.at));

  const items: ThreadItem[] = [];
  let last: number | null = null;
  let cluster: ClusterItem | null = null;
  let clusterKey: string | null = null;
  let lastMessage: Message | null = null;
  let lastOfOurs: Message | null = null;

  for (const entry of entries) {
    const date = new Date(entry.at);

    const starts = last === null || entry.at - last >= TIME_GAP_MS || !isSameDay(date, last);
    const isCall = entry.event?.type === "call_completed" && entry.event.payload.kind === undefined;
    if (starts && !isCall) {
      items.push({
        kind: "divider",
        key: `divider:${entry.id}`,
        label: headingLabel(date, now, t),
      });
      cluster = null;
      clusterKey = null;
      lastMessage = null;
      lastOfOurs = null;
    }

    last = entry.at;

    if (entry.event) {
      items.push({
        kind: "event",
        key: `event:${entry.id}`,
        when: starts && isCall ? headingLabel(date, now, t) : null,
        event: entry.event,
      });
      cluster = null;
      clusterKey = null;
      lastMessage = null;
      lastOfOurs = null;
      continue;
    }

    const message = entry.message!;
    const sameCluster =
      cluster !== null &&
      lastMessage !== null &&
      clusterKey === senderKey(message) &&
      entry.at - Date.parse(lastMessage.created_at) <= CLUSTER_GAP_MS;

    if (sameCluster && cluster) {
      cluster.messages.push(message);
    } else {
      cluster = {
        kind: "cluster",
        key: `cluster:${message.id}`,
        direction: message.direction,
        senderUserId:
          message.direction === "inbound" ? null : message.sent_by_user_id,
        automated: message.automated === true,
        automation: message.automation ?? null,
        named: message.automated === true && lastOfOurs !== null && senderKey(lastOfOurs) === senderKey(message),
        followsAutomation: message.direction === "outbound" && !message.automated && lastOfOurs?.automated === true,
        messages: [message],
      };
      clusterKey = senderKey(message);
      items.push(cluster);
    }
    lastMessage = message;
    if (message.direction === "outbound") lastOfOurs = message;
  }

  return items;
}
