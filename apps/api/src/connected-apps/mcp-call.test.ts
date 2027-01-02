/**
 * A call to a tool, through the address itself: the real door, the real
 * reads, and a stubbed database that records what it was asked.
 */
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { appLimit } from "@loonext/shared";

import { SAMPLE_PERSON_APP } from "../../../../packages/shared/src/registered-apps-sample";
import type { AppEnv } from "../context";
import { endpoint, makeHarness } from "../test/billing-support";
import type { StubCall, StubEndpoint } from "../test/billing-support";
import { completeEnv, stubFetch } from "../test/support";
import { mcpRoutes } from "./mcp";
import { MCP_SAYS, mcpCall } from "./mcp-call";
import { MCP_TOOL_SAYS, MCP_TOOLS, McpToolSaysNoError, mcpToolShown } from "./mcp-tools";
import type { McpTool } from "./mcp-tools";
import { APP_COUNT_BUSY_RETRY_AFTER_SECONDS } from "./request";
import { appTokenKeyring, mintAppToken } from "./token";

vi.mock("../../../../packages/shared/data/registered-apps.json", async () => {
  const sample = await import("../../../../packages/shared/src/registered-apps-sample");
  // The sample app, listed here as one that may hold each read a tool needs.
  const assistant = {
    ...structuredClone(sample.SAMPLE_PERSON_APP),
    largest_scopes: ["conversations:read", "messages:read", "contacts:read", "tasks:read"],
  };
  return { default: [assistant, structuredClone(sample.SAMPLE_BOT)] };
});

const spelled = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
/** A made-up value of the right shape, built here so no file holds one. */
const sample = (seed: number) => spelled(Uint8Array.from({ length: 32 }, (_, index) => (seed * 31 + index * 7) % 256));

const settings = { APP_TOKEN_CHECK_KEYS: JSON.stringify({ "1": sample(1) }), APP_TOKEN_CHECK_ACTIVE_KEY: "1" };
const env = { ...completeEnv(), ...settings };
const keyring = appTokenKeyring(settings)!;

const CONNECTION = "c0000000-0000-4000-8000-00000000000c";
const COMPANY = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const PERSON = "11111111-0000-4000-8000-000000000011";
const MEMBER = "22222222-0000-4000-8000-000000000022";
const CONVERSATION = "dddddddd-1111-4222-8333-444444444444";
const HIDDEN = "99999999-1111-4222-8333-444444444444";
const LATER = "2099-01-02T05:00:00.000Z";
/** Words only a customer wrote, to look for where they must not be. */
const THEIR_WORDS = "the boiler is out again";

const ALL = ["conversations:read", "messages:read", "contacts:read", "tasks:read"];

const HOLDER = /\/rest\/v1\/rpc\/app_token_holder/;
const AUTHORIZE = /\/rest\/v1\/rpc\/api_authorize_request/;
const TAKE = /\/rest\/v1\/rpc\/app_count_take/;
const LEVELS = /\/rest\/v1\/rpc\/member_number_levels/;
const LIST = /\/rest\/v1\/rpc\/api_list_conversations/;
const CONTACTS = /\/rest\/v1\/contacts\?/;
const CONVERSATIONS = /\/rest\/v1\/conversations\?/;
const MESSAGES = /\/rest\/v1\/messages\?/;
const TASKS = /\/rest\/v1\/tasks\?/;
/** Everything but the door's two questions and the day's count: the workspace's own records. */
const RECORDS = /\/rest\/v1\/(?!rpc\/(app_token_holder|api_authorize_request|app_count_take))/;
/** How much each take of the day's count asked for, in the order they came. */
const taken = (at: { harness: { callsTo(method: string, pattern: RegExp): StubCall[] } }) =>
  at.harness.callsTo("POST", TAKE).map((one) => (one.json() as { p_amount: number }).p_amount);
/** A day's count that takes the one before the look, and answers `later` to the rest after it. */
const firstThen = (later: () => unknown) => {
  let asked = 0;
  return () => {
    asked += 1;
    return asked === 1 ? day() : later();
  };
};
/** The line a call writes, with its time left out. */
const lines = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map(([text]) => (text as string).replace(/ ms=\d+/, ""));
const lineOf = (outcome: string, name: string, found: number | null = null) =>
  `[app tool] ${outcome}: tool=${name} connection=${CONNECTION} person=${PERSON} rows=${found ?? "-"}`;

const day = (over: object = {}) => [
  { limit_id: "ai_lookup_rows", allowed: 2000, used: 1, resets_at: LATER, refused: false, ...over },
];

const rows = (count: number, extra: object = {}) =>
  Array.from({ length: count }, (_, index) => ({
    id: `aaaaaaaa-0000-4000-8000-${String(index).padStart(12, "0")}`,
    created_at: `2026-05-01T12:00:${String(index).padStart(2, "0")}.000Z`,
    ...extra,
  }));

interface World {
  scopes?: string[];
  role?: string;
  numbers?: string[] | null;
  take?: StubEndpoint["handler"];
  records?: StubEndpoint[];
  /** What the counter for the minute answers to a key. */
  minute?: (key: string) => unknown;
}

function world(given: World = {}) {
  const minute = vi.fn(async ({ key }: { key: string }) => (given.minute ? given.minute(key) : { success: true }));
  const endpoints: StubEndpoint[] = [
    endpoint("POST", HOLDER, () => [
      {
        connection_id: CONNECTION,
        company_id: COMPANY,
        registered_app: SAMPLE_PERSON_APP.id,
        company_app_id: null,
        person_id: PERSON,
        scopes: given.scopes ?? ALL,
        all_numbers: given.numbers === undefined || given.numbers === null,
        paused: false,
        switched_off: false,
        kind: "access",
        number_ids: given.numbers ?? null,
      },
    ]),
    endpoint("POST", AUTHORIZE, () => ({ member: { role: given.role ?? "owner", member_id: MEMBER } })),
    endpoint("POST", TAKE, given.take ?? (() => day())),
    ...(given.records ?? []),
    endpoint("GET", /\/rest\/v1\/task_(tags|series|assignees)/, () => []),
  ];
  const harness = makeHarness(endpoints);
  stubFetch(harness.route);
  return { harness, minute, bindings: { APP_COUNT_60_PER_MINUTE: { limit: minute } } };
}

