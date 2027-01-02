/**
 * @vitest-environment happy-dom
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeTranslate } from "@/i18n/translate";
import type { LouAnswer, LouOutcome, LouPart } from "@/lib/api/lou";

import { LouAsking } from "./lou-asking";

const t = makeTranslate("en");

const page = vi.hoisted(() => ({ apiFetch: vi.fn(), copied: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiFetch: page.apiFetch }));
vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => "company-1" }));
vi.mock("sonner", () => ({ toast: { success: page.copied, error: vi.fn() } }));

const WORDS = {
  draft: "Draft, written by Lou. Check it before you send it:",
  own: "(my own working, not read from your records)",
  quote: ["“", "”"] as [string, string],
};

const lou = (text: string): LouPart => ({ kind: "lou", text });
const server = (text: string): LouPart => ({ kind: "server", text });
const record = (text: string, shape: "words" | "value" = "words", draft?: true): LouPart => ({
  kind: "record", text, shape, lookup: "L1", table: "tasks", column: "title", writtenBy: "crew", ...(draft ? { draft } : {}),
});

function answered(answer: string, parts: LouPart[] = [lou(answer)], over: Partial<LouAnswer> = {}): LouAnswer {
  return { outcome: "answered", answer, parts, looked_at: [], words: WORDS, waiting: [], lost: false, ...over };
}
const none = (outcome: LouOutcome): LouAnswer => ({ outcome, answer: null, parts: [], looked_at: [], words: null, waiting: [], lost: false });

const asked = () => page.apiFetch.mock.calls.filter(([path]) => path === "/v1/lou/answers").map(([, options]) => options.body);
const field = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: t("shell.louAskSend") });

function type(question: string) {
  fireEvent.change(field(), { target: { value: question } });
  fireEvent.keyDown(field(), { key: "Enter" });
}

let client: QueryClient;
function show() {
  return render(<QueryClientProvider client={client}><LouAsking /></QueryClientProvider>);
}

beforeEach(() => {
  client = new QueryClient();
  page.copied.mockReset();
  page.apiFetch.mockReset().mockResolvedValue(answered("Two tasks are due today."));
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
});
afterEach(cleanup);

describe("asking", () => {
  it("asks a suggested question with one press", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: t("shell.louStartToday") }));
    await screen.findByText("Two tasks are due today.");
    expect(asked()).toEqual([{ said: [{ role: "user", content: t("shell.louStartToday") }] }]);
    expect(screen.queryByRole("button", { name: t("shell.louStartWaiting") })).toBeNull();
  });

  it("sends what was answered before, and leaves out a question that got no answer", async () => {
    show();
    type("What is due today?");
    await screen.findByText("Two tasks are due today.");
    page.apiFetch.mockResolvedValue(none("model_failed"));
    type("And tomorrow?");
    await screen.findByRole("alert");
    type("Who has them?");
    await waitFor(() => expect(asked()).toHaveLength(3));
    expect(asked()[2]).toEqual({
      said: [
        { role: "user", content: "What is due today?" },
        { role: "assistant", content: "Two tasks are due today." },
        { role: "user", content: "Who has them?" },
      ],
    });
  });

  it("holds the next question until the answer is in, and keeps what is typed", async () => {
    let answer = (_: unknown) => {};
    page.apiFetch.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    show();
    type("What is due today?");
    await screen.findByText(t("shell.louLooking"));
    type("And tomorrow?");
    expect(asked()).toHaveLength(1);
    expect(field().value).toBe("And tomorrow?");
    answer(answered("Nothing."));
    await screen.findByText("Nothing.");
  });

  it("does not send while an accent is being composed, or an empty question", () => {
    show();
    fireEvent.change(field(), { target: { value: "Où" } });
    fireEvent.keyDown(field(), { key: "Enter", isComposing: true });
    type("   ");
    expect(asked()).toHaveLength(0);
  });

  it("still has the answer after another page was opened, until it is cleared", async () => {
    const first = show();
    type("What is due today?");
    await screen.findByText("Two tasks are due today.");
    first.unmount();
    show();
    expect(screen.queryAllByText("Two tasks are due today.")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: t("shell.louClear") }));
    await screen.findByRole("button", { name: t("shell.louStartToday") });
    expect(screen.queryByText("Two tasks are due today.")).toBeNull();
  });
});

describe("an answer", () => {
  it("shows a record's words in quotation marks and a list as rows", async () => {
    page.apiFetch.mockResolvedValue(answered("x", [
      lou("These are open."),
      server("\nTasks that are open:"),
      server("\n- "), record("Fix tap"), server(", due "), record("Jan 4", "value"),
      server("\n- "), record("Paint fence"),
      server("\n\nShown: 2 of 5 found (tasks that are open)."),
    ]));
    show();
    type("What is open?");
    await screen.findByText("These are open.");
    expect(screen.getAllByRole("listitem").map((row) => row.textContent)).toEqual(["“Fix tap”, due Jan 4", "“Paint fence”"]);
    expect(screen.queryAllByText("Shown: 2 of 5 found (tasks that are open).")).toHaveLength(1);
  });

  it("puts a draft in a block of its own, under the server's line, and copies exactly it", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    page.apiFetch.mockResolvedValue(answered("x", [
      lou("Here is a text.\n"),
      { kind: "draft", text: "Hi " }, record("Jordan", "words", true), { kind: "draft", text: ", it is $180 installed." },
      server("\nFilled in from a customer ("), record("Jordan Lee"), server(")"),
    ]));
    show();
    type("Draft a text to Jordan.");
    const draft = await screen.findByText("Hi Jordan, it is $180 installed.");
    expect(draft.closest("figure")?.textContent).toContain(WORDS.draft);
    fireEvent.click(screen.getByRole("button", { name: t("shell.louDraftCopy") }));
    await waitFor(() => expect(page.copied).toHaveBeenCalledWith(t("shell.louDraftCopied")));
    expect(writeText).toHaveBeenCalledWith("Hi Jordan, it is $180 installed.");
    vi.unstubAllGlobals();
  });

  it("says beside Lou's own working that no record holds it", async () => {
    page.apiFetch.mockResolvedValue(answered("x", [lou("That comes to "), { kind: "own", text: "$297.50" }, lou(".")]));
    show();
    type("What is 3.5 hours at 85?");
    expect((await screen.findByText("$297.50")).textContent).toBe(`$297.50 ${WORDS.own}`);
  });

  it("shows the plain list when Lou's own answer was not accepted", async () => {
    page.apiFetch.mockResolvedValue(answered("x", [server("Found in your records:"), server("\n- "), server("title: "), record("Fix tap")], { outcome: "found_only" }));
    show();
    type("What is open?");
    await screen.findByText("Found in your records:");
    expect(screen.getAllByRole("listitem").map((row) => row.textContent)).toEqual(["title: “Fix tap”"]);
  });
});

describe("when there is no answer", () => {
  it.each([
    ["model_failed", "shell.louFailed", true],
    ["purse_unknown", "shell.louFailed", true],
    ["busy", "shell.louBusy", true],
    ["stepped_back", "shell.louBusy", true],
    ["out_of_time", "shell.louTooMuch", true],
    ["out_of_budget", "shell.louTooMuch", false],
    ["out_of_turns", "shell.louTooMuch", false],
    ["not_shown", "shell.louUnclear", false],
    ["over_day", "shell.louDayLimit", false],
    ["over_month", "shell.louLimitReached", false],
    ["no_plan", "thread.louPausedForBilling", false],
    ["not_allowed", "shell.louNotAllowed", false],
    ["not_set_up", "shell.louNotSetUp", false],
  ] as const)("%s says why, and offers to ask again only when that can help", async (outcome, message, isRetry) => {
    page.apiFetch.mockResolvedValue(none(outcome));
    show();
    type("What is due today?");
    expect((await screen.findByRole("alert")).textContent).toContain(t(message));
    expect(screen.queryByRole("button", { name: t("common.retry") }) !== null).toBe(isRetry);
  });

  it("asks the same question again in its place without signal", async () => {
    page.apiFetch.mockRejectedValueOnce(new Error("offline"));
    show();
    type("What is due today?");
    fireEvent.click(await screen.findByRole("button", { name: t("common.retry") }));
    await screen.findByText("Two tasks are due today.");
    expect(screen.getAllByText("What is due today?")).toHaveLength(1);
  });
});
