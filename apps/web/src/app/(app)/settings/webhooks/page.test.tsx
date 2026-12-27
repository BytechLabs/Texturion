/**
 * @vitest-environment happy-dom
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WEBHOOK_EVENT_TYPES } from "@loonext/shared";

import type { RequestOptions } from "@/lib/api/core";
import { ApiError } from "@/lib/api/error";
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

const WORKING: WebhookEndpoint = {
  ...STOPPED,
  id: "w2",
  url: "https://books.example.com/in",
  description: "Accounting tool",
  active: true,
  disabled_reason: null,
  disabled_at: null,
  consecutive_failures: 0,
  last_success_at: "2026-12-02T14:00:00Z",
  last_failure_at: null,
};
const PAUSED: WebhookEndpoint = { ...WORKING, id: "w3", description: "Mailing list", active: false };
const FAILING: WebhookEndpoint = {
  ...WORKING,
  id: "w4",
  description: "Warehouse",
  consecutive_failures: 2,
};
const REFUSED: WebhookEndpoint = {
  ...STOPPED,
  url: "https://old.example.com:8443/in",
  disabled_reason: "webhooks.urlError.otherPort",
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
    if (answer instanceof Error) throw answer;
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

const press = async (name: string | RegExp) => {
  fireEvent.click(await screen.findByRole("button", { name }));
};
const type = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
/** The buttons of the open dialog in order, rows included, without the "Close" every one has. */
const choices = async () =>
  within(await screen.findByRole("dialog"))
    .getAllByRole("button")
    .map((button) => button.textContent)
    .filter((name) => name !== "Close");
const warningsIn = (element: HTMLElement) => element.querySelectorAll(".lucide-triangle-alert").length;

describe("the list of connections", () => {
  it("puts the ones that need somebody first, and leaves the rest as they came", async () => {
    show(PAUSED, WORKING, FAILING, STOPPED);
    const first = await screen.findByRole("button", { name: /Scheduling tool/ });
    const rows = [...(first.parentElement?.children ?? [])];
    expect(rows.map((row) => row.textContent)).toEqual([
      "Scheduling toolStopped",
      "WarehouseRetrying",
      "Mailing listPaused",
      "Accounting tool",
    ]);
    expect(rows.map((row) => warningsIn(row as HTMLElement))).toEqual([1, 0, 0, 0]);
  });

  it("has no buttons on a row", async () => {
    show(STOPPED, WORKING);
    const row = await screen.findByRole("button", { name: /Scheduling tool/ });
    expect(within(row).queryAllByRole("button")).toEqual([]);
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Scheduling toolStopped",
      "Accounting tool",
      "Add a connection",
    ]);
  });

  it("goes by the address only when there is no name", async () => {
    show(WORKING, { ...STOPPED, description: null });
    await expect(screen.findByText("https://old.example.com/in")).resolves.toBeDefined();
    expect(screen.queryByText("https://books.example.com/in")).toBeNull();
  });
});

