// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { keys } from "@/lib/api/keys";

import { useSaveBookings } from "./planner-data";
import type { BookingChange, PlannerWeek } from "./planner-data";

const { apiFetch, undoableToast } = vi.hoisted(() => ({ apiFetch: vi.fn(), undoableToast: vi.fn() }));

vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("@/components/ui/optimistic-undo", () => ({ undoableToast }));
vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "c-1",
  useActiveCompany: () => ({ companyId: "c-1", role: "owner", userId: "u1" }),
}));

const MONDAY = "2026-12-28";
const WEEK: PlannerWeek = { today: MONDAY, opens_on: MONDAY, days: [MONDAY], people: [], tasks: [], bookings: [], more_tasks: false };
const changed = (id: string): BookingChange => ({ save: [], remove: [id] });

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("offers Undo for each of two changes made quickly, one after the other", async () => {
  const answers: (() => void)[] = [];
  apiFetch.mockImplementation((_path: string, { body }: { body: BookingChange }) => new Promise((resolve) => {
    answers.push(() => { resolve({ week: WEEK, correction: null, text: null, repeated: false, undo: changed(`back ${body.remove.join(" ")}`) }); });
  }));
  const client = new QueryClient();
  client.setQueryData(keys.tasks.plannerWeek("c-1", MONDAY), WEEK);
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useSaveBookings(MONDAY), { wrapper });

  act(() => { result.current.save(changed("first"), "First moved."); });
  act(() => { result.current.save(changed("second"), "Second moved."); });
  await waitFor(() => expect(answers).toHaveLength(2));
  for (const answer of answers) answer();

  await waitFor(() => expect(undoableToast).toHaveBeenCalledTimes(2));
  expect(undoableToast.mock.calls.map(([notice]) => notice.message)).toEqual(["First moved.", "Second moved."]);
  undoableToast.mock.calls[0][0].onUndo();
  await waitFor(() => expect(apiFetch).toHaveBeenLastCalledWith("/v1/planner/bookings", expect.objectContaining({
    body: expect.objectContaining({ remove: ["back first"] }),
  })));
});
