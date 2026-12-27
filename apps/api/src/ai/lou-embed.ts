/**
 * Words into numbers for Lou's search.
 *
 * One model on Cloudflare turns a piece of text into 256 numbers, and texts that
 * mean alike land near each other. The index (`lou_search.entries`) keeps the
 * numbers and never the words, and a question is turned into numbers the same
 * way before it is compared.
 *
 * Nothing here knows a workspace. It is given text and gives numbers back, and
 * what it is given is never put in an error, a log or a thrown message.
 *
 * Like every other limit of Lou's, the ones here fail closed: an answer that is
 * not exactly the numbers asked for is thrown away, and a call that may have
 * been worked on is charged in full.
 */
import { workersAiEmbeddingPrice } from "../billing/workers-ai-prices";
import type { Env, WorkersAi } from "../env";
import { louTokensIn } from "./lou-model";

/** Many languages, an 8,192 token window, and the cheapest embedding model Cloudflare lists. */
export const LOU_EMBED_MODEL = "@cf/google/embeddinggemma-2";

/** The model gives 768 numbers or a shorter cut of them. The index column holds this many. */
export const LOU_EMBED_DIMENSIONS = 256;

/** A text is cut to this before it is read. The database cuts the same. */
export const LOU_EMBED_TEXT_CHARS = 2000;

/** One call stays under the model's window by our own count, which counts high. */
export const LOU_EMBED_CALL_TOKENS = 8000;
export const LOU_EMBED_CALL_TEXTS = 64;

/** One call's time. */
export const LOU_EMBED_TIMEOUT_MS = 10_000;

/** A question is short. Longer ones are cut. */
export const LOU_EMBED_QUESTION_CHARS = 500;

/**
 * The numbers of a text's meaning lie between -1 and 1. Anything well outside
 * is not an answer, and one too large for the index column would have the
 * database refuse every row written with it.
 */
export const LOU_EMBED_NUMBER_MOST = 1.5;

/** With nothing read yet, this many texts refused one after another means the model is down. */
export const LOU_EMBED_ALONE_FAILURES = 3;

/**
 * What the model is told a text is. The same text reads differently as a
 * question and as something to be found, and the model was trained with these
 * words in front.
 */
const PREFIX = {
  question: "task: search result | query: ",
  text: "title: none | text: ",
} as const;

export type LouEmbedKind = keyof typeof PREFIX;

export type LouEmbedProblem = "not_configured" | "timed_out" | "failed" | "unreadable";

/** Says what went wrong and what it may have cost. Never carries the text. */
export class LouEmbedError extends Error {
  override name = "LouEmbedError";
  readonly problem: LouEmbedProblem;
  readonly spentCents: number;
  constructor(problem: LouEmbedProblem, spentCents: number) {
    super(`Lou's embedding model: ${problem}`);
    this.problem = problem;
    this.spentCents = spentCents;
  }
}

/** What reading `tokens` costs, in cents. */
export function louEmbedCents(tokens: number): number {
  return (tokens * workersAiEmbeddingPrice(LOU_EMBED_MODEL) * 100) / 1_000_000;
}

/**
 * The most reading one text for the index can cost, in cents: the longest text
 * at three tokens a character, which is the most our own count gives one, read
 * twice, because a text in a call that failed is read again by itself.
 */
export function louEmbedWorstTextCents(): number {
  return louEmbedCents(2 * (louTokensIn(PREFIX.text) + 3 * LOU_EMBED_TEXT_CHARS));
}

function wired(text: string, kind: LouEmbedKind): string {
  return PREFIX[kind] + text.slice(0, LOU_EMBED_TEXT_CHARS);
}

/**
 * Which texts go in which call: at most {@link LOU_EMBED_CALL_TEXTS} texts and
 * {@link LOU_EMBED_CALL_TOKENS} tokens each. Returns positions in `texts`.
 */
export function louEmbedCalls(texts: readonly string[], kind: LouEmbedKind = "text"): number[][] {
  const calls: number[][] = [];
  let current: number[] = [];
  let tokens = 0;
  for (const [index, text] of texts.entries()) {
    const size = louTokensIn(wired(text, kind));
    if (current.length > 0 && (current.length >= LOU_EMBED_CALL_TEXTS || tokens + size > LOU_EMBED_CALL_TOKENS)) {
      calls.push(current);
      current = [];
      tokens = 0;
    }
    current.push(index);
    tokens += size;
  }
  if (current.length > 0) calls.push(current);
  return calls;
}

