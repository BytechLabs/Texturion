/** @vitest-environment happy-dom */
/** What somebody pressed didn't happen: they are told, and the screen shows how things really are. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useTaskReschedule } from "@/components/tasks/use-task-mutations";

import { useSnoozeConversation, useUnsnoozeConversation } from "./conversations";
import { ApiError } from "./error";
import { keys } from "./keys";
import { useSetMessageDone, useSetMessagePinned } from "./messages";
import { scheduledKeys, useCancelScheduledMessage } from "./scheduled-messages";

const { apiFetch, toast } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  toast: { error: vi.fn(), success: vi.fn(), custom: vi.fn() },
}));

vi.mock("./client", () => ({ apiFetch }));
vi.mock("sonner", () => ({ toast }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "co-1",
  useActiveCompany: () => ({ companyId: "co-1", userId: "u-1", role: "owner" }),
}));

const CONVERSATION = "conv-1";
const REFUSED = new ApiError("not_found", "That message was deleted.", 404);

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** Whether what is cached under `key` will be read again. */
const isStale = (key: readonly unknown[]) => client.getQueryState(key)?.isInvalidated;

/** Presses it, answers, and waits until that has been handled. */
async function run<Input>(
  useHook: () => { mutate: (input: Input) => void; isPending: boolean; isIdle: boolean },
  input: Input,
  answer: Error | object | undefined,
) {
  if (answer instanceof Error) apiFetch.mockRejectedValueOnce(answer);
  else apiFetch.mockResolvedValueOnce(answer);
  const { result } = renderHook(useHook, { wrapper });
  act(() => result.current.mutate(input));
  await waitFor(() => expect(result.current.isIdle || result.current.isPending).toBe(false));
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Don't send, on a scheduled text", () => {
  it("says it failed and reads the list again, because the text still goes out", async () => {
    const list = scheduledKeys.thread("co-1", CONVERSATION);
    client.setQueryData(list, { scheduled_messages: [{ id: "sm-1" }] });
    await run(useCancelScheduledMessage, "sm-1", new Error("Network lost"));
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("That scheduled text could not be updated. Try again.");
    expect(isStale(list)).toBe(true);
  });
});

describe("a reminder", () => {
  const inbox = keys.conversations.list("co-1", {});
  const pinned = [...keys.conversations.pinnedRoot("co-1"), "list"];
  const detail = keys.conversations.detail("co-1", CONVERSATION);

  beforeEach(() => {
    // The inbox doesn't hold it: a conversation with a reminder has left it.
    client.setQueryData(inbox, { pages: [{ data: [], next_cursor: null }], pageParams: [undefined] });
    client.setQueryData(pinned, { data: [] });
    client.setQueryData(detail, { id: CONVERSATION, snoozed_until: new Date(Date.now() + 3 * 86_400_000).toISOString() });
  });

  it("brings the conversation back to the inbox when it is cancelled", async () => {
    await run(useUnsnoozeConversation, CONVERSATION, undefined);
    expect(isStale(inbox)).toBe(true);
    expect(isStale(pinned)).toBe(true);
    expect(client.getQueryData(detail)).toMatchObject({ snoozed_until: null });
    expect(isStale(detail)).toBe(false);
  });

  it("stays in the header when cancelling it failed", async () => {
    await run(useUnsnoozeConversation, CONVERSATION, REFUSED);
    expect(isStale(detail)).toBe(true);
    expect(isStale(inbox)).toBe(true);
  });

  it("leaves the header when setting it failed", async () => {
    await run(useSnoozeConversation, { conversationId: CONVERSATION, until: "2026-12-30T14:00:00Z" }, REFUSED);
    expect(isStale(detail)).toBe(true);
    expect(isStale(inbox)).toBe(true);
  });
});

describe("a message", () => {
  it.each([
    ["marked done", () => useSetMessageDone(CONVERSATION), { messageId: "m-1", done: true }, "Couldn't save that. Try again."],
    ["pinned", () => useSetMessagePinned(CONVERSATION), { messageId: "m-1", pinned: true }, "Couldn't update pin."],
  ] as [string, () => ReturnType<typeof useSetMessageDone>, { messageId: string; done: boolean }, string][])(
    "says so when it couldn't be %s, and why when the server knows",
    async (_name, useHook, input, offline) => {
      await run(useHook, input, REFUSED);
      expect(toast.error).toHaveBeenCalledExactlyOnceWith("That message was deleted.");
      toast.error.mockClear();
      await run(useHook, input, new Error("Failed to fetch"));
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(offline);
    },
  );
});

describe("a task moved to another day", () => {
  it("shows its new day when it is opened again", async () => {
    const task = keys.tasks.detail("co-1", "t-1");
    const week = keys.tasks.plannerWeek("co-1", "2026-12-28");
    client.setQueryData(task, { id: "t-1", due_on: "2026-12-28" });
    client.setQueryData(week, {});
    await run(
      useTaskReschedule,
      { taskId: "t-1", conversationId: CONVERSATION, due_on: "2026-12-30" },
      { id: "t-1", due_on: "2026-12-30" },
    );
    expect(isStale(task)).toBe(true);
    expect(isStale(week)).toBe(true);
  });
});
