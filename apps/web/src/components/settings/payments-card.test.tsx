// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { PaymentsCard } from "./payments-card";

const viewer = vi.hoisted(() => ({ role: "owner" }));
const missing = vi.hoisted(() => ({ due: [] as string[], deadline: null as string | null }));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => viewer }));
vi.mock("@/lib/api/payments", () => ({
  usePayoutAccount: () => ({
    isLoading: false,
    isError: false,
    data: {
      readiness: "not_connected",
      // An app that stayed open still holds the owner's answer.
      action: "Set up payments",
      action_key: "payments.payoutActionConnect",
      requirements_due: missing.due,
      requirements_deadline: missing.deadline,
      charges_enabled: false,
    },
  }),
  useStartPayoutOnboarding: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useStripeDashboardLink: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

afterEach(cleanup);

it("gives the owner the button, and tells everybody else who can press it", () => {
  viewer.role = "owner";
  render(<PaymentsCard />);
  expect(screen.getAllByRole("button")).toHaveLength(1);
  cleanup();

  for (const role of ["admin", "bookkeeper"]) {
    viewer.role = role;
    render(<PaymentsCard />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Only the account owner can connect Stripe.", { exact: false })).toBeDefined();
    cleanup();
  }
});

it("says by when Stripe needs what is missing, while that day is still to come", () => {
  viewer.role = "owner";
  missing.due = ["external_account"];
  missing.deadline = new Date(Date.now() + 12 * 86_400_000).toISOString();
  render(<PaymentsCard />);
  expect(screen.getByText(/^Stripe needs this by \w{3} \d+, \d{4}:$/)).toBeDefined();
  cleanup();

  missing.deadline = new Date(Date.now() - 86_400_000).toISOString();
  render(<PaymentsCard />);
  expect(screen.getByText("Stripe still needs:")).toBeDefined();
});
