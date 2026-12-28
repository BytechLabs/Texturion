/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/error";
import type { PhoneNumberSummary } from "@/lib/api/types";

import { KeptNumberRow } from "./kept-number-row";

const takeBack = vi.hoisted(() => ({
  isPending: false,
  error: null as Error | null,
  reset: vi.fn(),
  mutate: vi.fn(),
}));
vi.mock("@/lib/api/numbers", () => ({ useTakeBackNumber: () => takeBack }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));

const NUMBER = {
  id: "n-1",
  status: "released",
  country: "US",
  number_e164: "+14155550144",
  requested_area_code: null,
  created_at: "2026-07-01T00:00:00Z",
} satisfies PhoneNumberSummary;

beforeEach(() => {
  takeBack.error = null;
  vi.clearAllMocks();
});
afterEach(cleanup);

function open(comesBackOnHold = false) {
  const number = { ...NUMBER, comes_back_on_hold: comesBackOnHold };
  render(<KeptNumberRow number={number} until="2027-01-27T12:00:00Z" />);
  fireEvent.click(screen.getByRole("button", { name: /555-0144/ }));
}

it.each([
  ["active", "(415) 555-0144 is yours again."],
  ["suspended", "(415) 555-0144 is yours again, on hold."],
])("takes the number back, and says so when it is %s", (status, words) => {
  open();
  fireEvent.click(screen.getByRole("button", { name: "Take it back" }));
  const [[id, { onSuccess }]] = takeBack.mutate.mock.calls;
  expect(id).toBe("n-1");
  onSuccess({ ...NUMBER, status });
  expect(toast.success).toHaveBeenCalledWith(words);
});

it("says it comes back on hold only when it would", () => {
  open();
  expect(screen.getByRole("dialog").textContent).toContain("again right away");
  expect(screen.getByRole("dialog").textContent).not.toContain("on hold");
  cleanup();
  open(true);
  expect(screen.getByRole("dialog").textContent).toContain("it comes back on hold");
});

it("shows the server's reason when it can't", () => {
  takeBack.error = new ApiError("conflict", "This number went back to the phone company.", 409);
  open();
  expect(screen.getByRole("alert").textContent).toBe("This number went back to the phone company.");
});
