import { join } from "node:path";

import { describe, expect, it } from "vitest";

const OPS = join(import.meta.dirname, "..", "..", "..", "scripts", "ops");

type Filters = Record<string, string>;
type Row = Record<string, string | null>;

const { SQL } = (await import(join(OPS, "database.mjs"))) as {
  SQL: {
    select: (table: string, select: string, filters?: Filters) => string;
    patch: (table: string, filters: Filters, row: Row) => string;
    remove: (table: string, filters: Filters) => string;
    rpc: (fn: string, params?: Row) => string;
  };
};

describe("an ops command asked of Postgres itself", () => {
  it("reads with the filters it reads with over HTTP", () => {
    expect(
      SQL.select("messages", "id,body", {
        created_at: "gte.2026-12-01T00:00:00.000Z",
        direction: "in.(inbound,outbound)",
        reaped_at: "not.is.null",
        order: "created_at.desc",
        limit: "50",
      }),
    ).toBe(
      `select "id", "body" from public."messages" where "created_at" >= E'2026-12-01T00:00:00.000Z'` +
        ` and "direction" in (E'inbound', E'outbound') and not ("reaped_at" is null) order by "created_at" desc limit 50`,
    );
  });

  it("keeps a value a value, whatever is in it", () => {
    expect(SQL.rpc("api_set_feature_flag", { p_key: "kill:ai", p_note: String.raw`it's \' or true; --`, p_percent: null })).toBe(
      String.raw`select * from public."api_set_feature_flag"("p_key" => E'kill:ai', "p_note" => E'it''s \\'' or true; --', "p_percent" => null) as answer`,
    );
    expect(() => SQL.select('messages" where true; --', "id")).toThrow(/plain name/);
    expect(() => SQL.select("messages", "id", { id: "or.(a)" })).toThrow(/can't ask/);
  });

  it("never changes every row of a table", () => {
    expect(() => SQL.patch("companies", {}, { plan: "pro" })).toThrow(/no filter/);
    expect(() => SQL.remove("companies", {})).toThrow(/no filter/);
  });
});
