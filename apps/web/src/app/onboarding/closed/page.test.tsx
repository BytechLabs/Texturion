// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/error";
import type { ClosedWorkspace, Membership } from "@/lib/api/types";
import ClosedWorkspacePage from "./page";

const { replace, apiFetch, writeCookie, server } = vi.hoisted(() => ({
  replace: vi.fn(),
  apiFetch: vi.fn(),
  writeCookie: vi.fn(),
  server: { closed: [] as unknown[], locked: [] as unknown[], memberships: [] as unknown[], invites: [] as unknown[] },
}));

vi.mock("next/navigation", () => {
  const router = { replace };
  return { useRouter: () => router };
});
vi.mock("@/lib/auth/use-session-ready", () => ({ useSession: () => ({ userId: "u-1" }) }));
vi.mock("@/lib/company/cookie", () => ({ writeCompanyCookie: writeCookie }));
vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => "unused" }));
vi.mock("@/lib/api/client", () => ({ apiFetch }));
vi.mock("@/components/auth/mfa-challenge", () => ({
  MfaChallenge: ({ onVerified, footer }: { onVerified: () => void; footer?: ReactNode }) => (
    <>
      <button type="button" onClick={onVerified}>Enter the code</button>
      {footer}
    </>
  ),
}));

const HARBOUR: ClosedWorkspace = {
  company_id: "c-harbour",
  name: "Harbour Painting",
  role: "owner",
  erased_on: "2027-01-23T18:00:00Z",
  plan_renews_on: "2027-01-08T18:00:00Z",
};

function mount(closed: ClosedWorkspace[], memberships: Partial<Membership>[] = []) {
  server.closed = closed;
  server.memberships = memberships;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ClosedWorkspacePage />
    </QueryClientProvider>,
  );
}

/** The server: reopening moves the workspace back to the ones that are open. */
function answer(path: string): unknown {
  if (path === "/v1/me") {
    return {
      user_id: "u-1",
      display_name: "Jo",
      memberships: server.memberships,
      closed_workspaces: server.closed,
      locked_workspaces: server.locked,
    };
  }
  if (path === "/v1/invites/mine") return { data: server.invites };
  throw new Error(`unexpected request: ${path}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  server.invites = [];
  server.locked = [];
  apiFetch.mockImplementation(async (path: string) => answer(path));
});

afterEach(cleanup);

function reopenAnswers(planRunning: boolean) {
  apiFetch.mockImplementation(async (path: string) => {
    if (path !== "/v1/company/reopen") return answer(path);
    server.memberships = [{ company_id: HARBOUR.company_id, name: HARBOUR.name, role: "owner" }];
    server.closed = [];
    return { plan_running: planRunning };
  });
}

describe("a closed workspace", () => {
  it("tells its owner when it is erased, and when the plan would renew", async () => {
    mount([HARBOUR]);
    await screen.findByRole("heading", { name: "Harbour Painting is closed" });
    expect(screen.getByText(/erased on Jan 23, 2027/)).toBeDefined();
    expect(screen.getByText(/renews on Jan 8, 2027/)).toBeDefined();
  });

  it("says that support locked one, with nothing to press for it", async () => {
    server.locked = [{ company_id: "c-locked", name: "Cedar Plumbing" }];
    mount([]);
    await screen.findByRole("heading", { name: "Cedar Plumbing is locked for now" });
    expect(screen.getByText(/finding out whose it is/)).toBeDefined();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link", { name: "Start a new workspace" })).toBeNull();
    expect(replace).not.toHaveBeenCalled();
  });

  it("says nothing about a renewal when there won't be one", async () => {
    mount([{ ...HARBOUR, plan_renews_on: null }]);
    await screen.findByRole("button", { name: "Reopen Harbour Painting" });
    expect(screen.queryByText(/renews/)).toBeNull();
  });

  it.each([
    ["the app", true, "/for-you"],
    ["Billing when the plan has ended", false, "/settings/billing"],
  ])("reopens and goes to %s", async (_, planRunning, destination) => {
    reopenAnswers(planRunning);
    mount([HARBOUR]);
    fireEvent.click(await screen.findByRole("button", { name: "Reopen Harbour Painting" }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith(destination));
    expect(replace).toHaveBeenCalledOnce();
    expect(apiFetch).toHaveBeenCalledWith("/v1/company/reopen", {
      method: "POST",
      companyId: HARBOUR.company_id,
    });
    expect(writeCookie).toHaveBeenCalledWith(HARBOUR.company_id);
  });

  it("says why it couldn't be reopened and lets them try again", async () => {
    apiFetch.mockImplementation(async (path: string) => {
      if (path !== "/v1/company/reopen") return answer(path);
      throw new ApiError("conflict", "This workspace is being erased and can't be reopened.", 409);
    });
    mount([HARBOUR]);
    fireEvent.click(await screen.findByRole("button", { name: "Reopen Harbour Painting" }));

    expect((await screen.findByRole("alert")).textContent).toContain("being erased");
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Reopen Harbour Painting" }).disabled,
    ).toBe(false);
  });

  it("asks for the second sign-in step, then reopens without another press", async () => {
    let verified = false;
    apiFetch.mockImplementation(async (path: string) => {
      if (path !== "/v1/company/reopen") return answer(path);
      if (!verified) throw new ApiError("mfa_challenge_required", "Enter the code.", 403);
      return { plan_running: true };
    });
    mount([HARBOUR]);
    fireEvent.click(await screen.findByRole("button", { name: "Reopen Harbour Painting" }));

    const code = await screen.findByRole("button", { name: "Enter the code" });
    verified = true;
    fireEvent.click(code);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/for-you"));
  });

  it("goes back to the closed workspace without a code", async () => {
    apiFetch.mockImplementation(async (path: string) => {
      if (path !== "/v1/company/reopen") return answer(path);
      throw new ApiError("mfa_challenge_required", "Enter the code.", 403);
    });
    mount([HARBOUR]);
    fireEvent.click(await screen.findByRole("button", { name: "Reopen Harbour Painting" }));

    fireEvent.click(await screen.findByRole("button", { name: "Back" }));
    await screen.findByRole("button", { name: "Reopen Harbour Painting" });
    expect(replace).not.toHaveBeenCalled();
  });

  it("tells the crew who can reopen it, without a button that would be refused", async () => {
    mount([{ ...HARBOUR, role: "member", plan_renews_on: null }]);
    await screen.findByText(/The owner can reopen it until Jan 23, 2027/);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("still offers a team that invited them, and a new workspace", async () => {
    server.invites = [{ id: "invite-1", company_name: "Brightside Plumbing" }];
    mount([HARBOUR]);
    const join = await screen.findByRole("link", { name: "Join Brightside Plumbing" });
    expect(join.getAttribute("href")).toBe("/invite/invite-1");
    expect(screen.getByRole("link", { name: "Start a new workspace" }).getAttribute("href")).toBe(
      "/onboarding/name",
    );
  });

  it("leads somebody with another workspace back to it", async () => {
    mount([HARBOUR], [{ company_id: "c-2", name: "Brightside Plumbing", role: "owner" }]);
    const back = await screen.findByRole("link", { name: "Back to Brightside Plumbing" });
    expect(back.getAttribute("href")).toBe("/for-you");
    expect(screen.queryByRole("link", { name: "Start a new workspace" })).toBeNull();
  });

  it("goes to the app when nothing is closed", async () => {
    mount([]);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/for-you"));
  });
});
