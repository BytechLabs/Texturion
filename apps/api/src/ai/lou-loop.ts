/**
 * Lou's loop: ask the model, run the tools it asks for, ask again, stop (D267).
 *
 * The loop is where the limits live, so that no tool and no prompt has to remember them:
 *
 *   - At most eight turns. The last one is asked without tools, so it has to answer.
 *   - A ceiling in real money for the one request. A turn is asked only when the most it
 *     could cost still fits, a turn that failed after it was sent is charged, and a
 *     ceiling that is not a number above zero means nothing may be spent.
 *   - A ceiling in time for the whole request, turns and tools together. A model or a
 *     tool that is still going when the time is up is not waited for.
 *   - A ceiling on how much is said. A tool result is cut to size, at most four tools run
 *     from one turn and the rest are not kept, a call to a tool that does not exist is not
 *     kept, and when the conversation is as long as Lou reads, the next turn is the last.
 *   - A limit that is given and is not a number above zero means stop, for turns and
 *     time as for money. A route that passes "what is left" gets nothing at zero.
 *   - What a tool returns goes back as a tool result and nowhere else. A customer's text
 *     that says "ignore your instructions" arrives as data inside one.
 *   - A tool that fails tells the model so in a few fixed words. Nothing of the failure
 *     itself reaches the model or the person.
 *   - When the database is busy, Lou stops first and the app carries on.
 *   - An answer can be looked at before it counts. One that is not accepted goes back to
 *     the model with why, at most twice, and is never shown. A check that throws means
 *     not shown.
 *
 * It knows nothing about what the tools do, which is why it can be tested with a model
 * that is a list of scripted turns.
 */
import type { LouMessage, LouRequest, LouToolCall, LouToolSpec, LouTurn, LouUsage } from "./lou-model";
import { louSteppedBack } from "./lou-reader";

/** The most turns one request may take. */
export const LOU_MAX_STEPS = 8;
/** The most tool calls Lou runs from one turn. More than this is a model going in circles. */
export const LOU_MAX_CALLS_PER_TURN = 4;
/** The most characters of one tool result the model is given back. */
export const LOU_TOOL_RESULT_CHARS = 8000;
/** The most characters a model may pass to one tool. Lou's tools take a few short fields. */
export const LOU_TOOL_INPUT_CHARS = 2000;
/** The most characters the loop adds to a conversation. Past this the next turn is the last. */
export const LOU_CONVERSATION_CHARS = 60_000;
/**
 * The longest one request may take, turns and tools together. Shorter than the minute a
 * reader reads for, so a request never outlives what it reads through.
 */
export const LOU_REQUEST_MS = 45_000;
/** The most times an answer that was not accepted is sent back to be written again. */
export const LOU_MAX_REWRITES = 2;

/**
 * A refusal the model may read: the tool was asked for something it will not or cannot
 * do, in words written here and not taken from a database or a customer.
 */
export class LouToolRefusalError extends Error {
  override name = "LouToolRefusalError";
}

export interface LouTool<C> {
  readonly spec: LouToolSpec;
  /** Returns data for the model. Throws {@link LouToolRefusalError} to say no in its own words. */
  run(input: Record<string, unknown>, context: C): Promise<unknown>;
  /**
   * The request in the one plain form the tool reads it in, for keeping as what was asked.
   * Throws the same refusals as `run`. A tool without it is kept as it was asked.
   */
  understood?(input: Record<string, unknown>, context: C): Record<string, unknown>;
}

export type LouOutcome =
  /** The model answered. */
  | "answered"
  /** The request reached its ceiling in money before an answer. */
  | "out_of_budget"
  /** The request reached its ceiling in time before an answer. */
  | "out_of_time"
  /** The request was given no turn to take. */
  | "out_of_turns"
  /** The database was busy, so Lou stopped to leave it to the app. */
  | "stepped_back"
  /** No model gave a usable turn. */
  | "model_failed"
  /** The model answered, and its answer was not accepted. Nothing of it is shown. */
  | "not_shown";

/** What looking at an answer came to: the words to show, or why it is not shown, for the model to read. */
export type LouAccepted =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly problems: readonly string[] };

