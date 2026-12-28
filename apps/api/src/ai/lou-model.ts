/**
 * Which model Lou thinks with, and the one way to ask it something (D267).
 *
 * Two rules decide what may be on the list, and they are code so that no setting, job or
 * person can pick around them:
 *
 *   1. The model runs at Telnyx or at Cloudflare. Nobody else gets the crew's words.
 *   2. It costs under one dollar for a million tokens, both to read and to write.
 *
 * Within those rules the cheapest model that passes Lou's test set goes first, and the
 * cheapest one at the OTHER provider goes second, so one provider's bad day is not Lou's.
 *
 * Both providers speak the same chat format, so one request and one reader serve both.
 * What a turn cost is worked out here from the tokens the provider counted, because Lou's
 * ceilings are in real money and not in a number of questions.
 */
import type { Env } from "../env";
import { fetchWithDeadline } from "../http/deadline";
import { refuseAccountWide, telnyxUrl } from "../telnyx/client";

/** The only places a model may run. */
export const LOU_PROVIDERS = ["telnyx", "cloudflare"] as const;
export type LouProvider = (typeof LOU_PROVIDERS)[number];

/** A million tokens must cost less than this, in cents, to read and to write. */
export const LOU_PRICE_LIMIT_CENTS = 100;

export interface LouModel {
  readonly provider: LouProvider;
  /** The provider's own name for the model. */
  readonly id: string;
  /** Cents for a million tokens read. */
  readonly inCents: number;
  /** Cents for a million tokens read again from the provider's cache, where it has one. */
  readonly cachedInCents: number | null;
  /** Cents for a million tokens written. */
  readonly outCents: number;
}

/**
 * GLM-5.3 Flash at Telnyx, which Telnyx itself recommends for calling tools. Default
 * tier prices; docs/PRICING-AUDIT.md says when they were read.
 */
export const LOU_TELNYX_GLM: LouModel = {
  provider: "telnyx",
  id: "zai-org/GLM-5.3-Flash",
  inCents: 13.5,
  cachedInCents: 2.7,
  outCents: 45,
};

/** Gemma 4 at Cloudflare, the model today's helpers already run on, at the same price. */
export const LOU_CLOUDFLARE_GEMMA: LouModel = {
  provider: "cloudflare",
  id: "@cf/google/gemma-4-26b-a4b-it",
  inCents: 10,
  cachedInCents: null,
  outCents: 30,
};

/** Whether the two rules let Lou use this model at all. */
export function louModelAllowed(model: LouModel): boolean {
  const priced = (cents: number) => Number.isFinite(cents) && cents >= 0;
  return (
    (LOU_PROVIDERS as readonly string[]).includes(model.provider) &&
    model.id.length > 0 &&
    priced(model.inCents) &&
    priced(model.outCents) &&
    (model.cachedInCents === null || priced(model.cachedInCents)) &&
    model.inCents < LOU_PRICE_LIMIT_CENTS &&
    model.outCents < LOU_PRICE_LIMIT_CENTS
  );
}

export interface LouUsage {
  /** Tokens read at the full price. */
  readonly in: number;
  /** Tokens read from the provider's cache. */
  readonly cachedIn: number;
  /** Tokens written, thinking included. */
  readonly out: number;
}

/** What that many tokens cost on this model, in cents. */
export function louCostCents(model: LouModel, usage: LouUsage): number {
  const cached = model.cachedInCents ?? model.inCents;
  return (
    (usage.in * model.inCents + usage.cachedIn * cached + usage.out * model.outCents) / 1_000_000
  );
}

/**
 * One ordinary request, for comparing prices: a long instruction that is mostly read from
 * the cache, a little that is new, and a short answer. A model with no cache pays full
 * price for all of it, which is the point of comparing on this and not on list prices.
 */
export const LOU_TYPICAL_USAGE: LouUsage = { in: 3000, cachedIn: 9000, out: 600 };

export interface LouModelChoice {
  readonly first: LouModel;
  readonly second: LouModel | null;
}

/**
 * The cheapest allowed model that passed the test set, then the cheapest at the other
 * provider. With nothing at the other provider the second cheapest stands in. Nothing
 * passing means no choice, and Lou stays as it was.
 */
export function chooseLouModels(
  candidates: readonly { model: LouModel; passed: boolean }[],
): LouModelChoice | null {
  const usable = candidates
    .filter((candidate) => candidate.passed && louModelAllowed(candidate.model))
    .map((candidate) => candidate.model)
    .toSorted(
      (a, b) =>
        louCostCents(a, LOU_TYPICAL_USAGE) - louCostCents(b, LOU_TYPICAL_USAGE) ||
        a.id.localeCompare(b.id),
    );
  const [first, ...rest] = usable;
  if (first === undefined) return null;
  const second = rest.find((model) => model.provider !== first.provider) ?? rest[0] ?? null;
  return { first, second };
}

