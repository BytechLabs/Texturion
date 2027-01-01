/**
 * @vitest-environment happy-dom
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeTranslate } from "@/i18n/translate";
import { louProposalBlocks, louSameChanges } from "@/lib/api/lou";
import type { LouAnswer, LouCard, LouPressKind, LouWaiting } from "@/lib/api/lou";

import { ApiError } from "@/lib/api/error";

import { LouAsking } from "./lou-asking";
import { LOU_PRESS_AFTER_MS } from "./lou-proposals";

const t = makeTranslate("en");

const page = vi.hoisted(() => ({ apiFetch: vi.fn(), said: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiFetch: page.apiFetch }));
vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => "company-1" }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: page.said } }));

const SET = "5e700000-0000-4000-8000-000000000001";
const id = (n: number) => `a0000000-0000-4000-8000-00000000000${n}`;

const value = (text: string, which: string | null = null) => ({ text, which, quoted: false });
const given = (to: string, was: string) => ({ label: "Assigned to", now: [value(to, "Member")], was: [value(was)], words: false, kept: false });

function card(about: string, which: string | null, over: Partial<LouCard> = {}): LouCard {
  return {
    title: "Change a task",
    about: { text: about, which, quoted: false },
    lines: [given("Sam Lee", "Pat Roy")],
    hears: [],
    notes: [],
    written: null,
    press: "crew_change",
    ...over,
  };
}
const waits = (n: number, about: string, press: LouPressKind = "crew_change", over: Partial<LouCard> = {}): LouWaiting => ({
  id: id(n),
  set: SET,
  card: card(about, `#${n}`, { press, ...over }),
});

/** A text as the server hands it: about no record, with the conversation it goes to as a line. */
const TEXT: LouWaiting = {
  id: id(3),
  set: SET,
  card: {
    title: "Send a text",
    about: null,
    lines: [
      { label: "Conversation", now: [value("Avery Stone", "Main line, Dec 30")], was: null, words: false, kept: true },
      { label: "Text", now: [value("We can come on Tuesday.\nIs 9 a.m. good?")], was: null, words: true, kept: false },
    ],
    hears: [],
    notes: [],
    written: "Written by Lou",
    press: "customer_or_money",
  },
};
const REACH = "A text about the change waits until somebody sends it.";
/** A moved visit as the server makes its card: whatever can reach a customer is `customer_or_money`, never a crew change. */
const moved = (n: number, about: string) =>
  waits(n, about, "customer_or_money", { lines: [{ label: "Due", now: [value("Fri, Jan 8")], was: [value("Wed, Jan 6")], words: false, kept: false }], hears: [REACH] });

function answered(waiting: LouWaiting[], over: Partial<LouAnswer> = {}): LouAnswer {
  return {
    outcome: "answered",
    answer: "Sam is free tomorrow.",
    parts: [{ kind: "lou", text: "Sam is free tomorrow." }],
    looked_at: [],
    words: { draft: "", own: "", quote: ["“", "”"] },
    waiting,
    lost: false,
    ...over,
  };
}

/** What each of Lou's routes answers, by its path from `/v1/lou/`. */
let routes: Record<string, unknown>;
const sent = () => page.apiFetch.mock.calls.filter(([path]) => path !== "/v1/lou/answers").map(([path, options]) => [String(path).replace("/v1/lou/", ""), options.body]);

let client: QueryClient;
async function shown(answer: LouAnswer, canAct = true) {
  routes = { answers: answer };
  render(<QueryClientProvider client={client}><LouAsking canAct={canAct} /></QueryClientProvider>);
  const field = screen.getByRole("textbox", { name: t("shell.louAskSend") });
  fireEvent.change(field, { target: { value: "Give both tasks to Sam." } });
  fireEvent.keyDown(field, { key: "Enter" });
  await screen.findByText("Sam is free tomorrow.");
}
/** The clock the screen reads. A button takes a press only a moment after the press before it ended. */
let now = 0;
/** A press with no time since the one before. */
const tap = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
/** A press a moment later, as a person's is. */
const press = (name: string) => {
  now += LOU_PRESS_AFTER_MS;
  tap(name);
};
const undo = press;
/** The server answering with an error of this status. */
function no(status: number): Promise<never> {
  const refused = Promise.reject(new ApiError("internal_error", "no", status));
  refused.catch(() => {});
  return refused;
}
const proposed = () => within(screen.getByRole("group", { name: t("shell.louProposes") }));
const confirmSeveral = (count: number) => t("shell.louConfirmChanges", { count });
/** The row of one proposal, by the name of what it is about. */
const row = (name: string) => screen.getByText(name).closest("li") as HTMLElement;

beforeEach(() => {
  client = new QueryClient();
  page.said.mockReset();
  page.apiFetch.mockReset().mockImplementation((path: string) => {
    const route = path.replace("/v1/lou/", "");
    if (!(route in routes)) return Promise.reject(new Error("offline"));
    return Promise.resolve(routes[route]);
  });
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
  now = 1_700_000_000_000;
  vi.spyOn(Date, "now").mockImplementation(() => now);
});
afterEach(cleanup);

