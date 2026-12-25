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
afterEach(cleanup);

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

const press = async (name: string) => {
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

  it("lists switched-off keys apart, with nothing to press", async () => {
    show([ZAPIER, OLD_WEBSITE], () => null);
    await expect(screen.findByText("Old website")).resolves.toBeDefined();
    expect(screen.getByRole("heading", { name: "Switched off" })).toBeDefined();
    expect(screen.getAllByRole("button", { name: "Switch off" })).toHaveLength(1);
  });

  it("says so when switching a key off fails", async () => {
    show([ZAPIER], () => {
      throw new Error("offline");
    });
    await press("Switch off");
    await press("Switch it off");
    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
  });
});