/** What Lou runs on until a test run says otherwise. */
export const LOU_DEFAULT_MODELS: LouModelChoice = {
  first: LOU_TELNYX_GLM,
  second: LOU_CLOUDFLARE_GEMMA,
};

export interface LouToolCall {
  readonly id: string;
  readonly name: string;
  /** What the model passed, parsed. `null` when it was not JSON an object could be read from. */
  readonly input: Record<string, unknown> | null;
}

export type LouMessage =
  | { readonly role: "system" | "user"; readonly content: string }
  | {
      readonly role: "assistant";
      readonly content: string | null;
      readonly toolCalls?: readonly LouToolCall[];
    }
  | {
      readonly role: "tool";
      readonly toolCallId: string;
      readonly name: string;
      readonly content: string;
    };

export interface LouToolSpec {
  readonly name: string;
  readonly description: string;
  /** JSON Schema of what the tool takes. */
  readonly parameters: Record<string, unknown>;
}

export interface LouRequest {
  readonly messages: readonly LouMessage[];
  readonly tools: readonly LouToolSpec[];
  /** The most the model may write in this turn. */
  readonly maxTokens: number;
  /** Never wait longer than this for one model. */
  readonly timeoutMs: number;
}

/** The most characters of a tool call's name, and of its id, that are kept. */
export const LOU_CALL_NAME_CHARS = 64;

/** How much of a turn's time the first model gets when there is a second to ask. */
export const LOU_FIRST_MODEL_SHARE = 0.6;

export interface LouTurn {
  readonly model: LouModel;
  readonly text: string | null;
  readonly toolCalls: readonly LouToolCall[];
  readonly usage: LouUsage;
  readonly costCents: number;
  /** The provider did not say what it counted, so `usage` was worked out from the lengths. */
  readonly estimated?: boolean;
}

const UTF8 = new TextEncoder();

/**
 * At most how many tokens a piece of text is. It is used where too high is the safe
 * mistake: what a turn may cost before it is asked, and what one cost when the provider
 * did not say. Plain letters and spaces count two a token, which is on the high side
 * for words. Digits and signs count one each, because rows full of ids and times come
 * to little more than a character a token. Everything else counts a token a byte:
 * accents, other scripts and emoji can come to less than a character a token, and a
 * customer chooses what they write.
 */
export function louTokensIn(text: string): number {
  let words = 0;
  let ascii = 0;
  for (let at = 0; at < text.length; at += 1) {
    const code = text.charCodeAt(at);
    if (code >= 0x80) continue;
    ascii += 1;
    // A to Z in either case, and the space.
    if (code === 0x20 || ((code | 0x20) >= 0x61 && (code | 0x20) <= 0x7A)) words += 1;
  }
  const other = ascii === text.length ? 0 : UTF8.encode(text).length - ascii;
  return Math.ceil(words / 2) + (ascii - words) + other;
}

function requestTokens(request: LouRequest): number {
  return louTokensIn(JSON.stringify(wireMessages(request.messages))) + louTokensIn(JSON.stringify(request.tools));
}

/** The most one turn on this model could cost: all of it read at full price, and the most it may write. */
export function louWorstModelCents(model: LouModel, request: LouRequest): number {
  return louCostCents(model, { in: requestTokens(request), cachedIn: 0, out: Math.max(0, request.maxTokens) });
}

/**
 * The most one turn could cost with these models: the first, and the second on top,
 * because the second is asked when the first was sent the request and gave nothing.
 */
export function louWorstTurnCents(choice: LouModelChoice, request: LouRequest): number {
  return (
    louWorstModelCents(choice.first, request) +
    (choice.second === null ? 0 : louWorstModelCents(choice.second, request))
  );
}

/** Why a model gave nothing: it is not set up here, it failed, or its answer was unreadable. */
export class LouModelError extends Error {
  override name = "LouModelError";
  readonly reason: "not_configured" | "failed" | "timed_out" | "unreadable";
  readonly model: LouModel;
  /**
   * What this may have cost although it gave nothing, in cents. A request the provider
   * took and then lost, answered too late or answered unreadably was still worked on.
   */
  readonly spentCents: number;
  readonly detail: string;

  constructor(reason: LouModelError["reason"], model: LouModel, detail: string, spentCents = 0) {
    super(`${model.provider} ${model.id}: ${detail}`);
    this.reason = reason;
    this.model = model;
    this.detail = detail;
    this.spentCents = spentCents;
  }
}

