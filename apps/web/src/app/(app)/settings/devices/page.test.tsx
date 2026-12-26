/**
 * @vitest-environment happy-dom
 *
 * #236 - the signed-in devices page: the device in your hand is marked so you
 * do not try to sign it out, sign-ins that read the same share a line, and
 * pressing a line asks before anything is signed out.
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DeviceSession, WorkspaceSession } from "@/lib/api/sessions";
import DevicesSettingsPage from "./page";

const { mine, crew, people, viewer, signOutMine, signOutMember } = vi.hoisted(() => ({
  mine: { rows: [] as DeviceSession[] },
  crew: { rows: [] as WorkspaceSession[] },
  people: { rows: [] as Record<string, unknown>[] },
  viewer: { role: "owner", userId: "u-1", companyId: "c-1" },
  signOutMine: vi.fn(),
  signOutMember: vi.fn(),
}));

function device(id: string, over: Partial<DeviceSession> = {}): DeviceSession {
  return {
    id,
    client: "web",
    user_agent: "Mozilla/5.0",
    location: "Toronto, Ontario, CA",
    signed_in_at: "2026-07-01T09:00:00.000Z",
    last_active_at: "2026-07-28T18:00:00.000Z",
    current: false,
    ...over,
  };
}

function teamDevice(id: string, memberId: string, lastActiveAt: string): WorkspaceSession {
  return {
    id,
    member_id: memberId,
    client: "ios",
    location: "Hamilton, Ontario, CA",
    signed_in_at: "2026-07-10T09:00:00.000Z",
    last_active_at: lastActiveAt,
  };
}

function person(id: string, name: string, role: string) {
  return { id: `m-${id}`, user_id: `u-${id}`, display_name: name, role, deactivated_at: null };
}

function query(data: unknown) {
  return { isPending: false, isError: false, isSuccess: true, data: { data, next_cursor: null }, refetch: vi.fn() };
}

vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => viewer,
  useCompanyId: () => "c-1",
}));
vi.mock("@/lib/api/sessions", () => ({
  useMySessions: () => query(mine.rows),
  useWorkspaceSessions: () => query(crew.rows),
  useRevokeMySession: () => ({ isPending: false, mutate: signOutMine }),
  useRevokeMemberSessions: () => ({ isPending: false, mutate: signOutMember }),
}));
vi.mock("@/lib/api/team", () => ({ useMembers: () => query(people.rows) }));

beforeEach(() => {
  signOutMine.mockReset();
  signOutMember.mockReset();
  viewer.role = "owner";
  viewer.userId = "u-1";
  mine.rows = [
    device("s-phone", { client: "android", user_agent: "okhttp/4.12.0" }),
    device("s-browser", { current: true, location: null }),
  ];
  crew.rows = [
    teamDevice("s-1", "m-1", "2026-07-28T18:30:00.000Z"),
    teamDevice("s-2", "m-2", "2026-07-20T12:00:00.000Z"),
    teamDevice("s-3", "m-2", "2026-07-21T12:00:00.000Z"),
    teamDevice("s-4", "m-3", "2026-07-26T12:00:00.000Z"),
  ];
  people.rows = [
    person("1", "Sam Owner", "owner"),
    person("2", "Riley Tech", "member"),
    person("3", "Avery Admin", "admin"),
  ];
});
afterEach(cleanup);

function card(title: string) {
  const section = screen.getByRole("heading", { name: title }).closest("section");
  if (!section) throw new Error(`no card called ${title}`);
  return within(section);
}

describe("your devices", () => {
  it("marks the device in your hand, which cannot be pressed", () => {
    render(<DevicesSettingsPage />);
    const devices = card("Your devices");
    expect(devices.getByText("This device").closest("button")).toBeNull();
    expect(devices.getByText("Android app").closest("button")).toBeInstanceOf(Element);
    expect(devices.queryByRole("button", { name: "Sign out" })).toBeNull();
  });

  it("asks before signing a device out, and says where it was", () => {
    render(<DevicesSettingsPage />);
    expect(screen.queryByText("Toronto, Ontario, CA")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Android app/ }));
    const dialog = within(screen.getByRole("dialog", { name: "Android app" }));
    expect(dialog.getByText("Toronto, Ontario, CA")).toBeInstanceOf(Element);
    expect(dialog.getByText(/^Last active/)).toBeInstanceOf(Element);
    expect(signOutMine).not.toHaveBeenCalled();

    fireEvent.click(dialog.getByRole("button", { name: "Sign out" }));
    expect(signOutMine.mock.calls[0][0]).toEqual({ sessionIds: ["s-phone"] });
  });

  it("shares one line between sign-ins that read the same, and signs them all out", () => {
    mine.rows = [
      ...mine.rows,
      device("s-old-phone", { client: "android", last_active_at: "2026-07-02T18:00:00.000Z" }),
    ];
    render(<DevicesSettingsPage />);
    expect(screen.queryByText(/sign-ins/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Android app/ }));
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(signOutMine.mock.calls[0][0]).toEqual({ sessionIds: ["s-phone", "s-old-phone"] });
  });

  it("names the app and never shows the text a browser or phone sends about itself", () => {
    render(<DevicesSettingsPage />);
    expect(screen.getByText("Android app")).toBeInstanceOf(Element);
    expect(screen.getByText("Web browser")).toBeInstanceOf(Element);
    expect(screen.queryByText(/okhttp|Mozilla/)).toBeNull();
  });

  it("shows five and the rest on request", () => {
    mine.rows = Array.from({ length: 9 }, (_, index) =>
      device(`s-${index}`, { current: index === 0, location: `Place ${index}` }),
    );
    render(<DevicesSettingsPage />);
    const devices = card("Your devices");
    expect(devices.getAllByRole("button", { name: /^Web browser/ })).toHaveLength(4);

    const showAll = devices.getByRole("button", { name: "Show all 9" });
    expect(showAll.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(showAll);
    expect(devices.getAllByRole("button", { name: /^Web browser/ })).toHaveLength(8);
    expect(devices.queryByRole("button", { name: "Show all 9" })).toBeNull();
  });
});

describe("your team's devices", () => {
  it("has one row per teammate, latest first, without the person reading", () => {
    render(<DevicesSettingsPage />);
    const team = card("Your team's devices");
    const names = team.getAllByRole("button").map((row) => row.textContent);
    expect(names).toEqual([
      expect.stringContaining("Avery Admin"),
      expect.stringContaining("Riley Tech"),
    ]);
    expect(team.getAllByText(/^Last active/)).toHaveLength(2);
  });

  it("shows somebody's devices, and says it signs them out everywhere before it does", () => {
    crew.rows.push({ ...teamDevice("s-5", "m-2", "2026-07-19T12:00:00.000Z"), client: "web" });
    render(<DevicesSettingsPage />);
    fireEvent.click(screen.getByRole("button", { name: /Riley Tech/ }));
    const theirs = within(screen.getByRole("dialog", { name: "Riley Tech" }));
    // Two sign-ins of the phone read the same, so they are one line.
    expect(theirs.getAllByText("iPhone or iPad")).toHaveLength(1);
    expect(theirs.getByText("Web browser")).toBeInstanceOf(Element);
    expect(theirs.getAllByText("Hamilton, Ontario, CA")).toHaveLength(2);
    expect(screen.queryByText(/signed out on every device/)).toBeNull();

    fireEvent.click(theirs.getByRole("button", { name: "Sign them out" }));
    expect(screen.getByText(/signed out on every device/)).toBeInstanceOf(Element);
    expect(signOutMember).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Sign them out" }));
    expect(signOutMember.mock.calls[0][0]).toBe("m-2");
  });

  it("does not offer an admin the owner, whom the server refuses to sign out", () => {
    viewer.role = "admin";
    viewer.userId = "u-3";
    render(<DevicesSettingsPage />);
    expect(screen.queryByText("Sam Owner")).toBeNull();
    expect(screen.getByText("Riley Tech")).toBeInstanceOf(Element);
  });

  it("is left out for a member, and for an owner who works alone", () => {
    viewer.role = "member";
    const { rerender } = render(<DevicesSettingsPage />);
    expect(screen.queryByRole("heading", { name: "Your team's devices" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Your devices" })).toBeInstanceOf(Element);

    viewer.role = "owner";
    people.rows = [person("1", "Sam Owner", "owner")];
    rerender(<DevicesSettingsPage />);
    expect(screen.queryByRole("heading", { name: "Your team's devices" })).toBeNull();
  });

  it("is left out while nobody else is signed in", () => {
    crew.rows = [];
    render(<DevicesSettingsPage />);
    expect(screen.queryByRole("heading", { name: "Your team's devices" })).toBeNull();
  });
});
