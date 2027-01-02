/**
 * @vitest-environment happy-dom
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { WEBHOOK_EVENT_TYPES } from "@loonext/shared";
import type { OfferedApp } from "@loonext/shared";

import type { RequestOptions } from "@/lib/api/core";
import type { AppConnection } from "@/lib/api/app-connections";
import { ApiError, parseErrorBody } from "@/lib/api/error";
import type { WebhookEndpoint } from "@/lib/api/webhooks";

import WebhooksPage from "./page";

const { apiFetch, toast, listed, server, looking } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  // Who is looking at the page: the owner, until a test says otherwise.
  looking: { role: "owner" },
  toast: { success: vi.fn(), error: vi.fn() },
  // The apps we list. Nobody, as in the repository, until a test lists some.
  listed: { apps: [] as OfferedApp[] },
  server: { base: "https://api.loonext.test" },
}));
vi.mock("@/lib/api/client", () => ({
  apiFetch: (path: string, options?: RequestOptions) => apiFetch(path, options),
  getApiBaseUrl: () => server.base,
}));
vi.mock("@loonext/shared", async (original) => ({
  ...(await original<object>()),
  registeredAppsOffered: () => listed.apps,
}));
vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "co-1",
  useActiveCompany: () => ({ companyId: "co-1", role: looking.role }),
}));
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
  // A server that lists no connected apps yet, which is every server today.
  answers = { "GET /v1/app-connections": parseErrorBody(404, { error: { code: "not_found", message: "No such route." } }) };
  listed.apps = [];
  looking.role = "owner";
  server.base = "https://api.loonext.test";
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
      "Add a connection",
      "Scheduling toolStopped",
      "Accounting tool",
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

const ASSISTANT: AppConnection = {
  id: "3f2b7c1e-6d5a-4b3c-9e8f-7a6b5c4d3e01",
  app: { name: "Sample Assistant", kind: "person" },
  whose: "yours",
  person: null,
  scopes: ["conversations:read", "messages:read", "drafts:write"],
  all_numbers: true,
  number_ids: [],
  connected_at: "2026-12-30T14:05:09.123456+00:00",
  expires_at: new Date(Date.now() + 90 * 24 * 3_600_000).toISOString().replace("Z", "+00:00"),
  last_used_at: null,
  state: "on",
  paused_by: null,
  can_pause: true,
  can_turn_on: false,
  can_disconnect: true,
};
/** As the server lists one that was paused: by somebody who runs the workspace, or by us. */
const APP_PAUSED = { state: "paused", paused_by: "admin", can_pause: false, can_turn_on: true } as const;
const APP_STOPPED = { state: "paused_by_us", paused_by: "us", can_pause: false } as const;
const ZAP: AppConnection = {
  ...ASSISTANT,
  id: "3f2b7c1e-6d5a-4b3c-9e8f-7a6b5c4d3e02",
  app: { name: "Sample Zaps", kind: "company" },
  whose: "company",
  scopes: ["contacts:read", "contacts:write", "messages:send"],
  expires_at: null,
  last_used_at: "2026-12-02T14:00:00+00:00",
};
const SAMS: AppConnection = {
  ...ASSISTANT,
  id: "3f2b7c1e-6d5a-4b3c-9e8f-7a6b5c4d3e03",
  whose: "crew",
  person: { id: "3f2b7c1e-6d5a-4b3c-9e8f-7a6b5c4d3e0a", name: "Sam Carter" },
};
const SOMEBODYS: AppConnection = {
  ...SAMS,
  id: "3f2b7c1e-6d5a-4b3c-9e8f-7a6b5c4d3e04",
  app: { name: "Sample Notes", kind: "person" },
  person: { id: "3f2b7c1e-6d5a-4b3c-9e8f-7a6b5c4d3e0b", name: null },
};
const FIRST_NUMBER = "3f2b7c1e-6d5a-4b3c-9e8f-7a6b5c4d3e11";
const SECOND_NUMBER = "3f2b7c1e-6d5a-4b3c-9e8f-7a6b5c4d3e12";

/** The switch for crew apps as the server says it: on, and this person's to change. */
const SWITCH_ON = { on: true, can_change: true };
/** The server's list: the apps, and the switch. */
const listOf = (apps: unknown[], crewApps: { on: boolean; can_change: boolean } = SWITCH_ON) => ({
  crew_apps: crewApps,
  connections: apps,
});
function showApps(apps: AppConnection[], ...endpoints: WebhookEndpoint[]) {
  answers["GET /v1/app-connections"] = listOf(apps);
  show(...endpoints);
}
/** The card that holds the crew's apps, by its title. */
const CREW_CARD = /^Crew members' apps$/;
/** The words of every row of every list on the page, card by card. */
const cards = () =>
  [...document.querySelectorAll(".divide-y")].map((list) => ({
    title: list.closest("section[aria-label]")?.querySelector("h2")?.textContent ?? null,
    rows: [...list.children].map((row) => row.textContent),
  }));
