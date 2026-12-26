// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Usage } from "@/lib/api/types";
import UsageSettingsPage from "./page";

// #725: the effect note reads company and query context these tests do not mount.
vi.mock("@/components/settings/setting-choice-note", () => ({ SettingChoiceNote: () => null }));
vi.mock("@/components/settings/call-effect-note", () => ({ CallEffectNote: () => null }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/settings/usage",
  useRouter: () => ({ push: vi.fn() }),
}));

const { state, updateCompany } = vi.hoisted(() => ({
  state: { usage: undefined, role: "owner", multiplier: 3 } as {
    usage?: Usage;
    role: string;
    multiplier: number | string;
  },
  updateCompany: vi.fn(),
}));

vi.mock("@/lib/api/usage", () => ({
  useUsage: () => ({ isPending: false, isError: false, data: state.usage, refetch: vi.fn() }),
}));
vi.mock("@/lib/api/exports", () => ({
  useDataExports: () => ({ data: { data: [] } }),
  useExportUsage: () => ({ isPending: false, mutateAsync: vi.fn() }),
}));
vi.mock("@/lib/api/companies", () => ({
  useCompany: () => ({
    isPending: false,
    isError: false,
    data: { overage_cap_multiplier: state.multiplier },
    refetch: vi.fn(),
  }),
  useUpdateCompany: () => ({ isPending: false, mutate: updateCompany }),
}));
vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ role: state.role }),
}));

function baseUsage(overrides: Partial<Usage> = {}): Usage {
  return {
    status: "quiet",
    period_start: "2026-07-01T00:00:00Z",
    period_end: "2026-07-31T00:00:00Z",
    included_segments: 500,
    used_segments: 120,
    inbound_segments: 0,
    overage_segments: 0,
    cap_segments: 1500,
    projected_overage_cents: 0,
    overage_projection: { trending_over: false, projected_overage_cents: 0 },
    history: [],
    voice: {
      used_minutes: 0,
      included_minutes: 2500,
      cap_minutes: 7500,
      overage_minutes: 0,
      projected_overage_cents: 0,
      overage_billed: true,
    },
    ...overrides,
  };
}

const voice = (overrides: Partial<Usage["voice"]>): Usage["voice"] => ({
  ...baseUsage().voice,
  ...overrides,
});

function show(usage: Usage, role = "owner"): string {
  state.usage = usage;
  state.role = role;
  render(<UsageSettingsPage />);
  return text();
}
const text = () => document.body.textContent ?? "";
const showNumbers = () =>
  fireEvent.click(screen.getByRole("button", { name: "Show the numbers" }));

beforeEach(() => {
  state.multiplier = 3;
  updateCompany.mockReset();
  window.location.hash = "";
});
afterEach(cleanup);