type Way = "new" | "older";
const WAYS: Way[] = ["new", "older"];
const MODERN = "2026-07-28";
const META = "_meta";
const GOOD_META = {
  "io.modelcontextprotocol/protocolVersion": MODERN,
  "io.modelcontextprotocol/clientCapabilities": {},
};

async function send(
  at: ReturnType<typeof world>,
  way: Way,
  method: string,
  params: Record<string, unknown> | undefined,
  id: number | null = 1,
) {
  const { token } = await mintAppToken(keyring, "access");
  const name: Record<string, string> = typeof params?.name === "string" ? { "Mcp-Name": params.name } : {};
  const headers: Record<string, string> =
    way === "new"
      ? { "MCP-Protocol-Version": MODERN, "Mcp-Method": method, ...name }
      : { "MCP-Protocol-Version": "2025-11-25" };
  const body = {
    jsonrpc: "2.0",
    ...(id === null ? {} : { id }),
    method,
    ...(way === "new" ? { params: { ...params, [META]: GOOD_META } } : (params ? { params } : {})),
  };
  return mcpRoutes.request(
    "http://localhost/mcp",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    },
    { ...env, ...at.bindings },
  );
}

const call = (at: ReturnType<typeof world>, name: string, sent?: unknown, way: Way = "new") =>
  send(at, way, "tools/call", { name, ...(sent === undefined ? {} : { arguments: sent }) });

interface Result {
  content: { type: string; text: string }[];
  structuredContent?: { data: Record<string, unknown>[]; limit: number; next_cursor: string | null };
  isError: boolean;
}
const resultOf = async (response: Response) => (await response.json<{ result: Result }>()).result;
/** A sentence of ours as the whole of what a tool answered. */
const said = (sentence: string) => ({ content: [{ type: "text", text: sentence }], isError: true });
/** The same through the address, where the new way adds its own two fields around it. */
async function saysOnly(response: Response, sentence: string) {
  const result = await resultOf(response);
  expect(result).toMatchObject(said(sentence));
  expect(result.content).toHaveLength(1);
  expect(result).not.toHaveProperty("structuredContent");
}

/** What each tool needs in the database to answer, and the least it must be sent. */
const READS: Record<string, { sent: Record<string, unknown>; records: (found: number) => StubEndpoint[]; table: RegExp }> = {
  find_customers: {
    sent: {},
    records: (found) => [endpoint("GET", CONTACTS, () => rows(found, { phone_e164: "+14165550100" }))],
    table: CONTACTS,
  },
  list_conversations: {
    sent: {},
    records: (found) => [
      endpoint("POST", LEVELS, () => []),
      endpoint("POST", LIST, () => rows(found, { last_message_at: "2026-05-01T12:00:00.000Z" })),
    ],
    table: LIST,
  },
  read_conversation: {
    sent: { conversation_id: CONVERSATION },
    records: (found) => [
      endpoint("POST", LEVELS, () => []),
      endpoint("GET", CONVERSATIONS, () => [{ id: CONVERSATION, phone_number_id: null }]),
      endpoint("GET", MESSAGES, () => rows(found, { direction: "inbound", body: THEIR_WORDS })),
    ],
    table: MESSAGES,
  },
  list_tasks: {
    sent: {},
    records: (found) => [endpoint("POST", LEVELS, () => []), endpoint("GET", TASKS, () => rows(found, { title: THEIR_WORDS }))],
    table: TASKS,
  },
};
const isFields = (sent: unknown): sent is Record<string, unknown> =>
  sent !== null && typeof sent === "object" && !Array.isArray(sent);
const NAMES = MCP_TOOLS.map((tool) => tool.name);
const EACH = NAMES.flatMap((name) => WAYS.map((way) => [name, way] as const));

let logged: ReturnType<typeof vi.spyOn>;
let failed: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  logged = vi.spyOn(console, "log").mockImplementation(() => {});
  failed = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("what a call says in words of ours", () => {
  it("is one of these sentences, which name nobody and nothing found", () => {
    expect(MCP_SAYS).toEqual({
      role: "This person's role in the workspace does not allow this.",
      numbers: "This connection is held to some phone numbers, and that is not served here yet.",
      input: "That does not fit this tool's input. Send only the fields the input names, each of the kind it says.",
      gone: "There is nothing by that id that this person can see.",
      late: "That took too long. Ask for fewer at once.",
      failed: "That did not work. Try again in a moment.",
    });
    expect(Object.isFrozen(MCP_SAYS)).toBe(true);
  });
});