describe("what one press covers", () => {
  it("is the changes that stay inside the crew together where the first stands, and every other proposal alone", () => {
    const other = { ...waits(5, "Mow the lawn"), set: "5e700000-0000-4000-8000-000000000002" };
    const got = louProposalBlocks([waits(1, "Fix the valve"), TEXT, waits(2, "Paint the fence"), waits(4, "Fix the tap", "careful"), other]);
    expect(got.map((block) => block.map((one) => one.id))).toEqual([[id(1), id(2)], [id(3)], [id(4)], [id(5)]]);
  });

  it("leaves a change that can end in a text to a customer out of the press for the others, as the server does", () => {
    const got = louProposalBlocks([waits(1, "Fix the valve"), moved(2, "Check the heater"), waits(4, "Fix the tap"), moved(5, "Change the lock")]);
    expect(got.map((block) => block.map((one) => one.id))).toEqual([[id(1), id(4)], [id(2)], [id(5)]]);
    // Whatever press a card says, one that somebody outside the crew can hear of never joins the others.
    const heard = waits(6, "Flush the tank", "crew_change", { hears: [REACH] });
    expect(louProposalBlocks([waits(1, "Fix the valve"), heard, waits(4, "Fix the tap")]).map((block) => block.map((one) => one.id))).toEqual([[id(1), id(4)], [id(6)]]);
  });
});

describe("what is said once for several", () => {
  const ids = (groups: LouWaiting[][]) => groups.map((group) => group.map((one) => one.id));

  it("is the first thing they would all set, whatever each of them held before", () => {
    const other = waits(2, "Paint the fence", "crew_change", { lines: [given("Sam Lee", "Dana Kay")] });
    const more = waits(4, "Fix the tap", "crew_change", { lines: [given("Sam Lee", "Pat Roy"), { label: "Priority", now: [value("High")], was: [value("Normal")], words: false, kept: false }] });
    const another = waits(5, "Mow the lawn", "crew_change", { lines: [given("Dana Kay", "Pat Roy")] });
    expect(ids(louSameChanges([waits(1, "Fix the valve"), other, more, another]))).toEqual([[id(1), id(2), id(4)], [id(5)]]);
  });

  it("is never words somebody would read, nor what is about no record, nor what is said differently around it", () => {
    const words = (n: number) => waits(n, "Fix the valve", "crew_change", { title: "Comment on a task", lines: [{ label: "Comment", now: [value("Done by noon.")], was: null, words: true, kept: false }] });
    expect(ids(louSameChanges([words(1), words(2)]))).toEqual([[id(1)], [id(2)]]);
    const made = (n: number) => waits(n, "", "crew_change", { title: "Make a task", about: null });
    expect(ids(louSameChanges([made(1), made(2)]))).toEqual([[id(1)], [id(2)]]);
    expect(ids(louSameChanges([waits(1, "Fix the valve"), waits(2, "Paint the fence", "crew_change", { notes: ["Photos are not copied."] })]))).toEqual([[id(1)], [id(2)]]);
    // Nor what can end differently for somebody outside the crew.
    expect(ids(louSameChanges([waits(1, "Fix the valve"), waits(2, "Paint the fence", "crew_change", { hears: [REACH] })]))).toEqual([[id(1)], [id(2)]]);
    expect(ids(louSameChanges([waits(1, "Fix the valve"), waits(2, "Paint the fence", "crew_change", { title: "Change a visit" })]))).toEqual([[id(1)], [id(2)]]);
  });
});

