/**
 * #725: the steps on a call's own timeline read as sentences, in both
 * languages, and no step kind falls through to the generic "Changed".
 */
import { CALL_STEP_KINDS } from "@loonext/shared";
import { describe, expect, it } from "vitest";

import { makeTranslate } from "@/i18n/translate";
import type { ActivityItem } from "@/lib/api/record-activity";

import { activityLine } from "./activity-line";
import { latestOfEach } from "./task-edit";

const t = makeTranslate("en");
const tFr = makeTranslate("fr-CA");
const NAMES: Record<string, string> = { u1: "Sam Ortiz", u2: "Ana Lee" };

const step = (kind: string, payload: Record<string, unknown> = {}): ActivityItem => ({
  id: `id-${kind}`,
  kind,
  category: "call",
  occurred_at: "2026-11-10T15:00:00.000Z",
  actor: { type: "system", user_id: null, display_name: null },
  payload,
  source: { type: "call", id: "call-1", conversation_id: null },
});

const say = (item: ActivityItem, translate = t) =>
  activityLine(item, {
    t: translate,
    recordType: "call",
    recordId: "call-1",
    nameOf: (id) => (id ? (NAMES[id] ?? null) : null),
  }).text;

describe("#725 call steps", () => {
  it("every step kind has its own sentence, in both languages", () => {
    for (const kind of CALL_STEP_KINDS) {
      expect(say(step(kind)), kind).not.toBe(t("activity.unknownKind"));
      expect(say(step(kind), tFr), kind).not.toBe(tFr("activity.unknownKind"));
    }
  });

  it("names whose phones rang, and who asked to be rung", () => {
    expect(say(step("call_rang", { user_ids: ["u1", "u2"] }))).toBe("Rang Sam Ortiz, Ana Lee");
    expect(say(step("call_rang", { user_ids: ["u2"], asked: true }))).toBe(
      "Ana Lee asked to be rung",
    );
  });

  it("says why it came in the way it did, and why it went to voicemail", () => {
    expect(say(step("call_arrived", { routing: "rang" }))).toBe("Call came in");
    expect(say(step("call_arrived", { routing: "after_hours" }))).toBe(
      `Call came in. ${t("misc.callRoutingAfterHours")}`,
    );
    expect(say(step("call_voicemail", { cause: "no_answer_in_time" }))).toBe(
      `Went to voicemail. ${t("misc.callEndedNoAnswerInTime")}`,
    );
    expect(say(step("call_voicemail", { cause: "after_hours" }))).toBe(
      `Went to voicemail. ${t("misc.callRoutingAfterHours")}`,
    );
    expect(say(step("call_voicemail", { cause: null }))).toBe("Went to voicemail");
  });

  it("says how long the call lasted and why it ended", () => {
    expect(say(step("call_ended", { reason: "caller_hung_up", seconds: 12 }))).toBe(
      `Call ended, after 12 sec. ${t("misc.callEndedCallerHungUp")}`,
    );
    expect(say(step("call_ended", { reason: "answered", seconds: 0 }))).toBe("Call ended");
    expect(say(step("call_ended", { reason: "answered", seconds: 66 }), tFr)).toContain("après 1 min");
  });
});

describe("#725 an automated text on the timeline", () => {
  const text = (payload: Record<string, unknown>): ActivityItem => ({
    ...step("text_out", payload),
    category: "message",
  });

  it("says it was sent automatically, and by which automation", () => {
    expect(say(text({ automated: true, automation: "missed_call_text" }))).toBe(
      "Text sent automatically. Missed-call text",
    );
    expect(say(text({ automated: true, automation: null }))).toBe("Text sent automatically");
    expect(say(text({ automated: false }))).toBe("Text sent");
  });
});

