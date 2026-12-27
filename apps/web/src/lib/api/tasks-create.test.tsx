/**
 * @vitest-environment happy-dom
 *
 * Create pressed again after an answer that never came is the same press, so it
 * carries the same key and the server answers with the task it already made.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "./error";
import { useCreateTask } from "./tasks";

const { apiFetch } = vi.hoisted(() => ({
  apiFetch: vi.fn<(path: string, options: { idempotencyKey?: string }) => Promise<unknown>>(),
}));

vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => "c-1" }));
vi.mock("./client", () => ({ apiFetch }));

const LOST = new TypeError("Failed to fetch");
const TASK = { id: "t-1", conversation_id: null };

/** Presses Create once for each title, in one open form, and gives the key each press carried. */
async function keysFor(...titles: string[]) {
  const client = new QueryClient();
  const { result } = renderHook(() => useCreateTask("v-1"), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  for (const title of titles) {
    // oxlint-disable-next-line no-await-in-loop -- One press follows the other.
    await act(() => result.current.mutateAsync({ title }).catch(() => {}));
  }
  return apiFetch.mock.calls.map(([, options]) => options.idempotencyKey);
}

beforeEach(() => {
  apiFetch.mockReset();
});

describe("the key a new task is sent with", () => {
  it("is kept until an answer comes, then a new one is made", async () => {
    apiFetch.mockRejectedValueOnce(LOST).mockResolvedValue(TASK);
    const [first, again, next] = await keysFor("Fix the sink", "Fix the sink", "Fix the sink");
    expect(first).toMatch(/^[\da-f-]{36}$/);
    expect(again).toBe(first);
    expect(next).not.toBe(first);
  });

  it("changes with what the form says", async () => {
    apiFetch.mockRejectedValue(LOST);
    const [first, edited] = await keysFor("Fix the sink", "Fix the tap");
    expect(edited).not.toBe(first);
  });

  it("is dropped once the server turns it down", async () => {
    apiFetch.mockRejectedValue(new ApiError("conflict", "Idempotency-Key was already used for something else.", 409));
    const [first, again] = await keysFor("Fix the sink", "Fix the sink");
    expect(again).not.toBe(first);
  });
});
