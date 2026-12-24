import { describe, expect, it } from "vitest";

import { taskListKeyFilters, taskSearchParams } from "./task-params";
import { toTaskFilters } from "@/components/tasks/task-view-url";
import type { TaskPageState } from "@/components/tasks/task-view-url";

function query(state: TaskPageState): URLSearchParams {
  const sent = Object.entries(taskSearchParams(toTaskFilters(state), undefined))
    .flatMap(([key, value]) => (value === undefined ? [] : [[key, String(value)]]));
  return new URLSearchParams(sent);
}

describe("what the Tasks page asks for", () => {
  it("is everyone's work when nothing is chosen", () => {
    expect(query({}).toString()).toBe("assigned_user_id=all");
  });

  it("is one person's, or nobody's", () => {
    expect(query({ assignee: "u5" }).toString()).toBe("assigned_user_id=u5");
    expect(query({ unassigned: true }).toString()).toBe("unassigned=true");
  });

  it("narrows by search, priority and tag", () => {
    const sent = query({ q: "roof", priority: ["urgent", "high"], tag: "tag-1" });
    expect(sent.get("q")).toBe("roof");
    expect(sent.get("priority")).toBe("urgent,high");
    expect(sent.get("tag_id")).toBe("tag-1");
  });
});

describe("the page size", () => {
  it("is sent when asked for and left to the route otherwise", () => {
    expect(taskSearchParams({ status: "open", limit: 100 }, "c1")).toMatchObject({
      limit: 100,
      cursor: "c1",
    });
    expect(taskSearchParams({ status: "open" }, undefined).limit).toBeUndefined();
  });
});

describe("taskListKeyFilters: equal requests share one cache entry", () => {
  it("drops what the request never sends", () => {
    expect(
      taskListKeyFilters({
        assigned_user_id: "me",
        status: undefined,
        unassigned: false,
        priority: [],
      }),
    ).toEqual({ assigned_user_id: "me" });
  });

  it("keeps every value that changes the answer, the page size included", () => {
    const request = {
      assigned_user_id: "all",
      status: "done" as const,
      priority: ["urgent" as const],
      limit: 1,
    };
    expect(taskListKeyFilters(request)).toEqual(request);
  });
});
