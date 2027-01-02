// @vitest-environment happy-dom
/**
 * The page where somebody lets an app in. Nothing is stored and nothing is
 * answered without a press, the ticket leaves the address at once, and the
 * browser is sent nowhere but the place the page named.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { ApiError, parseErrorBody } from "@/lib/api/error";

import { arrivalTaken, takeArrivalOffTheAddress } from "@/lib/connect/arrival";

import { AllowPage } from "./allow-page";

const TICKET = `1.${"a".repeat(40)}.${"b".repeat(43)}`;
const HOME = { company_id: "0b6f3a52-8a0e-4d0b-9a65-1c2d3e4f5a61", name: "Brightside Plumbing", role: "owner", subscription_status: "active" };
const OTHER = { company_id: "7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f", name: "Northgate Electric", role: "admin", subscription_status: "active" };
const REQUEST = "3f2b7c1e-6d5a-4b3c-9e8f-7a6b5c4d3e2f";
const FIRST = "a1a1a1a1-0000-4000-8000-000000000001";
const SECOND = "a1a1a1a1-0000-4000-8000-000000000002";
const number = (id: string, number_e164: string | null) => ({ id, status: "active", country: "CA", number_e164, requested_area_code: null, created_at: "2026-12-01T00:00:00.000Z" });

const ASSISTANT = {
  app: { id: "sample_assistant", name: "Sample Assistant", kind: "person" },
  returns_to: "sample-assistant.com",
  scopes: ["conversations:read", "contacts:read", "drafts:write"],
  ends_at: "2027-01-02T10:10:00.000Z",
};
const CONNECTOR = {
  app: { id: "sample_connector", name: "Sample Connector", kind: "company" },
  returns_to: "connector.sample-automation.com",
  scopes: ["contacts:read", "contacts:write", "messages:send"],
  ends_at: "2027-01-02T10:10:00.000Z",
};
const BACK = "https://sample-assistant.com/back?code=shown-once&state=abc";

type Call = [path: string, options?: { method?: string; companyId?: string; body?: unknown }];

const world: {
  session: "pending" | "ready" | "signed-out";
  me: { display_name: string; locale: string | null; memberships: (typeof HOME)[] } | undefined;
  meFails: boolean;
  cookie: string | null;
  /** What each route answers: a value, or a failure to throw. */
  answers: Record<string, (call: Call) => unknown>;
  calls: Call[];
} = { session: "ready", me: undefined, meFails: false, cookie: null, answers: {}, calls: [] };
const replace = vi.fn<(address: string) => void>();

