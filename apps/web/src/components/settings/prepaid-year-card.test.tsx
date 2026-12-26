// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/error";

import { PrepaidYearCard, prepaidYearFigures } from "./prepaid-year-card";

const api = vi.hoisted(() => ({ fetch: vi.fn() }));
const address = vi.hoisted(() => ({ search: "" }));

vi.mock("@/lib/api/client", () => ({ apiFetch: api.fetch }));
vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => "co_1" }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(address.search),
}));

/** Amounts that are in no price list, so they can only come from the answer. */
const OFFER = {
  eligible: true,
  reason: null,
  price_cents: 41_700,
  monthly_cents: 4450,
  currency: "cad",
  months: 12,
  open: null,
};
const YEAR = {
  plan: "starter",
  amount_cents: 28_900,
  currency: "usd",
  granted_through: "2027-03-04T12:00:00.000Z",
  conversion: null,
};

beforeEach(() => {
  vi.useFakeTimers();
  api.fetch.mockReset().mockResolvedValue(OFFER);
  address.search = "";
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

async function show(canBuy = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { container } = render(
    <QueryClientProvider client={client}><PrepaidYearCard canBuy={canBuy} /></QueryClientProvider>,
  );
  await wait(0);
  return container;
}

it("sets the year against the same months, in the workspace's own money", async () => {
  await show();
  expect(
    screen.getByText(
      "Pay $417 now instead of $534 over 12 months. That's about $1.14 a day, and you save $117.",
    ),
  ).toBeInstanceOf(Element);
  expect(screen.getByRole("button").textContent).toBe("Pay $417");
});

it("works out Starter and Pro in both currencies", () => {
  expect(prepaidYearFigures(29_000, 2900, 12)).toEqual({ monthlyTotalCents: 34_800, savingCents: 5800, perDayCents: 79 });
  expect(prepaidYearFigures(79_000, 7900, 12)).toEqual({ monthlyTotalCents: 94_800, savingCents: 15_800, perDayCents: 216 });
  expect(prepaidYearFigures(39_000, 3900, 12)).toEqual({ monthlyTotalCents: 46_800, savingCents: 7800, perDayCents: 107 });
});

it.each([
  ["the server says no", { eligible: false }],
  ["there is no price in their currency", { eligible: false, price_cents: null }],
  ["there is nothing to compare it with", { monthly_cents: null }],
  ["the year saves nothing", { price_cents: 53_400 }],
])("offers nothing when %s", async (_why, change) => {
  api.fetch.mockResolvedValue({ ...OFFER, ...change });
  expect((await show()).textContent).toBe("");
});

it("offers no year on a plan that is ending", async () => {
  expect((await show(false)).textContent).toBe("");
});

it("shows nothing when the offer can't be read", async () => {
  api.fetch.mockRejectedValue(new Error("offline"));
  expect((await show()).textContent).toBe("");
});

it("says until when a paid year runs, and offers no second one", async () => {
  api.fetch.mockResolvedValue({ ...OFFER, eligible: false, open: YEAR });
  await show(false);
  expect(screen.getByRole("heading").textContent).toBe("Your plan is paid until March 4, 2027");
  expect(screen.queryByRole("button")).toBeNull();
});

it("waits for the year to start after paying, without asking for the money again", async () => {
  address.search = "prepay=success";
  await show();
  expect(screen.getByRole("status").textContent).toBe(
    "We got your payment. Your plan updates in a moment.",
  );
  expect(screen.queryByRole("button")).toBeNull();

  api.fetch.mockResolvedValue({ ...OFFER, eligible: false, open: YEAR });
  await wait(2500);
  expect(screen.getByRole("heading").textContent).toBe("Your plan is paid until March 4, 2027");
  const reads = api.fetch.mock.calls.length;
  await wait(10_000);
  expect(api.fetch).toHaveBeenCalledTimes(reads);
});

it("stops asking after a minute", async () => {
  address.search = "prepay=success";
  await show();
  await wait(120_000);
  expect(api.fetch).toHaveBeenCalledTimes(30);
});

it("says why the payment page did not open", async () => {
  await show();
  api.fetch.mockRejectedValue(new ApiError("conflict", "You have a plan change waiting.", 409));
  fireEvent.click(screen.getByRole("button"));
  await wait(0);
  expect(screen.getByRole("alert").textContent).toBe("You have a plan change waiting.");
});
