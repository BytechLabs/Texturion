import { afterEach, describe, expect, it, vi } from "vitest";

import { workersAiEmbeddingPrice } from "../billing/workers-ai-prices";
import type { Env } from "../env";
import {
  LOU_EMBED_ALONE_FAILURES,
  LOU_EMBED_CALL_TEXTS,
  LOU_EMBED_CALL_TOKENS,
  LOU_EMBED_DIMENSIONS,
  LOU_EMBED_MODEL,
  LOU_EMBED_NUMBER_MOST,
  LOU_EMBED_QUESTION_CHARS,
  LOU_EMBED_TEXT_CHARS,
  louEmbedCalls,
  louEmbedCents,
  LouEmbedError,
  louEmbedTexts,
  louEmbedWorstTextCents,
  louQuestionEmbedder,
  readLouVectors,
} from "./lou-embed";
import { LOU_PRICE_LIMIT_CENTS, louTokensIn } from "./lou-model";

/** 256 numbers that say which text they stand for. */
function numbers(mark = 0.5): number[] {
  return Array.from({ length: LOU_EMBED_DIMENSIONS }, () => mark);
}

type Run = (model: string, inputs: Record<string, unknown>) => Promise<unknown>;

function envWith(run?: Run): Env {
  return (run ? { AI: { run } } : {}) as unknown as Env;
}

