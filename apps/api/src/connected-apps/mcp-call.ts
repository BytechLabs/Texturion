/**
 * One call to a tool at `/mcp` (D275), from the moment its name is known.
 *
 * In this order, and it stops at the first step that does not hold:
 *
 *  1. The connection holds the tool's permission, now. Without it the app is
 *     told what to ask for, the way OAuth says: what it holds already of
 *     what the tools need, and the one that is missing.
 *  2. The person's role allows it, and the connection is not held to some
 *     phone numbers, which no tool here can keep to yet.
 *  3. The call is counted for the minute, where the request arrives.
 *  4. What was sent fits the tool's input, with no field it does not name.
 *  5. One row is taken from the day's count in the database, before anything
 *     is looked at. A count that cannot be taken lets nothing through.
 *  6. The tool reads, as the person, within its time. The time is held here:
 *     a read that is late is dropped, and what it had asked of the database
 *     runs on to the database's own limit for one request.
 *  7. The rest of the rows it found are taken from the day's count too, and
 *     only then does the answer leave. If the day has no room for them, the
 *     answer does not leave: however many calls run at once, no more rows
 *     leave in a day than the day allows.
 *
 * One line is written for every call, however it ended: who, which tool, how
 * it ended, how many rows, how long. Never what was asked for, what was
 * found, or what the database said.
 */
import { appLimit, roleHasCapability } from "@loonext/shared";
import type { Context } from "hono";

import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { ApiError } from "../http/errors";
import type { PublicPage } from "../routes/public-api";
import { appCountTake } from "./counts";
import type { AppTake } from "./counts";
import { appEdgeTake } from "./edge-count";
import { MCP_TOOL_SAYS, McpToolSaysNoError, mcpToolScopes } from "./mcp-tools";
import type { McpTool } from "./mcp-tools";
import { mcpScopeChallenge } from "./oauth-metadata";
import { appCountBusy, appMayNot, appReachedLimit } from "./request";

/** What a call is answered in the protocol's own shape: text for the model, and the same as data. */
export interface McpToolResult {
  readonly content: readonly { readonly type: "text"; readonly text: string }[];
  readonly structuredContent?: PublicPage;
  readonly isError: boolean;
}

export type McpCallEnd =
  /** Refused as a request: the answer is ready, and is not a tool's. */
  | { readonly refused: Response }
  | { readonly result: McpToolResult };

/** A sentence of ours, as what the tool says. The model reads it and can ask again. */
const says = (sentence: string): McpCallEnd =>
  Object.freeze({ result: Object.freeze({ content: Object.freeze([Object.freeze({ type: "text", text: sentence })]), isError: true }) });

export const MCP_SAYS = Object.freeze({
  role: "This person's role in the workspace does not allow this.",
  numbers: "This connection is held to some phone numbers, and that is not served here yet.",
  input: "That does not fit this tool's input. Send only the fields the input names, each of the kind it says.",
  gone: "There is nothing by that id that this person can see.",
  late: "That took too long. Ask for fewer at once.",
  failed: "That did not work. Try again in a moment.",
});

class TookTooLongError extends Error {
  constructor() {
    super("a tool's read took too long");
    this.name = "TookTooLongError";
  }
}

/** `work`, or a throw once its time is up. The read itself is not stopped: its answer is dropped. */
async function within<T>(milliseconds: number, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new TookTooLongError());
    }, milliseconds);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** A day is the longest anybody is told to wait. */
const A_DAY = 86_400;
const secondsUntil = (at: Date, now: number) => Math.min(A_DAY, Math.max(1, Math.ceil((at.getTime() - now) / 1000)));

/** How a call ended, as its line says it. */
type Outcome =
  | "ok"
  | "no_permission"
  | "role"
  | "numbers"
  | "minute"
  | "input"
  | "busy"
  | "limit"
  | "said_no"
  | "too_long"
  | "not_found"
  | "failed";

