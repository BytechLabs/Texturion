/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { canSeeSettingsSection } from "@loonext/shared";
import type { MemberRole } from "@loonext/shared";

import AccountSettingsPage from "./page";

const { state, leave } = vi.hoisted(() => ({ state: { role: "member" }, leave: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("@/lib/supabase/browser", () => ({
  getSupabaseBrowser: () => ({
    auth: { getUser: async () => ({ data: { user: { email: "sam@example.test", identities: [] } }, error: null }) },
  }),
}));
vi.mock("@/lib/api/me", () => ({ useMe: () => ({ data: { has_password: true } }) }));
vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ companyId: "c-1", role: state.role, membership: { name: "Reed Roofing" } }),
}));
vi.mock("@/lib/api/team", () => ({
  useLeaveWorkspace: () => ({ isPending: false, mutateAsync: leave }),
}));
vi.mock("@/components/settings/account-methods", () => ({ AccountMethods: () => null }));
vi.mock("@/components/settings/change-email-card", () => ({ ChangeEmailCard: () => null }));
vi.mock("@/components/settings/change-password-card", () => ({ ChangePasswordCard: () => null }));
vi.mock("@/components/settings/two-factor-card", () => ({ TwoFactorCard: () => null }));
vi.mock("@/components/settings/delete-account-card", () => ({
  DeleteAccountCard: () => <p>Delete your account</p>,
}));

afterEach(cleanup);

function open(role: MemberRole) {
  state.role = role;
  render(<AccountSettingsPage />);
}

describe("leaving a workspace", () => {
  it("is on a page a member can open, and asks before it happens", async () => {
    expect(canSeeSettingsSection("account", "member")).toBe(true);
    open("member");
    fireEvent.click(await screen.findByRole("button", { name: "Leave workspace" }));
    expect(screen.getByRole("dialog").textContent).toContain("Leave Reed Roofing?");
    expect(leave).not.toHaveBeenCalled();
  });

  it("is not offered to the owner", async () => {
    open("owner");
    await screen.findByText("Delete your account");
    expect(screen.queryByRole("button", { name: "Leave workspace" })).toBeNull();
  });
});
