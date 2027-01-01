/** @vitest-environment happy-dom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/error";

import { MfaGate } from "./mfa-gate";

const { api, server, unenroll } = vi.hoisted(() => ({
  api: vi.fn<(path: string) => Promise<unknown>>(),
  server: { enrolled: false, factors: [] as { id: string; status: string }[] },
  unenroll: vi.fn<(params: { factorId: string }) => Promise<unknown>>(),
}));

vi.mock("@/lib/api/client", () => ({ apiFetch: api }));
vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => "company-1" }));
vi.mock("@/components/shell/gate-escape", () => ({
  GateSignOut: () => <button type="button">Sign out</button>,
}));
vi.mock("@/lib/supabase/browser", () => ({
  getSupabaseBrowser: () => ({
    auth: {
      mfa: {
        listFactors: async () => ({ data: { all: server.factors }, error: null }),
        unenroll,
        enroll: async () => ({
          data: { id: "factor-1", totp: { qr_code: "data:image/svg+xml,qr", secret: "SECRET" } },
          error: null,
        }),
        challengeAndVerify: async () => {
          server.enrolled = true;
          return { data: {}, error: null };
        },
      },
    },
  }),
}));

function renderGate() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MfaGate>
        <p>the inbox</p>
      </MfaGate>
    </QueryClientProvider>,
  );
}

async function setUpWithAnAuthenticator() {
  fireEvent.click(await screen.findByRole("button", { name: "Use an authenticator app" }));
  fireEvent.change(await screen.findByLabelText("Six-digit code"), {
    target: { value: "123456" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Turn it on" }));
  await screen.findByText("AAAAA-11111");
}

beforeEach(() => {
  server.enrolled = false;
  server.factors = [];
  unenroll.mockReset().mockResolvedValue({ data: {}, error: null });
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: vi.fn(async () => {}) },
  });
  api.mockImplementation(async (path) => {
    if (path === "/v1/mfa") {
      return { factors: [], enrolled: server.enrolled, recovery_codes_remaining: 0, aal: "aal1" };
    }
    if (path === "/v1/mfa/recovery-codes") return { codes: ["AAAAA-11111", "BBBBB-22222"] };
    if (path === "/v1/mfa/proof") return undefined;
    if (path === "/v1/me") return { user_id: "user-1", display_name: "Ana", memberships: [] };
    if (server.enrolled) return { id: "company-1", name: "Brightside" };
    throw new ApiError("mfa_required", "Set it up to carry on.", 403);
  });
});

afterEach(cleanup);

describe(MfaGate, () => {
  it("sets up two-factor on the wall and stays until the recovery codes are saved", async () => {
    renderGate();
    await setUpWithAnAuthenticator();
    await waitFor(() => {
      expect(api.mock.calls.filter(([path]) => path === "/v1/company").length).toBeGreaterThan(1);
    });
    expect(screen.getByText("AAAAA-11111").isConnected).toBe(true);
    expect(screen.queryByText("the inbox")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "I've saved them" })).toHaveProperty("disabled", false);
    });
    fireEvent.click(screen.getByRole("button", { name: "I've saved them" }));
    await screen.findByText("the inbox");
  });

  it("keeps the codes up when the browser refuses the copy", async () => {
    vi.mocked(navigator.clipboard.writeText).mockRejectedValue(new Error("denied"));
    renderGate();
    await setUpWithAnAuthenticator();
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await Promise.resolve();
    expect(screen.getByRole("button", { name: "I've saved them" })).toHaveProperty("disabled", true);
  });

  it("starts over when an earlier setup was closed halfway", async () => {
    server.factors = [
      { id: "unfinished", status: "unverified" },
      { id: "in-use", status: "verified" },
    ];
    renderGate();
    fireEvent.click(await screen.findByRole("button", { name: "Use an authenticator app" }));
    await screen.findByLabelText("Six-digit code");
    expect(unenroll.mock.calls).toEqual([[{ factorId: "unfinished" }]]);
  });

  it("sets nothing up for somebody who closed the question about who they are", async () => {
    const answer = api.getMockImplementation();
    api.mockImplementation(async (path) => {
      if (path === "/v1/mfa/proof") {
        throw new ApiError("confirmation_code_required", "The code wasn't entered.", 403);
      }
      return answer?.(path);
    });
    renderGate();
    fireEvent.click(await screen.findByRole("button", { name: "Use an authenticator app" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The code wasn't entered.");
    expect(screen.queryByLabelText("Six-digit code")).toBeNull();
    expect(api).toHaveBeenCalledWith(
      "/v1/mfa/proof", { method: "POST", companyId: "company-1", body: {} },
    );
  });

  it("links to no page, because every page is behind the wall", async () => {
    renderGate();
    await screen.findByRole("button", { name: "Use an authenticator app" });
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });
});
