// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/i18n/provider";
import type * as Porting from "@/lib/api/porting";
import type { CompanyView } from "@/lib/api/types";

import NumberStepPage from "./page";

const { push, saveDraft, create, update, wizard, withdraw, local } = vi.hoisted(() => ({
  push: vi.fn(),
  saveDraft: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  wizard: { company: null, ports: [] } as { company: unknown; ports: unknown[] },
  withdraw: vi.fn(),
  local: { areaCode: null as string | null },
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

vi.mock("@/lib/analytics/events", () => ({
  trackOnboardingStepViewed: vi.fn(),
  trackOnboardingStepCompleted: vi.fn(),
}));

vi.mock("@/lib/api/companies", () => ({
  useCreateCompany: () => ({ mutateAsync: create }),
}));

vi.mock("@/lib/api/onboarding", () => ({
  useOnboardingUpdateCompany: () => ({ mutateAsync: update }),
}));

vi.mock("@/lib/api/porting", async (original) => ({
  ...(await original<typeof Porting>()),
  usePortRequestsForCompany: () => ({ data: { data: wizard.ports }, isLoading: false }),
  useWithdrawPortForCompany: () => ({ mutateAsync: withdraw }),
}));

vi.mock("@/lib/api/numbers", () => ({
  useLocalAreaCode: () => ({ data: local.areaCode, isLoading: false }),
  useAvailableNumbers: ({ country }: { country: "US" | "CA" }) => ({
    data:
      country === "CA"
        ? { data: [], masked: true, best_effort_exhausted: false }
        : {
            data: [{ phone_number: "+15125550121", region: "Austin", features: ["sms"] }],
            masked: false,
            best_effort_exhausted: false,
          },
    isLoading: false,
    isError: false,
  }),
}));

vi.mock("../use-onboarding-state", () => ({
  useWizardStepGuard: () => {
    const draft = { name: "Test Plumbing" };
    const { company } = wizard;
    return {
      ready: true,
      state: {
        status: "ready",
        draft,
        company,
        companyId: company ? "company-1" : null,
        snapshot: { company, registration: null, canManageRegistration: false, draft },
        saveDraft,
        clearDraft: vi.fn(),
      },
    };
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  wizard.company = null;
  wizard.ports = [];
  local.areaCode = null;
  create.mockResolvedValue({ id: "company-1" });
  update.mockResolvedValue({});
});
afterEach(cleanup);

function renderStep(locale = "en") {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LocaleProvider userLocale={locale}>
        <NumberStepPage />
      </LocaleProvider>
    </QueryClientProvider>,
  );
}

function chooseAreaCode(code: string) {
  fireEvent.change(screen.getByLabelText("City or area code"), { target: { value: code } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
}

it.each([
  ["en", "Loonext can't place emergency calls. Use your phone to dial 911."],
  ["fr-CA", "Loonext ne peut pas passer d’appels d’urgence. Composez le 911 sur votre téléphone."],
])("shows the emergency number during signup in %s", (locale, warning) => {
  renderStep(locale);
  expect(screen.getByText(warning)).toBeInstanceOf(HTMLElement);
});

describe("the area code decides the country", () => {
  it("creates a US workspace with the exact number", async () => {
    renderStep();
    chooseAreaCode("512");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/onboarding/plan"));
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Test Plumbing",
        country: "US",
        requested_area_code: "512",
        chosen_number_e164: "+15125550121",
        us_texting_enabled: true,
      }),
    );
  });

  it("creates a Canadian workspace without the US registration fee", async () => {
    renderStep();
    chooseAreaCode("416");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/onboarding/plan"));
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        country: "CA",
        requested_area_code: "416",
        us_texting_enabled: false,
      }),
    );
    expect(create.mock.calls[0][0]).not.toHaveProperty("chosen_number_e164");
  });

  it("keeps a Canadian workspace's US texting when it changes number", async () => {
    wizard.company = {
      country: "CA",
      us_texting_enabled: true,
      requested_area_code: "604",
      chosen_number_e164: null,
      subscription_status: "incomplete",
    } satisfies Partial<CompanyView>;
    renderStep();
    chooseAreaCode("416");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/onboarding/plan"));
    expect(update).toHaveBeenCalledWith({
      companyId: "company-1",
      country: "CA",
      requested_area_code: "416",
      chosen_number_e164: null,
      us_texting_enabled: true,
    });
  });
});

it("withdraws the move that a new number replaces", async () => {
  wizard.company = {
    country: "US",
    requested_area_code: "512",
    chosen_number_e164: null,
    subscription_status: "incomplete",
  } satisfies Partial<CompanyView>;
  wizard.ports = [{ id: "port-0", status: "cancelled" }, { id: "port-1", status: "draft" }];
  renderStep();
  chooseAreaCode("512");
  await waitFor(() => expect(push).toHaveBeenCalledWith("/onboarding/plan"));
  expect(withdraw).toHaveBeenCalledExactlyOnceWith({ companyId: "company-1", portId: "port-1" });
});

it("asks for a pick before moving on", () => {
  renderStep();
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(screen.getByRole("alert").textContent).toBe("Pick a number to continue.");
  expect(create).not.toHaveBeenCalled();
});

it("takes someone bringing a number straight to the transfer", () => {
  renderStep();
  fireEvent.click(screen.getByRole("button", { name: "Use the number I already have" }));
  expect(saveDraft).toHaveBeenCalledWith({ mode: "port" });
  expect(push).toHaveBeenCalledWith("/onboarding/port");
});

it("offers the same in Canada, where there are no digits to search", () => {
  local.areaCode = "416";
  renderStep();
  expect(screen.queryByRole("button", { name: "Search by digits" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Use the number I already have" }));
  expect(push).toHaveBeenCalledWith("/onboarding/port");
});

it("still offers it to someone who comes back from the plan", () => {
  wizard.company = {
    name: "Test Plumbing",
    country: "US",
    requested_area_code: "512",
    chosen_number_e164: "+15125550121",
    subscription_status: "incomplete",
  } satisfies Partial<CompanyView>;
  renderStep();
  fireEvent.click(screen.getByRole("button", { name: "Use the number I already have" }));
  expect(saveDraft).toHaveBeenCalledWith({ mode: "port", name: "Test Plumbing" });
});

it("starts at the local area code, so nothing has to be typed", async () => {
  local.areaCode = "512";
  renderStep();
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await waitFor(() => expect(create).toHaveBeenCalledWith(
    expect.objectContaining({ requested_area_code: "512", chosen_number_e164: "+15125550121" }),
  ));
});
