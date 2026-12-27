// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/i18n/provider";
import { keys } from "@/lib/api/keys";
import type { MoneyBack } from "@/lib/api/types";

const { apiFetch, toastError } = vi.hoisted(() => ({ apiFetch: vi.fn(), toastError: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => "company-1" }));
vi.mock("sonner", () => ({ toast: { error: toastError, success: vi.fn() } }));

const { MoneyBackCard } = await import("./money-back-card");

const OPEN: MoneyBack = { until: "2026-03-31T12:00:00.000Z", asked_at: null };

function show(moneyBack: MoneyBack) {
  const client = new QueryClient();
  client.setQueryData(keys.company("company-1"), { id: "company-1", money_back: moneyBack });
  render(
    <QueryClientProvider client={client}>
      <LocaleProvider userLocale="en">
        <MoneyBackCard moneyBack={moneyBack} />
      </LocaleProvider>
    </QueryClientProvider>,
  );
  return client;
}

/** The card's own button, then the same words on the confirmation. */
function askAndConfirm() {
  fireEvent.click(screen.getByRole("button", { name: "Get my money back" }));
  expect(apiFetch).not.toHaveBeenCalled();
  const dialog = screen.getByRole("dialog");
  const confirm = [...dialog.querySelectorAll("button")].find((b) => b.textContent === "Get my money back");
  fireEvent.click(confirm!);
}

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("the money-back card", () => {
  it("says how long it lasts, asks once, and remembers the answer", async () => {
    const asked: MoneyBack = { ...OPEN, asked_at: "2026-03-10T12:00:00.000Z" };
    apiFetch.mockResolvedValue({ money_back: asked });
    const client = show(OPEN);
    expect(document.body.textContent).toContain("Until March 31, 2026");
    askAndConfirm();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(apiFetch).toHaveBeenCalledExactlyOnceWith("/v1/billing/money-back", {
      method: "POST",
      companyId: "company-1",
    });
    expect(client.getQueryData(keys.company("company-1"))).toEqual({ id: "company-1", money_back: asked });
  });

  it("keeps the question open when it did not go through", async () => {
    apiFetch.mockRejectedValue(new Error("offline"));
    show(OPEN);
    askAndConfirm();
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("That didn't go through. Try again."));
    expect(screen.getByRole("dialog").isConnected).toBe(true);
  });

  it("says when it was asked for, with nothing left to press", () => {
    show({ ...OPEN, asked_at: "2026-03-10T12:00:00.000Z" });
    expect(document.body.textContent).toContain("You asked for your money back on March 10, 2026.");
    expect(screen.queryByRole("button")).toBeNull();
  });
});