describe("a proposal on the screen", () => {
  it("shows everything it would set before anything is pressed, and asks for nothing until then", async () => {
    await shown(answered([waits(1, "Fix the valve")]));
    const inside = proposed();
    inside.getByText("Change a task");
    inside.getByText("Fix the valve");
    // Which one it is stands beside the name, in an element of its own.
    expect(inside.getByText("#1").textContent).toBe("#1");
    inside.getByText("Assigned to");
    inside.getByText("Sam Lee");
    expect(inside.getByText("Pat Roy").closest("li")?.textContent).toBe(`${t("shell.louWas")} Pat Roy`);
    inside.getByRole("button", { name: t("shell.louConfirm") });
    inside.getByRole("button", { name: t("shell.louDismiss") });
    expect(inside.queryByRole("checkbox")).toBeNull();
    expect(sent()).toEqual([]);
  });

  it("shows words that would be sent whole, as a quotation, and names its button by what the press does", async () => {
    await shown(answered([TEXT]));
    const inside = proposed();
    expect(inside.getByText(/We can come on Tuesday/u).textContent).toBe("“We can come on Tuesday.\nIs 9 a.m. good?”");
    inside.getByText("Avery Stone");
    inside.getByText("Main line, Dec 30");
    inside.getByText("Written by Lou");
    // The button says it, so nothing above says it again.
    expect(inside.getAllByText("Send a text")).toHaveLength(1);
    expect(inside.getByRole("button", { name: "Send a text" }).dataset.variant).toBe("default");
  });

  it("says a change several tasks share once, with each task on one line under it", async () => {
    const other = waits(2, "Paint the fence", "crew_change", { lines: [given("Sam Lee", "Dana Kay")] });
    await shown(answered([waits(1, "Fix the valve"), other]));
    const inside = proposed();
    expect(inside.getAllByText("Change a task")).toHaveLength(1);
    expect(inside.getAllByText("Assigned to")).toHaveLength(1);
    expect(inside.getAllByText("Sam Lee")).toHaveLength(1);
    // What each held before differs, so each row says its own.
    expect(row("Fix the valve").textContent).toBe(`Fix the valve #1${t("shell.louWas")} Pat Roy`);
    expect(row("Paint the fence").textContent).toBe(`Paint the fence #2${t("shell.louWas")} Dana Kay`);
    expect(inside.getAllByRole("checkbox")).toHaveLength(2);
    inside.getByRole("button", { name: confirmSeveral(2) });
  });

  it("says everybody a task was with before, where the tasks of a shared change differ in that", async () => {
    const two = waits(1, "Fix the valve", "crew_change", { lines: [{ ...given("Sam Lee", "Pat Roy"), was: [value("Pat Roy", "Member"), value("Jo Lane", "Admin")] }] });
    await shown(answered([two, waits(2, "Paint the fence")]));
    expect(row("Fix the valve").textContent).toBe(`Fix the valve #1${t("shell.louWas")} Pat Roy Member, Jo Lane Admin`);
  });

  it("says once what they all held before, and on its own row what one of them gets besides", async () => {
    const more = waits(2, "Paint the fence", "crew_change", { lines: [given("Sam Lee", "Pat Roy"), { label: "Priority", now: [value("High")], was: [value("Normal")], words: false, kept: false }] });
    await shown(answered([waits(1, "Fix the valve"), more]));
    const inside = proposed();
    expect(inside.getAllByText("Pat Roy")).toHaveLength(1);
    expect(inside.getAllByText("Sam Lee")).toHaveLength(1);
    expect(row("Fix the valve").textContent).toBe("Fix the valve #1");
    expect(within(row("Paint the fence")).getByText("Priority").closest("div")?.textContent).toBe(`PriorityHigh${t("shell.louWas")} Normal`);
  });

  it("stands a change that can end in a text apart, with what it can end in and a button of its own", async () => {
    await shown(answered([waits(1, "Fix the valve"), waits(2, "Paint the fence"), moved(4, "Check the heater")]));
    const inside = proposed();
    inside.getByText(REACH);
    // One kind of change is named once, also from one step to the next.
    expect(inside.getAllByText("Change a task")).toHaveLength(1);
    expect(inside.getAllByRole("checkbox")).toHaveLength(2);
    expect(inside.getByRole("button", { name: confirmSeveral(2) }).dataset.variant).toBe("default");
    expect(inside.getByRole("button", { name: t("shell.louConfirm") }).dataset.variant).toBe("outline");
    expect(inside.getAllByRole("button", { name: t("shell.louDismiss") })).toHaveLength(2);
  });

  it("draws each record of a list on a line of its own, and a name that is somebody's words as a quotation", async () => {
    const crew = waits(1, "call me about the fence pls", "crew_change", {
      about: { text: "call me about the fence pls", which: "#1", quoted: true },
      lines: [{ label: "Crew", now: [value("Sam Lee"), value("Pat Roy")], was: null, words: false, kept: false }],
      notes: ["Photos are not copied."],
    });
    await shown(answered([crew]));
    const inside = proposed();
    inside.getByText(/“call me about the fence pls”/u);
    expect(inside.getByText("Sam Lee").closest("li")?.textContent).toBe("Sam Lee");
    expect(inside.getByText("Pat Roy").closest("li")?.textContent).toBe("Pat Roy");
    inside.getByText("Photos are not copied.");
  });

  it("says so where Lou proposed something and none of it waits", async () => {
    await shown(answered([], { lost: true }));
    screen.getByText(t("shell.louLost"));
    expect(screen.queryByRole("group", { name: t("shell.louProposes") })).toBeNull();
  });
});

describe("the first screen", () => {
  it("shows that Lou can change things only where it may", () => {
    routes = {};
    const { unmount } = render(<QueryClientProvider client={client}><LouAsking canAct /></QueryClientProvider>);
    screen.getByText(t("shell.louStartAssign"));
    screen.getByPlaceholderText(t("shell.louAskFieldActs"));
    expect(screen.queryByText(t("shell.louStartUnpaid"))).toBeNull();
    unmount();
    render(<QueryClientProvider client={client}><LouAsking /></QueryClientProvider>);
    screen.getByText(t("shell.louStartUnpaid"));
    screen.getByPlaceholderText(t("shell.louAskField"));
    expect(screen.queryByText(t("shell.louStartAssign"))).toBeNull();
  });
});