describe("the list of tools an app is shown", () => {
  it.each(WAYS)("is every tool for a connection that holds every permission (the %s way)", async (way) => {
    const response = await send(world(), way, "tools/list", undefined);
    const { result } = await response.json<{ result: { tools: unknown[] } }>();
    expect(result.tools).toEqual(MCP_TOOLS.map((tool) => mcpToolShown(tool)));
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it.each(EACH)("holds %s only for a connection that holds its permission (the %s way)", async (name, way) => {
    const tool = MCP_TOOLS.find((one) => one.name === name)!;
    const without = await send(world({ scopes: ALL.filter((scope) => scope !== tool.scope) }), way, "tools/list", undefined);
    const shown = (await without.json<{ result: { tools: { name: string }[] } }>()).result.tools.map((one) => one.name);
    expect(shown).toEqual(NAMES.filter((one) => one !== name));
  });

  it.each(WAYS)("is empty for a person whose role may not read conversations (the %s way)", async (way) => {
    const response = await send(world({ role: "bookkeeper" }), way, "tools/list", undefined);
    await expect(response.json()).resolves.toMatchObject({ result: { tools: [] } });
  });

  it.each(WAYS)("is empty for a connection held to some phone numbers, which no tool can keep to yet (the %s way)", async (way) => {
    for (const numbers of [[HIDDEN], []]) {
      const response = await send(world({ numbers }), way, "tools/list", undefined);
      await expect(response.json()).resolves.toMatchObject({ result: { tools: [] } });
    }
  });

  it("asks nothing of the workspace's records and counts nothing for the day", async () => {
    const at = world();
    await send(at, "new", "tools/list", undefined);
    expect(at.harness.callsTo("POST", TAKE)).toEqual([]);
    expect(at.harness.calls.filter((one) => RECORDS.test(one.url.href))).toEqual([]);
  });
});

describe("a call that finds rows", () => {
  it.each(EACH)("%s answers its page as data, and the same as text (the %s way)", async (name, way) => {
    const at = world({ records: READS[name].records(3) });
    const response = await call(at, name, READS[name].sent, way);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = await response.json<{ id: number; result: Result & Record<string, unknown> }>();
    expect(body.id).toBe(1);
    const { result } = body;
    expect(result.isError).toBe(false);
    expect(result.structuredContent!.data).toHaveLength(3);
    expect(result.structuredContent!.limit).toBe(25);
    expect(result.structuredContent!.next_cursor).toBeNull();
    expect(result.content).toEqual([{ type: "text", text: JSON.stringify(result.structuredContent) }]);
    expect(Object.keys(result).toSorted()).toEqual(
      way === "new"
        ? ["_meta", "content", "isError", "resultType", "structuredContent"]
        : ["content", "isError", "structuredContent"],
    );
    expect(result.resultType).toBe(way === "new" ? "complete" : undefined);
  });

  it.each(NAMES)("%s takes one from the day before it looks, and the rest before it answers", async (name) => {
    const at = world({ records: READS[name].records(3) });
    await call(at, name, READS[name].sent);
    const order = at.harness.calls.map((one) => one.url.pathname);
    const first = order.indexOf("/rest/v1/rpc/app_count_take");
    const last = order.lastIndexOf("/rest/v1/rpc/app_count_take");
    const read = at.harness.calls.findIndex((one) => READS[name].table.test(one.url.href));
    const firstRecord = at.harness.calls.findIndex((one) => RECORDS.test(one.url.href));
    expect(first).toBeGreaterThan(-1);
    expect(first).toBeLessThan(firstRecord);
    expect(read).toBeLessThan(last);
    expect(last).toBe(order.length - 1);
    expect(at.harness.callsTo("POST", TAKE).map((one) => one.json())).toEqual([
      { p_connection_id: CONNECTION, p_limit_ids: ["ai_lookup_rows"], p_amount: 1 },
      { p_connection_id: CONNECTION, p_limit_ids: ["ai_lookup_rows"], p_amount: 2 },
    ]);
  });

  it.each([0, 1])("takes nothing more from the day when it found %i", async (found) => {
    const at = world({ records: READS.find_customers.records(found) });
    const result = await resultOf(await call(at, "find_customers", {}));
    expect(result.structuredContent!.data).toHaveLength(found);
    expect(taken(at)).toEqual([1]);
  });

  it("answers at most the 50 the list of limits allows, and takes all 50 from the day", async () => {
    const at = world({ records: READS.find_customers.records(51) });
    const result = await resultOf(await call(at, "find_customers", { limit: 50 }));
    expect(result.structuredContent!.data).toHaveLength(50);
    expect(result.structuredContent!.next_cursor).toEqual(expect.any(String));
    expect(taken(at)).toEqual([1, 49]);
  });

  it("counts the minute for the person in the workspace, whichever app of theirs asks", async () => {
    const at = world({ records: READS.find_customers.records(1) });
    await call(at, "find_customers", {});
    const keys = at.minute.mock.calls.map(([asked]) => asked.key);
    expect(keys.filter((key) => key.startsWith("ai_lookups:"))).toEqual([`ai_lookups:${COMPANY}-${PERSON}`]);
  });

  it("reads as the person: the workspace, the person, and the phone numbers hidden from them", async () => {
    const at = world({
      role: "member",
      records: [
        endpoint("POST", LEVELS, () => [{ phone_number_id: HIDDEN, level: "none" }]),
        endpoint("POST", LIST, () => rows(1, { last_message_at: "2026-05-01T12:00:00.000Z" })),
        endpoint("GET", TASKS, () => rows(1)),
      ],
    });
    await call(at, "list_conversations", { status: "open" });
    const [levels] = at.harness.callsTo("POST", LEVELS);
    expect(levels.json()).toEqual({ p_user_id: PERSON, p_company_id: COMPANY });
    const [list] = at.harness.callsTo("POST", LIST);
    expect(list.json()).toMatchObject({
      p_company_id: COMPANY,
      p_user_id: PERSON,
      p_status: "open",
      p_hidden_number_ids: [HIDDEN],
    });

    await call(at, "list_tasks", {});
    const [tasks] = at.harness.callsTo("GET", TASKS);
    expect(tasks.url.searchParams.get("company_id")).toBe(`eq.${COMPANY}`);
    expect(tasks.url.searchParams.get("hidden_line.phone_number_id")).toBe(`in.(${HIDDEN})`);
    expect(tasks.url.searchParams.get("hidden_line")).toBe("is.null");
  });

  it("reads a conversation's texts in and out, within the workspace, and not the crew's notes", async () => {
    const at = world({ records: READS.read_conversation.records(2) });
    const result = await resultOf(await call(at, "read_conversation", { conversation_id: CONVERSATION, limit: 2 }));
    expect(result.structuredContent!.data.map((one) => one.body)).toEqual([THEIR_WORDS, THEIR_WORDS]);
    const [messages] = at.harness.callsTo("GET", MESSAGES);
    expect(messages.url.searchParams.get("company_id")).toBe(`eq.${COMPANY}`);
    expect(messages.url.searchParams.get("conversation_id")).toBe(`eq.${CONVERSATION}`);
    expect(messages.url.searchParams.get("direction")).toBe("in.(inbound,outbound)");
    expect(messages.url.searchParams.get("limit")).toBe("3");
  });

  it("writes one line: who, which tool, how it ended, how many rows, how long, and nothing that was asked or found", async () => {
    const at = world({ records: READS.read_conversation.records(2) });
    await call(at, "read_conversation", { conversation_id: CONVERSATION });
    expect(logged).toHaveBeenCalledOnce();
    const [line] = logged.mock.calls[0] as [string];
    expect(line).toMatch(
      new RegExp(`^\\[app tool\\] ok: tool=read_conversation connection=${CONNECTION} person=${PERSON} rows=2 ms=\\d+$`),
    );
    expect(line).not.toContain(CONVERSATION);
    expect(line).not.toContain(THEIR_WORDS);
    expect(failed).not.toHaveBeenCalled();
  });

  it("runs with no arguments named, for a tool that needs none", async () => {
    const at = world({ records: READS.find_customers.records(1) });
    const result = await resultOf(await call(at, "find_customers"));
    expect(result.isError).toBe(false);
  });
});

describe("what the reads under the tools ask the database for", () => {
  const CONTACT = "eeeeeeee-1111-4222-8333-444444444444";

  it("is these fields of a customer, and no others", async () => {
    const at = world({ records: READS.find_customers.records(1) });
    await call(at, "find_customers", {});
    const [asked] = at.harness.callsTo("GET", CONTACTS);
    expect(asked.url.searchParams.get("select")).toBe(
      "id,phone_e164,name,email,business_name,address,notes,created_at,updated_at,contact_tags(tags(name))",
    );
    expect(asked.url.searchParams.get("company_id")).toBe(`eq.${COMPANY}`);
    expect(asked.url.searchParams.get("deleted_at")).toBe("is.null");
    expect(asked.url.searchParams.get("merged_into")).toBe("is.null");
  });

  it("is these fields of a text, and no others", async () => {
    const at = world({ records: READS.read_conversation.records(1) });
    await call(at, "read_conversation", { conversation_id: CONVERSATION });
    const [asked] = at.harness.callsTo("GET", MESSAGES);
    expect(asked.url.searchParams.get("select")).toBe("id,conversation_id,direction,body,status,created_at");
    expect(asked.url.searchParams.get("deleted_at")).toBe("is.null");
  });

  it("is these fields of a task, and no others", async () => {
    const at = world({ records: READS.list_tasks.records(1) });
    await call(at, "list_tasks", {});
    const [asked] = at.harness.callsTo("GET", TASKS);
    expect(asked.url.searchParams.get("select")).toBe(
      "id,number,message_id,source_call_id,conversation_id,contact_id,title,description,due_at,due_on,due_time_set," +
        "assigned_user_id,created_at,priority,series_id",
    );
    expect(asked.url.searchParams.get("company_id")).toBe(`eq.${COMPANY}`);
    expect(asked.url.searchParams.get("deleted_at")).toBe("is.null");
  });

  it("is one customer's tasks within the workspace, and never on a number hidden from the person", async () => {
    const at = world({
      role: "member",
      records: [endpoint("POST", LEVELS, () => [{ phone_number_id: HIDDEN, level: "none" }]), endpoint("GET", TASKS, () => rows(1))],
    });
    await call(at, "list_tasks", { contact_id: CONTACT });
    const query = at.harness.callsTo("GET", TASKS)[0].url.searchParams;
    expect(query.get("company_id")).toBe(`eq.${COMPANY}`);
    expect(query.get("conversations.company_id")).toBe(`eq.${COMPANY}`);
    expect(query.get("conversations.contact_id")).toBe(`eq.${CONTACT}`);
    expect(query.get("conversations.deleted_at")).toBe("is.null");
    expect(query.get("conversations.or")).toBe(`(phone_number_id.is.null,phone_number_id.not.in.(${HIDDEN}))`);
    expect(query.get("or")).toBe(`(contact_id.eq.${CONTACT},conversations.not.is.null)`);
    expect(query.get("hidden_line.phone_number_id")).toBe(`in.(${HIDDEN})`);
  });

  it("is the list of conversations with exactly this asked of it: no spam, and nothing a person did not ask for", async () => {
    const at = world({ records: READS.list_conversations.records(1) });
    await call(at, "list_conversations", { limit: 7 });
    const [asked] = at.harness.callsTo("POST", LIST);
    expect(asked.json()).toEqual({
      p_company_id: COMPANY,
      p_user_id: PERSON,
      p_limit: 8,
      p_status: null,
      p_assigned_user_id: null,
      p_tag_id: null,
      p_is_spam: false,
      p_unread: false,
      p_q: null,
      p_cursor_ts: null,
      p_cursor_id: null,
      p_pinned: null,
      p_hidden_number_ids: null,
      p_snoozed: "all",
      p_awaiting: null,
    });
  });

  it("lets a person who may only leave notes on a number read its conversation", async () => {
    const at = world({
      role: "member",
      records: [
        endpoint("POST", LEVELS, () => [
          { phone_number_id: HIDDEN, level: "none" },
          { phone_number_id: "77777777-1111-4222-8333-444444444444", level: "note" },
        ]),
        endpoint("GET", CONVERSATIONS, (asked) =>
          asked.url.searchParams.get("select") === "phone_number_id"
            ? [{ phone_number_id: "77777777-1111-4222-8333-444444444444" }]
            : [{ id: CONVERSATION }],
        ),
        endpoint("GET", MESSAGES, () => rows(1, { body: THEIR_WORDS })),
      ],
    });
    const result = await resultOf(await call(at, "read_conversation", { conversation_id: CONVERSATION }));
    expect(result.isError).toBe(false);
    expect(result.structuredContent!.data).toHaveLength(1);
  });
});

describe("a connection that does not hold the tool's permission", () => {
  it.each(EACH)("is told what to ask for, and %s looks at nothing (the %s way)", async (name, way) => {
    const tool = MCP_TOOLS.find((one) => one.name === name)!;
    const at = world({ scopes: ALL.filter((scope) => scope !== tool.scope), records: READS[name].records(3) });
    const response = await call(at, name, READS[name].sent, way);
    expect(response.status).toBe(403);
    expect(response.headers.get("WWW-Authenticate")).toBe(
      `Bearer error="insufficient_scope", scope="${ALL.join(" ")}", ` +
        `resource_metadata="${env.API_ORIGIN}/.well-known/oauth-protected-resource/mcp"`,
    );
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      error: { code: "forbidden", message: "This connection does not hold the permission this tool needs." },
    });
    expect(at.harness.callsTo("POST", TAKE)).toEqual([]);
    expect(at.harness.calls.filter((one) => RECORDS.test(one.url.href))).toEqual([]);
    expect(at.minute.mock.calls.filter(([asked]) => asked.key.startsWith("ai_lookups:"))).toEqual([]);
    expect(lines(logged)).toEqual([lineOf("no_permission", name)]);
  });

  it.each([
    [["tasks:read"], "contacts:read tasks:read"],
    [["tasks:read", "conversations:read"], "conversations:read contacts:read tasks:read"],
    [[], "contacts:read"],
  ])("is told to ask for what it holds of the tools' permissions and the one it lacks: %j", async (scopes, asked) => {
    const response = await call(world({ scopes }), "find_customers", {});
    expect(response.status).toBe(403);
    expect(response.headers.get("WWW-Authenticate")).toContain(`scope="${asked}", `);
  });

  it("is told so before anything about the person's role", async () => {
    const response = await call(world({ scopes: ["tasks:read"], role: "bookkeeper" }), "find_customers", {});
    expect(response.status).toBe(403);
  });
});