const router = { replace };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/auth/use-session-ready", () => ({
  useSession: () => ({ state: world.session, userId: world.session === "ready" ? "a-person" : null }),
}));
vi.mock("@/lib/api/me", () => ({
  useMe: (enabled: boolean) => ({
    data: enabled && !world.meFails ? world.me : undefined,
    isSuccess: enabled && !world.meFails && world.me !== undefined,
    isError: enabled && world.meFails,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/lib/company/cookie", async (original) => ({
  ...(await original<object>()),
  readCompanyCookie: () => world.cookie,
  writeCompanyCookie: () => {
    throw new Error("this page chooses a workspace for itself only");
  },
}));
vi.mock("@/lib/api/client", () => ({
  apiFetch: vi.fn(async (...call: Call) => {
    world.calls.push(call);
    const answer = world.answers[call[0]];
    if (!answer) throw new Error(`nothing answers ${call[0]}`);
    return answer(call);
  }),
}));
vi.mock("@/components/shell/wordmark", () => ({ Wordmark: () => <span /> }));

const refused = (status: number, word: string) => () => {
  throw parseErrorBody(status, { refused: word });
};
const paths = () => world.calls.map(([path]) => path);
const arrive = (address: string) => globalThis.history.replaceState(null, "", address);
const leave = vi.fn();
const open = () => render(<AllowPage leave={leave} />);
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const heading = () => screen.getByRole("heading", { level: 1 }).textContent;
/**
 * Every write to the browser's cookies from here on. Reading them back would
 * not do: a cookie an earlier test left looks the same before and after.
 */
function cookieWrites() {
  // The test browser's own class, which the global `Document` is not.
  let owner: object = document;
  while (!Object.hasOwn(owner, "cookie")) owner = Object.getPrototypeOf(owner) as object;
  const written = vi.spyOn(owner as Document, "cookie", "set");
  onTestFinished(() => written.mockRestore());
  return written;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-02T10:01:00.000Z") });
  world.session = "ready";
  world.me = { display_name: "Dana Brightside", locale: "en", memberships: [HOME] };
  world.meFails = false;
  world.cookie = null;
  world.calls = [];
  replace.mockReset();
  world.answers = {
    "/v1/app-requests/look": () => ({ request: ASSISTANT }),
    "/v1/app-requests": () => ({ request: { id: REQUEST } }),
    [`/v1/app-requests/${REQUEST}/allow`]: () => ({ go_to: BACK }),
    [`/v1/app-requests/${REQUEST}/refuse`]: () => ({ go_to: "https://sample-assistant.com/back?error=access_denied&state=abc" }),
    "/v1/numbers": () => ({ data: [number(FIRST, "+14165550101"), number(SECOND, "+14165550102")], next_cursor: null }),
  };
  leave.mockReset();
  arrivalTaken();
  sessionStorage.clear();
  arrive(`/connect#ticket=${TICKET}`);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("arriving", () => {
  it("takes the ticket out of the address at once and keeps it nowhere", async () => {
    open();
    expect(location.pathname + location.search + location.hash).toBe("/connect");
    await screen.findByRole("button", { name: "Allow" });
    expect(sessionStorage).toHaveLength(0);
    expect(localStorage).toHaveLength(0);
    expect(document.cookie).toBe("");
    expect(document.body.innerHTML).not.toContain(TICKET);
  });

  it("cleans the address in its own history entry, so Back never finds the ticket", async () => {
    const entries = history.length;
    open();
    await screen.findByRole("button", { name: "Allow" });
    expect(history).toHaveLength(entries);
    expect(location.hash).toBe("");
  });

  it("takes what the first step of the page read off the address, and asks the address nothing more", async () => {
    takeArrivalOffTheAddress();
    expect(location.pathname + location.search + location.hash).toBe("/connect");
    open();
    await screen.findByRole("button", { name: "Allow" });
    expect(world.calls[0]?.[1]?.body).toEqual({ ticket: TICKET });
    cleanup();
    open();
    expect(heading()).toBe("This link doesn't work");
  });

  it("shows who asks, for whom, where, what for and where it goes back to, all from the server's answer", async () => {
    arrive(`/connect?app=Your%20Bank&returns_to=bank.example&go_to=https%3A%2F%2Felsewhere.example#ticket=${TICKET}&app=Your%20Bank`);
    open();
    await screen.findByRole("button", { name: "Allow" });
    expect(heading()).toBe("Let Sample Assistant work for Dana Brightside?");
    expect(screen.getByText("At Brightside Plumbing")).toBeDefined();
    expect(screen.getAllByRole("listitem").map((line) => line.textContent)).toEqual([
      "See texts and customers",
      "Draft texts and changes for you to confirm",
    ]);
    expect(screen.getByText(/Only allow this if you started it yourself just now\./).textContent).toBe(
      "Only allow this if you started it yourself just now. You go back to sample-assistant.com.",
    );
    expect(document.body.textContent).not.toMatch(/Your Bank|bank\.example|elsewhere/);
  });

  it("looks once, in the workspace, and stores nothing and answers nothing by itself", async () => {
    open();
    await screen.findByRole("button", { name: "Allow" });
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 20);
      });
    });
    expect(world.calls).toEqual([["/v1/app-requests/look", { method: "POST", companyId: HOME.company_id, body: { ticket: TICKET } }]]);
    expect(leave).not.toHaveBeenCalled();
  });

  it("names the app's address whole, with what ends its sentence, so a line never breaks inside it", async () => {
    open();
    await screen.findByRole("button", { name: "Allow" });
    expect(screen.getByText("sample-assistant.com.").className).toContain("inline-block");
  });

  it("puts nothing an app named into the page as markup", async () => {
    world.answers["/v1/app-requests/look"] = () => ({
      request: { ...ASSISTANT, app: { ...ASSISTANT.app, name: '<img src=x onerror="1">' }, returns_to: "<b>host</b>" },
    });
    open();
    await screen.findByRole("button", { name: "Allow" });
    expect(document.querySelector("main img, main b")).toBeNull();
    expect(heading()).toContain('<img src=x onerror="1">');
  });

  it("says the link is not right for an address without a ticket, and asks the server nothing", () => {
    arrive("/connect");
    open();
    expect(heading()).toBe("This link doesn't work");
    expect(screen.queryByRole("button")).toBeNull();
    expect(world.calls).toEqual([]);
  });

  it("says the same for a ticket of another shape, signed in or not", () => {
    arrive("/connect#ticket=nothing-like-one");
    world.session = "signed-out";
    open();
    expect(heading()).toBe("This link doesn't work");
    expect(location.hash).toBe("");
    expect(replace).not.toHaveBeenCalled();
    expect(sessionStorage).toHaveLength(0);
  });

  it("knows the server's two words for a problem and shows no other", () => {
    arrive("/connect?problem=wait");
    open();
    expect(heading()).toBe("Too many tries");
    expect(location.search).toBe("");
    cleanup();
    arrive("/connect?problem=%3Cb%3EYour%20account%20is%20closed%3C%2Fb%3E");
    open();
    expect(heading()).toBe("This link doesn't work");
    expect(document.body.textContent).not.toContain("closed");
  });

  it("still has the ticket when its first step runs twice, as it does while the page is developed", async () => {
    render(
      <StrictMode>
        <AllowPage leave={leave} />
      </StrictMode>,
    );
    await expect(screen.findByRole("button", { name: "Allow" })).resolves.toBeDefined();
  });

  it("reads the address once: a second visit in the same tab has no ticket", () => {
    const first = open();
    first.unmount();
    open();
    expect(heading()).toBe("This link doesn't work");
  });
});

