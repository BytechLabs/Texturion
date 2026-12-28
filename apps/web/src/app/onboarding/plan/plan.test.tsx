// @vitest-environment happy-dom

import { formatMoney, PLAN_PRICE_CENTS, US_REGISTRATION_FEE_CENTS } from "@loonext/shared";
import type { BillingCurrency } from "@loonext/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeTranslate } from "@/i18n/translate";
import { PLAN_PRICING } from "@/lib/api/types";
import type * as Porting from "@/lib/api/porting";
import type { CompanyView } from "@/lib/api/types";

import PlanStepPage from "./page";
import { planCards } from "./plans";

const CANCEL_ANY_TIME = "Cancel any time in Settings. Payments aren't refunded.";

const { update, wizard } = vi.hoisted(() => ({
  update: vi.fn(),
  wizard: { company: {}, currency: "usd", ports: [] } as {
    company: unknown;
    currency: string;
    ports: { status: string; phone_e164: string; allowed_actions?: string[] }[];
  },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/analytics/events", () => ({
  trackCheckoutStarted: vi.fn(),
  trackOnboardingStepViewed: vi.fn(),
  trackPlanBuilderViewed: vi.fn(),
  trackPlanModuleToggled: vi.fn(),
  trackPlanSelected: vi.fn(),
  trackPlanTierChanged: vi.fn(),
}));

vi.mock("@/lib/api/onboarding", () => ({
  useOnboardingCheckout: () => ({ mutateAsync: vi.fn() }),
  useOnboardingCheckoutCurrencies: () => ({
    data: { starter: wizard.currency, pro: wizard.currency },
    isError: false,
  }),
  useOnboardingUpdateCompany: () => ({ mutateAsync: update, isPending: false }),
}));

vi.mock("@/lib/api/porting", async (original) => ({
  ...(await original<typeof Porting>()),
  usePortRequestsForCompany: () => ({ data: { data: wizard.ports }, isPending: false }),
}));

vi.mock("../use-onboarding-state", () => ({
  useWizardStepGuard: () => ({
    ready: true,
    state: {
      status: "ready",
      draft: {},
      registration: null,
      company: wizard.company,
      companyId: "company-1",
      snapshot: {
        company: wizard.company,
        registration: null,
        canManageRegistration: true,
        draft: {},
      },
    },
  }),
}));

const US_COMPANY = {
  name: "Harbour Painting",
  country: "US",
  us_texting_enabled: true,
  requested_area_code: "512",
  chosen_number_e164: "+15125550121",
  subscription_status: "incomplete",
  registration_fee_paid_at: null,
  numbers: [],
  registration: { brand: null, campaign: null },
} satisfies Partial<CompanyView>;

const CANADIAN_COMPANY = {
  ...US_COMPANY,
  country: "CA",
  us_texting_enabled: false,
  requested_area_code: "416",
  chosen_number_e164: null,
} satisfies Partial<CompanyView>;

function renderPlan(company: Partial<CompanyView>, currency: BillingCurrency = "usd") {
  wizard.company = company;
  wizard.currency = currency;
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <PlanStepPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  wizard.ports = [];
  update.mockResolvedValue({});
});
afterEach(cleanup);

describe(planCards, () => {
  it("prices both plans in the workspace's currency, in both languages", () => {
    const currencies = { starter: "cad", pro: "cad" } as const;
    for (const locale of ["en", "fr-CA"] as const) {
      for (const plan of planCards(makeTranslate(locale), currencies, "cad")) {
        expect(plan.price).toBe(formatMoney(PLAN_PRICE_CENTS.cad[plan.id], "cad", "cad", locale));
      }
    }
  });

  it("labels a plan billed in USD for a Canadian workspace", () => {
    const cards = planCards(undefined, { starter: "cad", pro: "usd" }, "cad");
    expect(cards.map(({ price }) => price)).toEqual([
      formatMoney(PLAN_PRICE_CENTS.cad.starter, "cad", "cad"),
      formatMoney(PLAN_PRICE_CENTS.usd.pro, "usd", "cad"),
    ]);
  });

  it("says how many people and numbers each plan fits", () => {
    const { starter, pro } = PLAN_PRICING;
    expect(planCards().map(({ fits }) => fits)).toEqual([
      `Up to ${starter.seats} people, ${starter.numbers} phone number`,
      `Up to ${pro.seats} people, ${pro.numbers} phone numbers`,
    ]);
  });
});