function wireMessages(messages: readonly LouMessage[]): Record<string, unknown>[] {
  return messages.map((message) => {
    if (message.role === "tool") {
      return {
        role: "tool",
        tool_call_id: message.toolCallId,
        name: message.name,
        content: message.content,
      };
    }
    if (message.role === "assistant" && message.toolCalls && message.toolCalls.length > 0) {
      return {
        role: "assistant",
        content: message.content ?? "",
        tool_calls: message.toolCalls.map((call) => ({
          id: call.id,
          type: "function",
          function: { name: call.name, arguments: JSON.stringify(call.input ?? {}) },
        })),
      };
    }
    return { role: message.role, content: message.content ?? "" };
  });
}

function wireTools(tools: readonly LouToolSpec[]): Record<string, unknown> {
  if (tools.length === 0) return {};
  return {
    tools: tools.map((tool) => ({
      type: "function",
      function: { name: tool.name, description: tool.description, parameters: tool.parameters },
    })),
    tool_choice: "auto",
  };
}

function objectOf(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function parsedInput(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== "string") return objectOf(raw);
  try {
    return objectOf(JSON.parse(raw));
  } catch {
    return null;
  }
}

/**
 * Read one answer. Both providers answer in the chat format (`choices[0].message`), and
 * Cloudflare's older models answer with `response` and `tool_calls` at the top, so both
 * are read. Tokens the provider did not count as cached are charged in full.
 *
 * With the request at hand, an answer that does not say what was read is charged for the
 * whole request by its length, and an answer that cannot be read is charged the most the
 * turn could cost: the provider worked on both.
 */
export function readLouTurn(model: LouModel, raw: unknown, request?: LouRequest): LouTurn {
  const most = request === undefined ? 0 : louWorstModelCents(model, request);
  const envelope = objectOf(objectOf(raw)?.result) ?? objectOf(raw);
  if (envelope === null) {
    throw new LouModelError("unreadable", model, "the answer is not an object", most);
  }

  const choices = Array.isArray(envelope.choices) ? envelope.choices : [];
  const message = objectOf(objectOf(choices[0])?.message);
  const content = message?.content ?? envelope.response;
  const calls = message?.tool_calls ?? envelope.tool_calls;

  const toolCalls: LouToolCall[] = [];
  for (const [index, entry] of (Array.isArray(calls) ? calls : []).entries()) {
    const call = objectOf(entry);
    const named = objectOf(call?.function) ?? call;
    if (call === null || named === null || typeof named.name !== "string") continue;
    toolCalls.push({
      // Both are kept in the conversation, so neither is as long as a model likes.
      id: typeof call.id === "string" && call.id.length > 0 ? call.id.slice(0, LOU_CALL_NAME_CHARS) : `call_${index}`,
      name: named.name.slice(0, LOU_CALL_NAME_CHARS),
      input: parsedInput(named.arguments),
    });
  }

  const text = typeof content === "string" && content.trim().length > 0 ? content : null;
  if (text === null && toolCalls.length === 0) {
    throw new LouModelError("unreadable", model, "the answer has no words and no tool call", most);
  }

  const counted = objectOf(envelope.usage);
  const read = count(counted?.prompt_tokens);
  const written = count(counted?.completion_tokens);
  // Something was written, or there would be no turn. A count of nothing is no count.
  const wrote = written > 0 ? written : louTokensIn(text ?? "") + louTokensIn(JSON.stringify(toolCalls));
  if (read === 0 && request !== undefined) {
    // Nothing read is not an answer a provider can give to a request with words in it.
    const usage: LouUsage = { in: requestTokens(request), cachedIn: 0, out: wrote };
    return { model, text, toolCalls, usage, costCents: louCostCents(model, usage), estimated: true };
  }
  const cachedIn = Math.min(read, count(objectOf(counted?.prompt_tokens_details)?.cached_tokens));
  const usage: LouUsage = { in: read - cachedIn, cachedIn, out: wrote };
  const turn = { model, text, toolCalls, usage, costCents: louCostCents(model, usage) };
  return written > 0 ? turn : { ...turn, estimated: true };
}

/** Whether this deployment can reach the model's provider at all. */
export function louModelConfigured(env: Env, model: LouModel): boolean {
  return model.provider === "telnyx" ? Boolean(env.TELNYX_AI_API_KEY) : env.AI !== undefined;
}

const TELNYX_CHAT_PATH = "/v2/ai/openai/chat/completions";

