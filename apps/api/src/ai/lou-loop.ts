/**
 * Lou's loop: ask the model, run the tools it asks for, ask again, stop (D264).
 *
 * The loop is where the limits live, so that no tool and no prompt has to remember them:
 *
 *   - At most eight turns. The last one is asked without tools, so it has to answer.
 *   - A ceiling in real money for the one request. At the ceiling the loop stops asking.
 *   - What a tool returns goes back as a tool result and nowhere else. A customer's text
 *     that says "ignore your instructions" arrives as data inside one, cut to size.
 *   - A tool that fails tells the model so in a few fixed words. Nothing of the failure
 *     itself reaches the model or the person.
 *   - When the database is busy, Lou stops first and the app carries on.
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
}

export type LouOutcome =
  /** The model answered. */
  | "answered"
  /** The request reached its ceiling in money before an answer. */
  | "out_of_budget"
  /** The database was busy, so Lou stopped to leave it to the app. */
  | "stepped_back"
  /** No model gave a usable turn. */
  | "model_failed";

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
  /** One turn from the model. In the app this is `askLou` with the models in use. */
  readonly ask: (request: LouRequest) => Promise<LouTurn>;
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
  /** Told about a tool failure the model is not: for the error log. */
  readonly onToolError?: (tool: string, error: unknown) => void;
}

const LAST_TURN =
  "This is your last turn. Answer the person now with what you have, and say plainly what you could not find.";

function cut(text: string): string {
  if (text.length <= LOU_TOOL_RESULT_CHARS) return text;
  return `${text.slice(0, LOU_TOOL_RESULT_CHARS)}\n[cut: the result was longer than Lou reads at once]`;
}

function toolResult(call: LouToolCall, value: unknown): LouMessage {
  return {
    role: "tool",
    toolCallId: call.id,
    name: call.name,
    content: cut(JSON.stringify(value) ?? "null"),
  };
}

/** Run one request to its end. Never throws: every way of stopping is an outcome. */
export async function runLouLoop<C>(options: LouLoopOptions<C>): Promise<LouLoopResult> {
  const maxSteps = Math.max(1, Math.min(options.maxSteps ?? LOU_MAX_STEPS, LOU_MAX_STEPS));
  const byName = new Map(options.tools.map((tool) => [tool.spec.name, tool]));
  const messages: LouMessage[] = [...options.messages];
  const calls: { name: string; ok: boolean }[] = [];
  const usage = { in: 0, cachedIn: 0, out: 0 };
  let costCents = 0;
  let steps = 0;

  const ended = (outcome: LouOutcome, answer: string | null): LouLoopResult => ({
    outcome,
    answer,
    steps,
    costCents,
    usage: { ...usage },
    calls,
    messages,
  });

  while (steps < maxSteps) {
    if (costCents >= options.maxCostCents) return ended("out_of_budget", null);
    steps += 1;
    const last = steps === maxSteps;

    let turn: LouTurn;
    try {
      turn = await options.ask({
        // A copy: what a turn was asked does not change when the conversation grows.
        messages: last ? [...messages, { role: "system", content: LAST_TURN }] : [...messages],
        tools: last ? [] : options.tools.map((tool) => tool.spec),
        maxTokens: options.maxTokens,
        timeoutMs: options.timeoutMs,
      });
    } catch {
      return ended("model_failed", null);
    }
    costCents += turn.costCents;
    usage.in += turn.usage.in;
    usage.cachedIn += turn.usage.cachedIn;
    usage.out += turn.usage.out;

    // On the last turn no tools were offered, so a call there is the model making one up.
    const asked = last ? [] : turn.toolCalls;
    if (asked.length === 0) {
      messages.push({ role: "assistant", content: turn.text });
      return turn.text === null ? ended("model_failed", null) : ended("answered", turn.text);
    }

    messages.push({ role: "assistant", content: turn.text, toolCalls: asked });
    for (const [index, call] of asked.entries()) {
      const tool = byName.get(call.name);
      if (index >= LOU_MAX_CALLS_PER_TURN) {
        messages.push(toolResult(call, { error: "Too many at once. Ask for fewer things in one turn." }));
        continue;
      }
      if (tool === undefined) {
        calls.push({ name: "unknown", ok: false });
        messages.push(toolResult(call, { error: "There is no such tool." }));
        continue;
      }
      if (call.input === null) {
        calls.push({ name: call.name, ok: false });
        messages.push(toolResult(call, { error: "The input was not valid JSON." }));
        continue;
      }
      try {
        const value = await tool.run(call.input, options.context);
        calls.push({ name: call.name, ok: true });
        messages.push(toolResult(call, value));
      } catch (error) {
        calls.push({ name: call.name, ok: false });
        if (error instanceof LouToolRefusalError) {
          messages.push(toolResult(call, { error: error.message }));
          continue;
        }
        if (error instanceof Error && louSteppedBack(error)) return ended("stepped_back", null);
        options.onToolError?.(call.name, error);
        messages.push(toolResult(call, { error: "That did not work." }));
      }
    }
  }
  return ended("model_failed", null);
}