/** What the row with this label comes to. */
function amount(label: string) {
  return screen.getByText(label).nextElementSibling?.textContent;
}

describe("the plan step", () => {
  it("shows a US business the fee it owes and how to stop under the button", () => {
    renderPlan(US_COMPANY);
    expect(amount("US registration, one time")).toBe(formatMoney(US_REGISTRATION_FEE_CENTS.usd, "usd", "usd"));
    expect(amount("Due today, before tax")).toBe(
      formatMoney(PLAN_PRICE_CENTS.usd.starter + US_REGISTRATION_FEE_CENTS.usd, "usd", "usd"),
    );
    fireEvent.click(screen.getByRole("radio", { name: /Pro/ }));
    expect(amount("Due today, before tax")).toBe(
      formatMoney(PLAN_PRICE_CENTS.usd.pro + US_REGISTRATION_FEE_CENTS.usd, "usd", "usd"),
    );
    expect(screen.queryByRole("switch")).toBeNull();
    const button = screen.getByRole("button", { name: "Continue to payment" });
    expect(button.nextElementSibling?.textContent).toBe(CANCEL_ANY_TIME);
  });

  it("lets a Canadian business add US texting, with its fee, and leaves it off", async () => {
    renderPlan(CANADIAN_COMPANY, "cad");
    const usTexting = screen.getByRole("switch", { name: /Text customers with US numbers/ });
    const fee = formatMoney(US_REGISTRATION_FEE_CENTS.cad, "cad", "cad");
    expect(usTexting.getAttribute("aria-checked")).toBe("false");
    expect(usTexting.closest("label")?.textContent).toContain(fee);
    expect(screen.queryByText("US registration, one time")).toBeNull();
    expect(amount("Due today, before tax")).toBe(formatMoney(PLAN_PRICE_CENTS.cad.starter, "cad", "cad"));
    fireEvent.click(usTexting);
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith({ companyId: "company-1", us_texting_enabled: true }),
    );
  });

  it("links to the number step for the number that can still change", () => {
    renderPlan(US_COMPANY);
    expect(screen.getByText("(512) 555-0121")).toBeInstanceOf(HTMLElement);
    expect(screen.getByRole("link", { name: "Change" }).getAttribute("href")).toBe("/onboarding/number");
  });

  it("offers no change for a moving number whose request can't be withdrawn", () => {
    wizard.ports = [
      { status: "cancelled", phone_e164: "+15125550100" },
      { status: "draft", phone_e164: "+15125550182" },
    ];
    renderPlan(US_COMPANY);
    expect(screen.getByText("Your business number").nextElementSibling?.textContent).toBe("(512) 555-0182");
    expect(screen.queryByRole("link", { name: "Change" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Back" })).toBeNull();
  });

  it("lets a moving number change while its request can be withdrawn", () => {
    wizard.ports = [{ status: "draft", phone_e164: "+15125550182", allowed_actions: ["cancel"] }];
    renderPlan(US_COMPANY);
    expect(screen.getByText("Your business number").nextElementSibling?.textContent).toBe("(512) 555-0182");
    expect(screen.getByRole("link", { name: "Change" }).getAttribute("href")).toBe("/onboarding/number");
  });

  it("offers nothing that is settled to someone coming back", () => {
    renderPlan({ ...US_COMPANY, subscription_status: "canceled" });
    expect(screen.queryByRole("link", { name: "Change" })).toBeNull();
    expect(screen.getByText(CANCEL_ANY_TIME)).toBeInstanceOf(HTMLElement);
  });

  it("remembers the plan while the number is changed", () => {
    const first = renderPlan(US_COMPANY);
    fireEvent.click(screen.getByRole("radio", { name: /Pro/ }));
    first.unmount();
    renderPlan(US_COMPANY);
    expect(screen.getByRole("radio", { name: /Pro/ }).getAttribute("aria-checked")).toBe("true");
  });

  it("gives no price per text (#121)", () => {
    const { container } = renderPlan(US_COMPANY);
    expect(container.textContent).not.toContain("¢");
  });
});
