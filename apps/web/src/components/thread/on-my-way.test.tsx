/**
 * @vitest-environment happy-dom
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useTasks } from "@/lib/api/tasks";
import type { Task } from "@/lib/api/types";

import { OnMyWay } from "./on-my-way";

vi.mock("@/lib/api/tasks", () => ({ useTasks: vi.fn() }));
vi.mock("@/lib/api/companies", () => ({ useCompany: () => ({ data: undefined }) }));
vi.mock("@/lib/api/messages", () => ({ useSendMessage: () => ({ isPending: false, mutateAsync: vi.fn() }) }));

function open(task: Partial<Task>) {
  vi.mocked(useTasks).mockReturnValue({ data: { pages: [{ data: [task] }] } } as never);
  render(<OnMyWay conversationId="ana" />);
  return screen.queryByRole("button", { name: "On my way" });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 24, 8));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("on my way", () => {
  it.each([
    ["a visit booked for today", { scheduled_at: new Date(2026, 11, 24, 13).toISOString() }, true],
    ["work due today at a time", { due_at: new Date(2026, 11, 24, 13).toISOString() }, true],
    ["work due today at any time", { due_on: "2026-12-24" }, true],
    ["a visit booked for tomorrow", { scheduled_at: new Date(2026, 11, 25, 9).toISOString(), due_on: "2026-12-24" }, false],
    ["work with no date", {}, false],
  ])("is offered only on the day: %s", (_case, task, offered) => {
    expect(open(task) !== null).toBe(offered);
  });
});
