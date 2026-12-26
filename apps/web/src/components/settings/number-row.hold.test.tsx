/**
 * @vitest-environment happy-dom
 *
 * #523: what a number on hold says when it is pressed, and what it offers first.
 */
import { canSeeSettingsSection, MEMBER_ROLES } from "@loonext/shared";
import { cleanup, fireEvent, render as mount, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PhoneNumberSummary } from "@/lib/api/types";

import type { NumberHoldState } from "./number-hold";

const state = vi.hoisted(() => ({ role: "owner", reinstate: vi.fn() }));

vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ role: state.role }),
}));
vi.mock("@/lib/api/billing", () => ({
  useHeldNumbers: vi.fn(),
  useReinstateHeldNumber: () => ({ isPending: false, mutate: state.reinstate }),
}));
vi.mock("./release-number-dialog", () => ({ ReleaseNumberDialog: () => null }));

const { NumberRow } = await import("./number-row");

const suspended = {
  id: "n2",
  status: "suspended",
  country: "US",
  number_e164: "+14155550102",
  requested_area_code: null,
  created_at: "2026-01-01T00:00:00Z",
} as unknown as PhoneNumberSummary;

/** Presses the number and returns what it opened. */
function open(hold: NumberHoldState | null | undefined): HTMLElement {
  cleanup();
  mount(
    <NumberRow number={suspended} hold={hold} subscriptionActive offersOwnSettings={false} />,
  );
  fireEvent.click(screen.getByRole("button", { name: /555-0102/ }));
  return screen.getByRole("dialog");
}

const priced = { cents: 500, currency: "usd" } as const;

beforeEach(() => {
  state.role = "owner";
  state.reinstate.mockClear();
});
afterEach(cleanup);

describe("why a number is on hold", () => {
  it("is the plan, and never the payment method, when the plan is too small", () => {
    const text = open({ kind: "over_allowance" }).textContent ?? "";
    expect(text).toContain("covers fewer numbers than you have");
    expect(text).toContain("still gets texts and calls");
    expect(text).not.toContain("payment");
  });

  it("is the payment, or the subscription that ended, when it is", () => {
    expect(open({ kind: "subscription_inactive", isCanceled: false }).textContent).toContain(
      "The last payment didn't go through.",
    );
    expect(open({ kind: "subscription_inactive", isCanceled: true }).textContent).toContain(
      "The subscription is canceled.",
    );
  });

  it("isn't guessed when it couldn't be found out", () => {
    for (const hold of [{ kind: "unknown" } as const, undefined, null]) {
      const text = open(hold).textContent ?? "";
      expect(text).toContain("still gets texts and calls");
      expect(text).not.toContain("payment");
      expect(text).not.toContain("covers fewer");
    }
  });
});

describe("getting a number back", () => {
  it("comes first, at its price, with giving the number up last", () => {
    const names = within(open({ kind: "over_allowance", buyBack: priced, canUpgrade: true }))
      .getAllByText(/Bring it back|Upgrade to Pro|Release/)
      .map((element) => element.textContent);
    expect(names).toEqual(["Bring it back for $5/mo", "Upgrade to Pro", "Release"]);
  });

  it("asks before it charges", () => {
    fireEvent.click(
      within(open({ kind: "over_allowance", buyBack: priced })).getByText("Bring it back for $5/mo"),
    );
    expect(state.reinstate).not.toHaveBeenCalled();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Add it for $5/mo" }));
    expect(state.reinstate.mock.calls[0]?.[0]).toMatchObject({ numberId: "n2" });
  });

  it("leads to billing when it can't be bought back here", () => {
    for (const hold of [
      { kind: "over_allowance" },
      { kind: "subscription_inactive" },
      { kind: "unknown" },
    ] satisfies NumberHoldState[]) {
      const link = within(open(hold)).getByRole("link", { name: "See how to bring it back" });
      expect(link.getAttribute("href")).toMatch(/^\/settings\/billing/);
    }
  });

  it("is somebody else's to do for a member", () => {
    state.role = "member";
    const dialog = open({ kind: "unknown" });
    expect(dialog.textContent).toContain("Ask an owner or admin");
    expect(within(dialog).queryByRole("link")).toBeNull();
  });

  it("is reachable for every role that sees this page", () => {
    const readers = MEMBER_ROLES.filter((role) => canSeeSettingsSection("numbers", role));
    expect(readers.length).toBeGreaterThan(0);
    for (const role of readers) {
      expect(canSeeSettingsSection("billing", role), role).toBe(true);
    }
  });
});
