/**
 * @vitest-environment happy-dom
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeTranslate } from "@/i18n/translate";
import type { LouSource } from "@/lib/api/ask-lou";

import { LouPage } from "./lou-page";

const t = makeTranslate("en");

const page = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  isOn: true,
  role: "member",
  turnOn: vi.fn(),
}));
vi.mock("@/lib/api/client", () => ({ apiFetch: page.apiFetch }));
vi.mock("@/lib/api/ai-settings", () => ({
  useAiSettings: () => ({ data: { ask_lou: page.isOn }, isError: false }),
  useUpdateAiSettings: () => ({ isPending: false, mutate: page.turnOn }),
}));
vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "company-1",
  useActiveCompany: () => ({ role: page.role }),
}));

function source(over: Partial<LouSource>): LouSource {
  return {
    kind: "conversation", id: "source-1", conversation_id: "conversation-1", message_id: null, title: "Maria Alvarez",
    text: "", from_crew: false, at: null, all_day: false, hour_only: false, amount_cents: null, currency: null, state: null, ...over,
  };
}

const answered = (answer: string, ...sources: LouSource[]) => ({ answer, sources, reason: null });
const refused = (reason: string) => ({ answer: null, sources: [], reason });

const asked = () => page.apiFetch.mock.calls.filter(([path]) => path === "/v1/lou/ask").map(([, options]) => options.body);
const field = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: t("shell.louAskSend") });

function type(question: string) {
  fireEvent.change(field(), { target: { value: question } });
  fireEvent.keyDown(field(), { key: "Enter" });
}

let client: QueryClient;
function show() {
  return render(<QueryClientProvider client={client}><LouPage /></QueryClientProvider>);
}

beforeEach(() => {
  client = new QueryClient();
  page.isOn = true;
  page.role = "member";
  page.turnOn.mockReset();
  page.apiFetch.mockReset().mockResolvedValue(answered("Maria owes $450."));
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
});
afterEach(cleanup);

describe("asking", () => {
  it("asks a suggested question with one press", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: t("shell.louAskOwed") }));
    await screen.findByText("Maria owes $450.");
    expect(asked()).toEqual([{ question: t("shell.louAskOwed"), earlier: [] }]);
    expect(screen.queryByRole("button", { name: t("shell.louAskTomorrow") })).toBeNull();
  });

  it("sends what was answered before, so a follow-up makes sense", async () => {
    show();
    type("What does Maria owe?");
    await screen.findByText("Maria owes $450.");
    page.apiFetch.mockResolvedValue(refused("model_error"));
    type("Since when?");
    await screen.findByRole("alert");
    type("Her number?");
    await waitFor(() => expect(asked()).toHaveLength(3));
    expect(asked()[2]).toEqual({
      question: "Her number?",
      earlier: [{ question: "What does Maria owe?", answer: "Maria owes $450." }],
    });
  });

  it("holds the next question until the answer is in, and keeps what is typed", async () => {
    let answer = (_: unknown) => {};
    page.apiFetch.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    show();
    type("Who owes us?");
    await screen.findByText(t("shell.louAskLooking"));
    type("And who paid?");
    expect(asked()).toHaveLength(1);
    expect(field().value).toBe("And who paid?");
    answer(answered("Nobody."));
    await screen.findByText("Nobody.");
  });

  it("does not send while an accent is being composed, or an empty question", () => {
    show();
    fireEvent.change(field(), { target: { value: "Où" } });
    fireEvent.keyDown(field(), { key: "Enter", isComposing: true });
    type("   ");
    expect(asked()).toHaveLength(0);
  });

  it("still has the answer after a record was opened, until it is cleared", async () => {
    const first = show();
    type("Who owes us?");
    await screen.findByText("Maria owes $450.");
    first.unmount();
    show();
    expect(screen.queryAllByText("Maria owes $450.")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: t("shell.louAskClear") }));
    await screen.findByRole("button", { name: t("shell.louAskOwed") });
    expect(screen.queryByText("Maria owes $450.")).toBeNull();
  });
});

describe("the records behind an answer", () => {
  it("says which words are the crew's own", async () => {
    page.apiFetch.mockResolvedValue(answered("Here.",
      source({ id: "ours", text: "It comes to $900.", from_crew: true }), source({ id: "hers", text: "That works." }),
      source({ kind: "note", id: "note", text: "Dog in the yard" })));
    show();
    type("What about Maria?");
    const [ours, hers, note] = await screen.findAllByRole("link", { name: /Maria Alvarez/ });
    expect(ours.textContent).toContain(`${t("inbox.rowPreviewYou")}It comes to $900.`);
    expect(hers.textContent).not.toContain(t("inbox.rowPreviewYou"));
    expect(note.textContent).toContain(t("thread.modeNote"));
  });

  it("shows the hour alone when the answer says the day", async () => {
    const at = new Date(2026, 0, 6, 9).toISOString();
    page.apiFetch.mockResolvedValue(answered("Tomorrow.", source({ kind: "task", at, hour_only: true })));
    show();
    type("What is booked for tomorrow?");
    const link = await screen.findByRole("link", { name: /Maria Alvarez/ });
    expect(link.querySelector("time")?.textContent).toMatch(/^9:00\sAM$/);
  });

  it("signs what has ended, says nothing about what is open, and calls a picture a photo", async () => {
    page.apiFetch.mockResolvedValue(answered("Here.",
      source({ kind: "payment", id: "paid", title: "First half", state: "paid" }),
      source({ kind: "payment", id: "owed", title: "Second half" }),
      source({ kind: "photo", id: "photo", title: "" })));
    show();
    type("What about Maria?");
    await screen.findByRole("link", { name: new RegExp(`First half.*${t("payments.statePaid")}`) });
    expect(screen.getAllByText(t("payments.statePaid"))).toHaveLength(1);
    expect(screen.getByRole("link", { name: /Second half/ }).textContent).not.toContain(t("payments.stateWaiting"));
    expect(screen.getAllByText(t("thread.photo"))).toHaveLength(1);
  });

  it.each([
    ["a text", source({ message_id: "message-1" }), "/inbox/conversation-1?message=message-1"],
    ["a task", source({ kind: "task" }), "/lou?task=source-1"],
    ["a call", source({ kind: "call" }), "/calls/source-1"],
    ["a contact", source({ kind: "contact" }), "/contacts/source-1"],
    ["a payment", source({ kind: "payment", amount_cents: 45_000, currency: "cad" }), "/inbox/conversation-1"],
  ])("opens %s", async (_what, row, href) => {
    page.apiFetch.mockResolvedValue(answered("Here.", row));
    show();
    type("Which one?");
    const link = await screen.findByRole("link", { name: /Maria Alvarez/ });
    expect(link.getAttribute("href")).toBe(href);
    fireEvent.click(link);
    expect(page.apiFetch).toHaveBeenLastCalledWith("/v1/ai/outcome", expect.objectContaining({
      body: { feature: "ask", outcome: "used" },
    }));
  });

  it("shows money as an amount, a day without a time, and somebody unknown", async () => {
    page.apiFetch.mockResolvedValue(answered(
      "Here.",
      source({ id: "a", kind: "payment", amount_cents: 45_000, currency: "cad", at: "2026-01-02T15:00:00Z" }),
      source({ id: "b", kind: "task", title: "Fix the gutter", at: "2026-01-08T12:00:00Z", all_day: true }),
      source({ id: "c", kind: "file", title: "", conversation_id: null }),
    ));
    show();
    type("Which ones?");
    expect((await screen.findByRole("link", { name: /Maria Alvarez/ })).textContent).toContain("$450");
    expect(screen.getByRole("link", { name: /Fix the gutter/ }).textContent).toContain("Jan 8");
    expect(screen.getByText(t("trash.unknownContact")).closest("a")).toBeNull();
  });
});

describe("when there is no answer", () => {
  it.each([
    ["model_error", "shell.louAskFailed", true],
    ["rate_limited", "shell.louAskTooFast", true],
    ["unusable_output", "shell.louAskUnclear", false],
    ["over_cap", "shell.louLimitReached", false],
    ["subscription_inactive", "thread.louPausedForBilling", false],
  ] as const)("%s says why, and offers to ask again only when that can help", async (reason, message, isRetry) => {
    page.apiFetch.mockResolvedValue(refused(reason));
    show();
    type("Who owes us?");
    expect((await screen.findByRole("alert")).textContent).toContain(t(message));
    expect(screen.queryByRole("button", { name: t("common.retry") }) !== null).toBe(isRetry);
  });

  it("asks the same question again in its place without signal", async () => {
    page.apiFetch.mockRejectedValueOnce(new Error("offline"));
    show();
    type("Who owes us?");
    fireEvent.click(await screen.findByRole("button", { name: t("common.retry") }));
    await screen.findByText("Maria owes $450.");
    expect(screen.getAllByText("Who owes us?")).toHaveLength(1);
  });
});

describe("turned off", () => {
  it("lets an owner turn it on, and tells anyone else who can", () => {
    page.isOn = false;
    page.role = "owner";
    const owner = show();
    fireEvent.click(screen.getByRole("button", { name: t("shell.louAskTurnOn") }));
    expect(page.turnOn).toHaveBeenCalledWith({ ask_lou: true });
    owner.unmount();
    page.role = "member";
    show();
    expect(screen.queryAllByText(t("shell.louAskOffHow"))).toHaveLength(1);
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});
