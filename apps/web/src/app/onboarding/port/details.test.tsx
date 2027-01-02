// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import PortAddressPage from "./address/page";
import PortCarrierPage from "./carrier/page";

const { push, savePortDraft, company } = vi.hoisted(() => ({
  push: vi.fn(),
  savePortDraft: vi.fn(),
  company: { country: "US" },
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/analytics/events", () => ({
  trackOnboardingStepViewed: vi.fn(),
  trackOnboardingStepCompleted: vi.fn(),
}));
vi.mock("./use-port-wizard", () => ({
  usePortWizardGuard: () => ({
    ready: true,
    port: { phoneE164: "+15125550121", isWireless: true },
    onboarding: { status: "ready", company, snapshot: {}, savePortDraft },
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  company.country = "US";
});
afterEach(cleanup);

function fill(label: RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

/** What pressing Enter in a field does. */
function enter(label: RegExp) {
  fireEvent.submit(screen.getByLabelText<HTMLInputElement>(label).form!);
}

/** What is said about a field that is marked wrong. */
function saidAbout(label: RegExp) {
  const field = screen.getByLabelText(label);
  return field.getAttribute("aria-invalid") === "true"
    ? document.querySelector(`#${field.getAttribute("aria-describedby")}`)?.textContent
    : undefined;
}

it("marks every missing or wrong field in one press, with the cursor in the first", () => {
  render(<PortCarrierPage />);
  fill(/^Account holder/, "Harbour Painting");
  fill(/^Billing phone number/, "555 0100");
  enter(/^Account holder/);
  expect(document.activeElement).toBe(screen.getByLabelText(/^Authorized person/));
  expect(saidAbout(/^Account holder/)).toBeUndefined();
  expect(saidAbout(/^Authorized person/)).toBe("Enter the authorized person.");
  expect(saidAbout(/^Account number/)).toBe("Enter the account number.");
  expect(saidAbout(/^Billing phone number/)).toBe("Enter a 10-digit US or Canadian phone number.");
  expect(saidAbout(/^Transfer PIN/)).toBe("Enter the transfer PIN from your current carrier.");
  expect(push).not.toHaveBeenCalled();
  fill(/^Authorized person/, "Jo Painter");
  fill(/^Account number/, "1234");
  fill(/^Billing phone number/, "(512) 555-0100");
  fill(/^Transfer PIN/, "4321");
  enter(/^Transfer PIN/);
  expect(savePortDraft).toHaveBeenCalledWith(expect.objectContaining({ billingPhoneNumber: "+15125550100" }));
  expect(push).toHaveBeenCalledWith("/onboarding/port/address");
});

it("lets a Canadian mobile number through without a PIN", () => {
  company.country = "CA";
  render(<PortCarrierPage />);
  fill(/^Account holder/, "Harbour Painting");
  fill(/^Authorized person/, "Jo Painter");
  fill(/^Account number/, "1234");
  enter(/^Transfer PIN \(if you have one\)/);
  expect(savePortDraft).toHaveBeenCalledWith(expect.objectContaining({ pinPasscode: undefined }));
  expect(push).toHaveBeenCalledWith("/onboarding/port/address");
});

it("asks for a ZIP code phone companies can read", () => {
  render(<PortAddressPage />);
  fill(/^Street address/, "1 Main St");
  fill(/^City/, "Austin");
  fill(/^State/, "Texas");
  fill(/^ZIP code/, "7870");
  enter(/^City/);
  expect(document.activeElement).toBe(screen.getByLabelText(/^ZIP code/));
  expect(saidAbout(/^ZIP code/)).toBe("Enter a ZIP code with 5 digits.");
  fill(/^ZIP code/, "78701");
  enter(/^ZIP code/);
  expect(push).toHaveBeenCalledWith("/onboarding/port/timing");
});
