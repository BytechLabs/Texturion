import type { ConversationEvent } from "@/lib/api/types";

/** Nothing has come of it yet, and the money beside the conversation says so. */
const STILL_OPEN: ReadonlySet<string> = new Set(["payment_requested", "quote_sent"]);

/** Taking something back leaves the line there was before it. */
const TAKES_BACK: ReadonlySet<string> = new Set(["quote_acceptance_reverted", "message_undone", "tag_removed", "spam_unmarked"]);

/** What a line is about, when several lines can be about one thing. */
function subjectOf({ type, payload }: ConversationEvent): string | null {
  if (type === "assigned" || type === "status_changed") return type;
  if (type.startsWith("spam_")) return "spam";
  let id: unknown = null;
  if (type.startsWith("payment_")) id = payload.payment_request_id;
  else if (type.startsWith("quote_")) id = payload.quote_id;
  else if (type.startsWith("task_")) id = payload.task_id;
  else if (type.startsWith("tag_")) id = payload.tag_id;
  else if (type.startsWith("message_")) id = payload.message_id;
  return typeof id === "string" ? `${type.split("_")[0]}:${id}` : null;
}

/**
 * One line per thing, with the latest that happened to it (D243, D245): each
 * payment, quote, task, tag and finished text, who has the conversation, and
 * whether it is open. Something done and taken back leaves no line. While
 * somebody still owes it or hasn't answered it, the money says so, and this
 * says nothing. `Timeline.kt` and `Timeline.swift` fold the same way.
 */
export function foldEvents(events: readonly ConversationEvent[]): ConversationEvent[] {
  const latest = new Map<string, ConversationEvent[]>();
  for (const event of events.toSorted((a, b) => a.created_at.localeCompare(b.created_at))) {
    const subject = subjectOf(event);
    if (subject === null) continue;
    const history = latest.get(subject) ?? [];
    const { type, payload } = event;
    const undone = payload.reopened === true || TAKES_BACK.has(type);
    // Nobody has it, whoever had it before.
    if (type === "assigned" && !payload.to) history.length = 0;
    else if (type === "task_assigned" && !payload.to_user_id) {
      latest.set(subject, history.filter((earlier) => earlier.type !== "task_assigned"));
      continue;
    }
    else if (undone && history.length > 0) history.pop();
    else history.push(event);
    latest.set(subject, history);
  }
  return events.filter((event) => {
    const subject = subjectOf(event);
    return subject === null || (latest.get(subject)?.at(-1) === event && !STILL_OPEN.has(event.type));
  });
}
