import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { workersAiTokenPrice } from "../billing/workers-ai-prices";
import type { Env } from "../env";
import { getEnv } from "../env";
import { rigEnv } from "../test/rig-env";
import type { LouModel, LouRequest } from "./lou-model";
import {
  askLou,
  askLouModel,
  chooseLouModels,
  LOU_CALL_NAME_CHARS,
  LOU_CLOUDFLARE_GEMMA,
  LOU_DEFAULT_MODELS,
  LOU_FIRST_MODEL_SHARE,
  LOU_TELNYX_GLM,
  LOU_TYPICAL_USAGE,
  louCostCents,
  louModelAllowed,
  LouModelError,
  louTokensIn,
  louWorstModelCents,
  louWorstTurnCents,
  readLouTurn,
} from "./lou-model";

const AI_KEY = "KEY_shown_once_sample_for_lou";
const TEXT_KEY = "KEY_shown_once_sample_for_texts";

const REQUEST: LouRequest = {
  messages: [
    { role: "system", content: "You are Lou." },
    { role: "user", content: "Who is free on Friday?" },
  ],
  tools: [
    {
      name: "search",
      description: "Find tasks, customers and conversations.",
      parameters: { type: "object", properties: { words: { type: "string" } } },
    },
  ],
  maxTokens: 400,
  timeoutMs: 5000,
};

function envWith(parts: Partial<Record<"TELNYX_AI_API_KEY" | "TELNYX_API_KEY", string>> & { AI?: unknown }) {
  return parts as unknown as Env;
}

function chatAnswer(message: Record<string, unknown>, usage: Record<string, unknown> = {}) {
  return { id: "chatcmpl-sample", object: "chat.completion", choices: [{ index: 0, message }], usage };
}

/** What the one request to Telnyx was: where it went, its headers and its body. */
function sentTo(fetchMock: ReturnType<typeof answering>) {
  const [url, init] = fetchMock.mock.calls[0] ?? [];
  const body = typeof init?.body === "string" ? init.body : "";
  return {
    url: url instanceof URL ? url.href : "",
    headers: new Headers(init?.headers),
    body: JSON.parse(body) as Record<string, unknown>,
  };
}

