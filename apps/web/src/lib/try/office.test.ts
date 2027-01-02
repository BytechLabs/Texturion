import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { dayFromKey } from "@/components/tasks/day-keys";
import type { DayMove, PlannerWeek } from "@/components/tasks/planner-data";
import type { ScheduledMessage } from "@/lib/api/scheduled-messages";
import type { OfferPreview, VisitOffer } from "@/lib/api/visit-offers";
import type { ConversationDetail, ConversationListItem, ForYou, Page, Task, TaskDetail } from "@/lib/api/types";

import { FIRST, YOU } from "./ids";
import { NotHereError, Office } from "./office";

const ID = "0f000000-0000-4000-8000-000000000001";
const tell = vi.fn<(event: string, payload: Record<string, unknown>) => void>();

function visit(locale: "en" | "fr-CA" = "en") {
  const office = new Office(locale, tell);
  return (call: string, body: Record<string, unknown> = {}) => {
    const [method, address] = call.split(" ");
    const { pathname, searchParams } = new URL(address, "https://try.invalid");
    return office.answer(method, pathname, searchParams, body);
  };
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2027, 0, 6, 7) });
  tell.mockClear();
});
afterEach(() => vi.useRealTimers());

describe(Office, () => {
  it("answers a text a moment later, and says so to the open page", () => {
    const ask = visit();
    ask("POST /v1/messages/send", { conversation_id: FIRST, body: "We can come at noon." });
    vi.runAllTimers();
    const { messages, status, assigned_user_id } = (ask(`GET /v1/conversations/${FIRST}`) as ConversationDetail);
    expect(messages.data.map(({ direction }) => direction)).toStrictEqual(["inbound", "outbound", "inbound"]);
    expect(messages.data[1].status).toBe("delivered");
    expect([status, assigned_user_id]).toStrictEqual(["open", YOU]);
    expect(tell.mock.calls.map(([event]) => event)).toStrictEqual(["message.status", "message.created"]);
  });

  it("keeps a task made from a conversation, and books it", () => {
    const ask = visit();
    const task = (ask("POST /v1/tasks", { title: "New water heater", conversation_id: FIRST }) as Task);
    expect((ask(`GET /v1/conversations/${FIRST}/tasks`) as Page<Task>).data.map(({ id }) => id)).toStrictEqual([task.id]);

    const booking = { id: "b1", task_id: task.id, assignee_id: YOU, date: "2027-01-07", start: "09:00", end: "11:00" };
    const saved = (ask("PUT /v1/planner/bookings", { day: "2027-01-04", days: 14, save: [booking], remove: [] }) as { week: PlannerWeek; undo: Record<string, unknown> });
    expect(saved.week.bookings.find(({ id }) => id === "b1")).toMatchObject(booking);
    const undone = (ask("PUT /v1/planner/bookings", { day: "2027-01-04", days: 14, ...saved.undo }) as { week: PlannerWeek });
    expect(undone.week.bookings.some(({ id }) => id === "b1")).toBe(false);
    expect(undone.week.tasks.find(({ id }) => id === task.id)?.assignee_ids).toStrictEqual([]);
  });

  it("books what waits without putting anybody in two places", () => {
    const ask = visit();
    const { save, left } = (ask("GET /v1/planner/fill?from=2027-01-06") as { save: PlannerWeek["bookings"]; left: number });
    expect(save.length).toBeGreaterThan(0);
    expect(left).toBe(0);
    const { week } = (ask("PUT /v1/planner/bookings", { day: "2027-01-04", days: 14, save, remove: [] }) as { week: PlannerWeek });
    expect(week.bookings.filter(({ warning }) => warning)).toStrictEqual([]);
  });

  it("books the time a customer picks, and says so", () => {
    const ask = visit();
    const week = () => (ask("GET /v1/planner?day=2027-01-04") as PlannerWeek);
    const { data } = (ask("GET /v1/tasks?q=mixing valve") as Page<Task>);
    const task = data.find(({ conversation_id }) => conversation_id)!;
    expect(week().tasks.find(({ id }) => id === task.id)?.customer_text).toStrictEqual({ customer: "Tom Becker" });
    const preview = (ask("POST /v1/visit-offers/preview", { task_id: task.id, assignee_ids: [YOU], minutes: 120 }) as OfferPreview);
    expect(preview.text).toContain("\n2: Fri, Jan 8 at 1:00 PM");

    const offers = () => (ask(`GET /v1/visit-offers?task_id=${task.id}`) as { offers: VisitOffer[] }).offers;
    ask("POST /v1/visit-offers", { ...preview, id: "o1", task_id: task.id });
    expect(offers()).toMatchObject([{ id: "o1", picked: null, clash: false }]);
    vi.runAllTimers();
    expect(offers()).toStrictEqual([]);
    expect(week().bookings.filter(({ task_id }) => task_id === task.id)).toMatchObject([{ assignee_id: YOU, date: "2027-01-07", start: "08:00", end: "10:00" }]);
    const { messages } = (ask(`GET /v1/conversations/${task.conversation_id}`) as ConversationDetail);
    expect(messages.data.slice(0, 3).map(({ body, automated }) => [body.split("\n")[0], automated])).toStrictEqual([
      ["You're booked with Cedar Street Plumbing for Thursday, January 7 at 8:00 AM. Reply here if you need a different time.", true],
      // The day it is due, which Tom asked for.
      ["1", false],
      [preview.text.split("\n")[0], false],
    ]);
    expect(tell.mock.calls.map(([event]) => event)).toContain("task.changed");
  });

  it("leaves a time somebody took meanwhile to the crew", () => {
    const ask = visit();
    const task = (ask("POST /v1/tasks", { title: "New water heater", conversation_id: FIRST }) as Task);
    const preview = (ask("POST /v1/visit-offers/preview", { task_id: task.id, assignee_ids: [YOU] }) as OfferPreview);
    ask("POST /v1/visit-offers", { ...preview, id: ID, task_id: task.id });
    const [other] = (ask("GET /v1/tasks?q=pick up") as Page<Task>).data;
    const taken = { id: "b1", task_id: other.id, assignee_id: YOU, ...preview.times[1] };
    ask("PUT /v1/planner/bookings", { day: "2027-01-04", days: 14, save: [taken], remove: [] });
    vi.runAllTimers();
    const offers = () => (ask(`GET /v1/visit-offers?conversation_id=${FIRST}`) as { offers: VisitOffer[] }).offers;
    expect(offers()).toMatchObject([{ picked: 2, clash: true }]);
    ask("PUT /v1/planner/bookings", { day: "2027-01-04", days: 14, save: [], remove: ["b1"] });
    expect(offers()).toMatchObject([{ picked: 2, clash: false }]);
    ask(`POST /v1/visit-offers/${ID}/book`);
    expect(offers()).toStrictEqual([]);
  });

  it("moves a day's visits to another day", () => {
    const ask = visit();
    const { to, save } = (ask("GET /v1/planner/move?from=2027-01-06") as { to: string; save: PlannerWeek["bookings"] });
    expect(to).toBe("2027-01-07");
    expect(save).toHaveLength(1);
  });

  it("names a visit's old time only when it has to change", () => {
    const ask = visit();
    const move = () => (ask("GET /v1/planner/move?from=2027-01-06&to=2027-01-07") as DayMove);
    const [moved] = move().save;
    expect(move().visits.map(({ was }) => was)).toStrictEqual([null]);

    const taken = { ...moved, id: "taken", date: "2027-01-07" };
    ask("PUT /v1/planner/bookings", { day: "2027-01-04", days: 14, save: [taken], remove: [] });
    expect(move().visits.map(({ was }) => was)).toStrictEqual([{ start: moved.start, end: moved.end }]);
  });

  // A visitor can come on any day, at any hour.
  it.each(Array.from({ length: 7 }, (_, index) => index))("has work today or on the next working day, %i days on", (days) => {
    vi.setSystemTime(new Date(2027, 2, 10 + days, 23, 50));
    const ask = visit();
    const week = (ask("GET /v1/planner?day=2027-03-08&days=14") as PlannerWeek);
    expect(week.bookings.map(({ date }) => date)).toContain(week.opens_on);
    expect(week.bookings.every(({ date }) => ![0, 6].includes(dayFromKey(date).getDay()))).toBe(true);
    const { totals } = (ask("GET /v1/for-you") as ForYou);
    expect(totals?.triage_conversations).toBe(2);
  });

  it("gives a record the same id after a reload", () => {
    const tasks = (ask = visit()) => (ask("GET /v1/tasks") as Page<Task>).data.map(({ id }) => id);
    expect(tasks()).toStrictEqual(tasks());
  });

  it("speaks French from Canada", () => {
    const ask = visit("fr-CA");
    const { data } = (ask("GET /v1/conversations") as Page<ConversationListItem>);
    expect(data[0].last_message?.body).toMatch(/^Bonjour/);
    expect(data.every(({ contact }) => contact.phone_e164.startsWith("+1514555"))).toBe(true);
    expect(data.flatMap(({ last_message }) => last_message?.body ?? []).join(" ")).not.toMatch(/devis/i);
  });

  it("refuses what it doesn't have, in words the page can show", () => {
    const ask = visit();
    expect(() => ask("POST /v1/quotes", {})).toThrow(new NotHereError(403, "try.notHere"));
    expect(() => ask("GET /v1/contacts/export")).toThrow(NotHereError);
    expect(() => ask("GET /v1/tasks/00000000-0000-4000-8000-000000000000")).toThrow(new NotHereError(404, "misc.notFoundHeading"));
  });

  it("keeps a text for later, sends it early, and takes one back", () => {
    const ask = visit();
    const waiting = () => (ask(`GET /v1/scheduled-messages?conversation_id=${FIRST}`) as { scheduled_messages: ScheduledMessage[] }).scheduled_messages;
    const everywhere = (ask("GET /v1/scheduled-messages") as { scheduled_messages: ScheduledMessage[] }).scheduled_messages;
    expect(everywhere).toHaveLength(1);
    expect(waiting()).toHaveLength(0);

    ask("POST /v1/scheduled-messages", { conversation_id: FIRST, body: "On our way.", send_at: "2027-01-07T15:00:00.000Z" });
    const [{ id }] = waiting();
    ask(`DELETE /v1/scheduled-messages/${id}`);
    expect(waiting()).toHaveLength(0);
    ask(`POST /v1/scheduled-messages/${id}/restore`, {});
    ask(`PATCH /v1/scheduled-messages/${id}`, { send_now: true });
    expect(waiting()).toHaveLength(0);
    expect((ask(`GET /v1/conversations/${FIRST}`) as ConversationDetail).messages.data[0].body).toBe("On our way.");
  });

  it("keeps what is deleted in the trash, and puts it back where it was", () => {
    const ask = visit();
    const week = () => (ask("GET /v1/planner?day=2027-01-04") as PlannerWeek).bookings;
    const ids = (call: string) => (ask(call) as Page<{ id: string }>).data.map(({ id }) => id);
    const before = { threads: ids("GET /v1/conversations"), tasks: ids("GET /v1/tasks"), calls: ids("GET /v1/calls"), week: week() };
    const { task_id } = before.week.find(({ date }) => date >= "2027-01-06")!;
    const [call] = before.calls;

    ask(`DELETE /v1/conversations/${FIRST}`);
    ask(`DELETE /v1/tasks/${task_id}`);
    ask(`DELETE /v1/calls/${call}`);
    expect(ids("GET /v1/trash")).toStrictEqual([call, task_id, FIRST]);
    expect(ids("GET /v1/conversations")).not.toContain(FIRST);
    expect(week().some((one) => one.task_id === task_id)).toBe(false);

    ask("POST /v1/trash/restore", { kind: "conversation", id: FIRST });
    ask("POST /v1/trash/restore", { kind: "task", id: task_id });
    ask("POST /v1/trash/restore", { kind: "call", id: call });
    expect(ids("GET /v1/trash")).toStrictEqual([]);
    expect({ threads: ids("GET /v1/conversations"), tasks: ids("GET /v1/tasks"), calls: ids("GET /v1/calls"), week: week() }).toStrictEqual(before);
  });

  it("reminds a customer the day before the visit, once somebody turns that on", () => {
    const ask = visit();
    const { task_id, date, start } = (ask("GET /v1/planner?day=2027-01-04") as PlannerWeek).bookings.find((one) => one.date > "2027-01-07")!;
    const reminders = () => (ask(`GET /v1/tasks/${task_id}`) as TaskDetail).reminders;
    expect(reminders()).toStrictEqual({ state: "off" });
    ask(`PUT /v1/tasks/${task_id}/reminders`, { off: false });
    expect(reminders()).toStrictEqual({ state: "queued", next_send_at: new Date(Date.parse(`${date}T${start}:00`) - 86_400_000).toISOString() });
  });
});
