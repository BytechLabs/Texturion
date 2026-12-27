/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CompanyView, RegistrationRow, RegistrationState } from "@/lib/api/types";
import {
  ApprovedRegistrationRow,
  isRegistrationUnfinished,
  RegistrationSection,
} from "./registration-section";

const { state, verify, resend } = vi.hoisted(() => {
  const viewer: { role: string; registration: unknown } = { role: "owner", registration: null };
  return { state: viewer, verify: vi.fn(), resend: vi.fn() };
});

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

const company = {
  country: "US",
  us_texting_enabled: true,
  registration: { brand: null, campaign: null, completion_step: null },
} as CompanyView;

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
};

const IN_REVIEW =
  "US texting registrationIn review since Nov 20, usually 3 to 7 business days.";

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

  it("can only send a whole code", () => {
    render(<RegistrationSection company={company} />);
    const box = screen.getByRole("textbox");
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Verify" });
    expect(button.disabled).toBe(true);
    fireEvent.change(box, { target: { value: "12 34" } });
    expect(button.disabled).toBe(true);
    fireEvent.change(box, { target: { value: "123456" } });
    fireEvent.click(button);
    expect(verify.mock.calls.map(([code]) => code)).toEqual(["123456"]);
  });

  it("shows where it stands to somebody who can't enter the code", () => {
    state.role = "member";
    const { container } = render(<RegistrationSection company={company} />);
    expect(container.textContent).toBe(IN_REVIEW);
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});

describe("a registration in review", () => {
  it.each([
    ["the business", row({ status: "submitted", approved_at: null }), row({ status: "draft", approved_at: null })],
    ["the texts", row({}), row({ status: "pending", approved_at: null })],
    ["the texts we are about to send", row({}), row({ status: "draft", approved_at: null })],
  ])("says only that, while the carriers read %s", (_, brand, campaign) => {
    state.registration = { brand, campaign };
    const { container } = render(<RegistrationSection company={company} />);
    expect(container.textContent).toBe(IN_REVIEW);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("asks for the texts when the server is missing some of them", () => {
    state.registration = {
      brand: row({}),
      campaign: row({ status: "draft", submitted_at: null, approved_at: null }),
    };
    const owing = { ...company, registration: { ...company.registration, completion_step: "texting" as const } };
    render(<RegistrationSection company={owing} />);
    expect(screen.getByText("Your details are saved but not submitted yet")).toBeInstanceOf(Element);
    expect(screen.getByText("the texts")).toBeInstanceOf(Element);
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
