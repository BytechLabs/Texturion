/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CompanyView, RegistrationRow, RegistrationState } from "@/lib/api/types";
import {
  ApprovedRegistrationRow,
  isRegistrationUnfinished,
  RegistrationSection,
} from "./registration-section";

const { state, verify, resend } = vi.hoisted(() => ({
  state: { role: "owner", registration: null as unknown },
  verify: vi.fn(),
  resend: vi.fn(),
}));

vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => ({ role: state.role }) }));
vi.mock("@/lib/api/registration", () => ({
  useRegistration: () => ({ isPending: false, isError: false, data: state.registration }),
  useVerifyRegistrationOtp: () => ({ isPending: false, mutate: verify }),
  useResendRegistrationOtp: () => ({ isPending: false, mutate: resend }),
  useEnableUsTexting: () => ({ isPending: false, mutate: vi.fn() }),
}));
vi.mock("@/components/settings/registration-fix-form", () => ({
  RegistrationFixForm: () => <div>the texts</div>,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const company = { country: "US", us_texting_enabled: true } as CompanyView;

function row(over: Partial<RegistrationRow>): RegistrationRow {
  return {
    status: "approved",
    sole_proprietor: false,
    submitted_at: "2026-11-20T12:00:00Z",
    approved_at: "2026-11-22T12:00:00Z",
    deactivated_at: null,
    rejection_reason: null,
    allowed_actions: ["edit"],
    data: { mobilePhone: "+14155550107" },
    ...over,
  } as RegistrationRow;
}

/** A sole proprietor's business is sent, and the carriers texted a code to their mobile. */
const waitingForCode: RegistrationState = {
  brand: row({ status: "submitted", sole_proprietor: true, approved_at: null }),
  campaign: row({ status: "draft", approved_at: null }),
} as RegistrationState;

beforeEach(() => {
  state.role = "owner";
  state.registration = waitingForCode;
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("a registration that waits for the code", () => {
  it("shows the code box and nothing else", () => {
    render(<RegistrationSection company={company} />);
    expect(screen.getByLabelText("Enter the code we texted to (415) 555-0107.")).toBeInstanceOf(
      Element,
    );
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Verify",
      "Send a new code",
    ]);
    expect(screen.queryByText("Carrier review")).toBeNull();
    expect(screen.queryByText("the texts")).toBeNull();
  });

  it("checks the code is whole before it sends it", () => {
    render(<RegistrationSection company={company} />);
    const box = screen.getByRole("textbox");
    fireEvent.change(box, { target: { value: "12 34" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    expect(screen.getByRole("alert").textContent).toBe("Enter the 6-digit code from the text.");
    fireEvent.change(box, { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    expect(verify.mock.calls.map(([code]) => code)).toEqual(["123456"]);
  });

  it("shows where it stands to somebody who can't enter the code", () => {
    state.role = "member";
    render(<RegistrationSection company={company} />);
    expect(screen.getByText("Carrier review")).toBeInstanceOf(Element);
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});

describe("an approved registration", () => {
  it("is one line with nothing to press", () => {
    state.registration = { brand: row({}), campaign: row({}) };
    const { container } = render(<ApprovedRegistrationRow />);
    expect(container.textContent).toBe("US texting registrationApproved Nov 22, 2026");
    expect(screen.queryByRole("button")).toBeNull();
    expect(isRegistrationUnfinished(company, state.registration as RegistrationState)).toBe(false);
  });
});