/** Whether one thing stands before another on the page. */
const comesBefore = (first: Element, second: Element) =>
  (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
const disconnectOf = (app: AppConnection) => `POST /v1/app-connections/${app.id}/disconnect`;
const changeOf = (app: AppConnection, what: "pause" | "turn-on") => `POST /v1/app-connections/${app.id}/${what}`;

const OFFERED_ASSISTANT: OfferedApp = {
  id: "sample_assistant",
  name: "Sample Assistant",
  works_at: "mcp",
  // With capitals, so a test sees the address go out to the letter.
  connect_at: "https://sample-assistant.com/Settings/Connectors",
};
const OFFERED_BOT: OfferedApp = {
  id: "sample_connector",
  name: "Sample Connector",
  works_at: "public_api",
  connect_at: "https://sample-automation.com/apps/loonext",
};
/** Every button outside a dialog, in the page's order. */
const pageButtons = () => screen.getAllByRole("button").map((button) => button.textContent);

describe("connected apps on the page", () => {
  it("is the list of addresses it always was while we list no app and none is connected", async () => {
    show(WORKING);
    await screen.findByRole("button", { name: /Accounting tool/ });
    expect(cards()).toEqual([{ title: null, rows: ["Accounting tool"] }]);
    expect(screen.queryByText("Nothing is connected yet.")).toBeNull();
    expect(screen.getByText(/^Send what happens here/)).toBeDefined();
    expect(screen.queryByText("Yours")).toBeNull();
    expect(screen.queryByText("The company's")).toBeNull();
    expect(screen.queryByText(CREW_CARD)).toBeNull();
    expect(screen.queryByText(/Couldn't load/)).toBeNull();
  });

  it("has one button that adds, in the header before every list", async () => {
    showApps([ASSISTANT, ZAP, SAMS], WORKING);
    await screen.findByRole("button", { name: /Sample Zaps/ });
    expect(pageButtons().filter((name) => name === "Add a connection")).toHaveLength(1);
    const add = screen.getByRole("button", { name: "Add a connection" });
    expect(add.closest("header")).not.toBeNull();
    expect(comesBefore(add, screen.getByRole("button", { name: /Sample Assistant.*Not used yet/ }))).toBe(true);
  });

  it("has the same button in the same place with nothing connected, and no second one in the empty card", async () => {
    show();
    await screen.findByText("Nothing is connected yet.");
    expect(pageButtons()).toEqual(["Add a connection"]);
    expect(screen.getByRole("button", { name: "Add a connection" }).closest("header")).not.toBeNull();
  });

  it("has nothing to add with while the page can't be read", async () => {
    answers["GET /v1/webhooks"] = new ApiError("internal_error", "No", 500);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <WebhooksPage />
      </QueryClientProvider>,
    );
    await screen.findByText("Couldn't load your connections. Try again.");
    expect(screen.queryByRole("button", { name: "Add a connection" })).toBeNull();
  });

  it("says what an address is for while nothing is connected and only an address can be added", async () => {
    show();
    await expect(screen.findByText("Nothing is connected yet.")).resolves.toBeDefined();
    expect(screen.getByText(/^Add your app's address/)).toBeDefined();
    expect(screen.queryByText(/^Connect an app you already use/)).toBeNull();
  });

  it("says what an app is for while nothing is connected and we list apps", async () => {
    listed.apps = [OFFERED_ASSISTANT];
    show();
    await expect(screen.findByText("Nothing is connected yet.")).resolves.toBeDefined();
    expect(screen.getByText(/^Connect an app you already use/)).toBeDefined();
    expect(screen.queryByText(/^Add your app's address/)).toBeNull();
    // The sentence under the title is only true of an address.
    expect(screen.queryByText(/^Send what happens here/)).toBeNull();
  });

  it("lists each app once under whose it is, with the addresses among the company's", async () => {
    showApps([ASSISTANT, ZAP, SAMS, SOMEBODYS], STOPPED, WORKING);
    await screen.findByRole("button", { name: /Sample Zaps/ });
    expect(cards()).toEqual([
      { title: "Yours", rows: ["Sample AssistantNot used yet"] },
      { title: "The company's", rows: [expect.stringMatching(/^Sample ZapsLast used /), "Scheduling toolStopped", "Accounting tool"] },
      { title: null, rows: ["Crew members' apps", "Sample AssistantSam Carter", "Sample NotesA teammate"] },
    ]);
  });

  it("puts the addresses under the company's when no bot is connected", async () => {
    showApps([ASSISTANT], WORKING);
    await screen.findByText("Yours");
    expect(cards()).toEqual([
      { title: "Yours", rows: ["Sample AssistantNot used yet"] },
      { title: "The company's", rows: ["Accounting tool"] },
      // The switch, with no app under it yet.
      { title: null, rows: ["Crew members' apps"] },
    ]);
  });

  it("says whose the addresses are as soon as we list an app, so the page reads the same once one is connected", async () => {
    listed.apps = [OFFERED_ASSISTANT];
    show(WORKING);
    await screen.findByRole("button", { name: /Accounting tool/ });
    expect(cards()).toEqual([{ title: "The company's", rows: ["Accounting tool"] }]);
    expect(screen.queryByText(/^Send what happens here/)).toBeNull();
  });

  it("says a failed read at once and keeps trying behind the page, instead of looking like loading", async () => {
    let tries = 0;
    let arrive: (answer: unknown) => void = () => {};
    const second = new Promise((resolve) => { arrive = resolve; });
    apiFetch.mockImplementation(async (path: string, options: RequestOptions = {}) => {
      if (path === "/v1/app-connections") {
        tries += 1;
        if (tries === 1) throw new ApiError("internal_error", "No", 500);
        return second;
      }
      const answer = answers[`${options.method ?? "GET"} ${path}`];
      if (answer === undefined) throw new Error(`no answer for ${path}`);
      return answer;
    });
    answers["GET /v1/webhooks"] = { endpoints: [WORKING], cap: 10 };
    const client = new QueryClient({ defaultOptions: { queries: { retry: 1, retryDelay: 0 } } });
    render(
      <QueryClientProvider client={client}>
        <WebhooksPage />
      </QueryClientProvider>,
    );
    // The second try is still out, and the page no longer waits for it.
    await expect(screen.findByText("Couldn't load your connected apps.")).resolves.toBeDefined();
    expect(screen.getByRole("button", { name: /Accounting tool/ })).toBeDefined();
    expect(screen.queryByText("Nothing is connected yet.")).toBeNull();
    expect(tries).toBe(2);
    arrive(listOf([ASSISTANT]));
    await expect(screen.findByText("Yours")).resolves.toBeDefined();
    expect(screen.queryByText("Couldn't load your connected apps.")).toBeNull();
  });

  it("lists other people's apps under the switch, each with who it works for", async () => {
    showApps([SAMS, SOMEBODYS]);
    await screen.findByRole("button", { name: /Sam Carter/ });
    expect(cards()).toEqual([
      { title: null, rows: ["Crew members' apps", "Sample AssistantSam Carter", "Sample NotesA teammate"] },
    ]);
  });

  it("lists five of the crew's apps, and the rest once somebody asks for them", async () => {
    const seven = Array.from({ length: 7 }, (_, at) => ({
      ...SAMS,
      id: `3f2b7c1e-6d5a-4b3c-9e8f-7a6b5c4d3f0${at}`,
      app: { name: `Sample app ${at + 1}`, kind: "person" as const },
    }));
    showApps(seven);
    await screen.findByRole("button", { name: /Sample app 1/ });
    const crews = () => cards()[0].rows;
    expect(crews()).toEqual([
      "Crew members' apps",
      ...[1, 2, 3, 4, 5].map((at) => `Sample app ${at}Sam Carter`),
      "Show all 7",
    ]);
    await press("Show all 7");
    expect(crews()).toEqual(["Crew members' apps", ...[1, 2, 3, 4, 5, 6, 7].map((at) => `Sample app ${at}Sam Carter`)]);
  });

  it("offers no more where five or fewer of the crew's apps are connected", async () => {
    showApps(Array.from({ length: 5 }, (_, at) => ({ ...SAMS, id: `3f2b7c1e-6d5a-4b3c-9e8f-7a6b5c4d3f0${at}` })));
    await waitFor(() => expect(screen.getAllByRole("button", { name: /Sam Carter/ })).toHaveLength(5));
    expect(screen.queryByText(/^Show all/)).toBeNull();
  });

  it("leaves out a heading that has nothing under it", async () => {
    showApps([ASSISTANT]);
    await screen.findByText("Yours");
    expect(screen.queryByText("The company's")).toBeNull();
    // The crew's list starts with its switch, so it is there with no app under it.
    expect(screen.getByRole("region", { name: "Crew members' apps" })).toBeDefined();
    // Its first row names it, so no heading says it a second time.
    expect(screen.queryByText("The crew's")).toBeNull();
    expect(screen.getByText(CREW_CARD)).toBeDefined();
  });

  it("doesn't say that nothing is connected when an app is", async () => {
    showApps([ASSISTANT]);
    await screen.findByText("Yours");
    expect(screen.queryByText("Nothing is connected yet.")).toBeNull();
    expect(pageButtons()).toEqual(["Add a connection", "Sample AssistantNot used yet"]);
  });

  it("drops its sentence once an app is there, since it is only true of the addresses", async () => {
    showApps([ASSISTANT], WORKING);
    await screen.findByText("Yours");
    expect(screen.queryByText(/^Send what happens here/)).toBeNull();
  });

  it("waits for both lists before it shows either, so nothing is said to be empty too early", async () => {
    let arrive: (answer: unknown) => void = () => {};
    answers["GET /v1/app-connections"] = new Promise((resolve) => { arrive = resolve; });
    show();
    await waitFor(() => expect(apiFetch.mock.calls.map(([path]) => path)).toContain("/v1/webhooks"));
    // Long enough for the addresses to have arrived and been drawn, were the page not waiting.
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    expect(screen.queryByText("Nothing is connected yet.")).toBeNull();
    // Nothing to press while nobody knows what the button would open.
    expect(screen.queryByText("Add a connection")).toBeNull();
    arrive(listOf([ASSISTANT]));
    await expect(screen.findByText("Yours")).resolves.toBeDefined();
    expect(screen.queryByText("Nothing is connected yet.")).toBeNull();
  });

  it("doesn't show the addresses alone while the apps are still being read", async () => {
    answers["GET /v1/app-connections"] = new Promise(() => {});
    show(WORKING);
    await waitFor(() => expect(apiFetch.mock.calls.map(([path]) => path)).toContain("/v1/webhooks"));
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    expect(screen.queryByRole("button", { name: /Accounting tool/ })).toBeNull();
  });

  it("lists every one of the company's apps, not the first", async () => {
    showApps([ZAP, { ...ZAP, id: SOMEBODYS.id, app: { name: "Booking helper", kind: "own" }, last_used_at: null }]);
    await screen.findByRole("button", { name: /Sample Zaps/ });
    expect(cards()).toEqual([
      { title: "The company's", rows: [expect.stringMatching(/^Sample ZapsLast used /), "Booking helperNot used yet"] },
      { title: null, rows: ["Crew members' apps"] },
    ]);
  });

  it("says so when the apps can't be read, keeps the addresses, and reads again on Retry", async () => {
    answers["GET /v1/app-connections"] = new ApiError("internal_error", "No", 500);
    show(WORKING);
    await expect(screen.findByText("Couldn't load your connected apps.")).resolves.toBeDefined();
    expect(screen.getByRole("button", { name: /Accounting tool/ })).toBeDefined();
    // While nobody can tell, the page reads as it will with apps, so "Try again" moves nothing.
    expect(cards()).toEqual([{ title: "The company's", rows: ["Accounting tool"] }]);
    expect(screen.queryByText(/^Send what happens here/)).toBeNull();
    answers["GET /v1/app-connections"] = listOf([ASSISTANT]);
    await press("Try again");
    await expect(screen.findByText("Yours")).resolves.toBeDefined();
    expect(screen.queryByText(/Couldn't load/)).toBeNull();
  });

  it("never says that nothing is connected when the apps can't be read", async () => {
    answers["GET /v1/app-connections"] = new ApiError("internal_error", "No", 500);
    show();
    await screen.findByText("Couldn't load your connected apps.");
    expect(screen.queryByText("Nothing is connected yet.")).toBeNull();
    expect(screen.getByRole("button", { name: "Add a connection" })).toBeDefined();
  });

  it("takes an answer of another shape for a failure, not for an empty list", async () => {
    answers["GET /v1/app-connections"] = listOf([{ ...ASSISTANT, state: "asleep" }]);
    show();
    await expect(screen.findByText("Couldn't load your connected apps.")).resolves.toBeDefined();
    expect(screen.queryByText("Nothing is connected yet.")).toBeNull();
  });

  it("has a sign of its own for each state that is not the ordinary one", async () => {
    showApps([
      ASSISTANT,
      { ...ASSISTANT, id: SAMS.id, app: { name: "Paused One", kind: "person" }, ...APP_PAUSED },
      { ...ASSISTANT, id: SOMEBODYS.id, app: { name: "Stopped One", kind: "person" }, ...APP_STOPPED },
      { ...ASSISTANT, id: ZAP.id, app: { name: "Old One", kind: "person" }, state: "ran_out" },
    ]);
    const first = await screen.findByRole("button", { name: /Sample Assistant/ });
    const rows = [...(first.parentElement?.children ?? [])];
    expect(rows.map((row) => row.textContent)).toEqual([
      "Sample AssistantNot used yet",
      "Paused OnePausedNot used yet",
      "Stopped OneStoppedNot used yet",
      "Old OneExpiredNot used yet",
    ]);
    // Ours is the triangle an address we stopped has. One that ran out has a clock, and neither has the other's.
    expect(rows.map((row) => warningsIn(row as HTMLElement))).toEqual([0, 0, 1, 0]);
    expect(rows.map((row) => row.querySelectorAll(".lucide-clock-alert").length)).toEqual([0, 0, 0, 1]);
    expect(rows.map((row) => row.querySelectorAll(".lucide-pause").length)).toEqual([0, 1, 0, 0]);
  });

  it("has no buttons on a row, and names an app we no longer list", async () => {
    showApps([{ ...ASSISTANT, app: { name: null, kind: "person" } }]);
    const row = await screen.findByRole("button", { name: /An app we no longer list/ });
    expect(within(row).queryAllByRole("button")).toEqual([]);
  });
});

describe("what Add a connection opens", () => {
  /** The rows of the open dialog and whether each can be pressed, without the "Close" every one has. */
  const rows = async () =>
    [...(await screen.findByRole("dialog")).querySelectorAll(".divide-y > *")].map((row) => ({
      words: row.textContent,
      pressable: row.tagName === "BUTTON",
    }));
  const copied = vi.fn(async (_text: string) => {});
  beforeEach(() => {
    copied.mockClear();
    copied.mockImplementation(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText: copied } });
    // The test's browser would really go to the other site.
    const stay = (event: Event) => event.preventDefault();
    document.addEventListener("click", stay);
    onTestFinished(() => {
      vi.unstubAllGlobals();
      document.removeEventListener("click", stay);
    });
  });

  it("is the address form itself while an address is the only thing to add", async () => {
    show(WORKING);
    await press("Add a connection");
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading").textContent).toBe("Add a connection");
    expect(within(dialog).getByLabelText("Where should we send it?")).toBeDefined();
    expect(dialog.querySelector(".divide-y")).toBeNull();
  });

  const FULL = "You've reached the limit of 1 connections. Remove one to add another.";

  function showFull() {
    answers["GET /v1/webhooks"] = { endpoints: [WORKING], cap: 1 };
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <WebhooksPage />
      </QueryClientProvider>,
    );
  }

  it("waits and says why on the page once the addresses are full and an address is all there is to add", async () => {
    showFull();
    const add = await screen.findByRole<HTMLButtonElement>("button", { name: "Add a connection" });
    expect(add.disabled).toBe(true);
    expect(screen.getByText(FULL)).toBeDefined();
    expect(screen.queryByText(/Send what happens here to your other apps/)).toBeNull();
    fireEvent.click(add);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("still adds an app once the addresses are full, and says why an address can't be", async () => {
    listed.apps = [OFFERED_BOT];
    showFull();
    const add = await screen.findByRole<HTMLButtonElement>("button", { name: "Add a connection" });
    expect(add.disabled).toBe(false);
    expect(screen.queryByText(FULL)).toBeNull();
    await press("Add a connection");
    await expect(rows()).resolves.toEqual([
      { words: "Sample Connector", pressable: true },
      { words: "Send what happens here to an addressYou've reached the limit of 1 addresses. Remove one to add another.", pressable: false },
    ]);
    expect(screen.queryByLabelText("Where should we send it?")).toBeNull();
  });

  it("lists the apps we list in our order, then the address", async () => {
    listed.apps = [OFFERED_ASSISTANT, OFFERED_BOT];
    show();
    await press("Add a connection");
    expect(within(await screen.findByRole("dialog")).getByRole("heading").textContent).toBe("Add a connection");
    await expect(rows()).resolves.toEqual([
      { words: "Sample Assistant", pressable: true },
      { words: "Sample Connector", pressable: true },
      { words: "Send what happens here to an address", pressable: true },
    ]);
  });

  it.each(["http://127.0.0.1:8787", "https://api.loonext.test/v1", "https://api.loonext.test/", "", "api.loonext.test"])(
    "doesn't offer an app that is given our address when the address would be %j",
    async (base) => {
      server.base = base;
      listed.apps = [OFFERED_ASSISTANT, OFFERED_BOT];
      show();
      await press("Add a connection");
      await expect(rows()).resolves.toEqual([
        { words: "Sample Connector", pressable: true },
        { words: "Send what happens here to an address", pressable: true },
      ]);
    },
  );

  it("is the address form itself when the only app we list can't be given an address", async () => {
    server.base = "http://127.0.0.1:8787";
    listed.apps = [OFFERED_ASSISTANT];
    show(WORKING);
    await press("Add a connection");
    await expect(screen.findByLabelText("Where should we send it?")).resolves.toBeDefined();
    // And the page is the list of addresses again, with its sentence.
    expect(screen.getByText(/^Send what happens here/)).toBeDefined();
  });

  it("still offers the apps when the addresses are full", async () => {
    listed.apps = [OFFERED_BOT];
    answers["GET /v1/webhooks"] = { endpoints: [WORKING], cap: 1 };
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <WebhooksPage />
      </QueryClientProvider>,
    );
    await press("Add a connection");
    const offeredRows = await rows();
    expect(offeredRows.map(({ pressable }) => pressable)).toEqual([true, false]);
  });

  it("gives an app that works for one person our address, and sends them to exactly its maker's page", async () => {
    listed.apps = [OFFERED_ASSISTANT, OFFERED_BOT];
    show();
    await press("Add a connection");
    await press("Sample Assistant");
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading").textContent).toBe("Sample Assistant");
    expect(within(dialog).getByText("In Sample Assistant, open Settings and add Loonext with this address.")).toBeDefined();
    expect(within(dialog).getByText("https://api.loonext.test/mcp").tagName).toBe("CODE");
    const links = within(dialog).getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual(["Copy and open Sample Assistant"]);
    expect(links[0].getAttribute("href")).toBe("https://sample-assistant.com/Settings/Connectors");
    expect(links[0].getAttribute("target")).toBe("_blank");
    expect(links[0].getAttribute("rel")).toBe("noopener noreferrer");
    expect(copied).not.toHaveBeenCalled();
    fireEvent.click(links[0]);
    expect(copied.mock.calls).toEqual([["https://api.loonext.test/mcp"]]);
    // They are in the other tab now, and come back to the list, not to a dialog.
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("sends them to a bot's own page, with no address of ours to carry", async () => {
    listed.apps = [OFFERED_ASSISTANT, OFFERED_BOT];
    show();
    await press("Add a connection");
    await press("Sample Connector");
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Add Loonext in Sample Connector. It brings you back here to allow it.")).toBeDefined();
    expect(dialog.querySelector("code")).toBeNull();
    expect(dialog.textContent).not.toContain("/mcp");
    const links = within(dialog).getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual(["Open Sample Connector"]);
    expect(links[0].getAttribute("href")).toBe("https://sample-automation.com/apps/loonext");
    expect(links[0].getAttribute("target")).toBe("_blank");
    expect(links[0].getAttribute("rel")).toBe("noopener noreferrer");
    fireEvent.click(links[0]);
    expect(copied).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("still leaves for the app when the browser won't copy", async () => {
    // A plain function: a mock answers a refusal itself, and a browser doesn't.
    let asked = 0;
    const refuses = (): Promise<void> => {
      asked += 1;
      return Promise.reject(new Error("refused"));
    };
    vi.stubGlobal("navigator", { clipboard: { writeText: refuses } });
    listed.apps = [OFFERED_ASSISTANT];
    show();
    await press("Add a connection");
    await press("Sample Assistant");
    const unanswered = vi.fn();
    process.on("unhandledRejection", unanswered);
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("link"));
    expect(asked).toBe(1);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
    process.off("unhandledRejection", unanswered);
    expect(unanswered).not.toHaveBeenCalled();
  });

  it("goes back to the list, and starts at the list again after it was closed on an app", async () => {
    listed.apps = [OFFERED_ASSISTANT, OFFERED_BOT];
    show();
    await press("Add a connection");
    await press("Sample Connector");
    await press("Back");
    const back = await rows();
    expect(back.map(({ words }) => words)).toContain("Sample Assistant");
    await press("Sample Assistant");
    await press("Close");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await press("Add a connection");
    await expect(rows()).resolves.toHaveLength(3);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("opens the address form in the list's place, never over it", async () => {
    listed.apps = [OFFERED_ASSISTANT];
    show();
    await press("Add a connection");
    await press("Send what happens here to an address");
    await expect(screen.findByLabelText("Where should we send it?")).resolves.toBeDefined();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.queryByText("Sample Assistant")).toBeNull();
  });
});

describe("a connected app that was opened", () => {
  it("says what it can do in the Allow page's words, and offers Pause and Disconnect as plain rows", async () => {
    showApps([ASSISTANT]);
    await press(/Sample Assistant/);
    const dialog = await screen.findByRole("dialog");
    expect([...dialog.querySelectorAll("li")].map((line) => line.textContent)).toEqual([
      "See texts",
      "Draft texts and changes for you to confirm",
    ]);
    await expect(choices()).resolves.toEqual(["Pause", "Disconnect"]);
    // Neither is a button with a border or a fill: what the page has one of is "Add a connection".
    expect(dialog.querySelectorAll('[data-slot="button"]:not([data-slot="dialog-close"])')).toHaveLength(0);
    expect(within(dialog).queryByText(/Works for/)).toBeNull();
    expect(sent()).toEqual([]);
  });

  it("says which numbers a bot uses, and nothing about numbers for somebody's own app", async () => {
    showApps([ZAP]);
    await press(/Sample Zaps/);
    const dialog = await screen.findByRole("dialog");
    expect([...dialog.querySelectorAll("li")].map((line) => line.textContent)).toEqual([
      "See customers",
      "Add and change customers",
      "Send texts to customers who texted first",
      "Every number",
    ]);
    expect(apiFetch.mock.calls.map(([path]) => path)).not.toContain("/v1/numbers");
  });

  it("writes out the numbers a bot is held to, once they are read", async () => {
    answers["GET /v1/numbers"] = {
      data: [
        { id: FIRST_NUMBER, number_e164: "+14165550134" },
        { id: SECOND_NUMBER, number_e164: "+14165550188" },
      ],
    };
    showApps([{ ...ZAP, all_numbers: false, number_ids: [FIRST_NUMBER, SECOND_NUMBER] }]);
    await press(/Sample Zaps/);
    await expect(screen.findByText("(416) 555-0134, (416) 555-0188")).resolves.toBeDefined();
    expect(screen.queryByText("Every number")).toBeNull();
  });

  it("still writes out three numbers", async () => {
    answers["GET /v1/numbers"] = {
      data: [
        { id: FIRST_NUMBER, number_e164: "+14165550134" },
        { id: SECOND_NUMBER, number_e164: "+14165550188" },
        { id: ZAP.id, number_e164: "+14165550121" },
      ],
    };
    showApps([{ ...ZAP, all_numbers: false, number_ids: [FIRST_NUMBER, SECOND_NUMBER, ZAP.id] }]);
    await press(/Sample Zaps/);
    await expect(screen.findByText("(416) 555-0134, (416) 555-0188, (416) 555-0121")).resolves.toBeDefined();
  });

  it.each([
    ["one of them is not among the workspace's", [FIRST_NUMBER, ZAP.id], "2 numbers"],
    ["there are more than three", [FIRST_NUMBER, SECOND_NUMBER, ZAP.id, SAMS.id], "4 numbers"],
  ])("says how many numbers when %s", async (_why, ids, words) => {
    answers["GET /v1/numbers"] = {
      data: [FIRST_NUMBER, SECOND_NUMBER, ZAP.id, SAMS.id].slice(0, ids.length === 2 ? 1 : 4).map((id) => ({ id, number_e164: "+14165550134" })),
    };
    showApps([{ ...ZAP, all_numbers: false, number_ids: ids }]);
    await press(/Sample Zaps/);
    await expect(screen.findByText(words)).resolves.toBeDefined();
    await waitFor(() => expect(apiFetch.mock.calls.map(([path]) => path)).toContain("/v1/numbers"));
    await Promise.resolve();
    expect(screen.getByText(words)).toBeDefined();
  });

  it("says how many numbers while they can't be read", async () => {
    showApps([{ ...ZAP, all_numbers: false, number_ids: [FIRST_NUMBER] }]);
    await press(/Sample Zaps/);
    await expect(screen.findByText("1 number")).resolves.toBeDefined();
  });

  it("names who somebody else's app works for", async () => {
    showApps([SAMS]);
    await press(/Sample Assistant/);
    const dialog = await screen.findByRole("dialog");
    await expect(within(dialog).findByText("Works for Sam Carter")).resolves.toBeDefined();
    // The reader runs the workspace. The drafts are Sam's to confirm, not theirs.
    expect(within(dialog).getByText("Draft texts and changes for Sam Carter to confirm")).toBeDefined();
    expect(within(dialog).queryByText(/for you to confirm/)).toBeNull();
  });

  it("says you in your own app, and a teammate where a name is missing", async () => {
    showApps([ASSISTANT, SOMEBODYS]);
    await press(/Sample Assistant/);
    expect(within(await screen.findByRole("dialog")).getByText("Draft texts and changes for you to confirm")).toBeDefined();
    await press("Close");
    await press(/Sample Notes/);
    expect(within(await screen.findByRole("dialog")).getByText("Draft texts and changes for a teammate to confirm")).toBeDefined();
  });

  it("never lists less than an app can do: with a permission it has no words for, it says so", async () => {
    showApps([{ ...ASSISTANT, scopes: ["conversations:read", "everything:own"] }]);
    await press(/Sample Assistant/);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("We can't list here what this app can do.")).toBeDefined();
    expect(dialog.querySelectorAll("li")).toHaveLength(0);
    await expect(choices()).resolves.toEqual(["Pause", "Disconnect"]);
  });

  it("still says which numbers a bot uses when it has a permission with no words here", async () => {
    showApps([{ ...ZAP, scopes: ["contacts:read", "everything:own"] }]);
    await press(/Sample Zaps/);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("We can't list here what this app can do.")).toBeDefined();
    expect([...dialog.querySelectorAll("li")].map((line) => line.textContent)).toEqual(["Every number"]);
  });

  it("says neither of those about an app somebody paused", async () => {
    showApps([{ ...ASSISTANT, ...APP_PAUSED }]);
    await press(/Sample Assistant/);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Paused")).toBeDefined();
    expect(dialog.textContent).not.toContain("can't do any of this");
  });

  it("offers to turn a paused one back on, under its sign, and not to pause it", async () => {
    showApps([{ ...ASSISTANT, ...APP_PAUSED }]);
    await press(/Sample Assistant/);
    const dialog = await screen.findByRole("dialog");
    await expect(choices()).resolves.toEqual(["Turn back on", "Disconnect"]);
    const turnOn = within(dialog).getByRole("button", { name: "Turn back on" });
    expect(comesBefore(within(dialog).getByText("Paused"), turnOn)).toBe(true);
    expect(comesBefore(turnOn, within(dialog).getByText("See texts"))).toBe(true);
    // Nothing more is said about a pause this person can lift.
    expect(dialog.querySelectorAll("p")).toHaveLength(0);
  });

  it("says whose pause it is where the person looking cannot lift it, and offers only Disconnect", async () => {
    showApps([
      { ...ASSISTANT, ...APP_PAUSED, can_turn_on: false },
      { ...SAMS, state: "paused", paused_by: "person", can_pause: true, can_turn_on: false },
    ]);
    await press(/Not used yet/);
    let dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("An owner or admin paused this app. Ask them to turn it back on.")).toBeDefined();
    await expect(choices()).resolves.toEqual(["Disconnect"]);
    await press("Close");
    await press(/Sam Carter/);
    dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Sam Carter paused this app. Only they can turn it back on.")).toBeDefined();
    // Which names them, so the line under the title does not name them again.
    expect(within(dialog).queryByText(/Works for/)).toBeNull();
    await expect(choices()).resolves.toEqual(["Disconnect"]);
  });

  it("says a teammate paused it where the name is missing, and nothing where the pause is neither of those", async () => {
    showApps([
      { ...SOMEBODYS, state: "paused", paused_by: "person", can_pause: true, can_turn_on: false },
      { ...ZAP, ...APP_PAUSED, can_turn_on: false },
    ]);
    await press(/Sample Notes/);
    expect(within(await screen.findByRole("dialog")).getByText("A teammate paused this app. Only they can turn it back on.")).toBeDefined();
    await press("Close");
    await press(/Sample Zaps/);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Paused")).toBeDefined();
    expect(dialog.querySelectorAll("p")).toHaveLength(0);
  });

  it("offers neither for one that ran out, paused or not: it is put right from the app", async () => {
    showApps([
      { ...ASSISTANT, state: "ran_out" },
      { ...ZAP, state: "ran_out", paused_by: "admin", can_pause: false, can_turn_on: true },
    ]);
    await press(/Sample Assistant/);
    await expect(choices()).resolves.toEqual(["Disconnect"]);
    await press("Close");
    await press(/Sample Zaps/);
    await expect(choices()).resolves.toEqual(["Disconnect"]);
  });

  it("says what a stop of ours and a run-out mean, with the sign the row has", async () => {
    showApps([
      { ...ASSISTANT, ...APP_STOPPED },
      { ...ZAP, state: "ran_out" },
    ]);
    await press(/Sample Assistant/);
    let dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Loonext stopped this app. Until that changes, it can't do any of this.")).toBeDefined();
    expect(warningsIn(dialog)).toBe(1);
    await expect(choices()).resolves.toEqual(["Disconnect"]);
    await press("Close");
    await press(/Sample Zaps/);
    dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Its access has run out, so it can't do any of this. To use it again, connect it from Sample Zaps.")).toBeDefined();
    expect(warningsIn(dialog)).toBe(0);
    expect(dialog.querySelectorAll(".lucide-clock-alert")).toHaveLength(1);
  });

  it("offers nothing to press for one the server would not disconnect", async () => {
    showApps([{ ...ZAP, app: { name: "Our Own Helper", kind: "own" }, can_pause: false, can_disconnect: false }]);
    await press(/Our Own Helper/);
    await expect(choices()).resolves.toEqual([]);
  });
});

const SWITCH = "POST /v1/app-connections/crew-apps";
const theSwitch = () => screen.findByRole("switch", { name: CREW_CARD });
/** As the server lists a crew member's app that the switch holds. */
const APP_HELD = { state: "crew_apps_off", paused_by: null, can_pause: true, can_turn_on: false } as const;

describe("the switch for crew apps", () => {
  it("is the first row of the crew's list, on as the server says, for whoever may change it", async () => {
    showApps([ASSISTANT, SAMS]);
    const control = await theSwitch();
    expect(control.getAttribute("aria-checked")).toBe("true");
    expect(cards().at(-1)).toEqual({ title: null, rows: ["Crew members' apps", "Sample AssistantSam Carter"] });
    // The switch is the one thing in its row to press: no fold shares it.
    expect(control.closest(".divide-y > *")?.querySelectorAll("button")).toHaveLength(1);
  });

  it("is off as the server says", async () => {
    answers["GET /v1/app-connections"] = listOf([ASSISTANT], { on: false, can_change: true });
    show();
    expect((await theSwitch()).getAttribute("aria-checked")).toBe("false");
  });

  it("is not there for somebody who may not change it, whatever else the page holds", async () => {
    answers["GET /v1/app-connections"] = listOf([ASSISTANT], { on: true, can_change: false });
    show(WORKING);
    await screen.findByText("Yours");
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByText(CREW_CARD)).toBeNull();
  });

  it("is not there while no app is connected, we list none and it is off: there is nothing for it to be about", async () => {
    answers["GET /v1/app-connections"] = listOf([], { on: false, can_change: true });
    show(WORKING);
    await screen.findByRole("button", { name: /Accounting tool/ });
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("is there once it is on, so it can be switched off", async () => {
    answers["GET /v1/app-connections"] = listOf([], SWITCH_ON);
    show(WORKING);
    expect((await theSwitch()).getAttribute("aria-checked")).toBe("true");
  });

  it("is there as soon as we list an app", async () => {
    listed.apps = [OFFERED_ASSISTANT];
    answers["GET /v1/app-connections"] = listOf([], { on: false, can_change: true });
    show();
    expect((await theSwitch()).getAttribute("aria-checked")).toBe("false");
  });

  it.each([
    ["off", true, false],
    ["on", false, true],
  ])("switches %s with one press, says so to the server and reads the list again", async (_to, from, to) => {
    answers[SWITCH] = null;
    answers["GET /v1/app-connections"] = listOf([ASSISTANT], { on: from, can_change: true });
    show();
    const control = await theSwitch();
    answers["GET /v1/app-connections"] = listOf([ASSISTANT], { on: to, can_change: true });
    fireEvent.click(control);
    await waitFor(() => expect(control.getAttribute("aria-checked")).toBe(String(to)));
    expect(sent()).toEqual([{ route: SWITCH, body: { on: to } }]);
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("shows off as it is pressed, and can't be pressed twice while that press is on its way", async () => {
    answers[SWITCH] = new Promise(() => {});
    showApps([ASSISTANT]);
    const control = await theSwitch();
    fireEvent.click(control);
    await waitFor(() => expect(control.getAttribute("aria-checked")).toBe("false"));
    expect(control).toHaveProperty("disabled", true);
    fireEvent.click(control);
    expect(sent()).toHaveLength(1);
  });

  it("shows on only once it is: a press that is on its way, and may yet be refused, leaves it off", async () => {
    answers[SWITCH] = new Promise(() => {});
    answers["GET /v1/app-connections"] = listOf([ASSISTANT], { on: false, can_change: true });
    show();
    const control = await theSwitch();
    fireEvent.click(control);
    await waitFor(() => expect(control).toHaveProperty("disabled", true));
    expect(control.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(control);
    expect(sent()).toHaveLength(1);
  });

  it("goes back to where the server has it when the press is refused, and says when to try again", async () => {
    answers[SWITCH] = parseErrorBody(429, { refused: "too_many_changes" });
    answers["GET /v1/app-connections"] = listOf([ASSISTANT], { on: false, can_change: true });
    show();
    const control = await theSwitch();
    fireEvent.click(control);
    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
    expect(vi.mocked(toast.error).mock.calls[0]?.[0]).toMatch(
      /^Too many apps were connected or turned back on this hour\. Try again after \d{1,2}:00 [AP]M\.$/,
    );
    await waitFor(() => expect(control.getAttribute("aria-checked")).toBe("false"));
  });

  it("says the server's own sentence where it has one: while changes are stopped, or when the proof was not given", async () => {
    answers[SWITCH] = new ApiError("conflict", "A sample sentence of the server.", 409);
    answers["GET /v1/app-connections"] = listOf([ASSISTANT], { on: false, can_change: true });
    show();
    fireEvent.click(await theSwitch());
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("A sample sentence of the server."));
  });

  it.each([
    ["the server is busy", parseErrorBody(503, { refused: "busy" })],
    ["it is not this person's to change any more", parseErrorBody(403, { refused: "not_yours" })],
    ["nothing comes back", new TypeError("Failed to fetch")],
  ])("says that it didn't go through when %s", async (_why, failure) => {
    answers[SWITCH] = failure;
    showApps([ASSISTANT]);
    fireEvent.click(await theSwitch());
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("That didn't go through. Try again."));
  });
});

describe("an app the switch holds", () => {
  it("is grey under a switch that is off, with no sign of its own", async () => {
    answers["GET /v1/app-connections"] = listOf(
      [{ ...SAMS, ...APP_HELD }, { ...SOMEBODYS, state: "paused", paused_by: "person", can_pause: true, can_turn_on: false }],
      { on: false, can_change: true },
    );
    show();
    await screen.findByRole("button", { name: /Sam Carter/ });
    expect(cards()).toEqual([
      { title: null, rows: ["Crew members' apps", "Sample Assistant, OffSam Carter", "Sample NotesPausedA teammate"] },
    ]);
    // The switch over the list says "off" once. A row under it is grey, and says it only to a screen reader.
    expect(screen.getByText(", Off").className).toContain("sr-only");
    expect(screen.getByText(", Off").parentElement?.className).toContain("text-muted-foreground");
    expect(screen.getAllByText("Paused")).toHaveLength(1);
  });

  it("wears the sign under a switch that is on, where it is the one that differs", async () => {
    answers["GET /v1/app-connections"] = listOf([{ ...SAMS, ...APP_HELD }, SOMEBODYS], { on: true, can_change: true });
    show();
    await screen.findByRole("button", { name: /Sam Carter/ });
    expect(cards()).toEqual([
      { title: null, rows: ["Crew members' apps", "Sample AssistantOffSam Carter", "Sample NotesA teammate"] },
    ]);
    expect(screen.getByText("Off").className).not.toContain("sr-only");
  });

  it("is off for whoever runs the workspace, with a disconnect and no pause", async () => {
    answers["GET /v1/app-connections"] = listOf([{ ...SAMS, ...APP_HELD }], { on: false, can_change: true });
    show();
    await press(/Sam Carter/);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Off")).toBeDefined();
    // The switch over the list says why, so the sign is all there is.
    expect(dialog.querySelectorAll("p")).toHaveLength(1);
    expect(within(dialog).getByText("Works for Sam Carter")).toBeDefined();
    await expect(choices()).resolves.toEqual(["Disconnect"]);
  });

  it("names the person once where it is their role that connects no apps", async () => {
    answers["GET /v1/app-connections"] = listOf([{ ...SAMS, ...APP_HELD }], SWITCH_ON);
    show();
    await press(/Sam Carter/);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Sam Carter's role can't connect apps.")).toBeDefined();
    expect(within(dialog).queryByText("Works for Sam Carter")).toBeNull();
  });

  it("does not offer to turn it back on, also when a pause on it is this person's to lift", async () => {
    answers["GET /v1/app-connections"] = listOf(
      [{ ...SAMS, ...APP_HELD, paused_by: "admin", can_pause: false, can_turn_on: true }],
      { on: false, can_change: true },
    );
    show();
    await press(/Sam Carter/);
    await expect(choices()).resolves.toEqual(["Disconnect"]);
  });

  it.each([
    [false, "An owner or admin can switch crew members' apps back on."],
    [true, "Your role can't connect apps."],
  ])("says why to the person it works for, with the switch on as %s", async (on, sentence) => {
    looking.role = "member";
    answers["GET /v1/app-connections"] = listOf([{ ...ASSISTANT, ...APP_HELD }], { on, can_change: false });
    show();
    await press(/Sample Assistant/);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(sentence)).toBeDefined();
    expect(within(dialog).getByText("Off")).toBeDefined();
    expect(within(dialog).queryByText("Paused")).toBeNull();
    await expect(choices()).resolves.toEqual(["Disconnect"]);
  });
});

describe("the page of somebody who does not run the workspace", () => {
  /** Everything the page asked the server for. */
  const asked = () => apiFetch.mock.calls.map(([path]) => path as string);

  it.each(["member", "read_only", "bookkeeper"])("shows a %s their own apps and nothing else, and never asks for the addresses", async (role) => {
    looking.role = role;
    answers["GET /v1/app-connections"] = listOf([ASSISTANT], { on: true, can_change: false });
    show(WORKING);
    await screen.findByRole("button", { name: /Sample Assistant/ });
    // One list, so whose it is needs no saying.
    expect(cards()).toEqual([{ title: null, rows: ["Sample AssistantNot used yet"] }]);
    expect(screen.queryByText("Yours")).toBeNull();
    expect(pageButtons()).toEqual(["Sample AssistantNot used yet"]);
    expect(screen.queryByText("Instructions for your developer")).toBeNull();
    expect(screen.queryByText(/^Send what happens here/)).toBeNull();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(asked()).toEqual(["/v1/app-connections"]);
  });

  it("says that nothing is connected while they have no app, and offers nothing to add", async () => {
    looking.role = "member";
    answers["GET /v1/app-connections"] = listOf([], { on: true, can_change: false });
    show();
    await expect(screen.findByText("Nothing is connected yet.")).resolves.toBeDefined();
    // What can be added is said to whoever can add it.
    expect(screen.getByText("Nothing is connected yet.").closest(".space-y-1")?.children).toHaveLength(1);
    expect(screen.queryByText(/^Add your app's address/)).toBeNull();
    expect(screen.queryAllByRole("button")).toEqual([]);
    expect(asked()).toEqual(["/v1/app-connections"]);
  });

  it("reads a server that has no list of apps yet as nothing connected", async () => {
    looking.role = "member";
    show();
    await expect(screen.findByText("Nothing is connected yet.")).resolves.toBeDefined();
    expect(asked()).toEqual(["/v1/app-connections"]);
  });

  it("says so when their apps can't be read, and never that nothing is connected", async () => {
    looking.role = "member";
    answers["GET /v1/app-connections"] = new ApiError("internal_error", "No", 500);
    show();
    await expect(screen.findByText("Couldn't load your connected apps.")).resolves.toBeDefined();
    expect(screen.queryByText("Nothing is connected yet.")).toBeNull();
  });

  it("pauses and disconnects their own app as anybody does", async () => {
    looking.role = "member";
    answers["GET /v1/app-connections"] = listOf([ASSISTANT], { on: true, can_change: false });
    show();
    await press(/Sample Assistant/);
    await expect(choices()).resolves.toEqual(["Pause", "Disconnect"]);
  });
});

describe("pausing and turning back on", () => {
  it("pauses that app at once and no other, and then offers to turn it back on", async () => {
    answers[changeOf(ZAP, "pause")] = null;
    showApps([ASSISTANT, ZAP]);
    await press(/Sample Zaps/);
    answers["GET /v1/app-connections"] = listOf([ASSISTANT, { ...ZAP, ...APP_PAUSED }]);
    await press("Pause");
    await waitFor(() => expect(choices()).resolves.toEqual(["Turn back on", "Disconnect"]));
    expect(sent()).toEqual([{ route: changeOf(ZAP, "pause"), body: undefined }]);
    expect(within(await screen.findByRole("dialog")).getByText("Paused")).toBeDefined();
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("turns that app back on and no other, and then offers to pause it", async () => {
    answers[changeOf(ZAP, "turn-on")] = null;
    showApps([{ ...ASSISTANT, ...APP_PAUSED }, { ...ZAP, ...APP_PAUSED }]);
    await press(/Sample Zaps/);
    answers["GET /v1/app-connections"] = listOf([{ ...ASSISTANT, ...APP_PAUSED }, ZAP]);
    await press("Turn back on");
    await waitFor(() => expect(choices()).resolves.toEqual(["Pause", "Disconnect"]));
    expect(sent()).toEqual([{ route: changeOf(ZAP, "turn-on"), body: undefined }]);
    expect(within(await screen.findByRole("dialog")).queryByText("Paused")).toBeNull();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("changes a crew member's app by the connection, never by the person", async () => {
    answers[changeOf(SAMS, "pause")] = null;
    showApps([SAMS, SOMEBODYS]);
    await press(/Sam Carter/);
    await press("Pause");
    await waitFor(() => expect(sent()).toEqual([{ route: changeOf(SAMS, "pause"), body: undefined }]));
    expect(changeOf(SAMS, "pause")).not.toContain(SAMS.person?.id);
  });

  it.each(["pause", "turn-on"] as const)("says that somebody disconnected it first on a %s, closes, and reads the list again", async (what) => {
    const app = what === "pause" ? ZAP : { ...ZAP, ...APP_PAUSED };
    answers[changeOf(ZAP, what)] = parseErrorBody(404, { refused: "gone" });
    showApps([app]);
    await press(/Sample Zaps/);
    answers["GET /v1/app-connections"] = listOf([]);
    await press(what === "pause" ? "Pause" : "Turn back on");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("That app is already disconnected."));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(screen.queryByRole("button", { name: /Sample Zaps/ })).toBeNull());
  });

  it("says when the workspace can turn an app back on again, once it made too many changes this hour", async () => {
    answers[changeOf(ZAP, "turn-on")] = parseErrorBody(429, { refused: "too_many_changes" });
    showApps([{ ...ZAP, ...APP_PAUSED }]);
    await press(/Sample Zaps/);
    await press("Turn back on");
    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
    expect(vi.mocked(toast.error).mock.calls[0]?.[0]).toMatch(
      /^Too many apps were connected or turned back on this hour\. Try again after \d{1,2}:00 [AP]M\.$/,
    );
    await expect(choices()).resolves.toEqual(["Turn back on", "Disconnect"]);
  });

  it("says the server's own sentence where it has one: while changes are stopped, or when the proof was not given", async () => {
    answers[changeOf(ZAP, "turn-on")] = new ApiError("conflict", "A sample sentence of the server.", 409);
    showApps([{ ...ZAP, ...APP_PAUSED }]);
    await press(/Sample Zaps/);
    await press("Turn back on");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("A sample sentence of the server."));
    await expect(choices()).resolves.toEqual(["Turn back on", "Disconnect"]);
  });

  it.each([
    ["the server is busy", parseErrorBody(503, { refused: "busy" })],
    ["the pause is ours", parseErrorBody(409, { refused: "ours" })],
    ["the pause is somebody else's", parseErrorBody(403, { refused: "not_yours" })],
    ["nothing comes back", new TypeError("Failed to fetch")],
  ])("stays open to try again when %s", async (_why, failure) => {
    answers[changeOf(ZAP, "turn-on")] = failure;
    showApps([{ ...ZAP, ...APP_PAUSED }]);
    await press(/Sample Zaps/);
    await press("Turn back on");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("That didn't go through. Try again."));
    await expect(choices()).resolves.toEqual(["Turn back on", "Disconnect"]);
  });
});

describe("disconnecting", () => {
  it("asks first, sends nothing until the answer, and nothing when it is kept", async () => {
    showApps([ZAP]);
    await press(/Sample Zaps/);
    await press("Disconnect");
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Disconnect Sample Zaps?")).toBeDefined();
    expect(within(dialog).getByText("It stops working right away. To use it again, connect it from Sample Zaps.")).toBeDefined();
    await expect(choices()).resolves.toEqual(["Keep it", "Disconnect"]);
    expect(sent()).toEqual([]);
    await press("Keep it");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(sent()).toEqual([]);
  });

  it("disconnects that app and no other, says so, and reads the list again", async () => {
    answers[disconnectOf(ZAP)] = null;
    showApps([ASSISTANT, ZAP]);
    await press(/Sample Zaps/);
    await press("Disconnect");
    answers["GET /v1/app-connections"] = listOf([ASSISTANT]);
    await press("Disconnect");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Sample Zaps disconnected"));
    expect(sent()).toEqual([{ route: disconnectOf(ZAP), body: undefined }]);
    await waitFor(() => expect(screen.queryByRole("button", { name: /Sample Zaps/ })).toBeNull());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: /Sample Assistant/ })).toBeDefined();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("disconnects a crew member's app by the connection, never by the person", async () => {
    answers[disconnectOf(SAMS)] = null;
    showApps([SAMS, SOMEBODYS]);
    await press(/Sam Carter/);
    await press("Disconnect");
    await press("Disconnect");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Sample Assistant disconnected"));
    expect(sent()).toEqual([{ route: disconnectOf(SAMS), body: undefined }]);
    expect(disconnectOf(SAMS)).not.toContain(SAMS.person?.id);
  });

  it("asks and says it without a name for an app we no longer list", async () => {
    const unlisted = { ...ASSISTANT, app: { name: null, kind: "person" as const }, last_used_at: null };
    answers[disconnectOf(unlisted)] = null;
    showApps([unlisted]);
    await press(/An app we no longer list/);
    await press("Disconnect");
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Disconnect this app?")).toBeDefined();
    expect(within(dialog).getByText("It stops working right away.")).toBeDefined();
    await press("Disconnect");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("App disconnected"));
  });

  it("says that somebody else was first, closes, and reads the list again", async () => {
    answers[disconnectOf(ZAP)] = parseErrorBody(404, { refused: "gone" });
    showApps([ZAP]);
    await press(/Sample Zaps/);
    await press("Disconnect");
    answers["GET /v1/app-connections"] = listOf([]);
    await press("Disconnect");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("That app is already disconnected."));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(screen.queryByRole("button", { name: /Sample Zaps/ })).toBeNull());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it.each([
    ["the server is busy", parseErrorBody(503, { refused: "busy" })],
    ["the server says it is a workspace's own app", parseErrorBody(409, { refused: "own_app" })],
    ["the server fails", parseErrorBody(500, {})],
    ["a plain 404 carries no word", parseErrorBody(404, {})],
    ["nothing comes back", new TypeError("Failed to fetch")],
  ])("stays open to try again when %s, and never says it is disconnected", async (_why, failure) => {
    answers[disconnectOf(ZAP)] = failure;
    showApps([ZAP]);
    await press(/Sample Zaps/);
    await press("Disconnect");
    await press("Disconnect");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("That didn't go through. Try again."));
    await expect(choices()).resolves.toEqual(["Keep it", "Disconnect"]);
    expect(toast.success).not.toHaveBeenCalled();
  });
});