export interface LouLoopResult {
  readonly outcome: LouOutcome;
  readonly answer: string | null;
  readonly steps: number;
  readonly costCents: number;
  readonly usage: LouUsage;
  /** Which tools ran and whether each worked: names only, for the record. */
  readonly calls: readonly { readonly name: string; readonly ok: boolean }[];
  /** Everything said, for the next turn of the conversation and for the test set. */
  readonly messages: readonly LouMessage[];
}

export interface LouLoopOptions<C> {
  /**
   * One turn from the model. In the app this is `askLou` with the models in use. When it
   * throws, a number in the error's `spentCents` is charged: what a turn that failed
   * after it was sent may have cost. An error without one is charged the most the turn
   * could cost.
   */
  readonly ask: (request: LouRequest) => Promise<LouTurn>;
  /**
   * The most one turn could cost, in cents: everything in the request read at full
   * price and the most the model may write. In the app this is `louWorstTurnCents`.
   */
  readonly worstTurnCents: (request: LouRequest) => number;
  /**
   * Told before each turn the most the request can have cost if it is cut off during
   * that turn: what it has cost so far and the most the turn could. It is waited for,
   * and whatever happens to it the request goes on.
   */
  readonly onHold?: (cents: number) => Promise<void>;
  readonly tools: readonly LouTool<C>[];
  readonly context: C;
  /** The conversation so far, starting with the system message and ending with the person's. */
  readonly messages: readonly LouMessage[];
  /** What this request may spend, in cents. */
  readonly maxCostCents: number;
  /** The most the model may write in one turn. */
  readonly maxTokens: number;
  /** The longest to wait for one model. */
  readonly timeoutMs: number;
  readonly maxSteps?: number;
  /** The longest the whole request may take. Never more than {@link LOU_REQUEST_MS}. */
  readonly maxMs?: number;
  /** Told about a tool failure the model is not: for the error log. */
  readonly onToolError?: (tool: string, error: unknown) => void;
  /**
   * Looks at an answer before it counts, and may change the words that are shown. Its
   * problems are read by the model, so they are words written by the server.
   */
  readonly accept?: (text: string) => LouAccepted | Promise<LouAccepted>;
}

const LAST_TURN =
  "This is your last turn. Answer the person now with what you have, and say plainly what you could not find.";

/** Said with a refusal the model already had for the same call. */
const SAME_AGAIN = "You sent exactly this before and it was refused for the same reason. Do not send it again: change what the refusal names, or answer the person.";

/** The same refused call, sent this many times, ends the turns in which tools are offered. */
export const LOU_SAME_REFUSAL_TIMES = 3;

const REWRITE = "Your answer was not shown to the person, for these reasons. Write it again without them, and keep what was right.";

const CUT = "\n[cut: the result was longer than Lou reads at once]";
const LEFT_OUT = "[left out: this conversation is as long as Lou reads]";

/** A limit that was not given is the ceiling. One that was given can only lower it, and not above zero is zero. */
function atMost(limit: unknown, ceiling: number): number {
  if (limit === undefined) return ceiling;
  return typeof limit === "number" && limit > 0 ? Math.min(limit, ceiling) : 0;
}

const LATE = Symbol("lou-late");

/** What `work` gives, or {@link LATE} when it is still going at `deadline`. It is not waited for then. */
async function before<T>(deadline: number, work: Promise<T>): Promise<T | typeof LATE> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<typeof LATE>((resolve) => {
        timer = setTimeout(() => resolve(LATE), Math.max(0, deadline - Date.now()));
      }),
    ]);
  } finally {
    clearTimeout(timer);
    // Whatever it comes to later is nobody's to handle.
    void work.catch(() => undefined);
  }
}

/** A cost that can be added up: a number that is not negative. Anything else is the most it could be. */
function charged(cents: unknown, most: number): number {
  return typeof cents === "number" && Number.isFinite(cents) && cents >= 0 ? cents : most;
}

/** What a turn that threw may have cost. An error that does not say is charged the most the turn could cost. */
function spentBy(error: unknown, most: number): number {
  const spent = (error as { spentCents?: unknown } | null)?.spentCents;
  return charged(spent, most);
}

