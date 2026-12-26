// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { trackOnboardingStepViewed } from "@/lib/analytics/events";

import CompanyNamePage from "./page";

const { push, saveDraft, draft } = vi.hoisted(() => ({
  push: vi.fn(),
  saveDraft: vi.fn(),
  draft: { name: undefined as string | undefined },
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

vi.mock("@/lib/analytics/events", () => ({
  trackOnboardingStepCompleted: vi.fn(),
  trackOnboardingStepViewed: vi.fn(),
}));

vi.mock("../use-onboarding-state", () => ({
  useWizardStepGuard: () => ({
    ready: true,
    state: {
      status: "ready",
      draft,
      snapshot: { company: null, registration: null, canManageRegistration: false, draft },
      saveDraft,
    },
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  draft.name = undefined;
});
afterEach(cleanup);

it("asks one thing", () => {
  render(<CompanyNamePage />);
  expect(screen.getAllByRole("textbox")).toHaveLength(1);
  expect(screen.queryByRole("radio")).toBeNull();
  expect(trackOnboardingStepViewed).toHaveBeenCalledExactlyOnceWith("name");
});

it("keeps the name and moves on", async () => {
  render(<CompanyNamePage />);
  fireEvent.change(screen.getByLabelText("Business name"), { target: { value: " Mike's Plumbing " } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await waitFor(() => expect(push).toHaveBeenCalledWith("/onboarding/number"));
  expect(saveDraft).toHaveBeenCalledWith({ name: "Mike's Plumbing" });
});

it("starts from the name already given", () => {
  draft.name = "Harbour Painting";
  render(<CompanyNamePage />);
  expect(screen.getByDisplayValue("Harbour Painting")).toBeInstanceOf(HTMLElement);
});

it("says what is missing instead of moving on", async () => {
  render(<CompanyNamePage />);
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await expect(screen.findByText("Enter your business name.")).resolves.toBeInstanceOf(HTMLElement);
  expect(push).not.toHaveBeenCalled();
});
