// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { CompanyView } from "@/lib/api/types";

import PortNumberPage from "./page";

const { push, check, update } = vi.hoisted(() => ({
  push: vi.fn(),
  check: vi.fn(),
  update: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/analytics/events", () => ({
  trackOnboardingStepViewed: vi.fn(),
  trackOnboardingStepCompleted: vi.fn(),
}));
vi.mock("@/lib/api/companies", () => ({ useCreateCompany: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/lib/api/onboarding", () => ({
  useOnboardingUpdateCompany: () => ({ mutateAsync: update }),
}));
vi.mock("./port-shared", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  apiFetchCheck: check,
}));
vi.mock("./use-port-wizard", () => {
  const company = {
    country: "US",
    us_texting_enabled: true,
    chosen_number_e164: "+15125550121",
  } satisfies Partial<CompanyView>;
  return {
    usePortWizardGuard: () => ({
      ready: true,
      port: {},
      onboarding: {
        status: "ready",
        company,
        companyId: "company-1",
        draft: { name: "Harbour Painting", mode: "port" },
        snapshot: { company },
        savePortDraft: vi.fn(),
      },
    }),
  };
});

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

function tryNumber(number: string) {
  fireEvent.change(screen.getByLabelText("Your business number"), { target: { value: number } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
}

function renderStep() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PortNumberPage />
    </QueryClientProvider>,
  );
}

it("offers only a new number once the carrier says no, until another is typed", async () => {
  check.mockResolvedValue({ portable: false, is_wireless: false, reason: "The carrier doesn't release it." });
  renderStep();
  expect(screen.getByText(/free to bring over/)).toBeInstanceOf(HTMLElement);
  tryNumber("416 555 0182");
  const refusal = await screen.findByRole("alert");
  expect(refusal.textContent).toBe("We can't transfer this number: The carrier doesn't release it.");
  expect(screen.getByRole("link", { name: "Get a new number instead" }).dataset.variant).toBe("default");
  expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
  expect(screen.queryByText(/free to bring over/)).toBeNull();
  expect(update).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Your business number"), { target: { value: "416" } });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole("button", { name: "Continue" })).toBeInstanceOf(HTMLElement);
});

it("moves the workspace to the country of the number they bring", async () => {
  check.mockResolvedValue({ portable: true, is_wireless: false, reason: null });
  renderStep();
  tryNumber("416 555 0182");
  await waitFor(() => expect(push).toHaveBeenCalledWith("/onboarding/port/carrier"));
  expect(update).toHaveBeenCalledWith({
    companyId: "company-1",
    country: "CA",
    requested_area_code: "416",
    chosen_number_e164: null,
    us_texting_enabled: false,
  });
});