describe("somebody who is not signed in", () => {
  it("is sent to sign in with the ticket kept in this tab only, and nothing of it in the address", () => {
    world.session = "signed-out";
    open();
    expect(replace).toHaveBeenCalledExactlyOnceWith("/login?next=%2Fconnect");
    expect(JSON.parse(sessionStorage.getItem("loonext:connect-ticket") ?? "null")).toEqual({ ticket: TICKET, at: Date.now() });
    expect(localStorage).toHaveLength(0);
    expect(location.href).not.toContain("ticket");
    expect(world.calls).toEqual([]);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("comes back to the same request, and the tab keeps the ticket no longer", async () => {
    sessionStorage.setItem("loonext:connect-ticket", JSON.stringify({ ticket: TICKET, at: Date.now() - 60_000 }));
    arrive("/connect");
    open();
    expect(sessionStorage).toHaveLength(0);
    await screen.findByRole("button", { name: "Allow" });
    expect(world.calls[0]?.[1]?.body).toEqual({ ticket: TICKET });
  });

  it("takes a kept ticket out of the tab even when the address brings one, and uses the address's", async () => {
    const other = `2.${"c".repeat(40)}.${"d".repeat(43)}`;
    sessionStorage.setItem("loonext:connect-ticket", JSON.stringify({ ticket: other, at: Date.now() }));
    open();
    expect(sessionStorage).toHaveLength(0);
    await screen.findByRole("button", { name: "Allow" });
    expect(world.calls[0]?.[1]?.body).toEqual({ ticket: TICKET });
  });

  it("does not come back to a request whose ten minutes are over", () => {
    sessionStorage.setItem("loonext:connect-ticket", JSON.stringify({ ticket: TICKET, at: Date.now() - 10 * 60_000 }));
    arrive("/connect");
    open();
    expect(heading()).toBe("This link doesn't work");
    expect(sessionStorage).toHaveLength(0);
  });

  it("waits while the sign-in is still being read, and asks nothing", () => {
    world.session = "pending";
    open();
    expect(screen.queryByRole("heading")).toBeNull();
    expect(replace).not.toHaveBeenCalled();
    expect(world.calls).toEqual([]);
    expect(sessionStorage).toHaveLength(0);
  });

  it("sends somebody without a workspace to make one", () => {
    world.me = { display_name: "Dana Brightside", locale: "en", memberships: [] };
    open();
    expect(replace).toHaveBeenCalledExactlyOnceWith("/onboarding");
    expect(world.calls).toEqual([]);
  });
});

describe("the press", () => {
  it("stores the request, allows it, and goes to the server's address at the host it showed", async () => {
    open();
    press(await screen.findByRole("button", { name: "Allow" }).then(() => "Allow"));
    await waitFor(() => expect(leave).toHaveBeenCalledExactlyOnceWith(BACK));
    expect(world.calls.slice(1)).toEqual([
      ["/v1/app-requests", { method: "POST", companyId: HOME.company_id, body: { ticket: TICKET } }],
      [`/v1/app-requests/${REQUEST}/allow`, { method: "POST", companyId: HOME.company_id, body: { all_numbers: true, number_ids: [] } }],
    ]);
    expect(screen.getByRole("status").textContent).toBe("Allowed. Taking you back to sample-assistant.com…");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("leaves in place of this page, so Back from the app finds no answered request", async () => {
    const replaced = vi.spyOn(location, "replace").mockReturnValue(undefined);
    const assigned = vi.spyOn(location, "assign").mockReturnValue(undefined);
    render(<AllowPage />);
    await screen.findByRole("button", { name: "Allow" });
    press("Allow");
    await waitFor(() => expect(replaced).toHaveBeenCalledExactlyOnceWith(BACK));
    expect(assigned).not.toHaveBeenCalled();
    replaced.mockRestore();
    assigned.mockRestore();
  });

  it("Cancel stores it too, refuses it and goes back the same way", async () => {
    open();
    await screen.findByRole("button", { name: "Allow" });
    press("Cancel");
    await waitFor(() => expect(leave).toHaveBeenCalledExactlyOnceWith("https://sample-assistant.com/back?error=access_denied&state=abc"));
    expect(paths().slice(1)).toEqual(["/v1/app-requests", `/v1/app-requests/${REQUEST}/refuse`]);
    expect(screen.getByRole("status").textContent).toBe("Taking you back to sample-assistant.com…");
  });

  it("takes one press at a time", async () => {
    let finish: (answer: unknown) => void = () => undefined;
    world.answers["/v1/app-requests"] = () =>
      new Promise((resolve) => {
        finish = resolve;
      });
    open();
    await screen.findByRole("button", { name: "Allow" });
    press("Allow");
    expect(screen.getByRole("button", { name: "Allow" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Cancel" }).hasAttribute("disabled")).toBe(true);
    press("Allow");
    press("Cancel");
    await act(async () => finish({ request: { id: REQUEST } }));
    await waitFor(() => expect(leave).toHaveBeenCalledOnce());
    expect(paths().slice(1)).toEqual(["/v1/app-requests", `/v1/app-requests/${REQUEST}/allow`]);
  });

  it.each([
    ["another host", "https://elsewhere.example/back?code=shown-once"],
    ["no https", "http://sample-assistant.com/back?code=shown-once"],
    ["a script", ["javascript", "alert(1)"].join(":")],
    ["a page of our own", "/settings"],
  ])("goes nowhere when the answer names %s", async (_what, goTo) => {
    world.answers[`/v1/app-requests/${REQUEST}/allow`] = () => ({ go_to: goTo });
    open();
    await screen.findByRole("button", { name: "Allow" });
    press("Allow");
    await screen.findByRole("heading", { name: "This link doesn't work" });
    expect(leave).not.toHaveBeenCalled();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("presses the stored request again after a refusal that can pass, and stores no second one", async () => {
    world.answers[`/v1/app-requests/${REQUEST}/allow`] = refused(429, "wait");
    open();
    await screen.findByRole("button", { name: "Allow" });
    press("Allow");
    expect((await screen.findByRole("alert")).textContent).toBe("Wait a minute, then try again.");
    world.answers[`/v1/app-requests/${REQUEST}/allow`] = () => ({ go_to: BACK });
    press("Allow");
    await waitFor(() => expect(leave).toHaveBeenCalledExactlyOnceWith(BACK));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(paths().filter((path) => path === "/v1/app-requests")).toHaveLength(1);
  });

  it.each([
    ["wait", 429, "Wait a minute, then try again."],
    ["busy", 503, "That didn't go through. Try again."],
  ])("says what stopped a press the server answered with %s, under buttons that stay where they are", async (word, status, sentence) => {
    world.answers[`/v1/app-requests/${REQUEST}/allow`] = refused(status, word);
    open();
    await screen.findByRole("button", { name: "Allow" });
    press("Allow");
    const said = await screen.findByRole("alert");
    expect(said.textContent).toBe(sentence);
    expect(screen.getByRole("button", { name: "Allow" }).hasAttribute("disabled")).toBe(false);
    expect(said.compareDocumentPosition(screen.getByRole("button", { name: "Cancel" }))).toBe(Node.DOCUMENT_POSITION_PRECEDING);
    expect(leave).not.toHaveBeenCalled();
  });

  it.each([
    ["too_many_today", 409, "Too many apps today", "You've connected as many apps as one person can in a day. Start again tomorrow."],
    ["too_many_at_once", 409, "Too many apps connected", "You have as many apps connected as one person can have. Disconnect one, then start again."],
    ["too_many_changes", 429, "Too many apps this hour", "Brightside Plumbing has connected as many apps as it can this hour. Start again after 11:00 AM."],
    ["off", 503, "Sample Assistant can't be connected right now", "Start again later."],
  ])("offers Allow no longer once a press is answered with %s, only the way back", async (word, status, title, detail) => {
    world.answers[`/v1/app-requests/${REQUEST}/allow`] = refused(status, word);
    open();
    await screen.findByRole("button", { name: "Allow" });
    press("Allow");
    const shown = await screen.findByRole("heading", { name: title });
    expect(shown).toBe(document.activeElement);
    expect(shown.nextElementSibling?.textContent).toBe(detail);
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Back to Sample Assistant"]);
    expect(screen.queryByRole("list")).toBeNull();
    expect(leave).not.toHaveBeenCalled();

    press("Back to Sample Assistant");
    await waitFor(() => expect(leave).toHaveBeenCalledExactlyOnceWith("https://sample-assistant.com/back?error=access_denied&state=abc"));
    expect(paths().slice(1)).toEqual(["/v1/app-requests", `/v1/app-requests/${REQUEST}/allow`, `/v1/app-requests/${REQUEST}/refuse`]);
  });

  it("has no way back to offer when the request was never stored, since there is nothing to answer", async () => {
    world.answers["/v1/app-requests"] = refused(503, "off");
    open();
    await screen.findByRole("button", { name: "Allow" });
    press("Allow");
    const shown = await screen.findByRole("heading", { name: "Sample Assistant can't be connected right now" });
    expect(shown.nextElementSibling?.textContent).toBe("Start again later.");
    expect(screen.queryByRole("button")).toBeNull();
    expect(paths()).toEqual(["/v1/app-requests/look", "/v1/app-requests"]);
  });

  it("takes one press of the way back at a time", async () => {
    world.answers[`/v1/app-requests/${REQUEST}/allow`] = refused(409, "too_many_today");
    world.answers[`/v1/app-requests/${REQUEST}/refuse`] = () =>
      new Promise(() => {
        // Never answered.
      });
    open();
    await screen.findByRole("button", { name: "Allow" });
    press("Allow");
    await screen.findByRole("heading", { name: "Too many apps today" });
    press("Back to Sample Assistant");
    expect(screen.getByRole("button", { name: "Back to Sample Assistant" }).hasAttribute("disabled")).toBe(true);
    press("Back to Sample Assistant");
    expect(paths().filter((path) => path.endsWith("/refuse"))).toHaveLength(1);
  });

  it("keeps the end card, and says so, when the way back does not go through", async () => {
    world.answers[`/v1/app-requests/${REQUEST}/allow`] = refused(409, "too_many_today");
    world.answers[`/v1/app-requests/${REQUEST}/refuse`] = refused(503, "busy");
    open();
    await screen.findByRole("button", { name: "Allow" });
    press("Allow");
    await screen.findByRole("heading", { name: "Too many apps today" });
    press("Back to Sample Assistant");
    expect((await screen.findByRole("alert")).textContent).toBe("That didn't go through. Try again.");
    expect(screen.getByRole("heading").textContent).toBe("Too many apps today");
    expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
    expect(leave).not.toHaveBeenCalled();
  });

  it("takes the sentence away while the next press is on its way", async () => {
    world.answers[`/v1/app-requests/${REQUEST}/allow`] = refused(429, "wait");
    open();
    await screen.findByRole("button", { name: "Allow" });
    press("Allow");
    await screen.findByRole("alert");
    world.answers[`/v1/app-requests/${REQUEST}/allow`] = () =>
      new Promise(() => {
        // Never answered.
      });
    press("Allow");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Allow" }).getAttribute("aria-busy")).toBe("true");
  });

  it("keeps saying why a press was refused when the link's time goes by", async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ now: new Date("2027-01-02T10:01:00.000Z") });
    world.answers[`/v1/app-requests/${REQUEST}/allow`] = refused(409, "too_many_today");
    open();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    press("Allow");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * 60_000);
    });
    expect(heading()).toBe("Too many apps today");
  });

  it("keeps the end card after the link's time is over, and then says the link has run out", async () => {
    world.answers[`/v1/app-requests/${REQUEST}/allow`] = refused(409, "too_many_today");
    world.answers[`/v1/app-requests/${REQUEST}/refuse`] = refused(410, "ran_out");
    open();
    await screen.findByRole("button", { name: "Allow" });
    press("Allow");
    await screen.findByRole("heading", { name: "Too many apps today" });
    press("Back to Sample Assistant");
    await screen.findByRole("heading", { name: "This link has run out" });
    expect(screen.queryByRole("button")).toBeNull();
  });

  it.each([
    ["ran_out", 410, "This link has run out"],
    ["link", 422, "This link doesn't work"],
    ["ask_an_admin", 403, "Only an owner or admin can connect an app"],
    ["crew_apps_off", 403, "Crew members' apps are off"],
  ])("ends the page on %s, at the store or at the press", async (word, status, title) => {
    world.answers["/v1/app-requests"] = refused(status, word);
    open();
    await screen.findByRole("button", { name: "Allow" });
    press("Allow");
    await screen.findByRole("heading", { name: title });
    expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
    cleanup();

    arrive(`/connect#ticket=${TICKET}`);
    world.answers["/v1/app-requests"] = () => ({ request: { id: REQUEST } });
    world.answers[`/v1/app-requests/${REQUEST}/refuse`] = refused(status, word);
    open();
    await screen.findByRole("button", { name: "Allow" });
    press("Cancel");
    await screen.findByRole("heading", { name: title });
    expect(leave).not.toHaveBeenCalled();
  });

  it("offers Allow no longer while changes to the workspace are stopped, in the server's own sentence", async () => {
    world.answers["/v1/app-requests"] = () => {
      throw parseErrorBody(409, { error: { code: "conflict", message: "Changes to Brightside Plumbing are stopped until 3:20 p.m." } });
    };
    open();
    await screen.findByRole("button", { name: "Allow" });
    press("Allow");
    const shown = await screen.findByRole("heading", { name: "Sample Assistant can't be connected right now" });
    expect(shown.nextElementSibling?.textContent).toBe("Changes to Brightside Plumbing are stopped until 3:20 p.m.");
    expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
  });

  it("keeps Allow for somebody who closed the question for a code, with the sentence that says so", async () => {
    world.answers[`/v1/app-requests/${REQUEST}/allow`] = () => {
      throw new ApiError("confirmation_code_required", "Nothing changed. The code wasn't entered.", 403);
    };
    open();
    await screen.findByRole("button", { name: "Allow" });
    press("Allow");
    expect((await screen.findByRole("alert")).textContent).toBe("Nothing changed. The code wasn't entered.");
    expect(screen.getByRole("button", { name: "Allow" }).hasAttribute("disabled")).toBe(false);
  });

  it.each([
    ["an answer of another shape", () => ({ go_to: 7 })],
    ["a word it does not know", refused(409, "allowed")],
    ["no answer", () => { throw new TypeError("Failed to fetch"); }],
  ])("says it did not go through on %s, and goes nowhere", async (_what, answer) => {
    world.answers[`/v1/app-requests/${REQUEST}/allow`] = answer;
    open();
    await screen.findByRole("button", { name: "Allow" });
    press("Allow");
    expect((await screen.findByRole("alert")).textContent).toBe("That didn't go through. Try again.");
    expect(leave).not.toHaveBeenCalled();
  });
});

describe("what is asked", () => {
  it.each([
    ["ran_out", 410, "This link has run out", "A link lasts 10 minutes. Go back to the app and start again."],
    ["link", 422, "This link doesn't work", "Go back to the app you want to connect and start again."],
    ["ask_an_admin", 403, "Only an owner or admin can connect an app", "Ask an owner or admin of Brightside Plumbing to connect it."],
    ["crew_apps_off", 403, "Crew members' apps are off", "Ask an owner or admin of Brightside Plumbing to switch them on."],
  ])("says what to do when the look answers %s", async (word, status, title, detail) => {
    world.answers["/v1/app-requests/look"] = refused(status, word);
    open();
    const shown = await screen.findByRole("heading", { name: title });
    expect(shown).toBe(document.activeElement);
    expect(shown.nextElementSibling?.textContent).toBe(detail);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("can look again after too many tries, and after a look that did not load", async () => {
    world.answers["/v1/app-requests/look"] = refused(429, "wait");
    open();
    expect((await screen.findByRole("heading", { name: "Too many tries" })).nextElementSibling?.textContent).toBe("Wait a minute.");
    world.answers["/v1/app-requests/look"] = () => {
      throw new TypeError("Failed to fetch");
    };
    press("Try again");
    await waitFor(() => expect(screen.queryByRole("heading")).toBeNull());
    world.answers["/v1/app-requests/look"] = () => ({ request: ASSISTANT });
    press(await screen.findByRole("button", { name: "Try again" }).then(() => "Try again"));
    await screen.findByRole("button", { name: "Allow" });
    expect(paths()).toEqual(["/v1/app-requests/look", "/v1/app-requests/look", "/v1/app-requests/look"]);
  });

  it.each([
    ["a permission it has no words for", { ...ASSISTANT, scopes: ["conversations:read", "billing:read"] }],
  ])("offers nothing for %s", async (_what, request) => {
    world.answers["/v1/app-requests/look"] = () => ({ request });
    open();
    await screen.findByRole("heading", { name: "This link doesn't work" });
    expect(screen.queryByRole("button")).toBeNull();
    expect(paths()).toEqual(["/v1/app-requests/look"]);
  });

  it.each([
    ["no permissions", { ...ASSISTANT, scopes: [] }],
    ["an address to go to", { ...ASSISTANT, go_to: BACK }],
    ["another kind of app", { ...ASSISTANT, app: { ...ASSISTANT.app, kind: "everybody" } }],
  ])("offers no Allow for a look that answers %s", async (_what, request) => {
    world.answers["/v1/app-requests/look"] = () => ({ request });
    open();
    await screen.findByRole("button", { name: "Try again" });
    expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
  });

  it("stops offering the press half a minute before the link ends", async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ now: new Date("2027-01-02T10:01:00.000Z") });
    open();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByRole("button", { name: "Allow" })).toBeDefined();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8 * 60_000 + 29_000);
    });
    expect(screen.getByRole("button", { name: "Allow" })).toBeDefined();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(heading()).toBe("This link has run out");
    expect(screen.getByRole("heading").nextElementSibling?.textContent).toBe("A link lasts 10 minutes. Go back to sample-assistant.com and start again.");
    expect(screen.queryByRole("button")).toBeNull();
    expect(paths()).toEqual(["/v1/app-requests/look"]);
  });

  it("offers nothing for a link that had already ended when it was shown", async () => {
    world.answers["/v1/app-requests/look"] = () => ({ request: { ...ASSISTANT, ends_at: "2027-01-02T10:01:20.000Z" } });
    open();
    await screen.findByRole("heading", { name: "This link has run out" });
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("a workspace's own app", () => {
  beforeEach(() => {
    world.answers["/v1/app-requests/look"] = () => ({ request: CONNECTOR });
    world.answers[`/v1/app-requests/${REQUEST}/allow`] = () => ({ go_to: "https://connector.sample-automation.com/done?code=shown-once" });
  });

  it("is let in for the workspace, on every number unless some are picked", async () => {
    open();
    await screen.findByRole("button", { name: "Allow" });
    expect(heading()).toBe("Let Sample Connector work for Brightside Plumbing?");
    expect(screen.queryByText("At Brightside Plumbing")).toBeNull();
    expect(screen.getByRole("button", { name: /Numbers/ }).textContent).toBe("NumbersEvery number");

    press("Allow");
    await waitFor(() => expect(leave).toHaveBeenCalledOnce());
    expect(world.calls.at(-1)?.[1]?.body).toEqual({ all_numbers: true, number_ids: [] });
  });

  it("is held to the numbers picked, in the order they are listed", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: /Numbers/ }));
    const choice = within(screen.getByRole("dialog", { name: "Numbers Sample Connector can use" }));
    fireEvent.click(choice.getByRole("radio", { name: /Only the ones you pick/ }));
    fireEvent.click(choice.getByRole("button", { name: "Done" }));
    expect(choice.getByRole("alert").textContent).toBe("Pick at least one number.");
    fireEvent.click(choice.getByRole("checkbox", { name: /555-0102/ }));
    expect(choice.queryByRole("alert")).toBeNull();
    fireEvent.click(choice.getByRole("checkbox", { name: /555-0101/ }));
    fireEvent.click(choice.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: /Numbers/ }).textContent).toBe("Numbers2 numbers");
    expect(paths()).toEqual(["/v1/app-requests/look", "/v1/numbers"]);

    press("Allow");
    await waitFor(() => expect(leave).toHaveBeenCalledOnce());
    expect(world.calls.at(-1)?.[1]?.body).toEqual({ all_numbers: false, number_ids: [FIRST, SECOND] });
  });

  it("says every number for a workspace with one, since that takes in the ones added later", async () => {
    world.answers["/v1/numbers"] = () => ({ data: [number(FIRST, "+14165550101"), number(SECOND, null)], next_cursor: null });
    open();
    fireEvent.click(await screen.findByRole("button", { name: /Numbers/ }));
    const choice = within(screen.getByRole("dialog"));
    expect(choice.getByRole("radio", { name: /Every number/ }).textContent).toContain("Also the ones you add later.");
    fireEvent.click(choice.getByRole("radio", { name: /Only the ones you pick/ }));
    expect(choice.getAllByRole("checkbox")).toHaveLength(1);
  });

  it("says every number in plain words for a workspace without a number yet, with nothing to pick", async () => {
    world.answers["/v1/numbers"] = () => ({ data: [number(SECOND, null)], next_cursor: null });
    open();
    await screen.findByRole("button", { name: "Allow" });
    expect(screen.queryByRole("button", { name: /Numbers/ })).toBeNull();
    expect(screen.getByText("Numbers").parentElement?.textContent).toBe("NumbersEvery number");
  });

  it("goes back to every number when that is chosen again", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: /Numbers/ }));
    let choice = within(screen.getByRole("dialog"));
    fireEvent.click(choice.getByRole("radio", { name: /Only the ones you pick/ }));
    fireEvent.click(choice.getByRole("checkbox", { name: /555-0102/ }));
    fireEvent.click(choice.getByRole("button", { name: "Done" }));
    fireEvent.click(screen.getByRole("button", { name: /Numbers/ }));
    choice = within(screen.getByRole("dialog"));
    expect((choice.getByRole("checkbox", { name: /555-0102/ })).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(choice.getByRole("radio", { name: /Every number/ }));
    fireEvent.click(choice.getByRole("button", { name: "Done" }));
    expect(screen.getByRole("button", { name: /Numbers/ }).textContent).toBe("NumbersEvery number");

    press("Allow");
    await waitFor(() => expect(leave).toHaveBeenCalledOnce());
    expect(world.calls.at(-1)?.[1]?.body).toEqual({ all_numbers: true, number_ids: [] });
  });

  it("offers no Allow while the numbers can't be read", async () => {
    world.answers["/v1/numbers"] = () => {
      throw new TypeError("Failed to fetch");
    };
    open();
    await screen.findByRole("button", { name: "Try again" });
    expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
  });

  it("asks a person's app for no numbers and shows no row", async () => {
    world.answers["/v1/app-requests/look"] = () => ({ request: ASSISTANT });
    open();
    await screen.findByRole("button", { name: "Allow" });
    // Neither the row that opens the choice nor the plain line a workspace without a number gets.
    expect(screen.queryByText("Numbers")).toBeNull();
    expect(paths()).toEqual(["/v1/app-requests/look"]);
  });
});

