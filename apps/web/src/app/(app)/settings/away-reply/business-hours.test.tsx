/**
 * @vitest-environment happy-dom
 *
 * Empty hours mean "open at any time" to the server. A week drawn as seven
 * closed days told an owner the opposite, and took five switches to correct.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CompanyView } from "@/lib/api/types";
import AwayReplySettingsPage from "./page";

const { save, state } = vi.hoisted(() => ({
  save: vi.fn(),
  state: { company: {}, role: "owner" },
}));

vi.mock("@/lib/api/companies", () => ({
  useCompany: () => ({ isPending: false, isError: false, data: state.company }),
  useUpdateCompany: () => ({ isPending: false, mutate: save }),
}));
vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ role: state.role }),
}));
vi.mock("@/components/settings/setting-choice-note", () => ({ SettingChoiceNote: () => null }));
vi.mock("@/components/settings/closed-dates-card", () => ({ ClosedDatesCard: () => null }));
vi.mock("@/components/settings/emergency-card", () => ({ EmergencyCard: () => null }));
vi.mock("@/components/settings/reminder-rules-card", () => ({ ReminderRulesCard: () => null }));
vi.mock("@/components/settings/on-call-card", () => ({ OnCallCard: () => null }));

const NOT_SET = /you count as open at any time/;
const WEEKDAY = { open: "08:00", close: "17:00" };

function company(businessHours: CompanyView["business_hours"]) {
  return {
    name: "Ace Plumbing",
    timezone: "America/Toronto",
    business_hours: businessHours,
    away_enabled: false,
    away_message: null,
    away_effective_message: "We are out right now.",
    emergency_keyword_enabled: true,
    country: "CA",
    registration: { brand: null, campaign: null },
  } as unknown as CompanyView;
}

const SAVE_HOURS = { name: "Save hours" };

beforeEach(() => {
  save.mockReset();
  state.company = company({});
  state.role = "owner";
});
afterEach(cleanup);

describe("business hours before any are saved", () => {
  it("offers a usual week that one press saves", () => {
    render(<AwayReplySettingsPage />);
    expect(screen.queryByText(NOT_SET)).not.toBeNull();

    fireEvent.click(screen.getByRole("button", SAVE_HOURS));

    expect(save.mock.calls[0][0]).toEqual({
      business_hours: {
        mon: WEEKDAY,
        tue: WEEKDAY,
        wed: WEEKDAY,
        thu: WEEKDAY,
        fri: WEEKDAY,
      },
    });
  });

  it("tells someone who cannot edit, without drawing a week that is not in effect", () => {
    state.role = "member";
    render(<AwayReplySettingsPage />);
    expect(screen.queryByText(NOT_SET)).not.toBeNull();
    expect(screen.queryByRole("switch", { name: "Monday" })).toBeNull();
  });
});

describe("business hours once saved", () => {
  it("shows the saved week and nothing to save", () => {
    state.company = company({ sat: { open: "10:00", close: "14:00" } });
    render(<AwayReplySettingsPage />);
    expect(screen.queryByText(NOT_SET)).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>("Saturday open time").value).toBe("10:00");
    expect(screen.getByRole("switch", { name: "Monday" }).getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByRole("button", SAVE_HOURS)).toBeNull();
  });

  it("names the time zone the way people say it", () => {
    render(<AwayReplySettingsPage />);
    expect(screen.queryByText("Time zone: Eastern Time.")).not.toBeNull();
  });
});

describe("the away reply", () => {
  const AWAY_MESSAGE = "Your away message";

  it("saves the moment it is switched on", () => {
    render(<AwayReplySettingsPage />);
    expect(screen.queryByLabelText(AWAY_MESSAGE)).toBeNull();

    fireEvent.click(screen.getByRole("switch", { name: "Text customers back when you're closed" }));

    expect(save.mock.calls[0][0]).toEqual({ away_enabled: true });
  });

  it("offers to save the message only once its words change", () => {
    state.company = { ...company({ mon: WEEKDAY }), away_enabled: true };
    render(<AwayReplySettingsPage />);
    expect(screen.queryByRole("button", { name: "Save away reply" })).toBeNull();

    fireEvent.change(screen.getByLabelText(AWAY_MESSAGE), {
      target: { value: "Back at eight. In an emergency, reply URGENT." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save away reply" }));

    expect(save.mock.calls[0][0]).toEqual({
      away_message: "Back at eight. In an emergency, reply URGENT.",
    });
  });

  it("warns while a word nothing watches for is being typed", () => {
    state.company = { ...company({ mon: WEEKDAY }), away_enabled: true };
    render(<AwayReplySettingsPage />);
    fireEvent.change(screen.getByLabelText(AWAY_MESSAGE), {
      target: { value: "For a burst pipe, reply ASAP." },
    });
    const warning = screen.getAllByRole("alert").find((row) => row.textContent.includes("reply ASAP"));
    expect(warning).toBeDefined();
  });
});