describe("a call that may not look", () => {
  /** Nothing of the day was taken, nothing was read, and one line says why. */
  const looksAtNothing = (at: ReturnType<typeof world>, outcome: string, name: string, times = 1) => {
    expect(taken(at)).toEqual([]);
    expect(at.harness.calls.filter((one) => RECORDS.test(one.url.href))).toEqual([]);
    expect(lines(logged)).toEqual(Array.from({ length: times }, () => lineOf(outcome, name)));
  };

  it.each(EACH)("%s says so to a person whose role may not read conversations (the %s way)", async (name, way) => {
    const at = world({ role: "bookkeeper", records: READS[name].records(3) });
    const response = await call(at, name, READS[name].sent, way);
    expect(response.status).toBe(200);
    await saysOnly(response, MCP_SAYS.role);
    looksAtNothing(at, "role", name);
    expect(at.minute.mock.calls.filter(([asked]) => asked.key.startsWith("ai_lookups:"))).toEqual([]);
  });

  it.each(EACH)("%s says so for a connection held to some phone numbers (the %s way)", async (name, way) => {
    const at = world({ numbers: [HIDDEN], records: READS[name].records(3) });
    const response = await call(at, name, READS[name].sent, way);
    expect(response.status).toBe(200);
    await saysOnly(response, MCP_SAYS.numbers);
    looksAtNothing(at, "numbers", name);
  });

  it("says so for a connection held to no phone number at all", async () => {
    const at = world({ numbers: [], records: READS.list_tasks.records(3) });
    const response = await call(at, "list_tasks", {});
    expect(response.status).toBe(200);
    await saysOnly(response, MCP_SAYS.numbers);
    looksAtNothing(at, "numbers", "list_tasks");
  });

  it.each(
    NAMES.flatMap((name) =>
      (
        [
          ["a field nobody named", { company_id: COMPANY }],
          ["a row too many", { limit: 51 }],
          ["no arguments at all, as nothing", null],
          ["a list", []],
          ["text", "everything"],
        ] as const
      ).map(([what, extra]) => [name, what, extra] as const),
    ),
  )("%s says what it was sent does not fit: %s", async (name, _what, extra) => {
    const at = world({ records: READS[name].records(3) });
    const sent = isFields(extra) ? { ...READS[name].sent, ...extra } : extra;
    const response = await call(at, name, sent);
    expect(response.status).toBe(200);
    await saysOnly(response, MCP_SAYS.input);
    looksAtNothing(at, "input", name);
  });

  it("says a conversation must be named, and never reads one it was not asked for", async () => {
    const at = world({ records: READS.read_conversation.records(3) });
    await saysOnly(await call(at, "read_conversation"), MCP_SAYS.input);
    await saysOnly(await call(at, "read_conversation", { conversation_id: "sample" }), MCP_SAYS.input);
    looksAtNothing(at, "input", "read_conversation", 2);
    expect(at.harness.callsTo("GET", MESSAGES)).toEqual([]);
  });

  it("never repeats what it was sent", async () => {
    const at = world();
    const response = await call(at, "find_customers", { [THEIR_WORDS]: THEIR_WORDS });
    await expect(response.text()).resolves.not.toContain(THEIR_WORDS);
  });
});