/** A model that answers every text, and remembers what it was sent. */
function model(answer: (texts: string[]) => unknown = (texts) => ({ data: texts.map(() => numbers()) })) {
  const sent: { model: string; input: string[]; dimensions: unknown }[] = [];
  const run = vi.fn<Run>(async (id, inputs) => {
    const input = inputs.input as string[];
    sent.push({ model: id, input, dimensions: inputs.dimensions });
    return answer(input);
  });
  return { run, sent };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("the model and its price", () => {
  it("is priced from the published table and far under Lou's limit", () => {
    expect(louEmbedCents(1_000_000)).toBeCloseTo(workersAiEmbeddingPrice(LOU_EMBED_MODEL) * 100, 10);
    expect(louEmbedCents(1_000_000)).toBeLessThan(LOU_PRICE_LIMIT_CENTS);
    expect(louEmbedCents(0)).toBe(0);
  });

  it("is on Cloudflare", () => {
    expect(LOU_EMBED_MODEL.startsWith("@cf/")).toBe(true);
  });

  it("knows the most one text can cost: the dearest text there is, read twice", () => {
    const dearest = `title: none | text: ${"\u6C34".repeat(LOU_EMBED_TEXT_CHARS)}`;
    expect(louEmbedWorstTextCents()).toBeGreaterThanOrEqual(louEmbedCents(2 * louTokensIn(dearest)));
    expect(louEmbedWorstTextCents()).toBeLessThan(0.01);
  });
});

describe("which texts go in which call", () => {
  it("keeps short texts together up to the most a call takes", () => {
    const texts = Array.from({ length: LOU_EMBED_CALL_TEXTS + 3 }, () => "The tap drips.");
    const calls = louEmbedCalls(texts);
    expect(calls.map((call) => call.length)).toEqual([LOU_EMBED_CALL_TEXTS, 3]);
    expect(calls.flat()).toEqual(texts.map((_, index) => index));
  });

  it("starts a new call before the tokens pass the window", () => {
    // Signs count a token each, so these are the dearest texts there are.
    const dear = "#".repeat(LOU_EMBED_TEXT_CHARS);
    const calls = louEmbedCalls([dear, dear, dear, dear, dear, dear, dear]);
    for (const call of calls) {
      const tokens = call.reduce((sum) => sum + louTokensIn(`title: none | text: ${dear}`), 0);
      expect(tokens).toBeLessThanOrEqual(LOU_EMBED_CALL_TOKENS);
    }
    expect(calls.length).toBeGreaterThan(1);
    expect(calls.flat()).toHaveLength(7);
  });

  it("gives one text that is as long as a text can be a call of its own", () => {
    // Three bytes a letter is the most our count gives a text.
    const longest = "\u6C34".repeat(LOU_EMBED_TEXT_CHARS * 2);
    expect(louEmbedCalls([longest])).toEqual([[0]]);
    expect(louTokensIn(`title: none | text: ${longest.slice(0, LOU_EMBED_TEXT_CHARS)}`)).toBeLessThanOrEqual(
      LOU_EMBED_CALL_TOKENS,
    );
  });

  it("makes no call for no texts", () => {
    expect(louEmbedCalls([])).toEqual([]);
  });
});

describe("reading the model's answer", () => {
  it("reads the shapes Cloudflare's models answer in", () => {
    const one = numbers(0.1);
    const two = numbers(0.2);
    expect(readLouVectors({ shape: [2, 256], data: [one, two] }, 2)).toEqual([one, two]);
    expect(readLouVectors({ data: [{ embedding: one }, { embedding: two }] }, 2)).toEqual([one, two]);
    expect(readLouVectors({ embeddings: [one, two] }, 2)).toEqual([one, two]);
    expect(readLouVectors({ result: { data: [one, two] } }, 2)).toEqual([one, two]);
  });

  it.each([
    ["nothing", null],
    ["words", "sorry"],
    ["too few", { data: [numbers()] }],
    ["too many", { data: [numbers(), numbers(), numbers()] }],
    ["the long cut", { data: [numbers(), Array.from({ length: 768 }, () => 0.5)] }],
    ["a short one", { data: [numbers(), numbers().slice(1)] }],
    ["not a number", { data: [numbers(), [...numbers().slice(1), Number.NaN]] }],
    ["a number as text", { data: [numbers(), [...numbers().slice(1), "0.5"]] }],
    ["an empty one", { data: [numbers(), null] }],
    ["a number too large for the index", { data: [numbers(), [...numbers().slice(1), 70_000]] }],
    ["a number past what a meaning has", { data: [numbers(), [...numbers().slice(1), -(LOU_EMBED_NUMBER_MOST + 0.01)]] }],
    ["no end", { data: [numbers(), [...numbers().slice(1), Number.POSITIVE_INFINITY]] }],
    ["two items for the same text", { data: [{ index: 0, embedding: numbers() }, { index: 0, embedding: numbers() }] }],
    ["an item for a text that was not sent", { data: [{ index: 0, embedding: numbers() }, { index: 2, embedding: numbers() }] }],
    ["only some items saying which text they are for", { data: [{ index: 1, embedding: numbers() }, { embedding: numbers() }] }],
    ["a place that is not a whole number", { data: [{ index: 0, embedding: numbers() }, { index: "1", embedding: numbers() }] }],
  ])("throws away an answer with %s", (_, raw) => {
    expect(readLouVectors(raw, 2)).toBeNull();
  });

  it("puts each item with the text it says it is for", () => {
    const one = numbers(0.1);
    const two = numbers(0.2);
    expect(readLouVectors({ data: [{ index: 1, embedding: two }, { index: 0, embedding: one }] }, 2)).toEqual([one, two]);
    expect(readLouVectors({ data: [{ index: 0, embedding: one }, { index: 1, embedding: two }] }, 2)).toEqual([one, two]);
  });

  it("takes numbers up to the edge of what a meaning has", () => {
    const edge = [...numbers().slice(2), LOU_EMBED_NUMBER_MOST, -LOU_EMBED_NUMBER_MOST];
    expect(readLouVectors({ data: [edge] }, 1)).toEqual([edge]);
  });
});

describe("reading texts for the index", () => {
  it("sends each text as something to be found, cut, with the size asked for", async () => {
    const { run, sent } = model();
    const long = "a".repeat(LOU_EMBED_TEXT_CHARS + 50);
    const read = await louEmbedTexts(envWith(run), ["The tap drips.", long]);
    expect(sent).toEqual([
      {
        model: LOU_EMBED_MODEL,
        input: ["title: none | text: The tap drips.", `title: none | text: ${"a".repeat(LOU_EMBED_TEXT_CHARS)}`],
        dimensions: LOU_EMBED_DIMENSIONS,
      },
    ]);
    expect(read.results).toEqual([numbers(), numbers()]);
    expect(read.stopped).toBeNull();
  });

  it("charges what the model says it read", async () => {
    const { run } = model((texts) => ({ data: texts.map(() => numbers()), usage: { prompt_tokens: 1000 } }));
    const read = await louEmbedTexts(envWith(run), ["The tap drips."]);
    expect(read.tokens).toBe(1000);
    expect(read.cents).toBeCloseTo(louEmbedCents(1000), 12);
  });

  it("charges its own count when the model says nothing", async () => {
    const { run } = model();
    const read = await louEmbedTexts(envWith(run), ["The tap drips."]);
    expect(read.tokens).toBe(louTokensIn("title: none | text: The tap drips."));
    expect(read.cents).toBeGreaterThan(0);
  });

  it("does nothing and spends nothing without the model", async () => {
    const read = await louEmbedTexts(envWith(), ["The tap drips.", "Call back."]);
    expect(read).toEqual({ results: ["later", "later"], tokens: 0, cents: 0, stopped: "not_configured" });
  });

  it("tries a failed call one text at a time and gives up only on the one that fails alone", async () => {
    const { run, sent } = model((texts) => {
      if (texts.some((text) => text.includes("poison"))) throw new Error("the model said no");
      return { data: texts.map(() => numbers()) };
    });
    const read = await louEmbedTexts(envWith(run), ["one", "poison", "three"]);
    expect(read.results).toEqual([numbers(), "refused", numbers()]);
    expect(read.stopped).toBeNull();
    expect(sent.map((call) => call.input.length)).toEqual([3, 1, 1, 1]);
    // The failed calls are charged too: they may have been worked on.
    expect(read.cents).toBeGreaterThan(louEmbedCents(read.tokens));
  });

  it("gives up on nothing when the model takes nothing", async () => {
    const { run } = model(() => {
      throw new Error("down");
    });
    const read = await louEmbedTexts(envWith(run), ["one", "two"]);
    expect(read.results).toEqual(["later", "later"]);
    expect(read.stopped).toBe("failed");
    expect(read.cents).toBeGreaterThan(0);
  });

  it("stops asking a model that is down after a few texts, however many wait", async () => {
    const { run } = model(() => {
      throw new Error("down");
    });
    const texts = Array.from({ length: 200 }, (_, index) => `text ${index}`);
    const read = await louEmbedTexts(envWith(run), texts);
    // The first call with its 64 texts, then that many alone.
    expect(run).toHaveBeenCalledTimes(1 + LOU_EMBED_ALONE_FAILURES);
    expect(read.results.every((result) => result === "later")).toBe(true);
    expect(read.stopped).toBe("failed");
  });

  it("keeps going past texts it will not take once it has taken one", async () => {
    const { run } = model((texts) => {
      if (texts.some((text) => text.includes("poison"))) throw new Error("the model said no");
      return { data: texts.map(() => numbers()) };
    });
    const read = await louEmbedTexts(envWith(run), ["poison 1", "poison 2", "poison 3", "poison 4", "fine", "poison 5"]);
    // Three refused with nothing read yet: it stops there, and nothing is given up on.
    expect(read.results).toEqual(["later", "later", "later", "later", "later", "later"]);
    const mixed = await louEmbedTexts(envWith(run), ["fine", "poison 1", "poison 2", "poison 3", "poison 4"]);
    expect(mixed.results).toEqual([numbers(), "refused", "refused", "refused", "refused"]);
    expect(mixed.stopped).toBeNull();
  });

  it("gives up on nothing when the answers cannot be read", async () => {
    const { run } = model((texts) => ({ data: texts.map(() => numbers().slice(1)) }));
    const read = await louEmbedTexts(envWith(run), ["one", "two"]);
    expect(read.results).toEqual(["later", "later"]);
    expect(read.stopped).toBe("unreadable");
  });

  it("stops at a call that takes too long and charges it", async () => {
    vi.useFakeTimers();
    const run = vi.fn<Run>(() => new Promise(() => {}));
    const reading = louEmbedTexts(envWith(run), ["one", "two"], { timeoutMs: 500 });
    await vi.advanceTimersByTimeAsync(501);
    const read = await reading;
    expect(read.results).toEqual(["later", "later"]);
    expect(read.stopped).toBe("timed_out");
    expect(read.cents).toBeGreaterThan(0);
    expect(run).toHaveBeenCalledOnce();
  });

  it("stops when its whole time is up and leaves the rest for later", async () => {
    let clock = 0;
    const { run } = model((texts) => {
      clock += 600;
      return { data: texts.map(() => numbers()) };
    });
    const dear = "#".repeat(LOU_EMBED_TEXT_CHARS);
    const texts = Array.from({ length: 12 }, () => dear);
    const read = await louEmbedTexts(envWith(run), texts, { totalMs: 1000, now: () => clock });
    expect(read.stopped).toBe("out_of_time");
    expect(run).toHaveBeenCalledTimes(2);
    expect(read.results.filter((result) => result === "later").length).toBeGreaterThan(0);
    expect(read.results.filter((result) => result !== "later").length).toBeGreaterThan(0);
  });

  it.each([0, -5, Number.NaN])("reads nothing when its time is %s", async (totalMs) => {
    const { run } = model();
    const read = await louEmbedTexts(envWith(run), ["one"], { totalMs });
    expect(read.results).toEqual(["later"]);
    expect(run).not.toHaveBeenCalled();
  });

  it("never says what a text was when the model fails", async () => {
    const { run } = model(() => {
      throw new Error("could not read: My card number is 4242");
    });
    const read = await louEmbedTexts(envWith(run), ["My card number is 4242"]);
    expect(JSON.stringify(read)).not.toContain("4242");
  });
});

describe("a question", () => {
  it("is sent as a question, trimmed and cut", async () => {
    const { run, sent } = model();
    const embedder = louQuestionEmbedder(envWith(run));
    await embedder.embed(`  who has a leak?  `);
    await embedder.embed("q".repeat(LOU_EMBED_QUESTION_CHARS + 20));
    expect(sent.map((call) => call.input)).toEqual([
      ["task: search result | query: who has a leak?"],
      [`task: search result | query: ${"q".repeat(LOU_EMBED_QUESTION_CHARS)}`],
    ]);
    expect(sent[0]?.dimensions).toBe(LOU_EMBED_DIMENSIONS);
  });

  it("reads the same question once and keeps the bill", async () => {
    const { run } = model();
    const embedder = louQuestionEmbedder(envWith(run));
    expect(embedder.spentCents()).toBe(0);
    const first = await embedder.embed("who has a leak?");
    const once = embedder.spentCents();
    const second = await embedder.embed("who has a leak? ");
    expect(second).toBe(first);
    expect(run).toHaveBeenCalledOnce();
    expect(embedder.spentCents()).toBe(once);
    await embedder.embed("who paid?");
    expect(embedder.spentCents()).toBeGreaterThan(once);
  });

  it("throws without the model and spends nothing", async () => {
    const embedder = louQuestionEmbedder(envWith());
    await expect(embedder.embed("who has a leak?")).rejects.toMatchObject({ problem: "not_configured" });
    expect(embedder.spentCents()).toBe(0);
  });

  it("throws on an answer it cannot read, charges it and keeps nothing", async () => {
    const { run } = model(() => ({ data: [numbers().slice(1)] }));
    const embedder = louQuestionEmbedder(envWith(run));
    await expect(embedder.embed("who has a leak?")).rejects.toBeInstanceOf(LouEmbedError);
    expect(embedder.spentCents()).toBeGreaterThan(0);
    await expect(embedder.embed("who has a leak?")).rejects.toMatchObject({ problem: "unreadable" });
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("throws when the model takes too long", async () => {
    vi.useFakeTimers();
    const run = vi.fn<Run>(() => new Promise(() => {}));
    const embedder = louQuestionEmbedder(envWith(run), { timeoutMs: 300 });
    const asked = embedder.embed("who has a leak?").catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(301);
    await expect(asked).resolves.toMatchObject({ problem: "timed_out" });
    expect(embedder.spentCents()).toBeGreaterThan(0);
  });

  it("carries nothing of the question in its error", async () => {
    const { run } = model(() => {
      throw new Error("bad input: where does Sample Customer live");
    });
    const error = await louQuestionEmbedder(envWith(run))
      .embed("where does Sample Customer live")
      .catch((error_: unknown) => error_);
    expect(error).toBeInstanceOf(LouEmbedError);
    expect(`${String(error)} ${JSON.stringify(error)}`).not.toContain("Sample Customer");
  });
});
