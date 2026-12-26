// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { CompanyView, MemberRole } from "@/lib/api/types";

import SettingUpPage from "./page";

const QUESTION = "How did you hear about us?";

const { mutate, wizard } = vi.hoisted(() => ({
  mutate: vi.fn(),
  wizard: { company: {}, role: "owner" } as { company: unknown; role: string },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/analytics/events", () => ({ trackCheckoutCompleted: vi.fn() }));

vi.mock("@/lib/api/onboarding", () => ({
  useConfirmCheckout: () => ({ mutateAsync: vi.fn() }),
  useOnboardingResendOtp: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useOnboardingVerifyOtp: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useOnboardingUpdateCompany: () => ({ mutate, isPending: false }),
}));

vi.mock("@/lib/api/porting", () => ({
  usePortRequestsForCompany: () => ({ data: { data: [] }, isPending: false }),
}));

vi.mock("./use-provisioning-events", () => ({ useProvisioningEvents: vi.fn() }));

vi.mock("../use-onboarding-state", () => ({
  useOnboardingState: () => ({
    status: "ready",
    company: wizard.company,
    companyId: "company-1",
    role: wizard.role,
    registration: null,
    snapshot: {
      company: wizard.company,
      registration: null,
      canManageRegistration: true,
      draft: {},
    },
  }),
}));

function renderPage(company: Partial<CompanyView>, role: MemberRole = "owner") {
  wizard.role = role;
  wizard.company = {
    country: "CA",
    us_texting_enabled: false,
    subscription_status: "active",
    signup_source: null,
    numbers: [],
    registration: { brand: null, campaign: null },
    ...company,
  };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SettingUpPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

it("asks the owner how they heard, and saves the one they tap", () => {
  renderPage({});
  expect(screen.getByRole("group", { name: QUESTION })).toBeInstanceOf(HTMLElement);
  fireEvent.click(screen.getByRole("button", { name: "Another business told me" }));
  expect(mutate.mock.calls[0][0]).toEqual({
    companyId: "company-1",
    signup_source: "another_business",
  });
});

it("does not ask again, or ask anyone else", () => {
  renderPage({ signup_source: "search" });
  expect(screen.queryByText(QUESTION)).toBeNull();
  cleanup();
  renderPage({}, "admin");
  expect(screen.queryByText(QUESTION)).toBeNull();
});

it("shows only the number to a Canadian business that owes no registration", () => {
  renderPage({});
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  expect(screen.getByRole("link", { name: "Open your inbox" }).dataset.variant).toBe("default");
});

it("fills the button of the step that needs them, and asks nothing else", () => {
  renderPage({ country: "US", us_texting_enabled: true });
  expect(screen.getByRole("link", { name: "Continue setup" }).dataset.variant).toBe("default");
  expect(screen.getByRole("link", { name: "Open your inbox" }).dataset.variant).toBe("outline");
  expect(screen.queryByText(QUESTION)).toBeNull();
});