describe("somebody in several workspaces", () => {
  beforeEach(() => {
    world.me = { display_name: "Dana Brightside", locale: "en", memberships: [HOME, OTHER] };
  });

  it("starts in the workspace they last worked in and can change it before pressing", async () => {
    world.cookie = OTHER.company_id;
    open();
    const control = await screen.findByRole("button", { name: /At Northgate Electric/ });
    fireEvent.keyDown(control, { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Brightside Plumbing" }));
    await screen.findByRole("button", { name: /At Brightside Plumbing/ });
    expect(world.calls.map(([path, options]) => [path, options?.companyId])).toEqual([
      ["/v1/app-requests/look", OTHER.company_id],
      ["/v1/app-requests/look", HOME.company_id],
    ]);

    press("Allow");
    await waitFor(() => expect(leave).toHaveBeenCalledOnce());
    expect(world.calls.slice(2).map(([, options]) => options?.companyId)).toEqual([HOME.company_id, HOME.company_id]);
  });

  it("starts the numbers again in another workspace, whose numbers are its own", async () => {
    world.answers["/v1/app-requests/look"] = () => ({ request: CONNECTOR });
    open();
    fireEvent.click(await screen.findByRole("button", { name: /Numbers/ }));
    const choice = within(screen.getByRole("dialog"));
    fireEvent.click(choice.getByRole("radio", { name: /Only the ones you pick/ }));
    fireEvent.click(choice.getByRole("checkbox", { name: /555-0101/ }));
    fireEvent.click(choice.getByRole("button", { name: "Done" }));
    expect(screen.getByRole("button", { name: /Numbers/ }).textContent).toBe("Numbers(416) 555-0101");

    fireEvent.keyDown(screen.getByRole("button", { name: /Change workspace/ }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Northgate Electric" }));
    await screen.findByRole("heading", { name: "Let Sample Connector work for Northgate Electric?" });
    expect(screen.getByRole("button", { name: /Numbers/ }).textContent).toBe("NumbersEvery number");
  });

  it("stores and presses in the workspace it shows, which need not be the first, and writes no cookie for it", async () => {
    world.cookie = OTHER.company_id;
    const written = cookieWrites();
    open();
    await screen.findByRole("button", { name: /At Northgate Electric/ });
    press("Allow");
    await waitFor(() => expect(leave).toHaveBeenCalledOnce());
    expect(world.calls.map(([, options]) => options?.companyId)).toEqual([OTHER.company_id, OTHER.company_id, OTHER.company_id]);
    expect(written).not.toHaveBeenCalled();
  });

  it("refuses in the workspace it shows too, and writes no cookie when another is chosen", async () => {
    const written = cookieWrites();
    open();
    fireEvent.keyDown(await screen.findByRole("button", { name: /At Brightside Plumbing/ }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Northgate Electric" }));
    await screen.findByRole("button", { name: /At Northgate Electric/ });
    expect(written).not.toHaveBeenCalled();
    press("Cancel");
    await waitFor(() => expect(leave).toHaveBeenCalledOnce());
    expect(world.calls.slice(2).map(([path, options]) => [path, options?.companyId])).toEqual([
      ["/v1/app-requests", OTHER.company_id],
      [`/v1/app-requests/${REQUEST}/refuse`, OTHER.company_id],
    ]);
  });

  it("cannot change it once the request is stored", async () => {
    world.answers[`/v1/app-requests/${REQUEST}/allow`] = refused(429, "wait");
    open();
    await screen.findByRole("button", { name: /At Brightside Plumbing/ });
    press("Allow");
    await screen.findByRole("alert");
    expect(screen.queryByRole("button", { name: /Brightside Plumbing/ })).toBeNull();
    expect(screen.getByText("At Brightside Plumbing")).toBeDefined();
  });

  it.each([
    ["ask_an_admin", "Only an owner or admin can connect an app"],
    ["crew_apps_off", "Crew members' apps are off"],
  ])("can try another workspace when this one says %s", async (word, title) => {
    world.answers["/v1/app-requests/look"] = ([, options]) => {
      if (options?.companyId === HOME.company_id) return refused(403, word)();
      return { request: ASSISTANT };
    };
    open();
    await screen.findByRole("heading", { name: title });
    fireEvent.keyDown(screen.getByRole("button", { name: /Change workspace/ }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Northgate Electric" }));
    await screen.findByRole("button", { name: "Allow" });
    expect(heading()).toBe("Let Sample Assistant work for Dana Brightside?");
  });
});

describe("in French", () => {
  it("says everything in the person's language", async () => {
    world.me = { display_name: "Dana Brightside", locale: "fr-CA", memberships: [HOME] };
    open();
    await screen.findByRole("button", { name: "Autoriser" });
    expect(heading()).toMatch(/^Laisser Sample Assistant travailler pour Dana Brightside\s\?$/);
    expect(screen.getByRole("button", { name: "Annuler" })).toBeDefined();
  });
});
