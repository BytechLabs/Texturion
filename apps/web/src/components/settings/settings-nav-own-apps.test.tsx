/**
 * @vitest-environment happy-dom
 *
 * D364: Connections also lists the apps that work for the person looking. A
 * role that is not shown the page gets its row in the menu only while they
 * have an app there, and the list is asked only for them.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MEMBER_ROLES } from "@loonext/shared";

import { SettingsNav } from "./settings-nav";

const { looking, apps, asked } = vi.hoisted(() => ({
  looking: { role: "owner" },
  apps: { data: undefined as { connections: unknown[]; crewApps: null } | undefined },
  asked: [] as boolean[],
}));

vi.mock("next/navigation", () => ({ usePathname: () => "/settings/account" }));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => ({ role: looking.role }) }));
vi.mock("@/lib/api/companies", () => ({ useCompany: () => ({ data: undefined }) }));
vi.mock("@/lib/api/app-connections", () => ({
  useAppConnections: ({ isEnabled = true }: { isEnabled?: boolean } = {}) => {
    asked.push(isEnabled);
    // A list nobody asked for holds nothing, whatever the server would say.
    return { data: isEnabled ? apps.data : undefined };
  },
}));

const ONE_APP = { connections: [{ id: "sample" }], crewApps: null };
const NO_APP = { connections: [], crewApps: null };
const row = () => screen.queryByRole("link", { name: "Connections" });

beforeEach(() => {
  asked.length = 0;
  apps.data = undefined;
});
afterEach(cleanup);

describe("Connections in the menu", () => {
  it.each(["owner", "admin"])("is listed for an %s without asking for their apps", (role) => {
    looking.role = role;
    apps.data = NO_APP;
    render(<SettingsNav />);
    expect(row()).not.toBeNull();
    expect(asked).toEqual([false]);
  });

  it.each(["member", "read_only", "bookkeeper"])("is listed for a %s who has an app of their own, and not for one who has none", (role) => {
    looking.role = role;
    apps.data = ONE_APP;
    render(<SettingsNav />);
    expect(row()?.getAttribute("href")).toBe("/settings/webhooks");
    expect(asked).toEqual([true]);
    cleanup();
    apps.data = NO_APP;
    render(<SettingsNav />);
    expect(row()).toBeNull();
  });

  it("is not listed while their apps are still being read, or can't be", () => {
    looking.role = "member";
    apps.data = undefined;
    render(<SettingsNav />);
    expect(row()).toBeNull();
  });

  it("is the only row a role gets this way", () => {
    for (const role of MEMBER_ROLES) {
      looking.role = role;
      apps.data = NO_APP;
      render(<SettingsNav asList />);
      const without = new Set(screen.getAllByRole("link").map((link) => link.textContent));
      cleanup();
      apps.data = ONE_APP;
      render(<SettingsNav asList />);
      const withOne = screen.getAllByRole("link").map((link) => link.textContent);
      cleanup();
      expect(withOne.filter((name) => !without.has(name)), role).toEqual(
        role === "owner" || role === "admin" ? [] : ["Connections"],
      );
    }
  });
});
