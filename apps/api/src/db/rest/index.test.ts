import { describe, expect, it } from "vitest";

import { answerFromDatabase, maySave } from ".";

const HOST = "https://database.test";

interface Asked {
  text: string;
  values: (string | null)[];
}

/** Sends one request and records the statement it became. */
async function ask(path: string, init: RequestInit = {}): Promise<Asked & { response: Response }> {
  const asked: Asked = { text: "", values: [] };
  const response = await answerFromDatabase(new URL(path, HOST), init, (text, values) => {
    asked.text = text;
    asked.values = values;
    return Promise.resolve({ body: "[]", page: "0" });
  });
  return { ...asked, response };
}

function address(table: string, params: Record<string, string>): string {
  return `/rest/v1/${table}?${new URLSearchParams(params).toString()}`;
}

describe("a request as a statement", () => {
  it("passes every value beside the text, never inside it", async () => {
    const { text, values } = await ask(
      address("contacts", { select: "id", name: "eq.x'; drop table contacts; --", limit: "5" }),
    );
    expect(text).toContain(`WHERE "contacts"."name" = $1 LIMIT 5`);
    expect(text).not.toContain("drop table");
    expect(values).toEqual(["x'; drop table contacts; --"]);
  });

  it("quotes every name, so a name can't be read as anything else", async () => {
    const { text } = await ask(address("contacts", { select: "*", 'na"me': "is.null" })).catch(
      (error: unknown) => ({ text: String(error) }),
    );
    expect(text === "" || text.includes('"na""me"')).toBe(true);
    const columns = await ask(address("contacts", { columns: 'name") values (1);--' }), {
      method: "POST",
      body: "[{}]",
    });
    expect(columns.text).toContain(`INSERT INTO public."contacts" ("name) values (1);--")`);
  });

  it("reads one value of a list as one value, whatever it holds", async () => {
    const { text, values } = await ask(
      address("contacts", { select: "id", name: String.raw`in.(plain,"a,b","say \"hi\"",{x})` }),
    );
    expect(text).toContain(`"contacts"."name" = ANY ($1)`);
    expect(values).toEqual([String.raw`{"plain","a,b","say \"hi\"","{x}"}`]);
  });

  it("follows the groups in an or", async () => {
    const { text, values } = await ask(
      address("tasks", { select: "id", or: "(due_on.lt.2026-01-02,and(due_on.is.null,id.gt.5))" }),
    );
    expect(text).toContain(
      `("tasks"."due_on" < $1 OR ("tasks"."due_on" IS NULL AND "tasks"."id" > $2))`,
    );
    expect(values).toEqual(["2026-01-02", "5"]);
  });

  it("never answers with more than a thousand rows", async () => {
    const all = await ask(address("contacts", { select: "id" }));
    expect(all.text).toContain("LIMIT 1000");
    const more = await ask(address("contacts", { select: "id", limit: "5000" }));
    expect(more.text).toContain("LIMIT 1000");
  });

  it("joins an embed by its foreign key, and drops rows an inner one misses", async () => {
    const { text } = await ask(
      address("messages", {
        select: "id,conversations!inner(status)",
        "conversations.status": "eq.open",
      }),
    );
    expect(text).toContain(
      `INNER JOIN LATERAL (SELECT "conversations_1"."status" FROM public."conversations" AS "conversations_1"` +
        ` WHERE "conversations_1"."id" = "messages"."conversation_id" AND "conversations_1"."status" = $1`,
    );
  });

  it("asks whether an embed found anything by its list, which is null when empty", async () => {
    const { text } = await ask(
      address("contacts", { select: "id,contact_addresses()", contact_addresses: "not.is.null" }),
    );
    expect(text).toContain(`NOT "contact_addresses_1".found IS NOT DISTINCT FROM NULL`);
  });

  it("changes only the rows its filters choose", async () => {
    const { text } = await ask(address("tasks", { id: "eq.7" }), {
      method: "PATCH",
      body: '{"title":"New"}',
    });
    expect(text).toMatch(/UPDATE public\."tasks" .* WHERE "tasks"\."id" = \$2 RETURNING/u);
  });

  it("calls a function with typed, named arguments", async () => {
    const { text, values } = await ask("/rest/v1/rpc/api_app_release_policy", {
      method: "POST",
      body: '{"p_platform":"web"}',
    });
    expect(text).toContain(`AS given("p_platform" text)`);
    expect(text).toContain(`public."api_app_release_policy"("p_platform" := given."p_platform")`);
    expect(values).toEqual(['{"p_platform":"web"}']);
  });
});

describe("what it refuses", () => {
  it.each([
    [
      "an unknown function",
      "/rest/v1/rpc/no_such_function",
      { method: "POST", body: "{}" },
      "PGRST202",
      404,
    ],
    ["an unknown embed", address("contacts", { select: "id,nothing(id)" }), {}, "PGRST200", 400],
    [
      "an unknown operator",
      address("contacts", { select: "id", name: "near.5" }),
      {},
      "PGRST100",
      400,
    ],
    [
      "a limit that is not a number",
      address("contacts", { select: "id", limit: "5;" }),
      {},
      "PGRST100",
      400,
    ],
  ])("answers %s without asking the database", async (_what, path, init, code, status) => {
    const { response, text } = await ask(path, init);
    expect(text).toBe("");
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toMatchObject({ code });
  });

  it("gives a Postgres error its own code and the status that goes with it", async () => {
    const refusal = Object.assign(new Error("duplicate key"), {
      code: "23505",
      severity: "ERROR",
      detail: "Key exists",
    });
    const response = await answerFromDatabase(
      new URL("/rest/v1/contacts", HOST),
      { method: "POST", body: '{"name":"A"}' },
      () => Promise.reject(refusal),
    );
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      code: "23505",
      message: "duplicate key",
      details: "Key exists",
      hint: null,
    });
  });

  it.each([{}, { code: "EPIPE" }])(
    "throws anything that is not a refusal (%j), so the caller sees the connection fail",
    async (extra) => {
      await expect(
        answerFromDatabase(new URL("/rest/v1/contacts", HOST), {}, () =>
          Promise.reject(Object.assign(new Error("gone"), extra)),
        ),
      ).rejects.toThrow("gone");
    },
  );

  it.each([
    ["PATCH", "/rest/v1/contacts"],
    ["DELETE", "/rest/v1/contacts"],
    ["DELETE", "/rest/v1/contacts?select=id&order=id&limit=1"],
  ])("never changes every row: %s %s", async (method, path) => {
    const { response, text } = await ask(path, { method, body: '{"name":"A"}' });
    expect(response.status).toBe(400);
    expect(text).toBe("");
  });

  it("answers 406 when one row was asked for and there were none", async () => {
    const { response } = await ask(address("contacts", { select: "id" }), {
      headers: { accept: "application/vnd.pgrst.object+json" },
    });
    expect(response.status).toBe(406);
    await expect(response.json()).resolves.toMatchObject({
      code: "PGRST116",
      details: "The result contains 0 rows",
    });
  });
});

describe("a request that may save something", () => {
  it.each([
    ["GET", "contacts", false],
    ["HEAD", "contacts", false],
    ["POST", "contacts", true],
    ["PATCH", "contacts", true],
    ["DELETE", "contacts", true],
    ["POST", "rpc/take_live_updates", true],
    ["POST", "rpc/is_company_topic_member", false],
    ["POST", "rpc/api_authorize_request", false],
  ])("%s %s: %s", (method, target, expected) => {
    expect(maySave(new URL(`/rest/v1/${target}`, HOST), { method })).toBe(expected);
  });
});