function answering(body: unknown, status = 200) {
  const fetchMock = vi.fn<typeof fetch>(async () =>
    Response.json(body, { status }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the two rules", () => {
  it("lets in what Lou runs on", () => {
    expect(louModelAllowed(LOU_TELNYX_GLM)).toBe(true);
    expect(louModelAllowed(LOU_CLOUDFLARE_GEMMA)).toBe(true);
    expect(LOU_DEFAULT_MODELS.first.provider).toBe("telnyx");
    expect(LOU_DEFAULT_MODELS.second?.provider).toBe("cloudflare");
  });

  it("refuses a model anywhere but Telnyx and Cloudflare, however cheap", () => {
    const elsewhere = { ...LOU_TELNYX_GLM, provider: "somebody-else" } as unknown as LouModel;
    expect(louModelAllowed(elsewhere)).toBe(false);
  });

  it("refuses a dollar or more for a million tokens, read or written", () => {
    expect(louModelAllowed({ ...LOU_TELNYX_GLM, inCents: 100 })).toBe(false);
    expect(louModelAllowed({ ...LOU_TELNYX_GLM, outCents: 100 })).toBe(false);
    expect(louModelAllowed({ ...LOU_TELNYX_GLM, inCents: 99.9, outCents: 99.9 })).toBe(true);
    expect(louModelAllowed({ ...LOU_TELNYX_GLM, outCents: 250 })).toBe(false);
  });

  it("refuses a price that is not a price", () => {
    expect(louModelAllowed({ ...LOU_TELNYX_GLM, inCents: Number.NaN })).toBe(false);
    expect(louModelAllowed({ ...LOU_TELNYX_GLM, outCents: -1 })).toBe(false);
    expect(louModelAllowed({ ...LOU_TELNYX_GLM, id: "" })).toBe(false);
  });

  it("will not ask a model outside the rules even when told to", async () => {
    const fetchMock = answering(chatAnswer({ content: "Hello." }));
    const dear = { ...LOU_TELNYX_GLM, outCents: 1500 };
    await expect(
      askLouModel(envWith({ TELNYX_AI_API_KEY: AI_KEY }), dear, REQUEST),
    ).rejects.toMatchObject({ reason: "not_configured" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("what a turn costs", () => {
  it("charges what was read, what came from the cache and what was written", () => {
    // 1,000,000 read at 13.5, 1,000,000 from the cache at 2.7, 1,000,000 written at 45.
    expect(
      louCostCents(LOU_TELNYX_GLM, { in: 1_000_000, cachedIn: 1_000_000, out: 1_000_000 }),
    ).toBeCloseTo(61.2, 6);
  });

  it("charges the cache in full where the provider has none", () => {
    expect(louCostCents(LOU_CLOUDFLARE_GEMMA, { in: 0, cachedIn: 1_000_000, out: 0 })).toBe(10);
  });

  it("keeps an ordinary request far under a cent on either model", () => {
    expect(louCostCents(LOU_TELNYX_GLM, LOU_TYPICAL_USAGE)).toBeLessThan(0.1);
    expect(louCostCents(LOU_CLOUDFLARE_GEMMA, LOU_TYPICAL_USAGE)).toBeLessThan(0.15);
  });
});

describe("the prices are the published ones", () => {
  it("prices Gemma for Lou as the helpers that already run on it", () => {
    const published = workersAiTokenPrice(LOU_CLOUDFLARE_GEMMA.id);
    expect({
      in: LOU_CLOUDFLARE_GEMMA.inCents / 100,
      out: LOU_CLOUDFLARE_GEMMA.outCents / 100,
    }).toEqual({ in: published?.usdPerMillionInput, out: published?.usdPerMillionOutput });
  });

  it("has the Telnyx price in the pricing audit as it is in the code", () => {
    const audit = readFileSync(
      join(import.meta.dirname, "..", "..", "..", "..", "docs", "PRICING-AUDIT.md"),
      "utf8",
    );
    const { id, inCents, cachedInCents, outCents } = LOU_TELNYX_GLM;
    const dollars = (cents: number | null) => `$${Number(((cents ?? 0) / 100).toFixed(4))}/M`;
    expect(audit).toContain(
      `| \`${id}\` at Telnyx | Lou as an agent, first choice | ` +
        `${dollars(inCents)} read, ${dollars(cachedInCents)} read from cache, ${dollars(outCents)} written |`,
    );
  });
});

describe("choosing", () => {
  const cheapElsewhere = { ...LOU_TELNYX_GLM, provider: "somebody-else" } as unknown as LouModel;
  const telnyxGemma: LouModel = {
    provider: "telnyx",
    id: "google/gemma-4-26B-A4B-it",
    inCents: 20,
    cachedInCents: null,
    outCents: 60,
  };

  it("puts the cheapest that passed first and the other provider's cheapest second", () => {
    expect(
      chooseLouModels([
        { model: telnyxGemma, passed: true },
        { model: LOU_CLOUDFLARE_GEMMA, passed: true },
        { model: LOU_TELNYX_GLM, passed: true },
      ]),
    ).toEqual({ first: LOU_TELNYX_GLM, second: LOU_CLOUDFLARE_GEMMA });
  });

  it("never picks one that failed the test set or breaks a rule", () => {
    expect(
      chooseLouModels([
        { model: LOU_TELNYX_GLM, passed: false },
        { model: cheapElsewhere, passed: true },
        { model: { ...LOU_CLOUDFLARE_GEMMA, id: "@cf/sample/dear", outCents: 300 }, passed: true },
        { model: LOU_CLOUDFLARE_GEMMA, passed: true },
      ]),
    ).toEqual({ first: LOU_CLOUDFLARE_GEMMA, second: null });
  });

  it("takes a second at the same provider when the other has nothing", () => {
    expect(
      chooseLouModels([
        { model: telnyxGemma, passed: true },
        { model: LOU_TELNYX_GLM, passed: true },
      ]),
    ).toEqual({ first: LOU_TELNYX_GLM, second: telnyxGemma });
  });

  it("chooses nothing when nothing passed", () => {
    expect(chooseLouModels([{ model: LOU_TELNYX_GLM, passed: false }])).toBeNull();
    expect(chooseLouModels([])).toBeNull();
  });
});

describe("reading an answer", () => {
  it("reads words, tool calls and tokens from the chat format", () => {
    const turn = readLouTurn(
      LOU_TELNYX_GLM,
      chatAnswer(
        {
          role: "assistant",
          content: "",
          tool_calls: [
            {
              id: "call_a1",
              type: "function",
              function: { name: "search", arguments: '{"words":"Friday"}' },
            },
          ],
        },
        { prompt_tokens: 1200, completion_tokens: 40, prompt_tokens_details: { cached_tokens: 900 } },
      ),
    );
    expect(turn.text).toBeNull();
    expect(turn.toolCalls).toEqual([{ id: "call_a1", name: "search", input: { words: "Friday" } }]);
    expect(turn.usage).toEqual({ in: 300, cachedIn: 900, out: 40 });
    expect(turn.costCents).toBeCloseTo((300 * 13.5 + 900 * 2.7 + 40 * 45) / 1_000_000, 9);
  });

  it("reads the older Cloudflare answer, wrapped or not", () => {
    const older = { response: "Sam is free.", tool_calls: [{ name: "search", arguments: { words: "Sam" } }] };
    for (const raw of [older, { result: older }]) {
      const turn = readLouTurn(LOU_CLOUDFLARE_GEMMA, raw);
      expect(turn.text).toBe("Sam is free.");
      expect(turn.toolCalls).toEqual([{ id: "call_0", name: "search", input: { words: "Sam" } }]);
      // It counted nothing, so what it wrote is worked out from its length.
      expect(turn.usage).toMatchObject({ in: 0, cachedIn: 0 });
      expect(turn.usage.out).toBeGreaterThan(louTokensIn("Sam is free."));
      expect(turn.estimated).toBe(true);
    }
  });

  it("keeps no more of a tool call's name and id than a name needs", () => {
    const long = "n".repeat(5000);
    const turn = readLouTurn(
      LOU_TELNYX_GLM,
      chatAnswer({ tool_calls: [{ id: long, type: "function", function: { name: long, arguments: "{}" } }] }),
    );
    expect(turn.toolCalls).toEqual([{ id: "n".repeat(LOU_CALL_NAME_CHARS), name: "n".repeat(LOU_CALL_NAME_CHARS), input: {} }]);
  });

  it("charges in full what the provider did not count as cached", () => {
    const turn = readLouTurn(
      LOU_TELNYX_GLM,
      chatAnswer({ content: "Done." }, { prompt_tokens: 500, completion_tokens: 5 }),
    );
    expect(turn.usage).toEqual({ in: 500, cachedIn: 0, out: 5 });
  });

  it("never counts more from the cache than was read", () => {
    const turn = readLouTurn(
      LOU_TELNYX_GLM,
      chatAnswer(
        { content: "Done." },
        { prompt_tokens: 100, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 5000 } },
      ),
    );
    expect(turn.usage).toEqual({ in: 0, cachedIn: 100, out: 5 });
  });

  it("keeps a tool call whose input is not JSON, with no input, for the loop to refuse", () => {
    const turn = readLouTurn(
      LOU_TELNYX_GLM,
      chatAnswer({
        content: null,
        tool_calls: [{ id: "call_b2", type: "function", function: { name: "search", arguments: "{words:" } }],
      }),
    );
    expect(turn.toolCalls).toEqual([{ id: "call_b2", name: "search", input: null }]);
  });

  it("calls an answer with no words and no tool call unreadable", () => {
    for (const raw of [null, "text", {}, chatAnswer({ content: "   " }), { choices: [] }]) {
      expect(() => readLouTurn(LOU_TELNYX_GLM, raw)).toThrow(LouModelError);
    }
  });
});

describe("asking Telnyx", () => {
  it("sends the chat request with Lou's own key and never the key that sends texts", async () => {
    const fetchMock = answering(chatAnswer({ content: "Sam is free." }, { prompt_tokens: 10, completion_tokens: 4 }));
    const turn = await askLouModel(
      envWith({ TELNYX_AI_API_KEY: AI_KEY, TELNYX_API_KEY: TEXT_KEY }),
      LOU_TELNYX_GLM,
      {
        ...REQUEST,
        messages: [
          ...REQUEST.messages,
          { role: "assistant", content: null, toolCalls: [{ id: "call_a1", name: "search", input: { words: "Friday" } }] },
          { role: "tool", toolCallId: "call_a1", name: "search", content: '{"free":["Sam"]}' },
        ],
      },
    );
    expect(turn.text).toBe("Sam is free.");

    expect(fetchMock).toHaveBeenCalledOnce();
    const { url, headers, body: sent } = sentTo(fetchMock);
    expect(url).toBe("https://api.telnyx.com/v2/ai/openai/chat/completions");
    expect(headers.get("authorization")).toBe(`Bearer ${AI_KEY}`);
    expect(JSON.stringify(fetchMock.mock.calls)).not.toContain(TEXT_KEY);

    expect(sent).toMatchObject({
      model: "zai-org/GLM-5.3-Flash",
      max_tokens: 400,
      service_tier: "default",
      enable_thinking: false,
      tool_choice: "auto",
      tools: [{ type: "function", function: { name: "search" } }],
    });
    expect(sent.messages).toEqual([
      { role: "system", content: "You are Lou." },
      { role: "user", content: "Who is free on Friday?" },
      {
        role: "assistant",
        content: "",
        tool_calls: [
          { id: "call_a1", type: "function", function: { name: "search", arguments: '{"words":"Friday"}' } },
        ],
      },
      { role: "tool", tool_call_id: "call_a1", name: "search", content: '{"free":["Sam"]}' },
    ]);
  });

  it("offers no tools when there are none", async () => {
    const fetchMock = answering(chatAnswer({ content: "Four." }));
    await askLouModel(envWith({ TELNYX_AI_API_KEY: AI_KEY }), LOU_TELNYX_GLM, { ...REQUEST, tools: [] });
    const { body: sent } = sentTo(fetchMock);
    expect(sent).not.toHaveProperty("tools");
    expect(sent).not.toHaveProperty("tool_choice");
  });

  it("does not ask without Lou's own key, even with the key that sends texts", async () => {
    const fetchMock = answering(chatAnswer({ content: "Hello." }));
    await expect(
      askLouModel(envWith({ TELNYX_API_KEY: TEXT_KEY }), LOU_TELNYX_GLM, REQUEST),
    ).rejects.toMatchObject({ reason: "not_configured" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports a refusal by its status and repeats nothing the provider said", async () => {
    answering({ errors: [{ detail: "You are Lou. Who is free on Friday?" }] }, 429);
    const failure = await askLouModel(envWith({ TELNYX_AI_API_KEY: AI_KEY }), LOU_TELNYX_GLM, REQUEST).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(LouModelError);
    expect(failure).toMatchObject({ reason: "failed" });
    expect((failure as Error).message).toBe("telnyx zai-org/GLM-5.3-Flash: HTTP 429");
  });

  it("reports a request that never arrived as failed, without the cause's words", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => {
      throw new TypeError(`connect failed for ${AI_KEY}`);
    }));
    const failure = await askLouModel(envWith({ TELNYX_AI_API_KEY: AI_KEY }), LOU_TELNYX_GLM, REQUEST).catch(
      (error: unknown) => error,
    );
    expect(failure).toMatchObject({ reason: "failed" });
    expect((failure as Error).message).not.toContain(AI_KEY);
  });
});

describe("on the rig", () => {
  it("sends no prompt to Telnyx, even with a key, and the model at Cloudflare answers", async () => {
    const fetchMock = answering(chatAnswer({ content: "From Telnyx." }));
    const run = vi.fn(async () => chatAnswer({ content: "From Cloudflare." }));
    const rig = getEnv(rigEnv({ TELNYX_AI_API_KEY: AI_KEY, AI: { run } }));

    await expect(askLouModel(rig, LOU_TELNYX_GLM, REQUEST)).rejects.toMatchObject({
      reason: "failed",
    });
    const turn = await askLou(rig, LOU_DEFAULT_MODELS, REQUEST);
    expect(turn.model).toBe(LOU_CLOUDFLARE_GEMMA);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("asking Cloudflare", () => {
  it("runs the model through the binding with the same messages and tools", async () => {
    const run = vi.fn(async () => chatAnswer({ content: "Sam is free." }, { prompt_tokens: 10, completion_tokens: 4 }));
    const turn = await askLouModel(envWith({ AI: { run } }), LOU_CLOUDFLARE_GEMMA, REQUEST);
    expect(turn.text).toBe("Sam is free.");
    expect(turn.costCents).toBeCloseTo((10 * 10 + 4 * 30) / 1_000_000, 9);
    expect(run).toHaveBeenCalledWith("@cf/google/gemma-4-26b-a4b-it", {
      messages: [
        { role: "system", content: "You are Lou." },
        { role: "user", content: "Who is free on Friday?" },
      ],
      tools: [
        {
          type: "function",
          function: {
            name: "search",
            description: "Find tasks, customers and conversations.",
            parameters: { type: "object", properties: { words: { type: "string" } } },
          },
        },
      ],
      tool_choice: "auto",
      max_tokens: 400,
      chat_template_kwargs: { enable_thinking: false },
    });
  });

  it("stops waiting at the limit", async () => {
    vi.useFakeTimers();
    const run = vi.fn(() => new Promise(() => {}));
    const asked = askLouModel(envWith({ AI: { run } }), LOU_CLOUDFLARE_GEMMA, REQUEST).catch(
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(5000);
    await expect(asked).resolves.toMatchObject({ reason: "timed_out" });
  });

  it("is not set up where there is no binding", async () => {
    await expect(askLouModel(envWith({}), LOU_CLOUDFLARE_GEMMA, REQUEST)).rejects.toMatchObject({
      reason: "not_configured",
    });
  });
});

describe("how many tokens a text is, at most", () => {
  it.each([
    ["", 0],
    ["abcd", 2],
    ["abc", 2],
    ["Sam is free", 6],
    // A digit or a sign is a token each.
    ["2027-01-04", 10],
    ['{"id":7}', 7],
    // A token a byte for what is not plain: an accent is two, an emoji four.
    ["é", 2],
    ["😀", 4],
    ["ab😀", 5],
    ["你好", 6],
  ])("%j is %i", (text, tokens) => {
    expect(louTokensIn(text)).toBe(tokens);
  });

  it("is never under what rows of ids and times come to", () => {
    // Measured at 1.8 characters a token for rows and 1.3 for random signs, with public tokenizers.
    const row = '{"id":"10000000-0000-4000-8000-0000000000a1","due_at":"2027-01-04T15:00:00+00:00"}';
    expect(louTokensIn(row)).toBeGreaterThanOrEqual(Math.ceil(row.length / 1.8));
    const signs = "!@#$%^&*()_+{}|:<>?~-=[];',./";
    expect(louTokensIn(signs)).toBe(signs.length);
  });
});

describe("the most a turn could cost", () => {
  it("counts the whole request at full price and the most the model may write", () => {
    const sent = JSON.stringify(REQUEST.tools).length;
    const worst = louWorstModelCents(LOU_TELNYX_GLM, REQUEST);
    expect(worst).toBeGreaterThan(louCostCents(LOU_TELNYX_GLM, { in: louTokensIn("x".repeat(sent)), cachedIn: 0, out: 400 }));
    expect(worst).toBeLessThan(0.1);
  });

  it("grows with what is asked and with what may be written", () => {
    const longer = { ...REQUEST, messages: [...REQUEST.messages, { role: "user" as const, content: "x".repeat(30_000) }] };
    expect(louWorstModelCents(LOU_TELNYX_GLM, longer)).toBeGreaterThan(louWorstModelCents(LOU_TELNYX_GLM, REQUEST));
    expect(louWorstModelCents(LOU_TELNYX_GLM, { ...REQUEST, maxTokens: 4000 })).toBeGreaterThan(
      louWorstModelCents(LOU_TELNYX_GLM, REQUEST),
    );
  });

  it("counts both models, because the second is asked after the first was sent the request", () => {
    expect(louWorstTurnCents(LOU_DEFAULT_MODELS, REQUEST)).toBeCloseTo(
      louWorstModelCents(LOU_TELNYX_GLM, REQUEST) + louWorstModelCents(LOU_CLOUDFLARE_GEMMA, REQUEST),
      12,
    );
    expect(louWorstTurnCents({ first: LOU_TELNYX_GLM, second: null }, REQUEST)).toBe(
      louWorstModelCents(LOU_TELNYX_GLM, REQUEST),
    );
  });

  it("is never less than what an answer is charged", async () => {
    answering(chatAnswer({ content: "Four." }, { prompt_tokens: 60, completion_tokens: 400 }));
    const turn = await askLouModel(envWith({ TELNYX_AI_API_KEY: AI_KEY }), LOU_TELNYX_GLM, REQUEST);
    expect(turn.costCents).toBeLessThanOrEqual(louWorstModelCents(LOU_TELNYX_GLM, REQUEST));
  });
});

describe("an answer that does not say what it cost", () => {
  it("is charged for the whole request by its length, and says it was worked out", async () => {
    answering(chatAnswer({ content: "Nobody is free on Friday." }));
    const turn = await askLouModel(envWith({ TELNYX_AI_API_KEY: AI_KEY }), LOU_TELNYX_GLM, REQUEST);
    expect(turn.estimated).toBe(true);
    expect(turn.usage.in).toBeGreaterThan(50);
    expect(turn.usage.out).toBeGreaterThanOrEqual(louTokensIn("Nobody is free on Friday."));
    expect(turn.costCents).toBeGreaterThan(0);
  });

  it("is charged for what it wrote by its length when only what it read was counted", async () => {
    const words = "Sam is free on Friday afternoon. ".repeat(60);
    answering(chatAnswer({ content: words }, { prompt_tokens: 120 }));
    const turn = await askLouModel(envWith({ TELNYX_AI_API_KEY: AI_KEY }), LOU_TELNYX_GLM, REQUEST);
    expect(turn.usage).toEqual({ in: 120, cachedIn: 0, out: louTokensIn(words) + louTokensIn("[]") });
    expect(turn.estimated).toBe(true);
  });

  it("is charged as counted when the provider did count", async () => {
    answering(chatAnswer({ content: "Four." }, { prompt_tokens: 120, completion_tokens: 3 }));
    const turn = await askLouModel(envWith({ TELNYX_AI_API_KEY: AI_KEY }), LOU_TELNYX_GLM, REQUEST);
    expect(turn.estimated).toBeUndefined();
    expect(turn.usage).toEqual({ in: 120, cachedIn: 0, out: 3 });
  });
});

describe("a turn that gave nothing", () => {
  const worst = () => louWorstModelCents(LOU_TELNYX_GLM, REQUEST);

  it("cost nothing when the provider refused it", async () => {
    answering({}, 429);
    await expect(
      askLouModel(envWith({ TELNYX_AI_API_KEY: AI_KEY }), LOU_TELNYX_GLM, REQUEST),
    ).rejects.toMatchObject({ reason: "failed", spentCents: 0 });
  });

  it("is charged the most it could cost when the provider took it and failed", async () => {
    answering({}, 503);
    await expect(
      askLouModel(envWith({ TELNYX_AI_API_KEY: AI_KEY }), LOU_TELNYX_GLM, REQUEST),
    ).rejects.toMatchObject({ reason: "failed", spentCents: worst() });
  });

  it("is charged the most it could cost when the answer could not be read", async () => {
    answering(chatAnswer({ content: "" }));
    await expect(
      askLouModel(envWith({ TELNYX_AI_API_KEY: AI_KEY }), LOU_TELNYX_GLM, REQUEST),
    ).rejects.toMatchObject({ reason: "unreadable", spentCents: worst() });
  });

  it("is charged the most it could cost when the answer is cut off or is not JSON", async () => {
    for (const body of ['{"choices":[{"message":{"content":"Sam is fr', "<html>Bad gateway</html>", ""]) {
      vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => new Response(body, { status: 200 })));
      await expect(
        askLouModel(envWith({ TELNYX_AI_API_KEY: AI_KEY }), LOU_TELNYX_GLM, REQUEST),
      ).rejects.toMatchObject({ reason: "failed", spentCents: worst() });
    }
  });

  it("is charged the most it could cost when the line dropped, because nobody knows how far it got", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => {
      throw new TypeError("Network connection lost.");
    }));
    await expect(
      askLouModel(envWith({ TELNYX_AI_API_KEY: AI_KEY }), LOU_TELNYX_GLM, REQUEST),
    ).rejects.toMatchObject({ reason: "failed", spentCents: worst(), detail: "the request failed" });
  });

  it("is charged the most it could cost when Cloudflare's binding throws", async () => {
    const run = vi.fn(async () => {
      throw new Error("3040: Capacity temporarily exceeded");
    });
    await expect(
      askLouModel(envWith({ AI: { run } }), LOU_CLOUDFLARE_GEMMA, REQUEST),
    ).rejects.toMatchObject({ reason: "failed", spentCents: louWorstModelCents(LOU_CLOUDFLARE_GEMMA, REQUEST) });
  });

  it("is charged the most it could cost when it ran out of time", async () => {
    vi.useFakeTimers();
    const run = vi.fn(() => new Promise(() => {}));
    const asked = askLouModel(envWith({ AI: { run } }), LOU_CLOUDFLARE_GEMMA, REQUEST).catch(
      (error: unknown) => error,
    );
    await vi.advanceTimersByTimeAsync(5000);
    await expect(asked).resolves.toMatchObject({
      reason: "timed_out",
      spentCents: louWorstModelCents(LOU_CLOUDFLARE_GEMMA, REQUEST),
    });
  });

  it("cost nothing where the model is not set up", async () => {
    await expect(askLouModel(envWith({}), LOU_TELNYX_GLM, REQUEST)).rejects.toMatchObject({
      reason: "not_configured",
      spentCents: 0,
    });
  });
});

describe("the second model", () => {
  it("is not asked while the first answers", async () => {
    answering(chatAnswer({ content: "From Telnyx." }));
    const run = vi.fn(async () => chatAnswer({ content: "From Cloudflare." }));
    const turn = await askLou(envWith({ TELNYX_AI_API_KEY: AI_KEY, AI: { run } }), LOU_DEFAULT_MODELS, REQUEST);
    expect(turn.text).toBe("From Telnyx.");
    expect(turn.model).toBe(LOU_TELNYX_GLM);
    expect(run).not.toHaveBeenCalled();
  });

  it("answers when the first fails, and the turn says which one answered", async () => {
    answering({}, 503);
    const run = vi.fn(async () => chatAnswer({ content: "From Cloudflare." }));
    const turn = await askLou(envWith({ TELNYX_AI_API_KEY: AI_KEY, AI: { run } }), LOU_DEFAULT_MODELS, REQUEST);
    expect(turn.text).toBe("From Cloudflare.");
    expect(turn.model).toBe(LOU_CLOUDFLARE_GEMMA);
  });

  it("puts what the first may have cost on the turn the second gives", async () => {
    answering({}, 503);
    const usage = { prompt_tokens: 100, completion_tokens: 10 };
    const run = vi.fn(async () => chatAnswer({ content: "From Cloudflare." }, usage));
    const turn = await askLou(envWith({ TELNYX_AI_API_KEY: AI_KEY, AI: { run } }), LOU_DEFAULT_MODELS, REQUEST);
    expect(turn.costCents).toBeCloseTo(
      louWorstModelCents(LOU_TELNYX_GLM, REQUEST) + louCostCents(LOU_CLOUDFLARE_GEMMA, { in: 100, cachedIn: 0, out: 10 }),
      12,
    );
  });

  it("shares one turn's time with the first, and gets no more than what is left", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 27, 9, 0, 0) });
    try {
      const waits: number[] = [];
      vi.stubGlobal("fetch", vi.fn<typeof fetch>((_url, init) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason as Error));
      })));
      const run = vi.fn(() => {
        waits.push(Date.now());
        return new Promise(() => {});
      });
      const started = Date.now();
      const asked = askLou(envWith({ TELNYX_AI_API_KEY: AI_KEY, AI: { run } }), LOU_DEFAULT_MODELS, REQUEST).catch(
        (error: unknown) => error,
      );
      await vi.advanceTimersByTimeAsync(REQUEST.timeoutMs);
      await expect(asked).resolves.toMatchObject({ reason: "timed_out", model: LOU_TELNYX_GLM });
      // The second was asked when the first one's share was over, and the turn ended on time.
      expect(waits.map((at) => at - started)).toEqual([REQUEST.timeoutMs * LOU_FIRST_MODEL_SHARE]);
      expect(Date.now() - started).toBe(REQUEST.timeoutMs);
    } finally {
      vi.useRealTimers();
    }
  });

  it("is not asked when the first used up the turn's time", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 27, 9, 0, 0) });
    try {
      vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => {
        vi.advanceTimersByTime(REQUEST.timeoutMs);
        return Response.json({}, { status: 503 });
      }));
      const run = vi.fn(async () => chatAnswer({ content: "From Cloudflare." }));
      await expect(
        askLou(envWith({ TELNYX_AI_API_KEY: AI_KEY, AI: { run } }), LOU_DEFAULT_MODELS, REQUEST),
      ).rejects.toMatchObject({ reason: "failed", model: LOU_TELNYX_GLM });
      expect(run).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives the only model the whole of the turn's time", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 27, 9, 0, 0) });
    try {
      vi.stubGlobal("fetch", vi.fn<typeof fetch>((_url, init) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason as Error));
      })));
      let ended: unknown = null;
      const asked = askLou(envWith({ TELNYX_AI_API_KEY: AI_KEY }), { first: LOU_TELNYX_GLM, second: null }, REQUEST).catch(
        (error: unknown) => {
          ended = error;
        },
      );
      await vi.advanceTimersByTimeAsync(REQUEST.timeoutMs - 1);
      expect(ended).toBeNull();
      await vi.advanceTimersByTimeAsync(1);
      await asked;
      expect(ended).toMatchObject({ reason: "timed_out" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("answers when the first is not set up here", async () => {
    const run = vi.fn(async () => chatAnswer({ content: "From Cloudflare." }));
    const turn = await askLou(envWith({ AI: { run } }), LOU_DEFAULT_MODELS, REQUEST);
    expect(turn.model).toBe(LOU_CLOUDFLARE_GEMMA);
  });

  it("gives the first one's reason when neither answers", async () => {
    answering({}, 503);
    const run = vi.fn(async () => ({}));
    await expect(
      askLou(envWith({ TELNYX_AI_API_KEY: AI_KEY, AI: { run } }), LOU_DEFAULT_MODELS, REQUEST),
    ).rejects.toMatchObject({ reason: "failed", model: LOU_TELNYX_GLM });
  });

  it("puts what both may have cost on the error when neither answers", async () => {
    answering({}, 503);
    const run = vi.fn(async () => ({}));
    await expect(
      askLou(envWith({ TELNYX_AI_API_KEY: AI_KEY, AI: { run } }), LOU_DEFAULT_MODELS, REQUEST),
    ).rejects.toMatchObject({
      reason: "failed",
      spentCents: louWorstTurnCents(LOU_DEFAULT_MODELS, REQUEST),
    });
  });
});
