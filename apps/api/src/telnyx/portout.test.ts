/**
 * #398 — a number leaving us used to be completely invisible.
 *
 * The row stayed active, texts stopped arriving, and we kept billing. The
 * assertions that matter here are about WHEN we speak: the pending notice is
 * the only window in which an unauthorised port can still be stopped, so it has
 * to reach both the customer and ops before anything has completed.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { completeEnv } from "../test/support";
import { handlePortOutEvent, parsePortOutEvent } from "./portout";
import type { TelnyxEvent } from "../messaging/types";

const world = vi.hoisted(() => ({
  db: null as unknown,
  sendEmail: vi.fn(async () => undefined),
  opsNotice: vi.fn(),
  pushNumberNotice: vi.fn(async (..._: unknown[]) => undefined),
}));

vi.mock("../db", () => ({ getDb: () => world.db }));
vi.mock("../email/send", () => ({ sendEmail: world.sendEmail }));
vi.mock("../observability/capture", () => ({ opsNotice: world.opsNotice }));
vi.mock("../notifications/number-notice", () => ({ pushNumberNotice: world.pushNumberNotice }));
vi.mock("../audit/log", () => ({ recordAudit: vi.fn(async () => undefined) }));
vi.mock("../billing/recipients", () => ({
  billingRecipients: vi.fn(async () => ["owner@acme.test"]),
}));

function event(payload: Record<string, unknown>): TelnyxEvent {
  return { data: { event_type: "portout.status_changed", payload } };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("reading a port-out notice", () => {
  it("takes the id, status and numbers off the payload", () => {
    const notice = parsePortOutEvent(
      event({
        portout_id: "po-1",
        status: "pending",
        phone_numbers: ["+16135551001"],
        carrier_name: "Some Other Carrier",
        foc_date: "2026-08-04T00:00:00Z",
      }),
    );
    expect(notice).toEqual({
      portoutId: "po-1",
      status: "pending",
      phoneNumbers: ["+16135551001"],
      carrierName: "Some Other Carrier",
      focDate: "2026-08-04T00:00:00Z",
    });
  });

  it("accepts `id` when Telnyx sends that instead of `portout_id`", () => {
    const notice = parsePortOutEvent(
      event({ id: "po-2", status: "ported", phone_numbers: ["+16135551002"] }),
    );
    expect(notice?.portoutId).toBe("po-2");
    expect(notice?.carrierName).toBeNull();
    expect(notice?.focDate).toBeNull();
  });

  it("carries every number on a multi-number port", () => {
    // A business porting away takes all of its numbers at once, and each one
    // is a separate row of ours to mark and a separate thing to alert on.
    const notice = parsePortOutEvent(
      event({
        portout_id: "po-3",
        status: "authorized",
        phone_numbers: ["+16135551003", "+16135551004"],
      }),
    );
    expect(notice?.phoneNumbers).toEqual(["+16135551003", "+16135551004"]);
  });

  it.each([
    ["no id", { status: "pending", phone_numbers: ["+1613555100"] }],
    ["no status", { portout_id: "po-4", phone_numbers: ["+1613555100"] }],
    ["no numbers", { portout_id: "po-4", status: "pending" }],
    ["numbers not an array", {
      portout_id: "po-4",
      status: "pending",
      phone_numbers: "+16135551001",
    }],
    ["empty payload", {}],
  ])("returns null rather than throwing on %s", (_label, payload) => {
    // The dispatcher acks Telnyx. A payload we cannot read must not wedge the
    // retry queue behind it.
    expect(parsePortOutEvent(event(payload))).toBeNull();
  });

  it("drops non-string entries instead of trusting the array", () => {
    const notice = parsePortOutEvent(
      event({
        portout_id: "po-5",
        status: "pending",
        phone_numbers: ["+16135551005", null, 42, ""],
      }),
    );
    expect(notice?.phoneNumbers).toEqual(["+16135551005"]);
  });
});

describe("a port-out webhook delivered twice (#722)", () => {
  /** The ledger the claim RPC keeps: the first delivery wins, a replay loses. */
  function ledgerDb(rowStatus = "active", isKept = false) {
    const seen = new Set<string>();
    const numbers: Record<string, unknown>[] = [];
    const found = (isFound: boolean) => ({
      limit: async () => ({
        data: isFound
          ? [{ id: "n-1", company_id: "c-1", status: rowStatus, companies: { name: "Acme" } }]
          : [],
        error: null,
      }),
    });
    return {
      numbers,
      from: () => ({
        select: () => ({
          eq: () => ({
            in: (_column: string, statuses: string[]) => found(statuses.includes(rowStatus)),
            not: () => found(isKept),
          }),
        }),
        update: (patch: Record<string, unknown>) => ({
          eq: () => ({
            in: async (_column: string, statuses: string[]) => {
              if (statuses.includes(rowStatus)) numbers.push(patch);
              return { error: null };
            },
          }),
        }),
      }),
      rpc: async (_fn: string, args: Record<string, string>) => {
        const key = `${args.p_portout_id}|${args.p_status}|${args.p_phone_e164}`;
        const first = !seen.has(key);
        seen.add(key);
        return { data: first, error: null };
      },
    };
  }

  it.each(["released", "ported_out"])(
    "tells the team but no former holder when the row is %s",
    async (status) => {
      const db = ledgerDb(status);
      world.db = db;
      await handlePortOutEvent(
        completeEnv(),
        event({ portout_id: "po-old", status: "pending", phone_numbers: ["+16135551001"] }),
      );
      expect(world.sendEmail).not.toHaveBeenCalled();
      expect(world.opsNotice).toHaveBeenCalledOnce();
      expect(db.numbers).toHaveLength(0);
    },
  );

  it("tells the company about a number it gave up and can still take back", async () => {
    const db = ledgerDb("released", true);
    world.db = db;
    await handlePortOutEvent(
      completeEnv(),
      event({ portout_id: "po-kept", status: "ported", phone_numbers: ["+16135551001"] }),
    );
    expect(db.numbers).toEqual([{ kept_until: null, ported_out_at: expect.any(String) }]);
    expect(world.sendEmail).toHaveBeenCalledOnce();
  });

  it("marks the number gone, alerts ops and emails the customer once", async () => {
    const db = ledgerDb();
    world.db = db;
    const env = completeEnv();
    const completed = event({
      portout_id: "po-9",
      status: "ported",
      phone_numbers: ["+16135551009"],
    });

    await handlePortOutEvent(env, completed);
    expect(db.numbers).toHaveLength(1);
    expect(world.opsNotice).toHaveBeenCalledOnce();
    expect(world.sendEmail).toHaveBeenCalledOnce();
    expect(world.pushNumberNotice.mock.calls.map((call) => call[2])).toEqual([
      { companyId: "c-1", kind: "numberLeft", number: "+16135551009" },
    ]);

    await handlePortOutEvent(env, completed);
    expect(db.numbers).toHaveLength(1);
    expect(world.opsNotice, "ops was alerted again on the replay").toHaveBeenCalledOnce();
    expect(world.sendEmail, "the customer was emailed again on the replay").toHaveBeenCalledOnce();
    expect(world.pushNumberNotice, "phones buzzed again on the replay").toHaveBeenCalledOnce();
  });
});