function vector(raw: unknown): number[] | null {
  const list = Array.isArray(raw) ? raw : (raw as { embedding?: unknown } | null)?.embedding;
  if (!Array.isArray(list) || list.length !== LOU_EMBED_DIMENSIONS) return null;
  return list.every((n) => typeof n === "number" && Math.abs(n) <= LOU_EMBED_NUMBER_MOST) ? (list as number[]) : null;
}

/**
 * The items in the order of the texts they answer. An item that says which text
 * it is for (`index`) is put there. When some say and some do not, or two say
 * the same, nothing can be trusted to be in its place.
 */
function inOrder(list: readonly unknown[]): readonly unknown[] | null {
  const places = list.map((item) => (Array.isArray(item) ? undefined : (item as { index?: unknown } | null)?.index));
  if (places.every((place) => place === undefined)) return list;
  const ordered: unknown[] = Array.from({ length: list.length });
  const taken = new Set<number>();
  for (const [at, place] of places.entries()) {
    if (typeof place !== "number" || !Number.isInteger(place) || place < 0 || place >= list.length || taken.has(place)) {
      return null;
    }
    taken.add(place);
    ordered[place] = list[at];
  }
  return ordered;
}

/**
 * The numbers out of a model's answer, or null when it is not exactly `count`
 * lists of {@link LOU_EMBED_DIMENSIONS} numbers, each for a text that can be
 * told. A text given another text's numbers would be found by the wrong
 * words, so an answer whose order is in doubt is thrown away whole.
 * Cloudflare's embedding models
 * answer `{ data: [[...]] }`. The other shapes are the ones other models of
 * theirs use, read here because this model's answer could not be tried from
 * where this was written.
 */
export function readLouVectors(raw: unknown, count: number): number[][] | null {
  const outer = raw as { result?: unknown } | null;
  const body = (typeof outer?.result === "object" && outer.result !== null ? outer.result : raw) as {
    data?: unknown;
    embeddings?: unknown;
  } | null;
  const list = Array.isArray(body?.data) ? body.data : body?.embeddings;
  if (!Array.isArray(list) || list.length !== count) return null;
  const ordered = inOrder(list);
  if (ordered === null) return null;
  const vectors = ordered.map((item) => vector(item));
  return vectors.every((item) => item !== null) ? (vectors as number[][]) : null;
}

function reportedTokens(raw: unknown): number | null {
  const outer = raw as { usage?: unknown; result?: { usage?: unknown } } | null;
  const usage = (outer?.usage ?? outer?.result?.usage) as { prompt_tokens?: unknown; total_tokens?: unknown } | undefined;
  const tokens = usage?.prompt_tokens ?? usage?.total_tokens;
  return typeof tokens === "number" && Number.isFinite(tokens) && tokens > 0 ? tokens : null;
}

const TIMED_OUT = Symbol("lou-embed-timeout");

/** One call. Throws {@link LouEmbedError} charged with what the call may have cost. */
async function call(
  ai: WorkersAi,
  texts: readonly string[],
  kind: LouEmbedKind,
  timeoutMs: number,
): Promise<{ vectors: number[][]; tokens: number }> {
  const input = texts.map((text) => wired(text, kind));
  const most = input.reduce((sum, text) => sum + louTokensIn(text), 0);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let raw: unknown;
  try {
    raw = await Promise.race([
      ai.run(LOU_EMBED_MODEL, { input, dimensions: LOU_EMBED_DIMENSIONS }),
      new Promise<typeof TIMED_OUT>((resolve) => {
        timer = setTimeout(() => resolve(TIMED_OUT), timeoutMs);
      }),
    ]);
  } catch {
    throw new LouEmbedError("failed", louEmbedCents(most));
  } finally {
    clearTimeout(timer);
  }
  if (raw === TIMED_OUT) throw new LouEmbedError("timed_out", louEmbedCents(most));
  const vectors = readLouVectors(raw, input.length);
  if (vectors === null) throw new LouEmbedError("unreadable", louEmbedCents(most));
  return { vectors, tokens: reportedTokens(raw) ?? most };
}

function limit(given: number | undefined, ceiling: number): number {
  if (given === undefined) return ceiling;
  return Number.isFinite(given) && given > 0 ? Math.min(given, ceiling) : 0;
}

/**
 * What became of one text: its numbers, `refused` when the model took other
 * texts and not this one, or `later` when it was not read this time.
 */
export type LouEmbedded = readonly number[] | "refused" | "later";