describe("Confirm", () => {
  it("presses one proposal by its own id, then folds it to one line that says what it set", async () => {
    await shown(answered([waits(1, "Fix the valve")]));
    routes[`proposals/${id(1)}/press`] = { outcome: "done", code: null, undo: true };
    press(t("shell.louConfirm"));
    await screen.findByRole("img", { name: t("shell.louDone") });
    expect(sent()).toEqual([[`proposals/${id(1)}/press`, undefined]]);
    expect(screen.queryByRole("button", { name: t("shell.louConfirm") })).toBeNull();
    expect(screen.queryByRole("button", { name: t("shell.louDismiss") })).toBeNull();
    // One line in its latest state: its name, what it set and the word for how it ended.
    expect(row("Fix the valve").textContent).toBe(`Fix the valveAssigned to Sam Lee`);

    routes[`proposals/${id(1)}/undo`] = { outcome: "undone", code: null };
    undo(t("shell.louUndoChange"));
    await screen.findByText(t("shell.louUndone"));
    expect(screen.queryByRole("img", { name: t("shell.louDone") })).toBeNull();
    expect(screen.queryByRole("button", { name: t("shell.louUndoChange") })).toBeNull();
  });

  it("confirms the changes inside the crew with one press that names exactly the ones shown", async () => {
    await shown(answered([waits(1, "Fix the valve"), waits(2, "Paint the fence"), TEXT]));
    routes[`sets/${SET}/press`] = {
      outcome: "done",
      results: [
        { id: id(1), outcome: "done", code: null, undo: true },
        { id: id(2).toUpperCase(), outcome: "done", code: null, undo: true },
      ],
      waiting: [],
    };
    // The text waits behind the changes, so its button is not the filled one yet.
    expect(screen.getByRole("button", { name: "Send a text" }).dataset.variant).toBe("outline");
    press(confirmSeveral(2));
    await waitFor(() => expect(screen.getAllByRole("img", { name: t("shell.louDone") })).toHaveLength(2));
    expect(sent()).toEqual([[`sets/${SET}/press`, { proposals: [id(1), id(2)] }]]);
    // The change they share stays said once above the two lines.
    expect(screen.getAllByText("Sam Lee")).toHaveLength(1);
    expect(row("Fix the valve").textContent).toBe(`Fix the valve`);
    // Undo stands where Confirm stood, and the text now holds the main button.
    screen.getByRole("button", { name: t("shell.louUndoChanges", { count: 2 }) });
    expect(screen.getByRole("button", { name: "Send a text" }).dataset.variant).toBe("default");
  });

  it("presses a change that can end in a text alone, and offers no Undo for it", async () => {
    await shown(answered([waits(1, "Fix the valve"), waits(2, "Paint the fence"), moved(4, "Check the heater")]));
    routes[`proposals/${id(4)}/press`] = { outcome: "done", code: null, undo: false };
    // Before the press, its step says that Undo will not cover it.
    screen.getByText(t("shell.louNoUndo"));
    press(t("shell.louConfirm"));
    await screen.findByRole("img", { name: t("shell.louDone") });
    expect(sent()).toEqual([[`proposals/${id(4)}/press`, undefined]]);
    // What it can still end in stays said: a text may be waiting for somebody to send it.
    expect(row("Check the heater").textContent).toBe(`Check the heaterDue Fri, Jan 8${REACH}`);
    expect(screen.queryByText(t("shell.louNoUndo"))).toBeNull();
    expect(screen.queryByRole("button", { name: /^Undo/u })).toBeNull();
    // The two that stay inside the crew still wait, together.
    screen.getByRole("button", { name: confirmSeveral(2) });
  });

  it("leaves out what was unticked before it presses for the rest", async () => {
    await shown(answered([waits(1, "Fix the valve"), waits(2, "Paint the fence"), waits(4, "Fix the tap")]));
    fireEvent.click(screen.getAllByRole("checkbox")[1]);
    routes[`proposals/${id(2)}/dismiss`] = { outcome: "dismissed", dismissed: true };
    routes[`sets/${SET}/press`] = {
      outcome: "stopped",
      results: [
        { id: id(1), outcome: "done", code: null, undo: true },
        { id: id(4), outcome: "failed", code: null, undo: false },
      ],
      waiting: [],
    };
    press(confirmSeveral(2));
    // Nobody can tell whether it went through, so the screen says to look first.
    await screen.findByText(t("shell.louCantTell"));
    expect(sent()).toEqual([
      [`proposals/${id(2)}/dismiss`, undefined],
      [`sets/${SET}/press`, { proposals: [id(1), id(4)] }],
    ]);
    expect(row("Paint the fence").textContent).toBe(`Paint the fence${t("shell.louDismissed")}`);
    expect(row("Fix the valve").textContent).toBe(`Fix the valve`);
    // What nobody can tell about keeps which task it is.
    expect(row("Fix the tap").textContent).toBe(`Fix the tap #4${t("shell.louCantTell")}`);
  });

  it("presses nothing with everything unticked", async () => {
    await shown(answered([waits(1, "Fix the valve"), waits(2, "Paint the fence")]));
    for (const box of screen.getAllByRole("checkbox")) fireEvent.click(box);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: confirmSeveral(0) }).disabled).toBe(true);
  });

  it("takes away what no longer waits and presses nothing, where the set is not as it was shown", async () => {
    await shown(answered([waits(1, "Fix the valve"), waits(2, "Paint the fence")]));
    routes[`sets/${SET}/press`] = { outcome: "not_as_shown", results: [], waiting: [id(2).toUpperCase()] };
    press(confirmSeveral(2));
    await screen.findByText(t("shell.louGone"));
    expect(page.said).toHaveBeenCalledWith(t("shell.louNotAsShown"));
    // The one that still waits can be confirmed, alone now.
    routes[`proposals/${id(2)}/press`] = { outcome: "done", code: null, undo: false };
    press(t("shell.louConfirm"));
    await screen.findByRole("img", { name: t("shell.louDone") });
    expect(sent().at(-1)).toEqual([`proposals/${id(2)}/press`, undefined]);
  });

  it.each([
    ["refused", "not_done", "shell.louTextNotSent"],
    ["refused", "opted_out", "shell.louRefused"],
    ["refused", null, "shell.louRefused"],
    ["changed", null, "shell.louChanged"],
    ["not_allowed", null, "shell.louNotAllowedChange"],
    ["gone", null, "shell.louGone"],
    ["failed", null, "shell.louCantTell"],
  ] as const)("keeps open what did not end well and says first what is known: %s %s", async (outcome, code, says) => {
    await shown(answered([TEXT]));
    routes[`proposals/${id(3)}/press`] = { outcome, code, undo: false };
    press("Send a text");
    const said = await screen.findByText(t(says));
    // What it is, then what is known, then the words it was about.
    expect(row("Send a text").textContent?.startsWith(`Send a text${t(says)}Conversation`)).toBe(true);
    expect(said.compareDocumentPosition(screen.getByText(/We can come on Tuesday/u)) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(screen.queryByRole("img", { name: t("shell.louDone") })).toBeNull();
    expect(screen.queryByRole("button", { name: "Send a text" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Undo/u })).toBeNull();
  });

  it("folds a sent text to one line, so it is not taken for one that did not go", async () => {
    await shown(answered([TEXT]));
    routes[`proposals/${id(3)}/press`] = { outcome: "done", code: null, undo: false };
    press("Send a text");
    await screen.findByRole("img", { name: t("shell.louDone") });
    expect(row("Send a text").textContent).toBe(`Send a textConversation Avery Stone`);
    expect(screen.queryByText(/We can come on Tuesday/u)).toBeNull();
    expect(screen.queryByText("Written by Lou")).toBeNull();
  });

  it("says why none of a set ran once, for the rows that ended the same way", async () => {
    await shown(answered([waits(1, "Fix the valve"), waits(2, "Paint the fence")]));
    routes[`sets/${SET}/press`] = { outcome: "changed", results: [], waiting: [] };
    press(confirmSeveral(2));
    await screen.findByText(t("shell.louChanged"));
    expect(screen.getAllByText(t("shell.louChanged"))).toHaveLength(1);
    expect(screen.getAllByText("Change a task")).toHaveLength(1);
    expect(screen.queryByRole("img", { name: t("shell.louDone") })).toBeNull();
  });

  it("says which change stopped a set, and of the ones after it that they were not tried", async () => {
    await shown(answered([waits(1, "Fix the valve"), waits(2, "Paint the fence"), waits(4, "Fix the tap")]));
    routes[`sets/${SET}/press`] = {
      outcome: "stopped",
      results: [
        { id: id(1), outcome: "done", code: null, undo: true },
        { id: id(2), outcome: "refused", code: "forbidden", undo: false },
        { id: id(4), outcome: "not_run", code: null, undo: false },
      ],
      waiting: [],
    };
    press(confirmSeveral(3));
    await screen.findByText(t("shell.louRefused"));
    expect(row("Fix the valve").textContent).toBe(`Fix the valve`);
    expect(row("Paint the fence").textContent).toBe(`Paint the fence #2${t("shell.louRefused")}`);
    // Not tried is not the person's doing, so it stays open and is not drawn like one they dismissed.
    expect(row("Fix the tap").textContent).toBe(`Fix the tap #4${t("shell.louSkipped")}`);
    screen.getByRole("button", { name: t("shell.louUndoChange") });
  });

  it("calls nothing done that the answer does not speak of", async () => {
    await shown(answered([waits(1, "Fix the valve"), waits(2, "Paint the fence")]));
    routes[`sets/${SET}/press`] = { outcome: "done", results: [{ id: id(1), outcome: "done", code: null, undo: false }], waiting: [] };
    press(confirmSeveral(2));
    await screen.findByText(t("shell.louCantTell"));
    expect(screen.getAllByRole("img", { name: t("shell.louDone") })).toHaveLength(1);
  });

  it("keeps the proposal waiting where the server said no before anything ran, or Lou is busy", async () => {
    await shown(answered([waits(1, "Fix the valve")]));
    routes[`proposals/${id(1)}/press`] = no(429);
    press(t("shell.louConfirm"));
    await waitFor(() => expect(page.said).toHaveBeenCalledWith(t("shell.louPressUnreachable")));
    expect(screen.queryByText(t("shell.louNoAnswer"))).toBeNull();
    routes[`proposals/${id(1)}/press`] = { outcome: "stepped_back", code: null, undo: false };
    press(t("shell.louConfirm"));
    await waitFor(() => expect(page.said).toHaveBeenCalledWith(t("shell.louBusy")));
    expect(screen.getAllByText("Sam Lee")).toHaveLength(1);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: t("shell.louConfirm") }).disabled).toBe(false);
  });

  it.each([
    ["no answer came back", undefined],
    ["the server broke while it ran", 502],
  ])("says on the card that nobody can tell where %s, and lets the same card be pressed again", async (_, status) => {
    await shown(answered([TEXT]));
    if (status !== undefined) routes[`proposals/${id(3)}/press`] = no(status);
    press("Send a text");
    // On the card, where it stays. A notice would go away, and asking Lou again could send a second text.
    await screen.findByText(t("shell.louNoAnswer"));
    expect(page.said).not.toHaveBeenCalled();
    expect(screen.queryByText(/We can come on Tuesday/u)).not.toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Send a text" }).disabled).toBe(false);
    // A press that Lou was too busy for tells nothing about the first, so it stays said.
    routes[`proposals/${id(3)}/press`] = { outcome: "stepped_back", code: null, undo: false };
    press("Send a text");
    await waitFor(() => expect(page.said).toHaveBeenCalledWith(t("shell.louBusy")));
    expect(screen.getAllByText(t("shell.louNoAnswer"))).toHaveLength(1);
    // The next press of the same card is told how it stands.
    routes[`proposals/${id(3)}/press`] = { outcome: "gone", code: null, undo: false };
    press("Send a text");
    await screen.findByText(t("shell.louGone"));
    expect(screen.queryByText(t("shell.louNoAnswer"))).toBeNull();
    expect(screen.queryByRole("button", { name: "Send a text" })).toBeNull();
    expect(sent()).toHaveLength(3);
    expect(new Set(sent().map(([path]) => path))).toEqual(new Set([`proposals/${id(3)}/press`]));
  });

  it("says the same of a set whose answer was lost, for all of it", async () => {
    await shown(answered([waits(1, "Fix the valve"), waits(2, "Paint the fence")]));
    press(confirmSeveral(2));
    await screen.findByText(t("shell.louNoAnswer"));
    expect(screen.getAllByText(t("shell.louNoAnswer"))).toHaveLength(1);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: confirmSeveral(2) }).disabled).toBe(false);
  });

  it("says that a change which asks for a code is made in the app itself", async () => {
    await shown(answered([waits(1, "Fix the valve")]));
    routes[`proposals/${id(1)}/press`] = { outcome: "refused", code: "mfa_reprove_required", undo: false };
    press(t("shell.louConfirm"));
    await screen.findByText(t("shell.louNeedsProof"));
    expect(screen.queryByText(t("shell.louRefused"))).toBeNull();
  });

  it("does not take a press meant for one Send as the next one's", async () => {
    await shown(answered([TEXT, { ...TEXT, id: id(9) }]));
    routes[`proposals/${id(3)}/press`] = { outcome: "done", code: null, undo: false };
    routes[`proposals/${id(9)}/press`] = { outcome: "done", code: null, undo: false };
    press("Send a text");
    await screen.findByRole("img", { name: t("shell.louDone") });
    // The second text has the button now, near where the first one's stood.
    tap("Send a text");
    now += LOU_PRESS_AFTER_MS - 1;
    tap("Send a text");
    expect(sent()).toEqual([[`proposals/${id(3)}/press`, undefined]]);
    now += 1;
    tap("Send a text");
    await waitFor(() => expect(screen.getAllByRole("img", { name: t("shell.louDone") })).toHaveLength(2));
    expect(sent()).toEqual([[`proposals/${id(3)}/press`, undefined], [`proposals/${id(9)}/press`, undefined]]);
  });

  it("cannot be pressed twice while a press is on its way, and says that it is", async () => {
    await shown(answered([waits(1, "Fix the valve")]));
    let answer = (_: unknown) => {};
    routes[`proposals/${id(1)}/press`] = new Promise((resolve) => { answer = resolve; });
    expect(screen.queryByRole("status", { name: t("shell.louPressing") })).toBeNull();
    press(t("shell.louConfirm"));
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: t("shell.louConfirm") }).disabled).toBe(true));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: t("shell.louDismiss") }).disabled).toBe(true);
    screen.getByRole("status", { name: t("shell.louPressing") });
    // Clearing now would hide how it ended.
    expect(screen.getByRole<HTMLButtonElement>("button", { name: t("shell.louClear") }).disabled).toBe(true);
    press(t("shell.louConfirm"));
    answer({ outcome: "done", code: null, undo: false });
    await screen.findByRole("img", { name: t("shell.louDone") });
    expect(sent()).toHaveLength(1);
    expect(screen.queryByRole("status", { name: t("shell.louPressing") })).toBeNull();
  });

  it("gives the page's one filled button to the first step that waits in the newest answer", async () => {
    await shown(answered([waits(1, "Fix the valve"), TEXT]));
    expect(screen.getByRole("button", { name: t("shell.louConfirm") }).dataset.variant).toBe("default");
    expect(screen.getByRole("button", { name: "Send a text" }).dataset.variant).toBe("outline");
    // Asked again under it, the older answer's buttons stand back.
    const field = screen.getByRole("textbox", { name: t("shell.louAskSend") });
    routes.answers = answered([{ ...TEXT, id: id(9) }], { answer: "And a second text.", parts: [{ kind: "lou", text: "And a second text." }] });
    fireEvent.change(field, { target: { value: "Another one." } });
    fireEvent.keyDown(field, { key: "Enter" });
    await screen.findByText("And a second text.");
    expect(screen.getByRole("button", { name: t("shell.louConfirm") }).dataset.variant).toBe("outline");
    expect(screen.getAllByRole("button", { name: "Send a text" }).map((button) => button.dataset.variant)).toEqual(["outline", "default"]);
  });

  it("keeps the filled button on an older answer while a newer one has nothing to decide", async () => {
    await shown(answered([waits(1, "Fix the valve")]));
    const field = screen.getByRole("textbox", { name: t("shell.louAskSend") });
    routes.answers = answered([], { answer: "Nothing is due.", parts: [{ kind: "lou", text: "Nothing is due." }] });
    fireEvent.change(field, { target: { value: "What is due?" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await screen.findByText("Nothing is due.");
    expect(screen.getByRole("button", { name: t("shell.louConfirm") }).dataset.variant).toBe("default");
  });
});

describe("Dismiss and Undo", () => {
  it("heads a change that is pressed alone with what it is, confirms it with Confirm, and says that Undo will not cover it", async () => {
    await shown(answered([moved(1, "Check the heater")]));
    expect(screen.getAllByText("Change a task")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Change a task" })).toBeNull();
    expect(screen.getAllByRole("button", { name: t("shell.louConfirm") })).toHaveLength(1);
    expect(screen.getAllByText(t("shell.louNoUndo"))).toHaveLength(1);
  });

  it("says of a task going to the Trash that Lou cannot undo it, and not that nobody can", async () => {
    // The app itself takes a task back out of the Trash. Only Lou has no way back for it.
    await shown(answered([waits(1, "Fix the valve", "careful", { title: "Move a task to the Trash", lines: [] })]));
    screen.getByText("Move a task to the Trash");
    expect(screen.getAllByText("Lou can’t undo this")).toHaveLength(1);
    expect(screen.queryByText(/can.t be undone/iu)).toBeNull();
    expect(t("shell.louNoUndo")).toBe("Lou can’t undo this");
    routes[`proposals/${id(1)}/press`] = { outcome: "done", code: null, undo: false };
    press(t("shell.louConfirm"));
    await screen.findByRole("img", { name: t("shell.louDone") });
    expect(screen.queryByRole("button", { name: /^Undo/u })).toBeNull();
    expect(screen.queryByText(/can.t be undone/iu)).toBeNull();
  });

  it("gives buttons only to the first of several changes that are each pressed alone, and to the next when that one is decided", async () => {
    await shown(answered([moved(1, "Check the heater"), moved(2, "Flush the tank"), moved(3, "Bleed the radiators")]));
    // One Confirm in view, with what it can end in and that Undo will not cover it.
    expect(screen.getAllByRole("button", { name: t("shell.louConfirm") })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: t("shell.louDismiss") })).toHaveLength(1);
    expect(screen.getAllByText(t("shell.louNoUndo"))).toHaveLength(1);
    within(row("Check the heater")).getByText(REACH);
    // The ones behind it say all they would change, the day before it too, so none reads as already moved.
    expect(row("Flush the tank").textContent).toBe(`Flush the tank #2DueFri, Jan 8${t("shell.louWas")} Wed, Jan 6`);
    expect(row("Bleed the radiators").textContent).toBe(`Bleed the radiators #3DueFri, Jan 8${t("shell.louWas")} Wed, Jan 6`);

    routes[`proposals/${id(1)}/dismiss`] = { outcome: "dismissed", dismissed: true };
    press(t("shell.louDismiss"));
    await screen.findByText(t("shell.louDismissed"));
    within(row("Flush the tank")).getByText(REACH);
    expect(screen.getAllByRole("button", { name: t("shell.louConfirm") })).toHaveLength(1);

    routes[`proposals/${id(2)}/press`] = { outcome: "done", code: null, undo: false };
    press(t("shell.louConfirm"));
    await screen.findByRole("img", { name: t("shell.louDone") });
    expect(sent().at(-1)).toEqual([`proposals/${id(2)}/press`, undefined]);
    // What they can all end in is said once, where the buttons now are.
    within(row("Bleed the radiators")).getByText(REACH);
    expect(screen.getAllByText(REACH)).toHaveLength(1);

    expect(screen.getAllByRole("button", { name: t("shell.louConfirm") })).toHaveLength(1);
    expect(screen.getAllByText(t("shell.louNoUndo"))).toHaveLength(1);
    // Once nothing of them waits, it stays said under the last that went through.
    routes[`proposals/${id(3)}/dismiss`] = { outcome: "dismissed", dismissed: true };
    press(t("shell.louDismiss"));
    await waitFor(() => expect(screen.getAllByText(t("shell.louDismissed"))).toHaveLength(2));
    within(row("Flush the tank")).getByText(REACH);
    expect(screen.getAllByText(REACH)).toHaveLength(1);
  });

  it("keeps a change of another kind open beside one that waits", async () => {
    await shown(answered([moved(1, "Check the heater"), TEXT]));
    expect(screen.getAllByRole("button", { name: t("shell.louConfirm") })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Send a text" })).toHaveLength(1);
    expect(screen.queryByText(/We can come on Tuesday/u)).not.toBeNull();
  });

  it("does not take a second press meant for Confirm as Undo", async () => {
    await shown(answered([waits(1, "Fix the valve")]));
    routes[`proposals/${id(1)}/press`] = { outcome: "done", code: null, undo: true };
    routes[`proposals/${id(1)}/undo`] = { outcome: "undone", code: null };
    press(t("shell.louConfirm"));
    await screen.findByRole("img", { name: t("shell.louDone") });
    tap(t("shell.louUndoChange"));
    now += LOU_PRESS_AFTER_MS - 1;
    tap(t("shell.louUndoChange"));
    expect(sent()).toEqual([[`proposals/${id(1)}/press`, undefined]]);
    now += 1;
    tap(t("shell.louUndoChange"));
    await screen.findByText(t("shell.louUndone"));
  });

  it("says which done change Undo does not put back, and goes on saying it once the others are undone", async () => {
    await shown(answered([waits(1, "Fix the valve"), waits(2, "Paint the fence")]));
    routes[`sets/${SET}/press`] = {
      outcome: "done",
      results: [
        { id: id(1), outcome: "done", code: null, undo: true },
        { id: id(2), outcome: "done", code: null, undo: false },
      ],
      waiting: [],
    };
    press(confirmSeveral(2));
    await screen.findByText(t("shell.louNoUndo"));
    expect(row("Paint the fence").textContent).toBe(`Paint the fence${t("shell.louNoUndo")}`);
    expect(row("Fix the valve").textContent).toBe(`Fix the valve`);
    // The button says how many it puts back.
    routes[`proposals/${id(1)}/undo`] = { outcome: "undone", code: null };
    undo(t("shell.louUndoChange"));
    await screen.findByText(t("shell.louUndone"));
    expect(sent().slice(1)).toEqual([[`proposals/${id(1)}/undo`, undefined]]);
    screen.getByText(t("shell.louNoUndo"));
    expect(screen.queryByRole("button", { name: /^Undo/u })).toBeNull();
  });

  it("says nothing about Undo where every done change can be put back", async () => {
    await shown(answered([waits(1, "Fix the valve"), waits(2, "Paint the fence")]));
    routes[`sets/${SET}/press`] = { outcome: "done", results: [1, 2].map((n) => ({ id: id(n), outcome: "done", code: null, undo: true })), waiting: [] };
    press(confirmSeveral(2));
    await waitFor(() => expect(screen.getAllByRole("img", { name: t("shell.louDone") })).toHaveLength(2));
    expect(screen.queryByText(t("shell.louNoUndo"))).toBeNull();
  });

  it("dismisses everything of a step that still waits, each by its own id, and folds it to one line", async () => {
    await shown(answered([waits(1, "Fix the valve"), waits(2, "Paint the fence"), TEXT]));
    routes[`proposals/${id(1)}/dismiss`] = { outcome: "dismissed", dismissed: true };
    routes[`proposals/${id(2)}/dismiss`] = { outcome: "dismissed", dismissed: true };
    fireEvent.click(screen.getAllByRole("button", { name: t("shell.louDismiss") })[0]);
    const line = await screen.findByText(t("shell.louChanges", { count: 2 }));
    expect(line.parentElement?.textContent).toBe(`${t("shell.louChanges", { count: 2 })}${t("shell.louDismissed")}`);
    expect(sent()).toEqual([[`proposals/${id(1)}/dismiss`, undefined], [`proposals/${id(2)}/dismiss`, undefined]]);
    expect(screen.queryByText("Fix the valve")).toBeNull();
    // The text is another step and still waits.
    screen.getByRole("button", { name: "Send a text" });
  });

  it("keeps each row where one of them was no longer waiting, and says so", async () => {
    await shown(answered([waits(1, "Fix the valve"), waits(2, "Paint the fence")]));
    routes[`proposals/${id(1)}/dismiss`] = { outcome: "dismissed", dismissed: true };
    routes[`proposals/${id(2)}/dismiss`] = { outcome: "gone", dismissed: false };
    press(t("shell.louDismiss"));
    await screen.findByText(t("shell.louGone"));
    expect(row("Fix the valve").textContent).toBe(`Fix the valve${t("shell.louDismissed")}`);
    expect(screen.queryByRole("button", { name: confirmSeveral(2) })).toBeNull();
  });

  it("leaves waiting what a dismissal did not reach", async () => {
    await shown(answered([waits(1, "Fix the valve"), waits(2, "Paint the fence")]));
    routes[`proposals/${id(1)}/dismiss`] = { outcome: "dismissed", dismissed: true };
    press(t("shell.louDismiss"));
    await waitFor(() => expect(page.said).toHaveBeenCalledWith(t("shell.louPressUnreachable")));
    expect(row("Fix the valve").textContent).toBe(`Fix the valve${t("shell.louDismissed")}`);
    // The other still waits, alone now.
    screen.getByRole("button", { name: t("shell.louConfirm") });
  });

  it("puts a set back the last change first, and stops where one cannot be put back", async () => {
    await shown(answered([waits(1, "Fix the valve"), waits(2, "Paint the fence"), waits(4, "Fix the tap")]));
    routes[`sets/${SET}/press`] = {
      outcome: "done",
      results: [1, 2, 4].map((n) => ({ id: id(n), outcome: "done", code: null, undo: true })),
      waiting: [],
    };
    press(confirmSeveral(3));
    await waitFor(() => expect(screen.getAllByRole("img", { name: t("shell.louDone") })).toHaveLength(3));
    routes[`proposals/${id(4)}/undo`] = { outcome: "undone", code: null };
    routes[`proposals/${id(2)}/undo`] = { outcome: "changed", code: null };
    undo(t("shell.louUndoChanges", { count: 3 }));
    await screen.findByText(t("shell.louUndone"));
    await waitFor(() => expect(page.said).toHaveBeenCalledWith(t("shell.louUndoChanged")));
    expect(sent().slice(1)).toEqual([[`proposals/${id(4)}/undo`, undefined], [`proposals/${id(2)}/undo`, undefined]]);
    // The one that changed since has no way back any more and says so. The first still has.
    expect(row("Paint the fence").textContent).toBe(`Paint the fence${t("shell.louNoUndo")}`);
    expect(row("Fix the valve").textContent).toBe(`Fix the valve`);
    expect(screen.getAllByRole("button", { name: t("shell.louUndoChange") })).toHaveLength(1);
  });

  it.each([
    ["no answer came back", undefined],
    ["the server cannot tell", { outcome: "failed", code: null }],
    ["an Undo before it was already taken", { outcome: "gone", code: null }],
  ])("says that nobody can tell whether it was put back where %s, and offers no second Undo", async (_, answer) => {
    await shown(answered([waits(1, "Fix the valve")]));
    routes[`proposals/${id(1)}/press`] = { outcome: "done", code: null, undo: true };
    press(t("shell.louConfirm"));
    await screen.findByRole("img", { name: t("shell.louDone") });
    if (answer !== undefined) routes[`proposals/${id(1)}/undo`] = answer;
    undo(t("shell.louUndoChange"));
    // Never "it was changed again": it may well have been put back.
    await within(row("Fix the valve")).findByText(t("shell.louUndoCantTell"));
    expect(page.said).not.toHaveBeenCalled();
    expect(screen.queryByRole("img", { name: t("shell.louDone") })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Undo/u })).toBeNull();
  });
});
