// @vitest-environment happy-dom
/**
 * #288 — the ask appears after demonstrated value, never at signup.
 *
 * That sentence is an acceptance criterion, and the only way it can be broken on
 * this client is by rendering the card when the server said not to, or by
 * rendering it for somebody who could never collect the reward. Both are asserted
 * here rather than reasoned about.
 */
import { REFERRAL_ASK_DISMISS, referralAskHeadline } from "@loonext/shared";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { sayEnglish } from "@/i18n/translate";
import type { ReferralMomentView, ReferralsView } from "@/lib/api/billing";

const state = vi.hoisted(() => ({
  role: "owner" as string,
  moment: undefined as ReferralMomentView | undefined,
  momentEnabled: undefined as boolean | undefined,
  referrals: undefined as ReferralsView | undefined,
  referralsEnabled: undefined as boolean | undefined,
  dismiss: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock("@/lib/api/billing", () => ({
  useReferralMoment: (enabled: boolean) => {
    state.momentEnabled = enabled;
    return { data: enabled ? state.moment : undefined };
  },
  useReferrals: (enabled: boolean) => {
    state.referralsEnabled = enabled;
    return { data: enabled ? state.referrals : undefined };
  },
  useDismissReferralAsk: () => ({ mutate: state.dismiss }),
}));

vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ role: state.role }),
}));

const { ReferralAsk } = await import("./referral-ask");

const share = vi.fn<(data: ShareData) => Promise<void>>();

function renderedText(): string {
  return render(<ReferralAsk />).container.textContent ?? "";
}

beforeEach(() => {
  state.role = "owner";
  state.moment = { ask: true, customers: 37 };
  state.momentEnabled = undefined;
  state.referralsEnabled = undefined;
  state.referrals = {
    code: "ABCD2345",
    link: "https://loonext.com/?ref=ABCD2345",
    referrals: [],
    rewarded_this_year: 0,
    reward_cap_per_year: 12,
  };
  share.mockResolvedValue(undefined);
  Object.defineProperty(navigator, "share", { configurable: true, value: share });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("#288 ReferralAsk", () => {
  it("leads with the owner's own number, before asking for anything", () => {
    // Reciprocity: a fact about their business is handed over first. The number
    // is also the evidence that the moment was earned, so it is not decoration.
    expect(renderedText()).toContain(referralAskHeadline(37, sayEnglish));
  });

  it("shows nothing and reads no link when this is not the moment", () => {
    // Reading the link mints a code, so it waits for a crew we do ask.
    state.moment = { ask: false, refusal: "not_activated" };
    expect(renderedText()).toBe("");
    expect(state.referralsEnabled).toBe(false);
  });

  it("shows nothing while the moment is still unknown", () => {
    // Not a skeleton. This is a favour being asked on somebody's working screen;
    // if we cannot tell whether it is the right moment, silence is the answer.
    state.moment = undefined;
    expect(renderedText()).toBe("");
  });

  it("waits for the link, so the button works on the first press", () => {
    state.referrals = undefined;
    expect(renderedText()).toBe("");
  });

  it("is not shown to a member who could never collect the reward", () => {
    // And the query is not even enabled for them: the whole referrals router is
    // behind billing.manage, so asking would 403 on every dashboard load.
    state.role = "member";
    expect(renderedText()).toBe("");
    expect(state.momentEnabled).toBe(false);
  });

  it("does ask the bookkeeper, who holds the invoice", () => {
    // #315 made roles capability sets rather than ranks, and billing.manage is
    // the capability that decides this — not "is this person the owner".
    state.role = "bookkeeper";
    expect(renderedText()).toContain(referralAskHeadline(37, sayEnglish));
  });

  it("puts the ask away on 'Not now'", () => {
    render(<ReferralAsk />);
    fireEvent.click(screen.getByRole("button", { name: sayEnglish(REFERRAL_ASK_DISMISS) }));
    expect(state.dismiss).toHaveBeenCalledOnce();
    expect(share).not.toHaveBeenCalled();
  });

  it("puts the ask away once the link is shared", async () => {
    render(<ReferralAsk />);
    fireEvent.click(screen.getByRole("button", { name: "Share your link" }));
    await waitFor(() => expect(state.dismiss).toHaveBeenCalledOnce());
    expect(share).toHaveBeenCalledOnce();
  });

  it("keeps the ask when the share sheet is closed without sharing", async () => {
    share.mockRejectedValue(new DOMException("closed", "AbortError"));
    render(<ReferralAsk />);
    fireEvent.click(screen.getByRole("button", { name: "Share your link" }));
    await waitFor(() => expect(share).toHaveBeenCalledOnce());
    expect(state.dismiss).not.toHaveBeenCalled();
  });

  it("survives a missing customer count rather than saying 'undefined'", () => {
    state.moment = { ask: true };
    expect(renderedText()).toContain(referralAskHeadline(0, sayEnglish));
  });
});
