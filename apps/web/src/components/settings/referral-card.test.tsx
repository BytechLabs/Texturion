// @vitest-environment happy-dom
import { referralShareText } from "@loonext/shared";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { sayEnglish } from "@/i18n/translate";
import type { ReferralsView } from "@/lib/api/billing";

const LINK = "https://loonext.com/?ref=ABCD2345";
const SHARE = "Share your link";
const COPY = "Copy link";

const referrals = vi.hoisted(() => ({
  data: undefined as ReferralsView | undefined,
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/api/billing", () => ({ useReferrals: () => referrals }));

const { ReferralCard } = await import("./referral-card");

function referralsView(overrides: Partial<ReferralsView> = {}): ReferralsView {
  return {
    code: "ABCD2345",
    link: LINK,
    referrals: [],
    rewarded_this_year: 0,
    reward_cap_per_year: 12,
    ...overrides,
  };
}

const writeText = vi.fn<(text: string) => Promise<void>>();
const share = vi.fn<(data: ShareData) => Promise<void>>();

function browserCanShare(can: boolean) {
  Object.defineProperty(navigator, "share", {
    configurable: true,
    value: can ? share : undefined,
  });
}

beforeEach(() => {
  referrals.data = referralsView();
  writeText.mockResolvedValue(undefined);
  share.mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  browserCanShare(true);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("the referral card", () => {
  it("shares our message with the link under it", async () => {
    render(<ReferralCard />);
    fireEvent.click(screen.getByRole("button", { name: SHARE }));

    await waitFor(() => expect(share).toHaveBeenCalledOnce());
    expect(share).toHaveBeenCalledWith({
      text: referralShareText(LINK, "ABCD2345", (key) => sayEnglish(key)),
    });
  });

  it("has one button, and shares where the browser can", () => {
    render(<ReferralCard />);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([SHARE]);
  });

  it("copies only the link and says so", async () => {
    browserCanShare(false);
    render(<ReferralCard />);
    fireEvent.click(screen.getByRole("button", { name: COPY }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Link copied"));
    expect(writeText).toHaveBeenCalledWith(LINK);
  });

  it("says when the browser refused to copy", async () => {
    browserCanShare(false);
    writeText.mockRejectedValue(new Error("blocked"));
    render(<ReferralCard />);
    fireEvent.click(screen.getByRole("button", { name: COPY }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("offers only the copy where the browser has no share sheet", () => {
    browserCanShare(false);
    render(<ReferralCard />);
    expect(screen.queryByRole("button", { name: SHARE })).toBeNull();
    expect(screen.getByRole("button", { name: COPY })).toBeDefined();
  });

  it("promises a month and no amount", () => {
    // Each side gets a month of its own plan, and the other business has not
    // picked one yet.
    const { container } = render(<ReferralCard />);
    expect(container.textContent).toContain("you both get a free month");
    expect(container.textContent).not.toContain("$");
  });

  it("says nothing about referrals before there are any", () => {
    const { container } = render(<ReferralCard />);
    expect(container.querySelector("li")).toBeNull();
    expect(container.textContent).not.toContain("earned");
  });

  it("lists what has come of the link, and counts nothing the rows already say", () => {
    referrals.data = referralsView({
      referrals: [
        { id: "r1", created_at: "2026-11-21T12:00:00Z", stage: "rewarded" },
      ],
      rewarded_this_year: 1,
    });
    const { container } = render(<ReferralCard />);
    expect(container.querySelector("li")?.textContent).toContain("Free month applied");
    expect(container.textContent).not.toContain("earned");
  });

  it("shows nothing while it loads or when it failed", () => {
    referrals.data = undefined;
    const { container } = render(<ReferralCard />);
    expect(container.innerHTML).toBe("");
  });
});
