import { format, isSameDay, isSameYear, subDays } from "date-fns";

import { makeTranslate } from "@/i18n/translate";
import type { Translate } from "@/i18n/translate";
import type { ConversationEvent, Message } from "@/lib/api/types";
import { browserTimezone, getFormatter } from "@/lib/format/time";

/**
 * Pure thread-timeline builder (G5): messages group into clusters (same
 * sender within 3 minutes), day dividers split calendar days ("Today",
 * "Yesterday", "Jun 12"), and conversation events render as centered system
 * lines in chronological position. Unit-tested directly.
 */

export const CLUSTER_GAP_MS = 3 * 60_000;
const english = makeTranslate("en");
// The note itself shows its files, so a line per file would only repeat it.
const SHOWN_ON_THE_NOTE = "note_attachment_added";

/** Nothing has come of it yet. */
const STILL_OPEN: ReadonlySet<string> = new Set(["payment_requested", "quote_sent"]);

/** What a line is about, when several lines can be about one thing. */
function moneyKey({ type, payload }: ConversationEvent): string | null {
  const id = type.startsWith("payment_") ? payload.payment_request_id : (type.startsWith("quote_") ? payload.quote_id : null);
  return typeof id === "string" ? id : null;
}

/**
 * One line per payment and per quote, with the latest thing that happened to
 * it (D239). Marking something paid and taking that back leaves the line it
 * had before. While somebody still owes it or hasn't answered it, the line
 * above the message box says so, and this says nothing. `Timeline.kt` and
 * `Timeline.swift` fold the same way.
 */
export function foldMoney(events: readonly ConversationEvent[]): ConversationEvent[] {
  const latest = new Map<string, ConversationEvent[]>();
  for (const event of events.toSorted((a, b) => a.created_at.localeCompare(b.created_at))) {
    const key = moneyKey(event);
    if (key === null) continue;
    const history = latest.get(key) ?? [];
    const undone = event.payload.reopened === true || event.type === "quote_acceptance_reverted";
    if (undone && history.length > 1) history.pop();
    else history.push(event);
    latest.set(key, history);
  }
  return events.filter((event) => {
    const key = moneyKey(event);
    return key === null || (latest.get(key)?.at(-1) === event && !STILL_OPEN.has(event.type));
  });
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
  /** Outbound/note author id; null for inbound (the contact). */
  senderUserId: string | null;
  /** #725: a machine wrote this run, so it is named for the automation, not the person. */
  automated: boolean;
  automation: string | null;
  messages: Message[];
}

export interface EventItem {
  kind: "event";
  key: string;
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
  // Inbound is always "the contact"; outbound and notes cluster per author.
  if (message.direction === "inbound") return "inbound";
  // An automated text is written in the owner's name; it is still not theirs.
  if (message.automated) return `${message.direction}:automation:${message.automation ?? ""}`;
  return `${message.direction}:${message.sent_by_user_id ?? "system"}`;
}

/**
 * Build the render list from chronology: `messages` and `events` may arrive
 * in any order; output is ascending (created_at, id) with dividers injected
 * at day boundaries. A system event between two messages breaks the cluster
 * (the timeline stays honest about ordering).
 */
export function buildThreadItems(
  messages: readonly Message[],
  events: readonly ConversationEvent[],
  now: Date = new Date(),
  t: Translate = english,
): ThreadItem[] {
  const entries: Entry[] = [
    ...messages.map((message) => ({
      at: Date.parse(message.created_at),
      id: message.id,
      message,
    })),
    ...foldMoney(events).filter((event) => event.type !== SHOWN_ON_THE_NOTE).map((event) => ({
      at: Date.parse(event.created_at),
      id: event.id,
      event,
    })),
  ].toSorted((a, b) => (a.at === b.at ? (a.id < b.id ? -1 : 1) : a.at - b.at));

  const items: ThreadItem[] = [];
  let lastDay: Date | null = null;
  let cluster: ClusterItem | null = null;
  let clusterKey: string | null = null;
  let lastMessage: Message | null = null;

  for (const entry of entries) {
    const date = new Date(entry.at);

    if (lastDay === null || !isSameDay(date, lastDay)) {
      items.push({
        kind: "divider",
        key: `divider:${format(date, "yyyy-MM-dd")}`,
        label: dayDividerLabel(date, now, t),
      });
      lastDay = date;
      cluster = null;
      clusterKey = null;
      lastMessage = null;
    }

    if (entry.event) {
      items.push({ kind: "event", key: `event:${entry.id}`, event: entry.event });
      cluster = null; // an event line visually separates message runs
      clusterKey = null;
      lastMessage = null;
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
        messages: [message],
      };
      clusterKey = senderKey(message);
      items.push(cluster);
    }
    lastMessage = message;
  }

  return items;
}
