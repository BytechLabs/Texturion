/**
 * Taking a share of a daily limit (D275). The database counts, and this is
 * the one place that reads its answer: anything but a whole answer for every
 * limit asked is no answer, and never "go ahead".
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import { appCountTake } from "./counts";

const CONNECTION = "c0000000-0000-4000-8000-00000000000c";
const LATER = "2099-01-02T05:00:00.000Z";
const row = (limit: string, extra: object = {}) => ({
  limit_id: limit,
  allowed: 10,
  used: 1,
  resets_at: LATER,
  refused: false,
  ...extra,
});

function database(answer: { data?: unknown; error?: { code?: string; message: string } | null }) {
  const rpc = vi.fn(async () => ({ data: answer.data ?? null, error: answer.error ?? null }));
  return { db: { rpc } as unknown as SupabaseClient, rpc };
}

describe(appCountTake, () => {
  it("asks once, for every limit named, and says where each stands", async () => {
    const { db, rpc } = database({ data: [row("company_record_changes", { used: 4 }), row("app_record_changes")] });
    const take = await appCountTake(db, CONNECTION, ["app_record_changes", "company_record_changes"]);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("app_count_take", {
      p_connection_id: CONNECTION,
      p_limit_ids: ["app_record_changes", "company_record_changes"],
      p_amount: 1,
    });
    expect(take).toEqual({
      answer: "taken",
      standing: [
        { limit: "company_record_changes", allowed: 10, used: 4, resetsAt: new Date(LATER) },
        { limit: "app_record_changes", allowed: 10, used: 1, resetsAt: new Date(LATER) },
      ],
    });
  });

  it("names the limit that is full", async () => {
    const { db } = database({
      data: [row("app_record_changes"), row("company_record_changes", { used: 10, refused: true })],
    });
    const { db: other, rpc } = database({
      data: [row("app_record_changes"), row("company_record_changes", { used: 10, refused: true })],
    });
    const take = await appCountTake(other, CONNECTION, ["app_record_changes", "company_record_changes"], 3);
    expect(take).toMatchObject({ answer: "full", full: [{ limit: "company_record_changes" }] });
    expect(take.answer === "full" && take.full).toHaveLength(1);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("app_count_take", expect.objectContaining({ p_amount: 3 }));
    await expect(appCountTake(db, CONNECTION, ["app_record_changes", "company_record_changes"])).resolves.toMatchObject({
      answer: "full",
    });
  });

  it("names every limit that is full, and none that is not", async () => {
    const { db } = database({
      data: [
        row("app_record_changes", { used: 10, refused: true }),
        row("company_record_changes", { used: 10, refused: true }),
      ],
    });
    await expect(appCountTake(db, CONNECTION, ["app_record_changes", "company_record_changes"])).resolves.toMatchObject({
      answer: "full",
      full: [{ limit: "app_record_changes" }, { limit: "company_record_changes" }],
    });
  });

  it.each(["55P03", "57014"])("is busy when the database ran out of time (%s)", async (code) => {
    const { db } = database({ error: { code, message: "too slow" } });
    await expect(appCountTake(db, CONNECTION, ["app_record_changes"])).resolves.toEqual({ answer: "busy" });
  });

  it("throws on any other failure", async () => {
    const { db } = database({ error: { code: "23514", message: "this connection is not at work" } });
    await expect(appCountTake(db, CONNECTION, ["app_record_changes"])).rejects.toThrow(/not at work/);
  });

  it.each([
    ["a name that is no limit", ["no_such_limit"], 1, /no such limit/],
    ["no limit at all", [], 1, /each limit once/],
    ["one limit twice", ["app_record_changes", "app_record_changes"], 1, /each limit once/],
    ["nothing to take", ["app_record_changes"], 0, /at least one/],
    ["half of one", ["app_record_changes"], 0.5, /whole number/],
    ["one and a half", ["app_record_changes"], 1.5, /whole number/],
    ["less than nothing", ["app_record_changes"], -1, /at least one/],
  ])("never reaches the database with %s", async (_what, limits, amount, why) => {
    const { db, rpc } = database({ data: [row("app_record_changes")] });
    await expect(appCountTake(db, CONNECTION, limits, amount)).rejects.toThrow(why);
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["nothing", null],
    ["something that is no list", { limit_id: "app_record_changes" }],
    ["no row", []],
    ["a row too many", [row("app_record_changes"), row("company_record_changes")]],
    ["another limit's row", [row("app_texts")]],
    ["a row that is nothing", [null]],
    ["a count that is no number", [row("app_record_changes", { used: "1" })]],
    ["a count below nothing", [row("app_record_changes", { used: -1 })]],
    ["a limit that is no whole number", [row("app_record_changes", { allowed: 1.5 })]],
    ["a limit below nothing", [row("app_record_changes", { allowed: -1 })]],
    ["a limit below nothing that refused", [row("app_record_changes", { allowed: -1, refused: true })]],
    ["no time to start again", [row("app_record_changes", { resets_at: null })]],
    ["a time nobody can read", [row("app_record_changes", { resets_at: "soon" })]],
    ["no word on whether it was let through", [row("app_record_changes", { refused: undefined })]],
    ["a word that is no yes or no", [row("app_record_changes", { refused: "false" })]],
    ["more let through than is allowed", [row("app_record_changes", { used: 11 })]],
  ])("takes %s for no answer", async (_what, data) => {
    const { db } = database({ data });
    await expect(appCountTake(db, CONNECTION, ["app_record_changes"])).rejects.toThrow(/app_count_take/);
  });

  it.each([
    ["the same limit twice", [row("app_record_changes"), row("app_record_changes")]],
    ["one of the two", [row("app_record_changes")]],
    ["both and one of them again", [row("app_record_changes"), row("company_record_changes"), row("app_record_changes")]],
  ])("takes %s for no answer when two were asked", async (_what, data) => {
    const { db } = database({ data });
    await expect(appCountTake(db, CONNECTION, ["app_record_changes", "company_record_changes"])).rejects.toThrow(
      /every limit once/,
    );
  });
});