/** #178: almost every period. Three plain rows and no meter. */
describe("/settings/usage, a quiet period", () => {
  it("says it is within fair use, links the policy and shows the spending cap", () => {
    const page = show(baseUsage());
    expect(
      screen.getByRole("link", { name: "Within fair use" }).getAttribute("href"),
    ).toBe("/legal/fair-use");
    expect(page).toContain("Spending cap1,500 messages");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("meter")).toBeNull();
    expect(page).not.toContain("120");
  });

  it("opens for somebody without billing, whose prices are null", () => {
    const page = show(baseUsage({ status: "pacing", overage_projection: null }), "member");
    expect(page).toContain("Within fair use");
    expect(page).not.toContain("$");
  });

  it("speaks in messages, never in multiples of the plan", () => {
    const page = show(baseUsage());
    fireEvent.click(screen.getByRole("button", { name: /Spending cap/ }));
    expect(`${page}${text()}`).not.toMatch(/\d\s?[×x]\b/);
  });

  it("counts the texts that arrived and the ones that didn't", () => {
    show(
      baseUsage({
        delivery: {
          delivered: 1412,
          failed: 3,
          pending: 2,
          by_country: [{ country: "CA", delivered: 1412, failed: 3, pending: 2, rate: 0.99 }],
        },
      }),
    );
    const row = document.querySelector("#usage-delivery")!;
    expect(row.textContent).toContain("Texts delivered");
    expect(row.textContent).toContain("1,412");
    expect(row.textContent).toContain("3 didn't get through, 2 still on their way");
    // One country has nothing to unfold.
    expect(row.querySelector("button")).toBeNull();
  });

  it("unfolds the countries when there is more than one", () => {
    show(
      baseUsage({
        delivery: {
          delivered: 420,
          failed: 1,
          pending: 0,
          by_country: [
            { country: "CA", delivered: 412, failed: 1, pending: 0, rate: 0.99 },
            { country: "US", delivered: 8, failed: 0, pending: 0, rate: null },
          ],
        },
      }),
    );
    expect(text()).not.toContain("United States");
    fireEvent.click(screen.getByRole("button", { name: /Texts delivered/ }));
    expect(text()).toContain("Canada99%");
    // Too few texts for a percentage to mean anything.
    expect(text()).toContain("United States8 of 8");
  });

  it("leaves delivery out before a text has been sent", () => {
    show(baseUsage({ delivery: null }));
    expect(document.querySelector("#usage-delivery")).toBeNull();
  });

  it("says who can change the cap to somebody who can't", () => {
    const page = show(baseUsage(), "member");
    expect(page).toContain("1,500 messages");
    expect(page).toContain("Only the owner can change this");
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});

describe("/settings/usage, the spending cap", () => {
  const open = () => fireEvent.click(screen.getByRole("button", { name: /Spending cap/ }));

  it("opens from its row and saves the new pause point", () => {
    show(baseUsage());
    open();
    const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save cap" });
    expect(text()).toContain("Nothing is billed past it");
    expect(text()).toContain("1,500 messagesand 7,500 calling minutes");
    expect(save.disabled).toBe(true);

    const slider = screen.getByRole("slider");
    // A screen reader hears the pause point too.
    expect(slider.getAttribute("aria-valuetext")).toBe("1,500 messages");
    fireEvent.change(slider, { target: { value: "4" } });
    expect(slider.getAttribute("aria-valuetext")).toBe("2,000 messages");
    expect(text()).toContain("2,000 messagesand 10,000 calling minutes");
    // Moving it changes nothing until it is saved: this is money.
    expect(updateCompany).not.toHaveBeenCalled();

    updateCompany.mockImplementation((_input, { onSuccess }: { onSuccess: () => void }) =>
      onSuccess(),
    );
    fireEvent.click(save);
    expect(updateCompany.mock.calls[0][0]).toEqual({ overage_cap_multiplier: 4 });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says the most a cap could cost, and the count only once", () => {
    // One more allowance: 500 messages at 3 cents and 2,500 minutes at 1 cent.
    show(baseUsage({ allowance_overage_cents: 4000 }));
    open();
    const dialog = () => screen.getByRole("dialog").textContent ?? "";
    expect(dialog()).toContain("At most $80.00 extra a month.");
    fireEvent.change(screen.getByRole("slider"), { target: { value: "4.5" } });
    expect(dialog()).toContain("At most $140.00 extra a month.");
    expect(dialog().match(/2,250/g)).toHaveLength(1);
  });

  it("leaves the cost out when the server doesn't say it", () => {
    show(baseUsage());
    open();
    expect(screen.getByRole("dialog").textContent).not.toContain("$");
  });

  it("starts again from the saved cap after it was closed", () => {
    show(baseUsage());
    open();
    fireEvent.change(screen.getByRole("slider"), { target: { value: "8" } });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    open();
    expect(screen.getByRole("slider").getAttribute("aria-valuetext")).toBe("1,500 messages");
  });

  it("names a real pause point when the cap was never stored (#42)", () => {
    const page = show(baseUsage({ cap_segments: null }));
    expect(page).toContain("5,000 messages");
    expect(page).not.toContain("never pauses");
  });
});

/** #178: the early, specific warning. */
describe("/settings/usage, a period running hot", () => {
  const pacing = (overrides: Partial<Usage>, projected = 4200) =>
    show(
      baseUsage({
        status: "pacing",
        overage_projection: { trending_over: true, projected_overage_cents: projected },
        ...overrides,
      }),
    );

  it("says what it will cost, and leaves the counts behind the numbers", () => {
    const page = pacing({ used_segments: 480, voice: voice({ used_minutes: 2300 }) });
    expect(page).toContain("On pace to go past your plan");
    expect(page).toContain("About $42.00 extra by the end of the period.");
    expect(page).not.toContain("Within fair use");
    expect(page).not.toContain("480");
    expect(page).not.toContain("2,300");
  });

  it("is within fair use when nothing extra is coming", () => {
    // The server can call a period hot for what it costs us, with nothing extra to bill.
    expect(pacing({ used_segments: 480 }, 0)).toContain("Within fair use");
  });

  it("says so once it is already past the plan", () => {
    const page = pacing({ used_segments: 620, projected_overage_cents: 360 });
    expect(page).toContain("Past what your plan includes");
    expect(page).toContain("$3.60 extra so far. About $42.00 extra by the end of the period.");
  });

  it("agrees with the numbers when a quiet period is past the plan", () => {
    show(
      baseUsage({
        used_segments: 2620,
        included_segments: 2500,
        overage_segments: 120,
        projected_overage_cents: 360,
      }),
    );
    expect(text()).toContain("Past what your plan includes$3.60 extra so far.");
    expect(text()).not.toContain("Within fair use");
    cleanup();
    show(baseUsage({ voice: voice({ used_minutes: 2510, projected_overage_cents: 10 }) }));
    expect(text()).toContain("$0.10 extra so far.");
  });
});

/** #178: the owner's cap is close (90% or more) or reached. */
describe("/settings/usage, at the spending cap", () => {
  const notice = () => screen.getByRole("status").textContent ?? "";

  it("says sending is paused, until when, and what to do", () => {
    show(baseUsage({ status: "capped", used_segments: 1500, period_end: "2026-07-31T12:00:00Z" }));
    expect(notice()).toContain("Sending is paused until July 31.");
    expect(notice()).toContain("Texts to you still arrive.");
    fireEvent.click(screen.getByRole("button", { name: "Raise the cap" }));
    expect(screen.getByRole("dialog").textContent).toContain("Spending cap");
  });

  it("says calling is paused and that missed callers still hear back", () => {
    show(baseUsage({ status: "capped", voice: voice({ used_minutes: 7500 }) }));
    expect(notice()).toContain("Calling is paused");
    expect(notice()).toContain("text-back");
    expect(notice()).not.toContain("Sending");
  });

  it("says it once when both are paused", () => {
    show(
      baseUsage({ status: "capped", used_segments: 1500, voice: voice({ used_minutes: 7500 }) }),
    );
    expect(notice()).toContain("Sending and calling are paused");
  });

  it("says how close it is before anything pauses", () => {
    show(baseUsage({ status: "capped", used_segments: 1400 }));
    expect(notice()).toContain("Sending pauses soon.");
    expect(notice()).toContain("1,400 of the 1,500 messages");
  });

  it("leaves the cap to the notice while paused, unless it can't be raised there", () => {
    const row = () => screen.queryByText("Spending cap");
    show(baseUsage({ status: "capped", used_segments: 1500 }));
    expect(row()).toBeNull();
    expect(document.querySelector("#spending-cap")?.textContent).toContain("Raise the cap");
    cleanup();
    show(baseUsage({ status: "capped", used_segments: 1400 }));
    expect(row()).not.toBeNull();
    cleanup();
    show(baseUsage({ status: "capped", used_segments: 1500 }), "member");
    expect(row()).not.toBeNull();
  });

  it("offers no raise to somebody who can't, or past the highest cap", () => {
    show(baseUsage({ status: "capped", used_segments: 1500 }), "member");
    expect(notice()).toContain("Sending is paused");
    expect(screen.queryByRole("button", { name: "Raise the cap" })).toBeNull();
    cleanup();
    state.multiplier = "10.00";
    show(baseUsage({ status: "capped", used_segments: 5000, cap_segments: 5000 }));
    expect(screen.queryByRole("button", { name: "Raise the cap" })).toBeNull();
  });
});

/** #178: the only home for raw numbers and history bars, for the owner. */
describe("/settings/usage, the numbers", () => {
  it("keeps them folded away on arrival, and from everybody else", () => {
    show(baseUsage());
    const row = screen.getByRole("button", { name: "Show the numbers" });
    expect(row.getAttribute("aria-expanded")).toBe("false");
    expect(text()).not.toContain("Messages sent");
    fireEvent.click(row);
    expect(text()).toContain("Messages sent");
    cleanup();
    expect(show(baseUsage(), "admin")).not.toContain("Show the numbers");
  });

  it("carries the period's figures", () => {
    show(
      baseUsage({
        used_segments: 520,
        inbound_segments: 38,
        overage_segments: 20,
        projected_overage_cents: 60,
        voice: voice({ used_minutes: 120 }),
      }),
    );
    showNumbers();
    const page = text();
    expect(page).toContain("520 of 500 included");
    expect(page).toContain("$0.60");
    expect(page).toContain("Messages receivedAlways free38");
    expect(page).toContain("120 of 2,500 included");
    // Files are free on every plan, so they aren't here (D34).
    expect(page).not.toContain("stored");
    // The spending cap has its own row above.
    expect(page).not.toContain("7,500");
  });

  it("holds the months there are", () => {
    show(
      baseUsage({
        history: [
          { month: "2026-02", segments: 0 },
          { month: "2026-03", segments: 210 },
        ],
      }),
    );
    expect(text()).not.toContain("Messages by month");
    showNumbers();
    expect(text()).toContain("Messages by month");
    expect(text()).toContain("210");
  });

  it("unfolds when the settings search points inside", () => {
    window.location.hash = "#usage-counting";
    show(baseUsage());
    expect(document.querySelector("#usage-counting")?.textContent).toContain("160 characters");
  });
});