describe("a connection that was opened", () => {
  it("offers to turn a stopped one back on", async () => {
    answers["PATCH /v1/webhooks/w1"] = { endpoint: { ...STOPPED, active: true } };
    show(STOPPED);
    await press(/Scheduling tool/);
    await expect(choices()).resolves.toEqual([
      "Turn back on",
      "Edit",
      "For your developer",
      "Remove",
    ]);
    expect(screen.getByText(/Your app refused too many deliveries/)).toBeDefined();

    await press("Turn back on");
    await waitFor(() =>
      expect(sent()).toEqual([{ route: "PATCH /v1/webhooks/w1", body: { active: true } }]),
    );
  });

  it("shows the result of a pause in place, without a message", async () => {
    answers["PATCH /v1/webhooks/w2"] = { endpoint: { ...WORKING, active: false } };
    show(WORKING);
    await press(/Accounting tool/);
    await expect(choices()).resolves.toEqual([
      "Edit",
      "Pause",
      "For your developer",
      "Remove",
    ]);

    answers["GET /v1/webhooks"] = { endpoints: [{ ...WORKING, active: false }], cap: 10 };
    await press("Pause");
    await screen.findByRole("button", { name: "Turn back on" });
    expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
    expect(sent()).toEqual([{ route: "PATCH /v1/webhooks/w2", body: { active: false } }]);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("says which rule an address broke, and offers only a new address", async () => {
    show(REFUSED);
    await press(/Scheduling tool/);
    await expect(choices()).resolves.toEqual([
      "Change the address",
      "For your developer",
      "Remove",
    ]);
    expect(screen.getByText(/Take the number out/)).toBeDefined();

    await press("Change the address");
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    const field = screen.getByLabelText("Where should we send it?");
    expect(field).toHaveProperty("value", REFUSED.url);
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText(/Take the number out/)).toBeDefined();
  });

  it("says that a test is on its way, and can't be pressed twice", async () => {
    let answer: (result: unknown) => void = () => undefined;
    answers["POST /v1/webhooks/w2/test"] = new Promise((resolve) => {
      answer = resolve;
    });
    show(WORKING);
    await press(/Accounting tool/);
    await press("For your developer");
    await press("Send a test");
    await expect(screen.findByRole("button", { name: "Sending…" })).resolves.toHaveProperty(
      "disabled",
      true,
    );
    answer({ ok: true, status: 200 });
    await screen.findByRole("button", { name: /^Send a test.*This connection works/ });
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("says on the row what went wrong with a test", async () => {
    answers["POST /v1/webhooks/w2/test"] = { ok: false, status: 404 };
    show(WORKING);
    await press(/Accounting tool/);
    await press("For your developer");
    await press("Send a test");
    const row = await screen.findByRole("button", { name: /^Send a test.*refused this \(error 404\)/ });
    expect(warningsIn(row)).toBe(1);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("asks before removing, and says so when it fails", async () => {
    show(WORKING);
    await press(/Accounting tool/);
    await press("Remove");
    await screen.findByText("Remove “Accounting tool”?");
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(sent()).toEqual([]);

    await press("Remove it");
    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
    expect(sent()[0].route).toBe("DELETE /v1/webhooks/w2");
  });

  it("asks before a new signing key, then shows it once", async () => {
    answers["POST /v1/webhooks/w2/secret"] = { endpoint: WORKING, secret_once: "whsec_2" };
    show(WORKING);
    await press(/Accounting tool/);
    await press("For your developer");
    await press("Create a new signing key");
    expect(sent()).toEqual([]);
    await press("Create a new key");
    await expect(screen.findByText("whsec_2")).resolves.toBeDefined();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("what was sent", () => {
  it("marks what didn't arrive, and gives only the time for what did", async () => {
    const at = "2026-12-02T15:00:00Z";
    answers["GET /v1/webhooks/w2/deliveries"] = {
      deliveries: [
        { id: "d1", event_type: "task.created", status: "pending", attempts: 1, response_status: 500, created_at: at },
        { id: "d2", event_type: "something.new", status: "succeeded", attempts: 1, response_status: 200, created_at: at },
        { id: "d3", event_type: "task.completed", status: "failed", attempts: 8, response_status: null, created_at: at },
        { id: "d4", event_type: "call.completed", status: "pending", attempts: 0, response_status: null, created_at: at },
      ],
    };
    show(WORKING);
    await press(/Accounting tool/);
    await press("For your developer");
    await press("Recent deliveries");

    await screen.findByText("A task is added");
    const rows = screen.getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringMatching(/^A task is addedRetrying.*Your app refused it \(error 500\)/),
      expect.stringMatching(/^something\.new(?!.*error)/),
      expect.stringContaining("Gave up"),
      expect.stringContaining("Sending"),
    ]);
    expect(rows.map(warningsIn)).toEqual([0, 0, 1, 0]);

    await press("Back");
    // Folded open, as it was left.
    await expect(choices()).resolves.toContain("Recent deliveries");
  });

  it("doesn't say that a stopped connection is still trying", async () => {
    answers["GET /v1/webhooks/w1/deliveries"] = {
      deliveries: [
        { id: "d1", event_type: "task.created", status: "pending", attempts: 2, response_status: 500, created_at: "2026-12-02T15:00:00Z" },
      ],
    };
    show(STOPPED);
    await press(/Scheduling tool/);
    await press("For your developer");
    await press("Recent deliveries");
    await expect(screen.findByText("Gave up")).resolves.toBeDefined();
  });

  it("offers another try when the deliveries can't load, instead of saying nothing was sent", async () => {
    show(STOPPED);
    await press(/Scheduling tool/);
    await press("For your developer");
    await press("Recent deliveries");
    await screen.findByRole("button", { name: "Try again" });
    expect(screen.queryByText("Nothing has been sent to this address yet.")).toBeNull();
  });
});

describe("the form", () => {
  it("lets a stopped connection's address be changed, and says it started again", async () => {
    answers["PATCH /v1/webhooks/w1"] = { endpoint: { ...STOPPED, active: true } };
    show(STOPPED);
    await press(/Scheduling tool/);
    await press("Edit");
    type("Where should we send it?", "https://new.example.com/in");
    await press("Save");

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Saved. We're sending again."));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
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

  it("closes on the cross, its only way out, and changes nothing", async () => {
    show(WORKING);
    await press(/Accounting tool/);
    await press("Edit");
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    await press("Close");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getAllByRole("button", { name: /Accounting tool/ })).toHaveLength(1);
  });

  it("says at the address why it was refused, until the address changes", async () => {
    answers["POST /v1/webhooks"] = new ApiError(
      "validation_failed",
      "webhooks.urlError.otherPort",
      422,
    );
    show();
    await press("Add a connection");
    type("Where should we send it?", "https://hooks.example.com:8443/in");
    await press("Save");

    const reason = await screen.findByText(/Take the number out/);
    const field = screen.getByLabelText("Where should we send it?");
    expect(warningsIn(reason)).toBe(1);
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(field.getAttribute("aria-describedby")).toBe(reason.id);
    expect(document.activeElement).toBe(field);
    expect(toast.error).not.toHaveBeenCalled();

    type("Where should we send it?", "https://hooks.example.com/in");
    expect(screen.queryByText(/Take the number out/)).toBeNull();
    expect(field.getAttribute("aria-invalid")).toBeNull();
  });

  it("keeps the choices folded, and says how many are picked", async () => {
    show({ ...WORKING, events: ["task.created", "task.completed"] });
    await press(/Accounting tool/);
    await press("Edit");
    const row = await screen.findByRole("button", { name: /What should we send\?/ });
    expect(row.textContent).toBe(`What should we send?2 of ${WEBHOOK_EVENT_TYPES.length}`);
    expect(row.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("switch")).toBeNull();

    fireEvent.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    const choice = screen.getByRole("checkbox", { name: "A task is added" });
    expect(choice.getAttribute("aria-checked")).toBe("true");
  });

  it("sends only what was picked once 'everything' is off", async () => {
    answers["POST /v1/webhooks"] = { endpoint: STOPPED, secret_once: "whsec_1" };
    show();
    await press("Add a connection");
    type("Where should we send it?", "hooks.example.com");
    await press(/What should we send\?.*Everything/);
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
});
