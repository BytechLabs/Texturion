/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Call, CompanyView } from "@/lib/api/types";

import { offersTextBack, TextBackOffer } from "./text-back-offer";

const state = vi.hoisted(() => ({ company: {} as unknown, role: "owner" }));
const update = vi.hoisted(() => vi.fn());
const failed = vi.hoisted(() => ({ isError: false }));
vi.mock("@/lib/api/companies", () => ({
  useCompany: () => ({ data: state.company }),
  useUpdateCompany: () => ({ mutateAsync: update, reset: vi.fn(), isPending: false, error: null, ...failed }),
}));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => ({ role: state.role }) }));

const company = (over: Partial<CompanyView> = {}) =>
  ({
    id: "co-1",
    name: "Brightside Plumbing",
    country: "CA",
    us_texting_enabled: false,
    mctb_enabled: false,
    mctb_message: null,
    mctb_effective_message: "Sorry we missed you! This is {business_name}.",
    numbers: [{ status: "active", source: "loonext" }],
    registration: { campaign: null },
    ...over,
  }) as unknown as CompanyView;
const call = (over: Partial<Call> = {}) =>
  ({ id: "c-1", direction: "inbound", outcome: "missed", contact_name: "Owen Price", ...over }) as Call;

beforeEach(() => {
  state.company = company();
  state.role = "owner";
  update.mockReset();
  failed.isError = false;
  localStorage.clear();
});
afterEach(cleanup);

describe("who is offered it", () => {
  it("somebody who can turn it on and missed a call", () => {
    expect(offersTextBack(company(), "owner", [call()])).toBe(true);
    expect(offersTextBack(company(), "admin", [call()])).toBe(true);
  });

  it.each([
    ["a member", company(), "member", [call()]],
    ["nobody missed", company(), "owner", [call({ outcome: "answered" })]],
    ["only a call we made", company(), "owner", [call({ direction: "outbound" })]],
    ["it is on", company({ mctb_enabled: true }), "owner", [call()]],
    ["it was used and turned off", company({ mctb_message: "Hi" }), "owner", [call()]],
    ["US texting isn't approved yet", company({ country: "US" }), "owner", [call()]],
    [
      "only a landline, which rings elsewhere",
      company({ numbers: [{ status: "active", source: "hosted" }] as never }),
      "owner",
      [call()],
    ],
  ] as const)("not when: %s", (_why, about, role, calls) => {
    expect(offersTextBack(about, role, calls)).toBe(false);
  });
});

describe("the offer", () => {
  it("shows the words that go out before it turns on", () => {
    render(<TextBackOffer calls={[call()]} />);
    fireEvent.click(screen.getByRole("button", { name: "Text back missed calls" }));
    expect(screen.getByText("Sorry we missed you! This is Brightside Plumbing.")).not.toBeNull();
    expect(update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    expect(update.mock.calls[0]?.[0]).toStrictEqual({ mctb_enabled: true });
  });

  it("says in the dialog that it didn't work", () => {
    failed.isError = true;
    render(<TextBackOffer calls={[call()]} />);
    fireEvent.click(screen.getByRole("button", { name: "Text back missed calls" }));
    expect(screen.getByRole("alert").textContent).toBe("Couldn't save. Try again.");
  });

  it("stays away once it is put away", () => {
    render(<TextBackOffer calls={[call()]} />);
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("button", { name: "Text back missed calls" })).toBeNull();
    cleanup();
    render(<TextBackOffer calls={[call()]} />);
    expect(screen.queryByRole("button", { name: "Text back missed calls" })).toBeNull();
  });
});