describe("a change to a task", () => {
  const edit = (field: string, from: unknown, to: unknown): ActivityItem =>
    ({ ...step("edited", { field, from, to }), category: "change" });
  const none = { contact_id: null, conversation_id: null };
  const maria = { contact_id: "a0000000-1", conversation_id: "b0000000-1" };
  const link = { relation: "blocks", task_id: "t4", number: 4, title: "Order the tile" };
  const weekly = { kind: "schedule", unit: "week", every: 1, weekdays: [2], ends_kind: "never", paused: false };

  it.each([
    ["customer", none, maria, "Added the customer"],
    ["customer", maria, { ...none, contact_id: "a0000000-2" }, "Changed the customer"],
    ["customer", maria, none, "Removed the customer"],
    ["confirmation", null, "2026-12-26T15:27:35Z", "Customer confirmed"],
    ["confirmation", "2026-12-26T15:27:35Z", null, "Took back the confirmation"],
    ["description", "Old words", "New words", "Changed the details"],
    ["reminders", false, true, "Turned reminders off"],
    ["reminders", true, false, "Turned reminders on"],
    ["repeat", null, weekly, "Repeats every Tuesday"],
    ["repeat", weekly, null, "Stopped it repeating"],
    ["link_added", null, link, "Linked T-4 Order the tile"],
    ["link_removed", link, null, "Unlinked T-4 Order the tile"],
    ["due", null, "2026-12-24", "Set due date to Dec 24"],
    ["priority", "normal", "urgent", "Changed priority from Normal to Urgent"],
    ["status", "open", "closed", "Changed status from Open to Closed"],
    ["notes", "Gate code 4482", "Gate code 4417", "Changed notes"],
    ["custom_fields", null, { gate: "4417" }, "Changed other details"],
  ])("%s reads as words, never as a code", (field, from, to, said) => {
    expect(say(edit(field, from, to))).toBe(said);
  });

  it("says it in French too", () => {
    expect(say(edit("customer", maria, none), tFr)).toBe("Client retiré");
    expect(say(edit("status", "open", "closed"), tFr)).not.toContain("open");
  });

  // The field can be feminine or plural, so nothing in the sentence agrees with it.
  it.each([
    [{ field: "address", from: "1 Elm St", to: "2 Oak Ave" }, "Adresse : 2 Oak Ave (avant : 1 Elm St)"],
    [{ field: "address", from: null, to: "2 Oak Ave" }, "Adresse : 2 Oak Ave"],
    [{ field: "address", from: "1 Elm St", to: null }, "Adresse : vide (avant : 1 Elm St)"],
    [{ field: "notes", from: "Old", to: "New" }, "Modification : Notes"],
    [{ field: "other_address", change: "added", to: "2 Oak Ave" }, "Ajout : Adresse supplémentaire, 2 Oak Ave"],
    [{ field: "other_address", change: "updated", to: "2 Oak Ave" }, "Adresse supplémentaire : 2 Oak Ave"],
    [{ field: "other_address", change: "removed" }, "Retrait : Adresse supplémentaire"],
  ])("says a field in French without agreeing with it: %j", (payload, said) => {
    expect(say({ ...step("edited", payload), category: "change" }, tFr)).toBe(said);
  });
});

describe(latestOfEach, () => {
  it("says how each thing stands, not every turn it took", () => {
    const steps: [string, Record<string, unknown>?][] = [
      ["reopened"],
      ["completed"],
      ["edited", { field: "customer", to: null }],
      ["edited", { field: "due", to: "2026-12-24" }],
      ["edited", { field: "customer", to: { contact_id: "a1" } }],
      ["edited", { field: "link_removed", from: { task_id: "t4" } }],
      ["edited", { field: "link_added", to: { task_id: "t4" } }],
      ["edited", { field: "link_added", to: { task_id: "t5" } }],
      ["unassigned", { from_user_id: "u1" }],
      ["assigned", { to_user_id: "u2" }],
      ["assigned", { to_user_id: "u1" }],
      ["text_out"],
      ["text_out"],
      ["created"],
    ];
    const newest = steps.map(([kind, payload], at) => ({ ...step(kind, payload), id: String(at) }));
    expect(latestOfEach(newest).map((item) => item.id)).toStrictEqual(["0", "2", "3", "5", "7", "8", "9", "11", "12", "13"]);
  });

  it("folds only a customer's own details, and never two of their numbers", () => {
    const newest = [
      step("edited", { field: "notes", to: "New" }),
      step("edited", { field: "other_phone", change: "added" }),
      step("edited", { field: "other_phone", change: "removed" }),
      step("edited", { field: "notes", to: "Old" }),
      step("completed"),
      step("completed"),
    ].map((item, at) => ({ ...item, id: String(at) }));
    expect(latestOfEach(newest, "contact").map((item) => item.id)).toStrictEqual(["0", "1", "2", "4", "5"]);
  });

  it("says a day's texts once for each side of a customer", () => {
    const text = (kind: string, by: string | null, day = "10", automation?: string) => ({
      ...step(kind, { automation }),
      occurred_at: `2026-11-${day}T18:00:00.000Z`,
      actor: { type: by ? "member" as const : "customer" as const, user_id: by, display_name: null },
    });
    const newest = [
      text("text_out", null, "10", "front_desk"), text("text_in", null), text("text_out", null, "10", "front_desk"), text("text_in", null),
      text("text_out", "u1"), text("text_out", "u2"), text("text_out", "u1"), text("text_in", null, "09"),
    ].map((item, at) => ({ ...item, id: String(at) }));
    expect(latestOfEach(newest, "contact").map((item) => item.id)).toStrictEqual(["0", "1", "4", "5", "7"]);
    expect(latestOfEach(newest)).toHaveLength(8);
  });
});
