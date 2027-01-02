import { taskNumberLabel } from "@loonext/shared";

import { repeatSummary } from "@/components/tasks/task-planning";
import type { Translate } from "@/i18n/translate";
import type { ActivityItem } from "@/lib/api/record-activity";

type Values = Record<string, unknown>;

const valuesOf = (value: unknown): Values | null =>
  typeof value === "object" && value !== null ? (value as Values) : null;
const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);
const number = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/**
 * A change to a task whose before and after are ids, rules or a moment nobody
 * asks for, so "Changed X from A to B" would read out codes. Null for the rest.
 */
export function taskEditSentence(field: string, from: unknown, to: unknown, t: Translate): string | null {
  switch (field) {
    case "customer": {
      if (!hasCustomer(to)) return t("activity.customerRemoved");
      return t(hasCustomer(from) ? "activity.customerChanged" : "activity.customerAdded");
    }
    case "confirmation": {
      return t(text(to) ? "activity.customerConfirmed" : "activity.confirmationRemoved");
    }
    case "description": {
      return t("activity.detailsChanged");
    }
    case "reminders": {
      return t(to === true ? "activity.remindersOff" : "activity.remindersOn");
    }
    case "repeat": {
      const rule = valuesOf(to);
      return rule ? repeatSummary(repeatOf(rule), t) : t("activity.repeatStopped");
    }
    case "link_added": {
      return t("activity.linkAdded", { task: taskOf(to) });
    }
    case "link_removed": {
      return t("activity.linkRemoved", { task: taskOf(from) });
    }
    default: {
      return null;
    }
  }
}

/**
 * A task's log says how each thing stands, not every turn it took: ticked, reopened and
 * ticked again is one line. Takes the newest first and keeps the first about each thing.
 * A customer's log also holds what happened on their tasks, so there only their details fold,
 * and a day's texts: one line for theirs, one for ours. What was said is in the conversation.
 */
export function latestOfEach(items: readonly ActivityItem[], record: "task" | "contact" = "task"): ActivityItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const about = record === "task" || item.kind === "edited" ? thingChanged(item) : dayOfTexts(item);
    if (about === null) return true;
    if (seen.has(about)) return false;
    seen.add(about);
    return true;
  });
}

/** The same for every text one person or automation sent on one day. Null for anything else. */
function dayOfTexts({ kind, payload, actor, occurred_at }: ActivityItem): string | null {
  if (kind !== "text_in" && kind !== "text_out") return null;
  const by = text(payload.automation) ?? actor.user_id ?? actor.type;
  return `${kind}:${by}:${new Date(occurred_at).toDateString()}`;
}

/** What a line is about. Null when it stands for itself, like a text or a mention. */
function thingChanged({ kind, payload }: ActivityItem): string | null {
  switch (kind) {
    case "completed":
    case "reopened": {
      return "done";
    }
    case "deleted":
    case "restored": {
      return "trash";
    }
    case "tagged":
    case "untagged": {
      return `tag:${text(payload.name) ?? ""}`;
    }
    case "assigned":
    case "unassigned": {
      const person = text(kind === "assigned" ? payload.to_user_id : payload.from_user_id);
      return person && `person:${person}`;
    }
    case "edited": {
      // One of several numbers or addresses, and which one isn't said.
      if (text(payload.change)) return null;
      const field = text(payload.field) ?? "";
      const link = valuesOf(field === "link_removed" ? payload.from : payload.to);
      return field.startsWith("link_") ? `link:${text(link?.task_id) ?? ""}` : `field:${field}`;
    }
    default: {
      return null;
    }
  }
}

/** Its conversation alone names one too. */
function hasCustomer(value: unknown): boolean {
  const links = valuesOf(value);
  return Boolean(links?.contact_id ?? links?.conversation_id);
}

/** "T-12 Order the tile" */
function taskOf(value: unknown): string {
  const link = valuesOf(value);
  const id = number(link?.number);
  return `${id === null ? "" : taskNumberLabel(id)} ${text(link?.title) ?? ""}`.trim();
}

function repeatOf(rule: Values): Parameters<typeof repeatSummary>[0] {
  const { unit, ends_kind: ends } = rule;
  return {
    kind: rule.kind === "after_done" ? "after_done" : "schedule",
    unit: unit === "week" || unit === "month" || unit === "year" ? unit : "day",
    every: number(rule.every) ?? 1,
    weekdays: Array.isArray(rule.weekdays) ? rule.weekdays.filter((day): day is number => typeof day === "number") : null,
    month_day: number(rule.month_day),
    nth: number(rule.nth),
    nth_weekday: number(rule.nth_weekday),
    ends: { kind: ends === "on" || ends === "after" ? ends : "never", on: text(rule.ends_on), after: number(rule.ends_after) },
    paused: rule.paused === true,
    stopped: false,
  };
}