describe("the minute's limit", () => {
  const full = (key: string) => ({ success: !key.startsWith("ai_lookups:") });

  it.each(EACH)("stops %s before anything is looked at (the %s way)", async (name, way) => {
    const at = world({ minute: full, records: READS[name].records(3) });
    const response = await call(at, name, READS[name].sent, way);
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      error: { code: "rate_limited", message: "This app reached a limit (ai_lookups). Retry-After says when it starts again." },
    });
    expect(at.harness.callsTo("POST", TAKE)).toEqual([]);
    expect(at.harness.calls.filter((one) => RECORDS.test(one.url.href))).toEqual([]);
    expect(lines(logged)).toEqual([lineOf("minute", name)]);
  });

  it("counts a call whose arguments do not fit too", async () => {
    const at = world({ minute: full });
    expect((await call(at, "find_customers", { limit: 0 })).status).toBe(429);
  });

  it.each([
    ["no answer", undefined],
    ["nothing", null],
    ["a yes that is text", { success: "true" }],
    ["an empty answer", {}],
  ])("takes %s from the counter for a no", async (_what, answer) => {
    const at = world({ minute: (key) => (key.startsWith("ai_lookups:") ? answer : { success: true }) });
    expect((await call(at, "find_customers", {})).status).toBe(429);
    expect(at.harness.callsTo("POST", TAKE)).toEqual([]);
  });
});