async function askTelnyx(env: Env, model: LouModel, request: LouRequest): Promise<unknown> {
  // The rig sends no prompt anywhere (D142).
  refuseAccountWide(env, TELNYX_CHAT_PATH, "lou model");
  const response = await fetchWithDeadline(
    telnyxUrl(env, TELNYX_CHAT_PATH),
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.TELNYX_AI_API_KEY ?? ""}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: model.id,
        messages: wireMessages(request.messages),
        ...wireTools(request.tools),
        max_tokens: request.maxTokens,
        // The priced tier. Telnyx's priority tier for the same model is ten times the
        // price, which the one-dollar rule does not allow.
        service_tier: "default",
        // Thinking is written, and what is written is the dear part of the price.
        enable_thinking: false,
      }),
    },
    request.timeoutMs,
  );
  if (!response.ok) {
    // The status and nothing of the body: a provider's error can quote the request back.
    // A refusal (4xx) cost nothing. A failure on their side came after they took it.
    throw new LouModelError(
      "failed",
      model,
      `HTTP ${response.status}`,
      response.status >= 500 ? louWorstModelCents(model, request) : 0,
    );
  }
  return response.json();
}

const TIMED_OUT = Symbol("lou-model-timeout");

async function askCloudflare(env: Env, model: LouModel, request: LouRequest): Promise<unknown> {
  const ai = env.AI;
  if (ai === undefined) throw new LouModelError("not_configured", model, "no AI binding");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const answer = await Promise.race([
      ai.run(model.id, {
        messages: wireMessages(request.messages),
        ...wireTools(request.tools),
        max_tokens: request.maxTokens,
        chat_template_kwargs: { enable_thinking: false },
      }),
      new Promise<typeof TIMED_OUT>((resolve) => {
        timer = setTimeout(() => resolve(TIMED_OUT), request.timeoutMs);
      }),
    ]);
    if (answer === TIMED_OUT) {
      throw new LouModelError(
        "timed_out",
        model,
        `no answer in ${request.timeoutMs} ms`,
        louWorstModelCents(model, request),
      );
    }
    return answer;
  } finally {
    clearTimeout(timer);
  }
}

/** Ask one model for one turn. Throws {@link LouModelError} when it gives nothing usable. */
export async function askLouModel(env: Env, model: LouModel, request: LouRequest): Promise<LouTurn> {
  if (!louModelAllowed(model)) {
    throw new LouModelError("not_configured", model, "the model is outside Lou's two rules");
  }
  if (!louModelConfigured(env, model)) {
    throw new LouModelError("not_configured", model, "the provider is not set up here");
  }
  let raw: unknown;
  try {
    raw = await (model.provider === "telnyx"
      ? askTelnyx(env, model, request)
      : askCloudflare(env, model, request));
  } catch (error) {
    if (error instanceof LouModelError) throw error;
    const timedOut = error instanceof Error && /abort|timeout|timed out/i.test(`${error.name} ${error.message}`);
    throw new LouModelError(
      timedOut ? "timed_out" : "failed",
      model,
      timedOut ? `no answer in ${request.timeoutMs} ms` : "the request failed",
      // Nothing here says whether the provider got the request: a line that dropped, an
      // answer cut off part way, an error from the binding. So it is charged as if it had
      // worked on all of it. Only a refusal and a provider that is not set up cost nothing.
      louWorstModelCents(model, request),
    );
  }
  return readLouTurn(model, raw, request);
}

function spentOn(error: unknown): number {
  return error instanceof LouModelError ? error.spentCents : 0;
}

/**
 * One turn from the first model that answers. The second is asked only when the first
 * gave nothing, and when both give nothing the first one's reason is the one thrown.
 * What the first may have cost is on the turn the second gives, and what both may have
 * cost is on the error.
 *
 * `request.timeoutMs` is for the turn, not for each model: with a second model to fall
 * back on, the first gets {@link LOU_FIRST_MODEL_SHARE} of it and the second what is left.
 */
export async function askLou(
  env: Env,
  choice: LouModelChoice,
  request: LouRequest,
): Promise<LouTurn> {
  const until = Date.now() + request.timeoutMs;
  const first = choice.second === null ? request : { ...request, timeoutMs: request.timeoutMs * LOU_FIRST_MODEL_SHARE };
  try {
    return await askLouModel(env, choice.first, first);
  } catch (error) {
    const left = until - Date.now();
    if (choice.second === null || left <= 0) throw error;
    try {
      const turn = await askLouModel(env, choice.second, { ...request, timeoutMs: left });
      return { ...turn, costCents: turn.costCents + spentOn(error) };
    } catch (secondError) {
      if (!(error instanceof LouModelError)) throw error;
      throw new LouModelError(
        error.reason,
        error.model,
        error.detail,
        error.spentCents + spentOn(secondError),
      );
    }
  }
}
