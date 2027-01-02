import { describe, expect, it } from "vitest";

import type { ForYou, ForYouTask } from "@/lib/api/types";
import { isForToday, needsYou, needsYouCount, waitingNotSent } from "./needs-you";

const NOW = { now: new Date(2026, 10, 12, 9) };
const at = (day: number, hour: number) => new Date(2026, 10, day, hour).toISOString();

const task = (over: Partial<ForYouTask> = {}): ForYouTask => ({
  task_id: "t1",
  title: "Paint the hallway",
  conversation_id: null,
  message_id: null,
  assigned_user_id: "me",
  due_at: null,
  overdue: false,
  ...over,
});

const customer = (id: string) => ({
  conversation_id: id,
  status: "open" as const,
  contact: null,
  last_message_at: at(12, 8),
  unread: true,
});

const queue = (over: Partial<ForYou> = {}): ForYou => ({ waiting_on_you: [], my_tasks: [], triage: null, ...over });

describe("a task that needs doing today", () => {
  it.each([
    ["booked today", { scheduled_at: at(12, 14) }, true],
    ["booked tomorrow", { scheduled_at: at(13, 9) }, false],
    ["due today", { due_on: "2026-11-12" }, true],
    ["due last week", { due_on: "2026-11-05", overdue: true }, true],
    ["due last week, booked for tomorrow", { due_on: "2026-11-05", overdue: true, scheduled_at: at(13, 9) }, false],
    ["due today, and a teammate is going on Friday", { due_on: "2026-11-12", teammate_visit: { name: "Sam", starts_at: at(13, 9) } }, false],
    ["with no day", {}, false],
    ["whose event a calendar removed", { scheduled_at: at(20, 9), calendar_hold: true }, true],
  ] as [string, Partial<ForYouTask>, boolean][])("%s", (_name, over, expected) => {
    expect(isForToday(task(over), NOW)).toBe(expected);
  });
});

describe("how many things need this member", () => {
  it("is the server's number, less the tasks that can wait", () => {
    const data = queue({
      my_tasks: [task({ due_on: "2026-11-12" }), task({ task_id: "t2" })],
      totals: { waiting_on_you: 60, my_tasks: 9, triage_conversations: 3, triage_tasks: 5, distinct_work: 77 },
    });
    expect(needsYouCount(data, NOW)).toBe(64);
  });

  it("says who can't be texted about a change, because they replied STOP", () => {
    const told = { task_id: "t1", body: "Moved.", recipient: null, sends_at: null, visit: null };
    const data = queue({
      not_told: [
        { ...told, id: "s1", conversation_id: "c1", phone_e164: "+14155550142" },
        { ...told, id: "s2", conversation_id: "c2", phone_e164: "+14155550143", opted_out: true },
      ],
    });
    expect(needsYou(data, NOW).map((need) => "kind" in need.item && need.item.kind)).toEqual(["not_told", "not_told_opted_out"]);
  });

  it("has a dispute to answer first, once for its conversation, and counts it (D365)", () => {
    const contact = { name: "Maria", phone_e164: "+14155550142" };
    const data = queue({
      disputes: [{ conversation_id: "c1", amount_cents: 45_000, currency: "usd", answer_by: at(20, 9), contact }],
      text_alerts: [{ conversation_id: "c1", kind: "text_failed", contact }, { conversation_id: "c2", kind: "text_failed", contact }],
      totals: { waiting_on_you: 0, my_tasks: 0, triage_conversations: 0, triage_tasks: 0, distinct_work: 2 },
    });
    expect(needsYou(data, NOW).map(({ id, item }) => [id, "answer_by" in item])).toEqual([["c1", true], ["c2", false]]);
    expect(needsYouCount(data, NOW)).toBe(2);
    expect(needsYouCount({ ...data, text_alerts: [], totals: undefined }, NOW)).toBe(1);
  });

  it("is the rows with a server that sends no totals, each thing once", () => {
    const waiting = { ...customer("c1"), assigned_user_id: "me", has_overdue_task: false, urgency: 1 };
    const data = queue({
      waiting_on_you: [waiting],
      follow_ups: [{ ...customer("c1"), due_at: at(12, 8), note: null }],
      triage: { conversations: [customer("c2")], tasks: [task({ task_id: "t3", due_on: "2026-11-12" })] },
    });
    expect(needsYou(data, NOW).map(({ kind, id }) => `${kind} ${id}`)).toEqual(["reminder c1", "waiting c2"]);
    expect(needsYouCount(data, NOW)).toBe(2);
    expect(waitingNotSent(data)).toBe(0);
  });

  it("has the customers of somebody who is off today, each once", () => {
    const sams = (id: string) => ({ ...customer(id), assigned_user_id: "sam", assignee_name: "Sam Rivera" });
    const data = queue({
      follow_ups: [{ ...customer("c1"), due_at: at(12, 8), note: null }],
      covering: [sams("c1"), sams("c2")],
      totals: { waiting_on_you: 0, my_tasks: 0, triage_conversations: 0, triage_tasks: 0, covering: 25, distinct_work: 1 },
    });
    expect(needsYou(data, NOW).map(({ kind, id }) => `${kind} ${id}`)).toEqual(["reminder c1", "waiting c2"]);
    expect(needsYouCount(data, NOW)).toBe(25);
    expect(waitingNotSent(data)).toBe(23);
  });
});