export interface LouEmbedRun {
  /** One for each text given, in the same order. */
  readonly results: readonly LouEmbedded[];
  readonly tokens: number;
  readonly cents: number;
  /** Why some texts wait, when any do. */
  readonly stopped: LouEmbedProblem | "out_of_time" | null;
}

export interface LouEmbedOptions {
  /** One call's time. Not above {@link LOU_EMBED_TIMEOUT_MS}. */
  readonly timeoutMs?: number;
  /** All the calls' time together. Texts not reached by then are `later`. */
  readonly totalMs?: number;
  readonly now?: () => number;
}

/**
 * Read many texts for the index.
 *
 * A call that fails with several texts in it is tried again one text at a
 * time, so one text the model will not take cannot hold the others back for
 * ever. A text that fails alone is `refused` only when the model took some
 * other text in this run: when it took none, the model is down and every text
 * waits.
 */
export async function louEmbedTexts(
  env: Env,
  texts: readonly string[],
  options: LouEmbedOptions = {},
): Promise<LouEmbedRun> {
  const results: LouEmbedded[] = texts.map(() => "later");
  const ai = env.AI;
  if (ai === undefined) return { results, tokens: 0, cents: 0, stopped: "not_configured" };
  const timeoutMs = limit(options.timeoutMs, LOU_EMBED_TIMEOUT_MS);
  const now = options.now ?? Date.now;
  const until = options.totalMs === undefined ? Number.POSITIVE_INFINITY : now() + limit(options.totalMs, 60_000);

  let tokens = 0;
  let cents = 0;
  let took = 0;
  let stopped: LouEmbedRun["stopped"] = null;
  const refused: number[] = [];

  /** Returns false when the run should stop. */
  const read = async (positions: readonly number[]): Promise<boolean> => {
    if (timeoutMs <= 0 || now() >= until) {
      stopped = "out_of_time";
      return false;
    }
    try {
      const answer = await call(ai, positions.map((at) => texts[at] ?? ""), "text", timeoutMs);
      for (const [index, at] of positions.entries()) results[at] = answer.vectors[index] ?? "later";
      tokens += answer.tokens;
      cents += louEmbedCents(answer.tokens);
      took += positions.length;
      return true;
    } catch (error) {
      if (!(error instanceof LouEmbedError)) throw error;
      cents += error.spentCents;
      if (error.problem === "timed_out") {
        stopped = "timed_out";
        return false;
      }
      stopped = error.problem;
      if (positions.length === 1) {
        refused.push(...positions);
        // Nothing read and several refused in a row: the model is down, not the texts.
        return took > 0 || refused.length < LOU_EMBED_ALONE_FAILURES;
      }
      for (const at of positions) {
        if (!(await read([at]))) return false;
      }
      return true;
    }
  };

  for (const positions of louEmbedCalls(texts)) {
    if (!(await read(positions))) break;
  }
  // The model took something, so what it would not take alone is that text's fault.
  if (took > 0) {
    for (const at of refused) results[at] = "refused";
    if (results.every((result) => result !== "later")) stopped = null;
  }
  return { results, tokens, cents, stopped };
}

/** Turns one person's questions into numbers for one request, and keeps the bill. */
export interface LouQuestionEmbedder {
  /** Throws {@link LouEmbedError} when there are no numbers to be had. */
  embed(question: string): Promise<readonly number[]>;
  spentCents(): number;
}

/**
 * For one Lou request. The same question asked twice is read once. What it
 * spent is the caller's to add to the request's bill.
 */
export function louQuestionEmbedder(env: Env, options: Pick<LouEmbedOptions, "timeoutMs"> = {}): LouQuestionEmbedder {
  const asked = new Map<string, readonly number[]>();
  let cents = 0;
  return {
    async embed(question) {
      const text = question.trim().slice(0, LOU_EMBED_QUESTION_CHARS);
      const known = asked.get(text);
      if (known !== undefined) return known;
      const ai = env.AI;
      if (ai === undefined) throw new LouEmbedError("not_configured", 0);
      const timeoutMs = limit(options.timeoutMs, LOU_EMBED_TIMEOUT_MS);
      if (timeoutMs <= 0) throw new LouEmbedError("timed_out", 0);
      try {
        const answer = await call(ai, [text], "question", timeoutMs);
        cents += louEmbedCents(answer.tokens);
        const [numbers] = answer.vectors;
        if (numbers === undefined) throw new LouEmbedError("unreadable", 0);
        asked.set(text, numbers);
        return numbers;
      } catch (error) {
        if (error instanceof LouEmbedError) cents += error.spentCents;
        throw error;
      }
    },
    spentCents: () => cents,
  };
}