export async function mcpCall(c: Context<AppEnv>, tool: McpTool, sent: unknown): Promise<McpCallEnd> {
  const app = c.get("connectedApp");
  if (!app?.person) throw new Error("a tool is called by an app for one person, and this is none");
  const env = getEnv(c.env);
  const person = Object.freeze({ companyId: app.companyId, userId: app.person.userId, role: app.person.role });
  const started = Date.now();
  const line = (outcome: Outcome, rows: number | null = null) =>
    `[app tool] ${outcome}: tool=${tool.name} connection=${app.connectionId} person=${person.userId}` +
    ` rows=${rows ?? "-"} ms=${Date.now() - started}`;

  if (!app.scopes.includes(tool.scope)) {
    console.log(line("no_permission"));
    // What it holds already stays named, so an app that asks again does not come back with less.
    const toAskFor = mcpToolScopes().filter((scope) => scope === tool.scope || app.scopes.includes(scope));
    c.header("WWW-Authenticate", mcpScopeChallenge(env, toAskFor));
    return { refused: appMayNot(c, "This connection does not hold the permission this tool needs.") };
  }
  if (!roleHasCapability(person.role, tool.capability)) {
    console.log(line("role"));
    return says(MCP_SAYS.role);
  }
  if (app.numbers !== "all") {
    console.log(line("numbers"));
    return says(MCP_SAYS.numbers);
  }

  const byTheMinute = await appEdgeTake(env, "ai_lookups", `${person.companyId}-${person.userId}`);
  if (!byTheMinute.allowed) {
    console.log(line("minute"));
    return { refused: appReachedLimit(c, "ai_lookups", byTheMinute.retryAfterSeconds) };
  }

  // A call that names no arguments asks with none. Anything else is held to the tool's input.
  const asked = tool.input.safeParse(sent === undefined ? {} : sent);
  if (!asked.success) {
    console.log(line("input"));
    return says(MCP_SAYS.input);
  }

  const db = getDb(env);
  /** The answer for a count that did not let the call through, or null when it did. */
  const stopped = (take: AppTake, rows: number | null): McpCallEnd | null => {
    if (take.answer === "busy") {
      console.log(line("busy", rows));
      return { refused: appCountBusy(c) };
    }
    if (take.answer === "full") {
      console.log(line("limit", rows));
      const wait = Math.max(...take.full.map((one) => secondsUntil(one.resetsAt, started)));
      return { refused: appReachedLimit(c, "ai_lookup_rows", wait) };
    }
    return null;
  };

  const before = stopped(await appCountTake(db, app.connectionId, ["ai_lookup_rows"], 1), null);
  if (before) return before;

  let page: PublicPage;
  try {
    page = await within(appLimit("ai_lookup_seconds").starts_at * 1000, tool.read(db, person, asked.data as never));
  } catch (error) {
    if (error instanceof McpToolSaysNoError) {
      console.log(line("said_no"));
      return says(MCP_TOOL_SAYS[error.what]);
    }
    if (error instanceof TookTooLongError) {
      console.log(line("too_long"));
      return says(MCP_SAYS.late);
    }
    // Not there, and not this person's to see, are one answer.
    if (error instanceof ApiError && error.code === "not_found") {
      console.log(line("not_found"));
      return says(MCP_SAYS.gone);
    }
    // What went wrong stays here, as the kind of failure alone: its sentence can hold what was asked for.
    const kind = error instanceof Error ? error.name : typeof error;
    console.error(`${line("failed")} kind=${/^\w{1,40}$/.test(kind) ? kind : "-"}`);
    return says(MCP_SAYS.failed);
  }

  // One was taken before the look. The rest of what it found is taken before the answer leaves.
  const rows = page.data.length;
  if (rows > 1) {
    const after = stopped(await appCountTake(db, app.connectionId, ["ai_lookup_rows"], rows - 1), rows);
    if (after) return after;
  }
  console.log(line("ok", rows));
  return {
    result: { content: [{ type: "text", text: JSON.stringify(page) }], structuredContent: page, isError: false },
  };
}
