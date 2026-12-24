import { describe, expect, it } from "vitest";

import { isNarrowed, parseTaskSearchParams, serializeTaskState, toTaskFilters } from "./task-view-url";
import type { TaskPageState } from "./task-view-url";

const parse = (query: string) => parseTaskSearchParams(new URLSearchParams(query));

describe(parseTaskSearchParams, () => {
  it("reads everything the page can hold and drops the rest", () => {
    expect(parse("")).toEqual({});
    expect(parse("assignee=u1&done=1&q=roof&priority=high,urgent&tag=t1&view=board&sort=due")).toEqual({
      assignee: "u1",
      done: true,
      q: "roof",
      priority: ["urgent", "high"],
      tag: "t1",
    });
  });

  it("ignores a blank search and priorities no row shows", () => {
    expect(parse("q=%20%20&priority=low,bogus")).toEqual({});
  });
});

describe(serializeTaskState, () => {
  it("leaves the plain page without a query", () => {
    expect(serializeTaskState({})).toBe("");
    expect(serializeTaskState({ done: false, priority: [], q: " " })).toBe("");
  });

  it("is read back as it was written", () => {
    const states: TaskPageState[] = [
      { assignee: "me", done: true, q: "14 Birch", priority: ["urgent"], tag: "t1" },
      { unassigned: true },
    ];
    for (const state of states) expect(parse(serializeTaskState(state).slice(1))).toEqual(state);
  });
});

describe(toTaskFilters, () => {
  it("asks for everyone's work unless a person is chosen", () => {
    expect(toTaskFilters({}).assigned_user_id).toBe("all");
    expect(toTaskFilters({ assignee: "me" }).assigned_user_id).toBe("me");
    expect(toTaskFilters({ unassigned: true })).not.toHaveProperty("assigned_user_id");
    expect(toTaskFilters({ unassigned: true }).unassigned).toBe(true);
  });

  it("carries the search, priorities and tag", () => {
    expect(toTaskFilters({ q: " roof ", priority: ["high"], tag: "t1" })).toMatchObject({
      q: "roof",
      priority: ["high"],
      tag_id: "t1",
    });
  });
});

describe(isNarrowed, () => {
  it("does not count finished tasks as a filter", () => {
    expect(isNarrowed({ done: true })).toBe(false);
    expect(isNarrowed({ done: true, q: "roof" })).toBe(true);
    expect(isNarrowed({ unassigned: true })).toBe(true);
  });
});
