/**
 * @vitest-environment happy-dom
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WEBHOOK_EVENT_TYPES } from "@loonext/shared";

import type { RequestOptions } from "@/lib/api/core";
import type { WebhookEndpoint } from "@/lib/api/webhooks";

import WebhooksPage from "./page";

const { apiFetch, toast } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/api/client", () => ({
  apiFetch: (path: string, options?: RequestOptions) => apiFetch(path, options),
}));
vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => "co-1" }));
vi.mock("sonner", () => ({ toast }));

const STOPPED: WebhookEndpoint = {
  id: "w1",
  url: "https://old.example.com/in",
  description: "Scheduling tool",
  events: [...WEBHOOK_EVENT_TYPES],
  active: false,
  disabled_reason: "webhooks.disabled.tooManyFailures",
  disabled_at: "2026-12-01T00:00:00Z",
  consecutive_failures: 20,
  last_success_at: null,
  last_failure_at: "2026-12-01T00:00:00Z",
  created_by: "u1",
  created_at: "2026-11-01T00:00:00Z",
};

let answers: Record<string, unknown>;

/** What the page sent, as "PATCH /v1/webhooks/w1" and its body. */
const sent = () =>
  apiFetch.mock.calls
    .filter(([, options]) => (options?.method ?? "GET") !== "GET")
    .map(([path, options]) => ({ route: `${options.method} ${path}`, body: options.body }));

beforeEach(() => {
  answers = {};
  vi.clearAllMocks();
  apiFetch.mockImplementation(async (path: string, options: RequestOptions = {}) => {
    const answer = answers[`${options.method ?? "GET"} ${path}`];
    if (answer === undefined) throw new Error(`no answer for ${path}`);
    return answer;
  });
});
afterEach(cleanup);

function show(...endpoints: WebhookEndpoint[]) {
  answers["GET /v1/webhooks"] = { endpoints, cap: 10 };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WebhooksPage />
    </QueryClientProvider>,
  );
}

const press = async (name: string) => {
  fireEvent.click(await screen.findByRole("button", { name }));
};
const type = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
async function choose(action: string) {
  fireEvent.keyDown(await screen.findByRole("button", { name: "More actions for Scheduling tool" }), {
    key: "Enter",
  });
  fireEvent.click(await screen.findByRole("menuitem", { name: action }));
}

describe("the Connections page", () => {
  it("lets a stopped connection's address be changed, and says it started again", async () => {
    answers["PATCH /v1/webhooks/w1"] = { endpoint: { ...STOPPED, active: true } };
    show(STOPPED);
    await press("Edit");
    type("Where should we send it?", "https://new.example.com/in");
    await press("Save");

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Saved. We're sending again."));
    expect(sent()).toEqual([
      {
        route: "PATCH /v1/webhooks/w1",
        body: {
          url: "https://new.example.com/in",
          description: "Scheduling tool",
          events: [...WEBHOOK_EVENT_TYPES],
        },
      },
    ]);
  });

  it("says which rule an address broke, and offers only a new address", async () => {
    show({ ...STOPPED, disabled_reason: "webhooks.urlError.otherPort" });
    await expect(screen.findByText(/can't include a port number/)).resolves.toBeDefined();
    expect(screen.getByRole("button", { name: "Edit" })).toBeDefined();
    expect(screen.queryByRole("button", { name: "Turn back on" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Send a test" })).toBeNull();
  });

  it("sends only what was picked once 'everything' is off", async () => {
    answers["POST /v1/webhooks"] = { endpoint: STOPPED, secret_once: "whsec_1" };
    show();
    await press("Add a connection");
    type("Where should we send it?", "hooks.example.com");
    fireEvent.click(screen.getByRole("switch", { name: "Send everything that happens" }));
    expect(screen.getByRole("button", { name: "Save" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("checkbox", { name: "A task is added" }));
    await press("Save");

    await expect(screen.findByText("whsec_1")).resolves.toBeDefined();
    expect(sent()[0].body).toEqual({
      url: "hooks.example.com",
      description: "",
      events: ["task.created"],
    });
  });

  it("says what was sent, and what the other app answered when it failed", async () => {
    answers["GET /v1/webhooks/w1/deliveries"] = {
      deliveries: [
        { id: "d1", event_type: "task.created", status: "pending", response_status: 500, created_at: "2026-12-02T15:00:00Z" },
        { id: "d2", event_type: "something.new", status: "succeeded", response_status: 200, created_at: "2026-12-02T14:00:00Z" },
      ],
    };
    show(STOPPED);
    await choose("Recent deliveries");

    await expect(screen.findByText("A task is added")).resolves.toBeDefined();
    expect(screen.getByText("Waiting to retry. Your app answered 500.")).toBeDefined();
    expect(screen.getByText("something.new")).toBeDefined();
    expect(screen.getByText("Delivered")).toBeDefined();
  });

  it("offers another try when the deliveries can't load, instead of saying nothing was sent", async () => {
    show(STOPPED);
    await choose("Recent deliveries");
    await screen.findByRole("button", { name: "Try again" });
    expect(screen.queryByText("Nothing has been sent to this address yet.")).toBeNull();
  });

  it("says so when removing fails", async () => {
    show(STOPPED);
    await choose("Remove");
    await press("Remove it");
    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
  });
});
