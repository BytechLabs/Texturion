/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import NotificationsSettingsPage from "./page";

const { state, mutate } = vi.hoisted(() => ({
  state: { role: "owner", email: true, push: true, shifts: [] as object[] },
  mutate: vi.fn(),
}));

vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ role: state.role }),
}));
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
  usePushSubscription: () => ({ phase: "subscribed", subscribed: true, error: null }),
}));
vi.mock("@/components/settings/email-reachability-card", () => ({
  EmailReachabilityCard: () => null,
}));

beforeEach(() => {
  Object.assign(state, { role: "owner", email: true, push: true, shifts: [] });
  mutate.mockReset();
});
afterEach(cleanup);

const TIMING = "When push notifications arrive";
const TEAM = "For everyone on your team";

describe(NotificationsSettingsPage, () => {
  it("shows when push arrives only while push is on", () => {
    render(<NotificationsSettingsPage />);
    expect(screen.getByRole("heading", { name: TIMING })).toBeDefined();
    cleanup();
    state.push = false;
    render(<NotificationsSettingsPage />);
    expect(screen.queryByRole("heading", { name: TIMING })).toBeNull();
    expect(screen.getByText(/Turn them on to choose when they arrive/)).toBeDefined();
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
    fireEvent.click(screen.getByRole("switch", { name: "Push notifications" }));
    expect(mutate).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "You're on call" })).toBeDefined();
  });
});