describe("the day's limit", () => {
  it.each(EACH)("stops %s when the day is full, and says when it starts again (the %s way)", async (name, way) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-02T12:00:00.000Z"));
    const at = world({
      take: () => day({ used: 2000, refused: true, resets_at: "2027-01-02T13:00:00.500Z" }),
      records: READS[name].records(3),
    });
    const response = await call(at, name, READS[name].sent, way);
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("3601");
    await expect(response.json()).resolves.toEqual({
      error: {
        code: "rate_limited",
        message: "This app reached a limit (ai_lookup_rows). Retry-After says when it starts again.",
      },
    });
    expect(at.harness.calls.filter((one) => RECORDS.test(one.url.href))).toEqual([]);
    expect(taken(at)).toEqual([1]);
    expect(logged.mock.calls).toEqual([
      [`[app tool] limit: tool=${name} connection=${CONNECTION} person=${PERSON} rows=- ms=0`],
    ]);
  });

  it("says a day at the most, whatever the count says of when it starts again", async () => {
    const at = world({ take: () => day({ used: 2000, refused: true, resets_at: LATER }) });
    expect((await call(at, "find_customers", {})).headers.get("Retry-After")).toBe("86400");
  });

  it("says one second, never none or less, for a day that should have started again already", async () => {
    const at = world({ take: () => day({ used: 2000, refused: true, resets_at: "2020-01-01T00:00:00.000Z" }) });
    expect((await call(at, "find_customers", {})).headers.get("Retry-After")).toBe("1");
  });

  it.each(["55P03", "57014"])("lets nothing through when the count could not be taken in time (%s)", async (code) => {
    const at = world({
      take: () => Response.json({ code, message: "sample" }, { status: 500 }),
      records: READS.find_customers.records(3),
    });
    const response = await call(at, "find_customers", {});
    expect(response.status).toBe(503);
    expect(response.headers.get("Retry-After")).toBe(String(APP_COUNT_BUSY_RETRY_AFTER_SECONDS));
    expect(at.harness.calls.filter((one) => RECORDS.test(one.url.href))).toEqual([]);
    expect(logged.mock.calls).toEqual([
      [expect.stringMatching(/^\[app tool\] busy: tool=find_customers connection=\S+ person=\S+ rows=- ms=\d+$/)],
    ]);
  });

  it.each([
    ["an answer for another limit", () => day({ limit_id: "app_record_changes" })],
    ["no row", () => []],
    ["a failure", () => Response.json({ code: "42883", message: "sample" }, { status: 500 })],
    ["a row that does not say whether it was refused", () => day({ refused: null })],
  ])("looks at nothing when the count answers %s", async (_what, take) => {
    const at = world({ take, records: READS.find_customers.records(3) });
    const response = await call(at, "find_customers", {});
    expect(response.status).toBe(500);
    expect(at.harness.calls.filter((one) => RECORDS.test(one.url.href))).toEqual([]);
  });

  it.each(EACH)("%s does not answer when the day has no room for what it found (the %s way)", async (name, way) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-02T12:00:00.000Z"));
    const full = () => day({ used: 1999, refused: true, resets_at: "2027-01-02T12:10:00.000Z" });
    const at = world({ take: firstThen(full), records: READS[name].records(3) });
    const response = await call(at, name, READS[name].sent, way);
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("600");
    const body = await response.text();
    expect(body).not.toContain(THEIR_WORDS);
    expect(JSON.parse(body)).toEqual({
      error: {
        code: "rate_limited",
        message: "This app reached a limit (ai_lookup_rows). Retry-After says when it starts again.",
      },
    });
    expect(taken(at)).toEqual([1, 2]);
    expect(lines(logged)).toEqual([lineOf("limit", name, 3)]);
  });

  it.each(["55P03", "57014"])("does not answer when what it found could not be taken from the day in time (%s)", async (code) => {
    const at = world({
      take: firstThen(() => Response.json({ code, message: "sample" }, { status: 500 })),
      records: READS.read_conversation.records(3),
    });
    const response = await call(at, "read_conversation", { conversation_id: CONVERSATION });
    expect(response.status).toBe(503);
    expect(response.headers.get("Retry-After")).toBe(String(APP_COUNT_BUSY_RETRY_AFTER_SECONDS));
    await expect(response.text()).resolves.not.toContain(THEIR_WORDS);
    expect(lines(logged)).toEqual([lineOf("busy", "read_conversation", 3)]);
  });

  it.each([
    ["no row", () => []],
    ["an answer for another limit", () => day({ limit_id: "app_record_changes" })],
    ["a failure", () => Response.json({ code: "42883", message: "sample" }, { status: 500 })],
  ])("does not answer when taking what it found answers %s", async (_what, later) => {
    const at = world({ take: firstThen(later), records: READS.read_conversation.records(3) });
    const response = await call(at, "read_conversation", { conversation_id: CONVERSATION });
    expect(response.status).toBe(500);
    await expect(response.text()).resolves.not.toContain(THEIR_WORDS);
  });
});

