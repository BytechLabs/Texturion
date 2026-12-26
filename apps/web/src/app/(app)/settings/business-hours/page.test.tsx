/**
 * @vitest-environment happy-dom
 *
 * Empty hours mean "open at any time" to the server. A week drawn as seven
 * closed days told an owner the opposite, and took five switches to correct.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CompanyView } from "@/lib/api/types";
import BusinessHoursSettingsPage from "./page";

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
vi.mock("@/components/settings/closed-dates-card", () => ({ ClosedDatesCard: () => null }));
vi.mock("@/components/settings/on-call-card", () => ({ OnCallCard: () => null }));

const NOT_SET = /you count as open at any time/;
const WEEKDAY = { open: "08:00", close: "17:00" };

function company(businessHours: CompanyView["business_hours"]) {
  return {
    timezone: "America/Toronto",
    business_hours: businessHours,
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
    render(<BusinessHoursSettingsPage />);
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
    render(<BusinessHoursSettingsPage />);
    expect(screen.queryByText(NOT_SET)).not.toBeNull();
    expect(screen.queryByRole("switch", { name: "Monday" })).toBeNull();
  });
});

describe("business hours once saved", () => {
  it("shows the saved week and nothing to save", () => {
    state.company = company({ sat: { open: "10:00", close: "14:00" } });
    render(<BusinessHoursSettingsPage />);
    expect(screen.queryByText(NOT_SET)).toBeNull();
    expect(screen.getByRole("button", { name: /^Saturday, 10\sAM/ })).toBeInstanceOf(Element);
    expect(screen.getByRole("switch", { name: "Monday" }).getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByRole("button", SAVE_HOURS)).toBeNull();
  });

  it("names the time zone the way people say it", () => {
    render(<BusinessHoursSettingsPage />);
    expect(screen.queryByText("Time zone: Eastern Time.")).not.toBeNull();
  });
});
