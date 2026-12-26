import { describe, expect, it } from "vitest";

import { AGED_MILLIS, queueOrder } from "./queue-order";
import type { QueueOrderInput } from "./queue-order";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

const EMPTY: QueueOrderInput = { unassignedAgesMillis: [], waiting: [], tasks: [] };

describe("#540 the queues are ordered by what to do first", () => {
  it("leads with the queue that has something overdue", () => {
    expect(
      queueOrder({
        ...EMPTY,
        waiting: [{ ageMillis: 26 * HOUR, overdue: false }],
        tasks: [{ ageMillis: 2 * HOUR, overdue: true }],
      })[0],
    ).toBe("tasks");
  });

  it("puts an aged queue ahead of a busier fresh one", () => {
    // Twelve new leads from five minutes ago is an ordinary morning. One
    // customer waiting since yesterday is wondering if anybody read it.
    expect(
      queueOrder({
        ...EMPTY,
        unassignedAgesMillis: Array.from({ length: 12 }, () => 5 * MINUTE),
        waiting: [{ ageMillis: 26 * HOUR, overdue: false }],
      })[0],
    ).toBe("waiting");
  });

  it("puts the longest wait first among aged queues", () => {
    expect(
      queueOrder({
        ...EMPTY,
        unassignedAgesMillis: [5 * HOUR],
        waiting: [{ ageMillis: 26 * HOUR, overdue: false }],
      }).slice(0, 2),
    ).toEqual(["waiting", "unassigned"]);
  });

  it("does not reshuffle over a few minutes' difference", () => {
    for (const waitingMinutes of [30, 32]) {
      expect(
        queueOrder({
          ...EMPTY,
          unassignedAgesMillis: [31 * MINUTE],
          waiting: [{ ageMillis: waitingMinutes * MINUTE, overdue: false }],
        }).slice(0, 2),
      ).toEqual(["unassigned", "waiting"]);
    }
  });

  it("keeps empty queues, at the end", () => {
    expect(queueOrder({ ...EMPTY, tasks: [{ ageMillis: 10 * MINUTE, overdue: false }] })).toEqual([
      "tasks",
      "unassigned",
      "waiting",
    ]);
    expect(queueOrder(EMPTY)).toEqual(["unassigned", "waiting", "tasks"]);
  });

  it("does not call unassigned work overdue, however old it is", () => {
    expect(
      queueOrder({
        ...EMPTY,
        unassignedAgesMillis: [40 * HOUR],
        tasks: [{ ageMillis: MINUTE, overdue: true }],
      })[0],
    ).toBe("tasks");
  });

  it("does not call a task with no due date late", () => {
    expect(
      queueOrder({
        ...EMPTY,
        unassignedAgesMillis: [MINUTE],
        tasks: [{ ageMillis: null, overdue: false }],
      })[0],
    ).toBe("unassigned");
  });

  it("treats four hours as the line between ordinary and too long", () => {
    expect(AGED_MILLIS).toBe(4 * HOUR);
    const leading = (ageMillis: number) =>
      queueOrder({
        ...EMPTY,
        unassignedAgesMillis: [MINUTE],
        waiting: [{ ageMillis, overdue: false }],
      })[0];
    expect(leading(AGED_MILLIS - MINUTE)).toBe("unassigned");
    expect(leading(AGED_MILLIS + MINUTE)).toBe("waiting");
  });
});