describe("a call that finds no such thing", () => {
  const texts = endpoint("GET", MESSAGES, () => rows(2, { body: THEIR_WORDS }));
  const nothingHidden = endpoint("POST", LEVELS, () => []);
  const oneHidden = endpoint("POST", LEVELS, () => [{ phone_number_id: HIDDEN, level: "none" }]);
  /** The database as it answers each of the two questions about the conversation. */
  const conversation = (line: string | null, there: unknown[]) =>
    endpoint("GET", CONVERSATIONS, (asked: StubCall) =>
      asked.url.searchParams.get("select") === "phone_number_id" ? [{ phone_number_id: line }] : there,
    );
  const OTHER = "dddddddd-9999-4222-8333-444444444444";

  const cases: [string, string, StubEndpoint[]][] = [
    ["is not there, or is in the Trash", "owner", [conversation(null, []), texts]],
    ["is not there, asked by somebody nothing is hidden from", "member", [nothingHidden, conversation(null, []), texts]],
    ["is on a phone number hidden from the person", "member", [oneHidden, conversation(HIDDEN, [{ id: CONVERSATION }]), texts]],
    ["came back as another conversation", "owner", [conversation(null, [{ id: OTHER }]), texts]],
    ["came back twice", "owner", [conversation(null, [{ id: CONVERSATION }, { id: CONVERSATION }]), texts]],
  ];

  it.each(cases.flatMap(([what, role, records]) => WAYS.map((way) => [what, way, role, records] as const)))(
    "says one and the same thing for a conversation that %s (the %s way)",
    async (_what, way, role, records) => {
      const at = world({ role, records });
      const response = await call(at, "read_conversation", { conversation_id: CONVERSATION }, way);
      expect(response.status).toBe(200);
      const body = await response.text();
      expect(body).not.toContain(THEIR_WORDS);

      // Letter for letter what the plainest case answers.
      const plain = world({ records: [conversation(null, []), texts] });
      expect(body).toBe(await (await call(plain, "read_conversation", { conversation_id: CONVERSATION }, way)).text());
      expect((JSON.parse(body) as { result: unknown }).result).toMatchObject(said(MCP_SAYS.gone));

      expect(at.harness.callsTo("GET", MESSAGES)).toEqual([]);
      expect(taken(at)).toEqual([1]);
      expect(lines(logged)[0]).toBe(lineOf("not_found", "read_conversation"));
    },
  );

  it("asks for the conversation within the workspace, by its id, and outside the Trash", async () => {
    const at = world({ records: READS.read_conversation.records(1) });
    await call(at, "read_conversation", { conversation_id: CONVERSATION });
    const [asked] = at.harness.callsTo("GET", CONVERSATIONS);
    expect(asked.url.searchParams.get("select")).toBe("id");
    expect(asked.url.searchParams.get("company_id")).toBe(`eq.${COMPANY}`);
    expect(asked.url.searchParams.get("id")).toBe(`eq.${CONVERSATION}`);
    expect(asked.url.searchParams.get("deleted_at")).toBe("is.null");
    expect(asked.url.searchParams.get("limit")).toBe("1");
  });

  it("finds a conversation whose id was sent in capital letters", async () => {
    const at = world({ records: READS.read_conversation.records(1) });
    const result = await resultOf(await call(at, "read_conversation", { conversation_id: CONVERSATION.toUpperCase() }));
    expect(result.isError).toBe(false);
  });
});

describe("a call a tool says no to", () => {
  it.each([
    ["find_customers", { phone: "sample" }, "phone: use a valid US or Canadian phone number."],
    ["find_customers", { cursor: "not-a-cursor" }, "cursor: use the next_cursor of the page before, as it was given."],
    ["list_tasks", { cursor: "not-a-cursor" }, "cursor: use the next_cursor of the page before, as it was given."],
  ])("%s answers its own sentence for %j", async (name, sent, sentence) => {
    const at = world({ records: READS[name].records(3) });
    const response = await call(at, name, sent);
    expect(response.status).toBe(200);
    await saysOnly(response, sentence);
    expect(at.harness.calls.filter((one) => READS[name].table.test(one.url.href))).toEqual([]);
    expect(logged.mock.calls).toEqual([[expect.stringContaining("[app tool] said_no: tool=")]]);
  });
});

describe("a read that fails", () => {
  const DATABASE_SAYS = 'invalid input near "sample customer words"';

  it.each(EACH)("%s says only that it did not work, and keeps the database's sentence (the %s way)", async (name, way) => {
    const broken = READS[name].records(3).map((one) =>
      one.pattern === READS[name].table
        ? endpoint(one.method, one.pattern, () => Response.json({ code: "XX000", message: DATABASE_SAYS }, { status: 500 }))
        : one,
    );
    const at = world({ records: broken });
    const response = await call(at, name, READS[name].sent, way);
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body).not.toContain("sample customer words");
    expect((JSON.parse(body) as { result: unknown }).result).toMatchObject(said(MCP_SAYS.failed));
    expect(taken(at)).toEqual([1]);
    expect(logged).not.toHaveBeenCalled();
    expect(failed.mock.calls).toEqual([
      [expect.stringMatching(new RegExp(`^\\[app tool\\] failed: tool=${name} connection=${CONNECTION} person=${PERSON} rows=- ms=\\d+ kind=\\w+$`))],
    ]);
  });
});

describe("a call by a name that is no tool", () => {
  const INVALID_PARAMS = -32_602;
  const NO_TOOLS = ["find_everything", "Find_customers", "find_customers_", "find", "__proto__", "constructor", "toString", "0"];

  it.each(NO_TOOLS.flatMap((name) => WAYS.map((way) => [name, way] as const)))(
    "%j is refused as a request, and nothing is counted or looked at (the %s way)",
    async (name, way) => {
      const at = world({ records: READS.find_customers.records(3) });
      const response = await send(at, way, "tools/call", { name, arguments: {} });
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({ id: 1, error: { code: INVALID_PARAMS } });
      expect(at.harness.callsTo("POST", TAKE)).toEqual([]);
      expect(at.harness.calls.filter((one) => RECORDS.test(one.url.href))).toEqual([]);
      expect(at.minute.mock.calls.filter(([asked]) => asked.key.startsWith("ai_lookups:"))).toEqual([]);
    },
  );

  it.each([
    ["no name", { arguments: {} }],
    ["an empty name", { name: "", arguments: {} }],
    ["a name that is no text", { name: ["find_customers"], arguments: {} }],
    ["a name with a space after it", { name: "find_customers ", arguments: {} }],
  ])("is refused with %s, the older way, which has no header to hold the name to", async (_what, params) => {
    const at = world({ records: READS.find_customers.records(3) });
    const response = await send(at, "older", "tools/call", params);
    await expect(response.json()).resolves.toMatchObject({ error: { code: INVALID_PARAMS } });
    expect(at.harness.callsTo("POST", TAKE)).toEqual([]);
  });

  it.each(WAYS)("runs nothing for a call that waits for no answer (the %s way)", async (way) => {
    const at = world({ records: READS.find_customers.records(3) });
    const response = await send(at, way, "tools/call", { name: "find_customers", arguments: {} }, null);
    expect(response.status).toBe(202);
    await expect(response.text()).resolves.toBe("");
    expect(at.harness.callsTo("POST", TAKE)).toEqual([]);
    expect(at.harness.calls.filter((one) => RECORDS.test(one.url.href))).toEqual([]);
    expect(at.minute.mock.calls.filter(([asked]) => asked.key.startsWith("ai_lookups:"))).toEqual([]);
  });
});

