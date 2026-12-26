import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_AI_SETTINGS } from "../ai/settings";
import { AI_UNIT_COST_CENTS } from "../billing/costs";
import type { getDb } from "../db";
import { completeEnv } from "../test/support";
import type { ModelMessage } from "../ai/models";
import {
  ASK_LOU_CALLS, ASK_LOU_FALLBACK_MODEL, ASK_LOU_FIXED_CHARS, ASK_LOU_MODEL, ASK_LOU_QUESTION_CHARS, ASK_LOU_RECORD_CHARS,
  ASK_LOU_WORST_CASE_CENTS, askLou, inventedAmounts, parseStep,
} from "./ask";
import type { LouRead } from "./lookups";

const ME = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
const OWED = {
  data: [{
    id: "pay-1", conversation_id: "conv-1", contact_id: "c-1", amount_cents: 45_000, currency: "usd",
    description: "Gutter repair", state: "requested", paid_at: null, created_at: "2026-01-02T15:00:00Z",
    contact: { name: "Dana Reyes", phone_e164: "+12025550143" },
  }],
  total: 1, totals: [{ currency: "usd", amount_cents: 45_000 }],
};

const IN_BUDGET = { count: 1, over_cap: false, reached_cap: false };

function database(reserved = IN_BUDGET) {
  const rpc = vi.fn(async () => ({ data: reserved, error: null }));
  const chain = { select: () => chain, eq: () => chain, limit: () => chain, retry: async () => ({ data: [{ subscription_status: "active" }], error: null }) };
  return { db: { rpc, from: () => chain } as unknown as ReturnType<typeof getDb>, rpc };
}

function ask(answers: unknown[], read: LouRead, options: { question?: string; reserved?: typeof IN_BUDGET } = {}) {
  const run = vi.fn(async (_model: string, _input: { messages: ModelMessage[] }) => {
    const next = answers.shift();
    if (next instanceof Error) throw next;
    return { choices: [{ message: { content: typeof next === "string" ? next : JSON.stringify(next) } }] };
  });
  const { db, rpc } = database(options.reserved);
  const answer = askLou({ ...completeEnv(), AI: { run } } as never, db, {
    companyId: "company-1", settings: DEFAULT_AI_SETTINGS, timezone: "America/Toronto",
    now: Date.parse("2026-01-05T15:00:00Z"),
    asker: { userId: ME, people: [
      { user_id: ME, display_name: "Sam Lee", role: "admin", deactivated_at: null },
      { user_id: "u-2", display_name: "Priya Shah", role: "member", deactivated_at: null },
      { user_id: "u-3", display_name: "Old Timer", role: "member", deactivated_at: "2025-01-01T00:00:00Z" },
    ] },
    read, question: options.question ?? "Who owes us money?", earlier: [],
  });
  return { answer, run, rpc };
}

const reads = (routes: Record<string, unknown>) => {
  const paths: string[] = [];
  const read: LouRead = async <T>(path: string) => {
    paths.push(path);
    return (routes[path.split("?")[0]] ?? null) as T | null;
  };
  return { read, paths };
};

afterEach(() => vi.restoreAllMocks());

