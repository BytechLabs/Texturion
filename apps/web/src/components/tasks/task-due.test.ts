import { describe, expect, it } from "vitest";

import { dueFromInstant, dueRequest, dueText, sameDue, taskDue } from "./task-due";

const HERE = {};
const TOKYO = { timeZone: "Asia/Tokyo" };

describe("task due dates", () => {
  it("keeps a day without a time as a day", () => {
    const due = taskDue({ due_on: "2026-12-24", due_at: null }, HERE);
    expect(due).toEqual({ day: "2026-12-24", time: null });
    expect(dueRequest(due, HERE)).toEqual({ due_on: "2026-12-24" });
  });

  it("turns a day and time into an instant and back", () => {
    const due = { day: "2026-12-24", time: "09:30" };
    const request = dueRequest(due, HERE);
    expect(dueFromInstant("due_at" in request ? (request.due_at ?? "") : "")).toEqual(due);
    expect(dueText(due)).toBe("2026-12-24T09:30");
  });

  it("is on the business's clock, wherever this device is", () => {
    const due = { day: "2026-12-24", time: "09:30" };
    expect(dueRequest(due, TOKYO)).toEqual({ due_at: "2026-12-24T00:30:00.000Z" });
    expect(taskDue({ due_on: null, due_at: "2026-12-23T15:30:00.000Z" }, TOKYO)).toEqual({ day: "2026-12-24", time: "00:30" });
  });

  it("clears both kinds with one request", () => {
    expect(dueRequest(null, HERE)).toEqual({ due_at: null });
  });

  it("is null when nothing is set or the instant can't be read", () => {
    expect(taskDue({ due_on: null, due_at: null }, HERE)).toBeNull();
    expect(dueFromInstant("soon")).toBeNull();
  });

  it("compares by day and time", () => {
    expect(sameDue({ day: "2026-12-24", time: null }, { day: "2026-12-24", time: null })).toBe(true);
    expect(sameDue({ day: "2026-12-24", time: "09:00" }, { day: "2026-12-24", time: null })).toBe(false);
    expect(sameDue(null, null)).toBe(true);
  });
});
