// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import OnboardingDispatchPage from "./page";

const { replace, onboarding, invites } = vi.hoisted(() => ({
  replace: vi.fn(),
  onboarding: { companyId: null as string | null, hasClosedWorkspace: false },
  invites: vi.fn(),
}));

vi.mock("next/navigation", () => {
  const router = { replace };
  return { useRouter: () => router };
});
vi.mock("@/lib/api/team", () => ({ useMyInvites: invites }));
vi.mock("@/lib/supabase/browser", () => ({
  getSupabaseBrowser: () => ({
    auth: { getSession: async () => ({ data: { session: null } }) },
  }),
}));
vi.mock("./use-onboarding-state", () => ({
  useOnboardingState: () => ({
    status: "ready",
    companyId: onboarding.companyId,
    hasClosedWorkspace: onboarding.hasClosedWorkspace,
    company: null,
    draft: {},
    snapshot: { company: null, registration: null, canManageRegistration: false, draft: {} },
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  onboarding.companyId = null;
  onboarding.hasClosedWorkspace = false;
});

afterEach(cleanup);

describe("where onboarding starts", () => {
  it("offers to join the team that invited them, or to set up their own business", async () => {
    invites.mockReturnValue({
      isPending: false,
      data: { data: [{ id: "invite-1", company_name: "Harbour Painting" }] },
    });
    render(<OnboardingDispatchPage />);

    const join = await screen.findByRole("link", { name: "Join Harbour Painting" });
    expect(join.getAttribute("href")).toBe("/invite/invite-1");
    expect(
      screen.getByRole("link", { name: "Set up my own business" }).getAttribute("href"),
    ).toBe("/onboarding/name");
    expect(replace).not.toHaveBeenCalled();
  });

  it("waits to hear about invites before starting setup", () => {
    invites.mockReturnValue({ isPending: true, data: undefined });
    render(<OnboardingDispatchPage />);
    expect(replace).not.toHaveBeenCalled();
  });

  it.each([
    ["there are none", { isPending: false, data: { data: [] } }],
    ["they can't be read", { isPending: false, data: undefined }],
  ])("starts setup when %s", async (_name, answer) => {
    invites.mockReturnValue(answer);
    render(<OnboardingDispatchPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/onboarding/name"));
  });

  it("goes to the closed workspace before offering setup", async () => {
    onboarding.hasClosedWorkspace = true;
    invites.mockReturnValue({ isPending: true, data: undefined });
    render(<OnboardingDispatchPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/onboarding/closed"));
    expect(replace).toHaveBeenCalledOnce();
  });

  it("doesn't look for invites once they have a company", async () => {
    onboarding.companyId = "company-1";
    invites.mockReturnValue({ isPending: true, data: undefined });
    render(<OnboardingDispatchPage />);
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(invites).toHaveBeenCalledWith(false);
  });
});