describe(mcpCall, () => {
  const holder = {
    connectionId: CONNECTION,
    companyId: COMPANY,
    registeredApp: SAMPLE_PERSON_APP.id,
    companyAppId: null,
    person: { userId: PERSON, role: "owner", memberId: MEMBER },
    scopes: ["tasks:read"],
    numbers: "all",
  };
  const PAGE = { data: [{ id: "sample-1" }, { id: "sample-2" }], limit: 25, next_cursor: null };
  const made = (over: Partial<McpTool> = {}): McpTool => ({
    name: "sample_tool",
    title: "Sample",
    description: "Sample.",
    scope: "tasks:read",
    capability: "conversations.read",
    input: z.strictObject({ limit: z.number().optional() }),
    read: async () => PAGE,
    ...over,
  });

  /** `who` null is a request no app stands behind. */
  function direct(tool: McpTool, sent: unknown, who: object | null = holder) {
    const app = new Hono<AppEnv>().post("/call", async (c) => {
      if (who) c.set("connectedApp", who as never);
      const end = await mcpCall(c, tool, sent);
      return "refused" in end ? end.refused : c.json(end.result);
    });
    return app.request("http://localhost/call", { method: "POST" }, env);
  }

  const after = (milliseconds: number) => () =>
    new Promise<typeof PAGE>((resolve) => {
      setTimeout(() => {
        resolve(PAGE);
      }, milliseconds);
    });

  it("holds the two seconds here, and the list of limits says so", () => {
    expect(appLimit("ai_lookup_seconds")).toMatchObject({ starts_at: 2, highest: "fixed", counted_in: "code" });
  });

  it("answers a read that comes back just inside its two seconds", async () => {
    vi.useFakeTimers();
    const at = world();
    const asked = direct(made({ read: after(1999) }), {});
    await vi.advanceTimersByTimeAsync(1999);
    const response = await asked;
    await expect(response.json()).resolves.toMatchObject({ isError: false, structuredContent: PAGE });
    expect(taken(at)).toEqual([1, 1]);
    expect(logged.mock.calls).toEqual([
      [`[app tool] ok: tool=sample_tool connection=${CONNECTION} person=${PERSON} rows=2 ms=1999`],
    ]);
  });

  it("drops a read that takes longer, says so, and counts no rows for it", async () => {
    vi.useFakeTimers();
    const at = world();
    const asked = direct(made({ read: after(2001) }), {});
    await vi.advanceTimersByTimeAsync(2000);
    const response = await asked;
    await expect(response.json()).resolves.toEqual(said(MCP_SAYS.late));
    expect(taken(at)).toEqual([1]);
    expect(logged.mock.calls).toEqual([
      [`[app tool] too_long: tool=sample_tool connection=${CONNECTION} person=${PERSON} rows=- ms=2000`],
    ]);
    await vi.advanceTimersByTimeAsync(10);
    expect(taken(at)).toEqual([1]);
  });

  it("hands the tool what was sent only after its input let it through, and the person it reads as", async () => {
    world();
    const read = vi.fn(async (..._given: unknown[]) => PAGE);
    await direct(made({ read }), { limit: 2 });
    expect(read).toHaveBeenCalledExactlyOnceWith(expect.anything(), { companyId: COMPANY, userId: PERSON, role: "owner" }, { limit: 2 });
    expect(Object.isFrozen(read.mock.calls[0][1])).toBe(true);
  });

  it("answers a tool's own sentence, and the fixed one for a thing that is not there", async () => {
    world();
    const no = made({
      read: async () => {
        throw new McpToolSaysNoError("phone");
      },
    });
    await expect((await direct(no, {})).json()).resolves.toEqual(said(MCP_TOOL_SAYS.phone));
    const { ApiError } = await import("../http/errors");
    const gone = made({
      read: async () => {
        throw new ApiError("not_found", "Conversation sample not found.");
      },
    });
    await expect((await direct(gone, {})).json()).resolves.toEqual(said(MCP_SAYS.gone));
  });

  it.each([
    ["another refusal of ours", async () => {
      const { ApiError } = await import("../http/errors");
      return new ApiError("forbidden", "sample customer words");
    }],
    ["a failure", async () => new TypeError("sample customer words")],
    ["a thing that is no error", async () => "sample customer words"],
    ["an error whose name is a sentence", async () => Object.assign(new Error("x"), { name: "sample customer words" })],
  ])("keeps what went wrong to itself for %s", async (_what, thrown) => {
    world();
    const error = await thrown();
    const read = async () => {
      // oxlint-disable-next-line typescript/only-throw-error -- a tool may throw a thing that is no error
      throw error;
    };
    const response = await direct(made({ read }), {});
    await expect(response.json()).resolves.toEqual(said(MCP_SAYS.failed));
    expect(JSON.stringify(failed.mock.calls)).not.toContain("sample customer words");
    expect(failed).toHaveBeenCalledOnce();
  });

  it("is only ever for an app that acts for one person", async () => {
    const at = world();
    expect((await direct(made(), {}, { ...holder, person: null })).status).toBe(500);
    expect((await direct(made(), {}, null)).status).toBe(500);
    expect(at.harness.calls).toEqual([]);
  });

  it("is refused for a permission that is no permission, before anything else", async () => {
    const at = world();
    const response = await direct(made({ scope: 'tasks:read", x="' }), {}, { ...holder, scopes: [] });
    expect(response.status).toBe(500);
    expect(at.harness.calls).toEqual([]);
  });
});