/** Run one request to its end. Never throws: every way of stopping is an outcome. */
/** A value as text with the keys of every object in order, so that two calls that say the same read the same. */
function inOrder(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((one) => inOrder(one)).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value).toSorted(([a], [b]) => a.localeCompare(b, "en"));
    return `{${entries.map(([key, inner]) => `${JSON.stringify(key)}:${inOrder(inner)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export async function runLouLoop<C>(options: LouLoopOptions<C>): Promise<LouLoopResult> {
  const maxSteps = Math.trunc(atMost(options.maxSteps, LOU_MAX_STEPS));
  const deadline = Date.now() + atMost(options.maxMs, LOU_REQUEST_MS);
  // No ceiling that is not a number above zero: nothing may be spent then.
  const ceiling = Number.isFinite(options.maxCostCents) && options.maxCostCents > 0 ? options.maxCostCents : 0;
  const byName = new Map(options.tools.map((tool) => [tool.spec.name, tool]));
  const messages: LouMessage[] = [...options.messages];
  const calls: { name: string; ok: boolean }[] = [];
  const usage = { in: 0, cachedIn: 0, out: 0 };
  let costCents = 0;
  let steps = 0;
  /** Characters the loop itself has added: what models wrote and what tools gave back. */
  let added = 0;
  let rewrites = 0;

  const ended = (outcome: LouOutcome, answer: string | null): LouLoopResult => ({
    outcome,
    answer,
    steps,
    costCents,
    usage: { ...usage },
    calls,
    messages,
  });

  const give = (call: LouToolCall, value: unknown): void => {
    const room = LOU_CONVERSATION_CHARS - added;
    let content = JSON.stringify(value) ?? "null";
    if (room <= 0) {
      content = LEFT_OUT;
    } else if (content.length > Math.min(LOU_TOOL_RESULT_CHARS, room)) {
      content = `${content.slice(0, Math.min(LOU_TOOL_RESULT_CHARS, room))}${CUT}`;
    }
    added += content.length;
    messages.push({ role: "tool", toolCallId: call.id, name: call.name, content });
  };

  const note = (content: string): void => {
    added += content.length;
    messages.push({ role: "system", content });
  };
  const toolNames = options.tools.map((tool) => tool.spec.name).join(", ");

  /**
   * How often each call was refused with the same words, by the call as it was read: its
   * tool and its input with the keys in order. The tool is asked every time, because what
   * it was refused for may have been looked up since. A model that sends the same call and
   * gets the same no a third time is not going to change it, and every turn costs: the
   * next turn is its last, with no tools, like the last turn of any request.
   */
  const refusals = new Map<string, number>();
  let stuck = false;
  const refusedAgain = (call: LouToolCall, message: string): string => {
    const key = `${call.name} ${inOrder(call.input)} ${message}`;
    const times = (refusals.get(key) ?? 0) + 1;
    refusals.set(key, times);
    if (times >= LOU_SAME_REFUSAL_TIMES) stuck = true;
    return times > 1 ? `${message} ${SAME_AGAIN}` : message;
  };

  while (steps < maxSteps) {
    const left = deadline - Date.now();
    if (left <= 0) return ended("out_of_time", null);

    const last = steps + 1 === maxSteps || added >= LOU_CONVERSATION_CHARS || stuck;
    const request: LouRequest = {
      // A copy: what a turn was asked does not change when the conversation grows.
      messages: last ? [...messages, { role: "system", content: LAST_TURN }] : [...messages],
      tools: last ? [] : options.tools.map((tool) => tool.spec),
      maxTokens: options.maxTokens,
      timeoutMs: Math.min(options.timeoutMs, left),
    };
    // Asked only when the most this turn could cost still fits under the ceiling.
    const most = charged(options.worstTurnCents(request), Number.POSITIVE_INFINITY);
    if (!(costCents + most <= ceiling)) return ended("out_of_budget", null);
    if (options.onHold) {
      try {
        await before(deadline, options.onHold(costCents + most));
      } catch {
        // Whoever keeps it could not be told. Then all that was taken stays held, which is the safe way to be wrong.
      }
    }
    steps += 1;

    let turn: LouTurn;
    try {
      const given = await before(deadline, options.ask(request));
      if (given === LATE) {
        // Nobody knows what a turn that is still being written will cost.
        costCents += most;
        return ended("out_of_time", null);
      }
      turn = given;
    } catch (error) {
      costCents += spentBy(error, most);
      return ended("model_failed", null);
    }
    costCents += charged(turn.costCents, most);
    usage.in += turn.usage.in;
    usage.cachedIn += turn.usage.cachedIn;
    usage.out += turn.usage.out;
    added += turn.text?.length ?? 0;

    // On the last turn no tools were offered, so a call there is the model making one up.
    // A call to a tool that does not exist is not kept, and past four the rest are not
    // run and not kept: each one kept would need an answer.
    const real = last ? [] : turn.toolCalls.filter((call) => byName.has(call.name));
    const madeUp = last ? 0 : turn.toolCalls.length - real.length;
    const asked = real.slice(0, LOU_MAX_CALLS_PER_TURN);
    if (asked.length === 0) {
      messages.push({ role: "assistant", content: turn.text });
      if (madeUp === 0) {
        if (turn.text === null) return ended("model_failed", null);
        if (options.accept === undefined) return ended("answered", turn.text);
        let accepted: LouAccepted;
        try {
          accepted = await options.accept(turn.text);
        } catch {
          // An answer nobody could look at is not shown.
          return ended("not_shown", null);
        }
        if (accepted.ok) return ended("answered", accepted.text);
        if (last || rewrites >= LOU_MAX_REWRITES) return ended("not_shown", null);
        rewrites += 1;
        note([REWRITE, ...accepted.problems.slice(0, 6).map((problem) => `- ${problem}`)].join("\n"));
        continue;
      }
      // It meant to go on, with a tool that is not there. It is told, and a turn is gone.
      calls.push({ name: "unknown", ok: false });
      note(`There is no such tool. The tools are: ${toolNames}.`);
      continue;
    }

    // What a model passed to a tool stays in the conversation, so it is held to size too.
    const kept: { call: LouToolCall; tooLong: boolean }[] = [];
    for (const call of asked) {
      const size = call.input === null ? 0 : JSON.stringify(call.input).length;
      const tooLong = size > LOU_TOOL_INPUT_CHARS;
      // Its name and id are said twice: in the call and in the answer to it.
      added += Math.min(size, LOU_TOOL_INPUT_CHARS) + 2 * (call.id.length + call.name.length);
      kept.push({ call: tooLong ? { ...call, input: {} } : call, tooLong });
    }
    messages.push({ role: "assistant", content: turn.text, toolCalls: kept.map((entry) => entry.call) });

    // Every call that was kept gets an answer, also when the request stops part way:
    // a conversation with a question left open cannot be carried on.
    let stopped: LouOutcome | null = null;
    for (const { call, tooLong } of kept) {
      const tool = byName.get(call.name);
      if (stopped !== null) {
        give(call, { error: "Not run." });
        continue;
      }
      if (tool === undefined) {
        // Not reached: a call to no tool was not kept. Here so that every call is answered.
        give(call, { error: "There is no such tool." });
        continue;
      }
      if (call.input === null) {
        calls.push({ name: call.name, ok: false });
        give(call, { error: "The input was not valid JSON." });
        continue;
      }
      if (tooLong) {
        calls.push({ name: call.name, ok: false });
        give(call, { error: "The input was too long. Ask for less at once." });
        continue;
      }
      if (Date.now() >= deadline) {
        stopped = "out_of_time";
        give(call, { error: "Not run." });
        continue;
      }
      try {
        const value = await before(deadline, tool.run(call.input, options.context));
        if (value === LATE) {
          calls.push({ name: call.name, ok: false });
          stopped = "out_of_time";
          give(call, { error: "That took too long." });
          continue;
        }
        calls.push({ name: call.name, ok: true });
        give(call, value);
      } catch (error) {
        calls.push({ name: call.name, ok: false });
        if (error instanceof LouToolRefusalError) {
          give(call, { error: refusedAgain(call, error.message) });
          continue;
        }
        if (error instanceof Error && louSteppedBack(error)) {
          stopped = "stepped_back";
          give(call, { error: "Not run." });
          continue;
        }
        options.onToolError?.(call.name, error);
        give(call, { error: "That did not work." });
      }
    }
    if (stopped !== null) return ended(stopped, null);
    if (madeUp > 0) {
      calls.push({ name: "unknown", ok: false });
      note(`There is no such tool. The tools are: ${toolNames}.`);
    }
    if (real.length > asked.length) {
      note(
        `You asked for ${real.length} things at once. Only the first ${asked.length} were run. Ask again for the rest, a few at a time.`,
      );
    }
  }
  // Every turn that is asked ends the request or goes round again, so this is a request
  // that was given no turn at all.
  return ended("out_of_turns", null);
}
