/**
 * @vitest-environment happy-dom
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiKey } from "@/lib/api/api-keys";
import type { RequestOptions } from "@/lib/api/core";

import ApiKeysPage from "./page";

const { apiFetch, toast } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/api/client", () => ({
  apiFetch: (path: string, options?: RequestOptions) => apiFetch(path, options),
}));
vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => "co-1" }));
vi.mock("sonner", () => ({ toast }));

const ZAPIER: ApiKey = {
  id: "k1",
  name: "Zapier",
  token_prefix: "lnx_aaaaaaaa",
  scopes: ["tasks:read"],
  created_by: "u1",
  created_at: "2026-11-01T00:00:00Z",
  last_used_at: null,
  revoked_at: null,
  revoked_by: null,
  expires_at: null,
};
const OLD_WEBSITE: ApiKey = {
  ...ZAPIER,
  id: "k2",
  name: "Old website",
  revoked_at: "2026-11-25T15:00:00Z",
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function show(keys: ApiKey[], answerWrite: () => unknown) {
  apiFetch.mockImplementation(async (_path: string, options: RequestOptions = {}) =>
    (options.method ?? "GET") === "GET" ? { keys, cap: 10, live: keys.length } : answerWrite(),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ApiKeysPage />
    </QueryClientProvider>,
  );
}

const press = async (name: string | RegExp) => {
  fireEvent.click(await screen.findByRole("button", { name }));
};

describe("the API keys page", () => {
  it("starts a new key with reading only, and can let it set up its own connections", async () => {
    show([], () => ({ key: ZAPIER, token_once: "shown once" }));
    await press("Create a key");
    fireEvent.change(screen.getByLabelText("What is this key for?"), { target: { value: "Zapier" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Set up its own connections" }));
    await press("Create key");

    await expect(screen.findByText("shown once")).resolves.toBeDefined();
    expect(apiFetch).toHaveBeenCalledWith(
      "/v1/api-keys",
      expect.objectContaining({
        method: "POST",
        body: {
          name: "Zapier",
          scopes: [
            "conversations:read",
            "messages:read",
            "contacts:read",
            "tasks:read",
            "webhooks:manage",
          ],
        },
      }),
    );
  });

  it("says in words how long ago a key was used, so 6 minutes never reads as 6 months", async () => {
    const at = new Date(Date.now() - 6.5 * 60_000).toISOString();
    show([{ ...ZAPIER, last_used_at: at }], () => null);
    await expect(screen.findByText("Last used 6 minutes ago")).resolves.toBeDefined();
  });

  it("says yesterday with a small letter, because it is in a sentence", async () => {
    vi.useFakeTimers({ now: new Date(2026, 10, 25, 12), toFake: ["Date"] });
    show([{ ...ZAPIER, last_used_at: new Date(2026, 10, 24, 9).toISOString() }], () => null);
    await expect(screen.findByText("Last used yesterday")).resolves.toBeDefined();
  });

  it("folds switched-off keys away, and opens one without a way to switch it off", async () => {
    show([ZAPIER, OLD_WEBSITE], () => null);
    await press("Switched off");
    expect(screen.queryByText(/lnx_/)).toBeNull();
    await press(/^Old website/);
    expect(screen.getByRole("dialog", { name: "Old website" }).textContent).toContain("lnx_aaaaaaaa");
    expect(screen.queryByRole("button", { name: "Switch off" })).toBeNull();
  });

  it("opens what a key can do, and asks before switching it off", async () => {
    show([ZAPIER], () => null);
    expect(screen.queryByText("See tasks")).toBeNull();
    await press(/^Zapier/);
    expect(screen.getByRole("dialog", { name: "Zapier" }).textContent).toContain("See tasks");

    await press("Switch off");
    expect(screen.getByRole("dialog", { name: "Switch off “Zapier”?" })).toBeDefined();
    expect(apiFetch).toHaveBeenCalledOnce();

    await press("Switch it off");
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        "/v1/api-keys/k1",
        expect.objectContaining({ method: "DELETE" }),
      ),
    );
  });

  it("says so when switching a key off fails", async () => {
    show([ZAPIER], () => {
      throw new Error("offline");
    });
    await press(/^Zapier/);
    await press("Switch off");
    await press("Switch it off");
    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
  });
});
