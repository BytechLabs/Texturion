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
    storage: {
      received_media_bytes: 0,
      sent_media_bytes: 0,
      voicemail_bytes: 0,
      other_bytes: 0,
      total_bytes: 0,
      attachments_bytes: 0,
      mms_bytes: 0,
    },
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
  it("says it is within fair use, links the policy and shows where sending pauses", () => {
    const page = show(baseUsage());
    expect(
      screen.getByRole("link", { name: "Within fair use" }).getAttribute("href"),
    ).toBe("/legal/fair-use");
    expect(page).toContain("Sending pauses at");
    expect(page).toContain("1,500 messages");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("meter")).toBeNull();
    expect(page).not.toContain("included messages used");
  });

  it("speaks in messages, never in multiples of the plan", () => {
    const page = show(baseUsage());
    fireEvent.click(screen.getByRole("button", { name: /Sending pauses at/ }));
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
  const open = () => fireEvent.click(screen.getByRole("button", { name: /Sending pauses at/ }));

  it("opens from its row and saves the new pause point", () => {
    show(baseUsage());
    open();
    const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save cap" });
    expect(text()).toContain("Nothing is billed past it");
    expect(text()).toContain("Calls pause at 7,500 minutes.");
    expect(save.disabled).toBe(true);

    const slider = screen.getByRole("slider");
    // A screen reader hears the pause point too.
    expect(slider.getAttribute("aria-valuetext")).toBe("1,500 messages");
    fireEvent.change(slider, { target: { value: "4" } });
    expect(slider.getAttribute("aria-valuetext")).toBe("2,000 messages");
    expect(text()).toContain("Calls pause at 10,000 minutes.");
    // Moving it changes nothing until it is saved: this is money.
    expect(updateCompany).not.toHaveBeenCalled();

    updateCompany.mockImplementation((_input, { onSuccess }: { onSuccess: () => void }) =>
      onSuccess(),
    );
    fireEvent.click(save);
    expect(updateCompany.mock.calls[0][0]).toEqual({ overage_cap_multiplier: 4 });
    expect(screen.queryByRole("dialog")).toBeNull();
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

  it("names the messages and what they will cost", () => {
    const page = pacing({ used_segments: 480 });
    expect(page).toContain("On pace to go past your plan");
    expect(page).toContain("480 of 500 included messages used.");
    expect(page).toContain("About $42.00 extra by the end of the period.");
    expect(page).not.toContain("Within fair use");
    expect(page).not.toContain("calling minutes used");
  });

  it("names calling when that is the hot one", () => {
    const page = pacing({ used_segments: 100, voice: voice({ used_minutes: 2300 }) }, 900);
    expect(page).toContain("2,300 of 2,500 included calling minutes used.");
    expect(page).toContain("$9.00");
    expect(page).not.toContain("messages used");
  });

  it("names both when both run hot", () => {
    const page = pacing({ used_segments: 450, voice: voice({ used_minutes: 2200 }) });
    expect(page).toContain("450 of 500 included messages used.");
    expect(page).toContain("2,200 of 2,500 included calling minutes used.");
  });

  it("gives no amount when there is none", () => {
    const page = pacing({ used_segments: 480 }, 0);
    expect(page).toContain("On pace to go past your plan");
    expect(page).not.toContain("$");
  });

  it("says so once it is already past the plan", () => {
    expect(pacing({ used_segments: 620 })).toContain("Past what your plan includes");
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

/** #178: the only home for raw numbers, history bars and storage, for the owner. */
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
    // The price of an extra minute, before anybody uses one.
    expect(page).toContain("Extra minutes are 1¢ each");
    expect(page).toContain("Calling pauses at7,500 minutes");
  });

  it("breaks storage down by kind and never reads as a budget (#121)", () => {
    show(
      baseUsage({
        storage: {
          attachments_bytes: 1024 * 1024,
          mms_bytes: 5 * 1024 * 1024,
          received_media_bytes: 3 * 1024 * 1024,
          sent_media_bytes: 2 * 1024 * 1024,
          voicemail_bytes: 512 * 1024,
          other_bytes: 0,
          total_bytes: 6.5 * 1024 * 1024,
        },
      }),
    );
    showNumbers();
    const page = text();
    expect(page).toContain("Free on every plan");
    for (const kind of [
      "Attachments received",
      "Attachments sent",
      "Files your crew added",
      "Voicemail recordings",
    ]) {
      expect(page).toContain(kind);
    }
    expect(page).not.toContain("Other files");
    expect(page).not.toContain("of your storage");
    expect(page).not.toContain("remaining");
  });

  it("holds the six-month history", () => {
    show(
      baseUsage({
        history: [
          { month: "2026-02", segments: 0 },
          { month: "2026-03", segments: 210 },
        ],
      }),
    );
    expect(text()).not.toContain("Last 6 months");
    showNumbers();
    expect(text()).toContain("Last 6 months");
    expect(text()).toContain("210");
  });

  it("unfolds when the settings search points inside", () => {
    window.location.hash = "#usage-counting";
    show(baseUsage());
    expect(document.querySelector("#usage-counting")?.textContent).toContain("160 characters");
  });
});