describe("asking Lou", () => {
  it("looks, answers from what it found and opens the record behind it", async () => {
    const { read } = reads({ "/payment-requests": OWED, "/quotes": { data: [], total: 0 } });
    const { answer, run, rpc } = ask([
      { look: [{ tool: "money" }] },
      { answer: "Dana Reyes owes $450 for the gutter repair.", sources: ["r1"] },
    ], read);

    await expect(answer).resolves.toEqual({
      ok: true,
      answer: "Dana Reyes owes $450 for the gutter repair.",
      sources: [expect.objectContaining({
        kind: "payment", id: "pay-1", title: "Dana Reyes", text: "Gutter repair", conversation_id: "conv-1",
        amount_cents: 45_000, currency: "usd",
      })],
    });
    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[0][0]).toBe(ASK_LOU_MODEL);
    // One question is one unit of the month, however many calls it took.
    expect(rpc.mock.calls.filter(([name]: unknown[]) => name === "ai_usage_reserve")).toHaveLength(1);
  });

  it("never shows the model an id, and drops marks nobody handed out", async () => {
    const { read } = reads({ "/payment-requests": OWED, "/quotes": { data: [] } });
    const { answer, run } = ask([
      { look: [{ tool: "money" }] }, { answer: "Dana Reyes does.", sources: ["r9", "r1", "r1"] },
    ], read);
    const result = await answer;
    expect(result.ok && result.sources.map((source) => source.id)).toEqual(["pay-1"]);
    expect(JSON.stringify(run.mock.calls)).not.toMatch(/pay-1|conv-1|0d9c8b7a/);
  });

  it("stops after three calls, however often the model wants to look", async () => {
    const { read } = reads({ "/payment-requests": OWED });
    const look = { look: [{ tool: "money" }] };
    const { answer, run } = ask([look, look, look, look], read);
    await expect(answer).resolves.toEqual({ ok: false, reason: "unusable_output" });
    expect(run).toHaveBeenCalledTimes(ASK_LOU_CALLS);
  });

  it("sends back an answer whose amount is in none of the records", async () => {
    const { read } = reads({ "/payment-requests": OWED, "/quotes": { data: [] } });
    const { answer, run } = ask([
      { look: [{ tool: "money" }] },
      { answer: "Dana owes $540.", sources: ["r1"] },
      { answer: "Dana owes $450.", sources: ["r1"] },
    ], read);
    await expect(answer).resolves.toMatchObject({ ok: true, answer: "Dana owes $450." });
    expect(run.mock.calls[2][1].messages.at(-1)?.content).toContain("in none of the records");
  });

  it("asks the second model when the first is gone", async () => {
    const { read } = reads({});
    const { answer, run } = ask([new Error("410 model retired"), { answer: "Hi, ask me about a customer." }], read);
    await expect(answer).resolves.toMatchObject({ ok: true, sources: [] });
    expect(run.mock.calls.map(([model]) => model)).toEqual([ASK_LOU_MODEL, ASK_LOU_FALLBACK_MODEL]);
  });

  it("calls no model once the month's questions are used", async () => {
    const { answer, run } = ask([], reads({}).read, { reserved: { count: 501, over_cap: true, reached_cap: false } });
    await expect(answer).resolves.toEqual({ ok: false, reason: "over_cap" });
    expect(run).not.toHaveBeenCalled();
  });

  it("tells the model when a place can't be read, instead of saying there is nothing", async () => {
    const failing: LouRead = async () => { throw new Error("500"); };
    const { answer, run } = ask([{ look: [{ tool: "money" }] }, { answer: "I couldn't read the payments just now." }], failing);
    await expect(answer).resolves.toMatchObject({ ok: true });
    expect(run.mock.calls[1][1].messages.at(-1)?.content).toContain("couldn't be read just now");
  });

  it("names the crew who are still here, and who is asking", async () => {
    const { answer, run } = ask([{ answer: "Hello." }], reads({}).read);
    await answer;
    const said = run.mock.calls[0][1].messages[1].content;
    expect(said).toContain("Asking: Sam Lee");
    expect(said).toContain("Priya Shah");
    expect(said).not.toContain("Old Timer");
    expect(said).toContain("Mon, Jan 5, 2026, 10:00 AM");
  });
});

describe("what the model says", () => {
  it.each([
    ["a fence around it", '```json\n{"answer":"Yes.","sources":["r1"]}\n```', { answer: "Yes.", sources: ["r1"] }],
    ["markup and marks", { answer: "**Dana** [r1, r2]\n- owes $450" }, { answer: "Dana\nowes $450", sources: [] }],
    ["a plain sentence", "Nobody is waiting.", { answer: "Nobody is waiting.", sources: [] }],
    ["one look on its own", { look: { tool: "waiting" } }, { look: [{ tool: "waiting" }] }],
    ["blanks it had nothing for", { look: [{ tool: "tasks", status: "late", person: null, words: "" }] }, { look: [{ tool: "tasks", status: "late" }] }],
  ])("reads %s", (_case, said, step) => {
    expect(parseStep({ response: said })).toEqual(step);
  });

  it.each([
    ["broken JSON", '{"answer":"Ye'],
    ["a place that doesn't exist", { look: [{ tool: "delete_customer", name: "Dana" }] }],
    ["a look that is missing its name", { look: [{ tool: "customer" }] }],
    ["nothing", { answer: "  " }],
  ])("refuses %s", (_case, said) => {
    expect(parseStep({ response: said })).toBeNull();
  });
});

describe("amounts in an answer", () => {
  it("knows the same sum however it is written", () => {
    expect(inventedAmounts("She owes $1,250.50.", "$1,250.5 USD, 1 250,50 $")).toEqual([]);
    expect(inventedAmounts("Elle doit 1 250,50 $.", "$1,250.50 CAD for x")).toEqual([]);
    expect(inventedAmounts("Elle doit 450 $.", "$450 CAD")).toEqual([]);
  });

  it("finds one nobody showed the model", () => {
    expect(inventedAmounts("That's $900 in total.", "$450 and $400")).toEqual([90_000]);
  });
});

describe("what a question can cost", () => {
  it("is worked out from its own limits, rounded up", () => {
    expect(AI_UNIT_COST_CENTS.ask).toBe(Math.ceil(ASK_LOU_WORST_CASE_CENTS * 100) / 100);
  });

  it("never sends more than those limits", async () => {
    const long = { ...OWED, data: Array.from({ length: 40 }, (_, i) => ({ ...OWED.data[0], id: `p-${i}`, description: "x".repeat(140) })) };
    const { read } = reads({ "/payment-requests": long, "/quotes": { data: [] }, "/for-you": null });
    const looks = { look: [{ tool: "money" }, { tool: "money" }, { tool: "money" }] };
    const { answer, run } = ask([looks, looks, { answer: "Dana." }], read, { question: "q".repeat(ASK_LOU_QUESTION_CHARS) });
    await answer;
    const chars = run.mock.calls.map(([, input]) => input.messages.reduce((sum, message) => sum + message.content.length, 0));
    expect(Math.max(...chars)).toBeLessThanOrEqual(ASK_LOU_FIXED_CHARS + ASK_LOU_RECORD_CHARS);
  });
});
