/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import NotificationsSettingsPage from "./page";

const { state, mutate, unsubscribe } = vi.hoisted(() => ({
  state: { role: "owner", email: true, push: true, shifts: [] as object[] },
  mutate: vi.fn(),
  unsubscribe: vi.fn(),
}));

vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ role: state.role }),
}));
vi.mock("@/lib/api/team", () => ({ useHasTeammates: () => true }));
vi.mock("@/lib/api/me", () => ({ useMe: () => ({ data: { user_id: "me" } }) }));
vi.mock("@/lib/api/on-call", () => ({ useOnCallShifts: () => ({ data: state.shifts }) }));
vi.mock("@/lib/api/notifications", () => ({
  useNotificationPrefs: () => ({
    isPending: false,
    isError: false,
    data: { email_enabled: state.email, push_enabled: state.push, delivery: {} },
  }),
  useUpdateNotificationPrefs: () => ({ mutate }),
}));
vi.mock("@/lib/api/companies", () => ({
  useCompany: () => ({
    data: { lead_chase_crew_enabled: false, push_include_content: true },
  }),
  useUpdateCompany: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/push/use-push-subscription", () => ({
  usePushSubscription: () => ({ phase: "subscribed", error: null, unsubscribe }),
}));
vi.mock("@/components/settings/email-reachability-card", () => ({
  EmailReachabilityCard: () => null,
}));

beforeEach(() => {
  Object.assign(state, { role: "owner", email: true, push: true, shifts: [] });
  mutate.mockReset();
  unsubscribe.mockReset();
});
afterEach(cleanup);

const TIMING = /When they arrive/;
const THIS_DEVICE = "Notifications on this device";
const TEAM = "For everyone on your team";

describe(NotificationsSettingsPage, () => {
  it("turns off every device under when they arrive, and only this one with the switch", () => {
    render(<NotificationsSettingsPage />);
    fireEvent.click(screen.getByRole("switch", { name: THIS_DEVICE }));
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(mutate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: TIMING }));
    fireEvent.click(screen.getByRole("radio", { name: /^Never/ }));
    expect(mutate.mock.calls[0][0]).toMatchObject({ push_enabled: false });
  });

  it("brings notifications back from Never with the switch, as they were", () => {
    state.push = false;
    const { rerender } = render(<NotificationsSettingsPage />);
    const thisDevice = () => screen.getByRole("switch", { name: THIS_DEVICE });
    expect(thisDevice().getAttribute("aria-checked")).toBe("false");
    fireEvent.click(thisDevice());
    expect(mutate.mock.calls[0][0]).toMatchObject({ push_enabled: true, delivery: {} });

    state.push = true;
    rerender(<NotificationsSettingsPage />);
    expect(thisDevice().getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("button", { name: TIMING }).textContent).toContain("Straight away");
  });

  it("leaves out what no device gets while push is off", () => {
    state.push = false;
    render(<NotificationsSettingsPage />);
    expect(screen.getByRole("button", { name: TIMING }).textContent).toContain("Never");
    expect(screen.queryByRole("switch", { name: "Quiet hours" })).toBeNull();
    expect(screen.queryByRole("switch", { name: "Daily summary" })).toBeNull();
  });

  it("keeps the team's settings to owners and admins", () => {
    render(<NotificationsSettingsPage />);
    expect(screen.getByRole("heading", { name: TEAM })).toBeDefined();
    cleanup();
    state.role = "member";
    render(<NotificationsSettingsPage />);
    expect(screen.queryByRole("heading", { name: TEAM })).toBeNull();
  });

  it("tells an owner which emails keep coming, once email is off", () => {
    state.email = false;
    render(<NotificationsSettingsPage />);
    expect(screen.getByText(/Billing, usage and registration emails/)).toBeDefined();
    cleanup();
    state.role = "member";
    render(<NotificationsSettingsPage />);
    expect(screen.queryByText(/Billing, usage and registration emails/)).toBeNull();
  });

  it("saves a switch at once for somebody who is not on call", () => {
    render(<NotificationsSettingsPage />);
    fireEvent.click(screen.getByRole("switch", { name: "Email" }));
    expect(mutate.mock.calls[0][0]).toMatchObject({ email_enabled: false, push_enabled: true });
  });

  it("asks before silencing the person on call", () => {
    state.shifts = [
      { user_id: "me", starts_at: "2020-01-01T00:00:00Z", ends_at: "2099-01-01T00:00:00Z" },
    ];
    render(<NotificationsSettingsPage />);
    fireEvent.click(screen.getByRole("switch", { name: THIS_DEVICE }));
    expect(unsubscribe).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Leave it on" }));

    fireEvent.click(screen.getByRole("button", { name: TIMING }));
    fireEvent.click(screen.getByRole("radio", { name: /^Never/ }));
    expect(mutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Turn it off anyway" }));
    expect(mutate.mock.calls[0][0]).toMatchObject({ push_enabled: false });
  });
});
