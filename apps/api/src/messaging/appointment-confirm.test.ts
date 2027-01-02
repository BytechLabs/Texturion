/**
 * #237 — a customer confirming, and the three ways that could go wrong.
 *
 * The interesting failures here are not "did it mark the task". They are:
 *
 *   1. confirming a job the customer was never asked about, so a dispatcher
 *      trusts a "confirmed" that came from an unrelated "ok";
 *   2. thanking somebody twice for one confirmation;
 *   3. — the expensive one — consuming a carrier keyword. `inbound.ts` owns
 *      that ordering; `appointment-confirm-keywords.test.ts` owns the
 *      vocabulary. What this file pins is that the handler itself does nothing
 *      for a STOP even if it somehow reached one.
 */
import { describe, expect, it, vi } from "vitest";

import { confirmAppointmentFromReply } from "./appointment-reminders";

const COMPANY = "11111111-1111-4111-8111-111111111111";
const CONVERSATION = "22222222-2222-4222-8222-222222222222";
const TASK = "33333333-3333-4333-8333-333333333333";
const REPLY = "44444444-4444-4444-8444-444444444444";
const REPLIED_AT = "2026-08-05T15:04:05.123456+00:00";

/**
 * What this handler reads and writes, as a chainable double.
 *
 * Which visit a yes confirms is the database's to say: see
 * supabase/tests/a_yes_is_about_what_they_were_told.test.sql.
 */
function db(options: {
  remindedTask?: string | null;
  confirmOutcome?: string;
  eventError?: string;
}) {
  const rpcCalls: Record<string, unknown>[] = [];
  const asked: Record<string, unknown>[] = [];
  const events: Record<string, unknown>[] = [];
  const updates: { values: unknown; filters: [string, unknown][] }[] = [];
  const builder = () => {
    const chain: Record<string, unknown> = {};
    chain.select = () => chain;
    chain.eq = () => chain;
    chain.maybeSingle = () => Promise.resolve({ data: { created_at: REPLIED_AT }, error: null });
    chain.update = (values: unknown) => {
      const update = { values, filters: [] as [string, unknown][] };
      updates.push(update);
      const where = {
        eq: (column: string, value: unknown) => {
          update.filters.push([column, value]);
          return where;
        },
        in: (column: string, value: unknown) => {
          update.filters.push([column, value]);
          return Promise.resolve({ error: null });
        },
      };
      return where;
    };
    chain.insert = (row: Record<string, unknown>) => {
      events.push(row);
      return Promise.resolve({
        data: null,
        error: options.eventError ? { message: options.eventError } : null,
      });
    };
    return chain;
  };
  return {
    client: {
      from: () => builder(),
      rpc: (name: string, args: Record<string, unknown>) => {
        if (name === "visit_a_yes_confirms") {
          asked.push(args);
          return Promise.resolve({
            data: options.remindedTask === undefined ? TASK : options.remindedTask,
            error: null,
          });
        }
        rpcCalls.push({ name, ...args });
        return Promise.resolve({
          data: { outcome: options.confirmOutcome ?? "confirmed" },
          error: null,
        });
      },
    } as never,
    rpcCalls,
    asked,
    events,
    updates,
  };
}

describe("#237 confirmAppointmentFromReply", () => {
  it("confirms the job the customer was reminded about", async () => {
    const { client, rpcCalls, events, asked } = db({});
    const taskId = await confirmAppointmentFromReply(client, {
      companyId: COMPANY,
      conversationId: CONVERSATION,
      messageId: REPLY,
      body: "C",
    });

    expect(taskId).toBe(TASK);
    expect(rpcCalls[0]).toMatchObject({
      name: "api_confirm_task",
      p_task_id: TASK,
      // 'crew' is a note to ourselves; 'customer' is a promise. The dispatcher
      // reads them differently, so the handler must never claim the stronger one.
      p_by: "customer",
    });
    expect(events).toHaveLength(1);

    expect(asked).toEqual([
      { p_company_id: COMPANY, p_conversation_id: CONVERSATION, p_plain_word: false },
    ]);
  });

  it.each(["confirmed", "already"])("lets the visit's next reminder go when the answer is %s", async (confirmOutcome) => {
    const { client, updates } = db({ confirmOutcome });
    await confirmAppointmentFromReply(client, {
      companyId: COMPANY,
      conversationId: CONVERSATION,
      messageId: REPLY,
      body: "C",
    });

    // Moved to the yes itself, so a later "actually, can we do Friday?" still holds it.
    expect(updates).toEqual([{
      values: { inbound_watermark: REPLIED_AT },
      filters: [
        ["company_id", COMPANY],
        ["task_id", TASK],
        ["origin", "reminder"],
        ["status", ["pending", "held"]],
      ],
    }]);
  });

  it("does nothing when no reminder for this thread has been sent", async () => {
    // THE ONE THAT MATTERS. Without this, "ok" in an unrelated exchange marks a
    // job confirmed and a dispatcher trusts it. The question has to have been
    // asked before an answer can mean anything.
    const { client, rpcCalls, events } = db({ remindedTask: null });
    const taskId = await confirmAppointmentFromReply(client, {
      companyId: COMPANY,
      conversationId: CONVERSATION,
      messageId: REPLY,
      body: "yes",
    });

    expect(taskId).toBeNull();
    expect(rpcCalls, "a job nobody was asked about was confirmed").toHaveLength(0);
    expect(events).toHaveLength(0);
  });

  it.each([
    ["C", false], [" c. ", false], ["Confirmed", false], ["Confirmé", false],
    ["Ok", true], ["Yes", true], ["oui", true], ["D'accord", true],
  ])("says whether %j could answer another question", async (body, plain) => {
    const { client, asked } = db({});
    await confirmAppointmentFromReply(client, {
      companyId: COMPANY, conversationId: CONVERSATION, messageId: REPLY, body,
    });
    expect(asked[0]).toMatchObject({ p_plain_word: plain });
  });

  it("does nothing for a reply that is not a confirmation", async () => {
    const { client, rpcCalls } = db({});
    for (const body of ["can we do Friday instead?", "no", "STOP"]) {
      await expect(confirmAppointmentFromReply(client, {
          companyId: COMPANY,
          conversationId: CONVERSATION,
          messageId: REPLY,
          body,
        })).resolves.toBeNull();
    }
    expect(rpcCalls).toHaveLength(0);
  });

  it("records nothing the second time somebody confirms", async () => {
    // A customer who replies to both reminders confirmed once. The RPC is
    // idempotent; this is about the TIMELINE, which would otherwise say it
    // twice and read as two different customers answering.
    const { client, events } = db({ confirmOutcome: "already" });
    const taskId = await confirmAppointmentFromReply(client, {
      companyId: COMPANY,
      conversationId: CONVERSATION,
      messageId: REPLY,
      body: "C",
    });

    expect(taskId).toBeNull();
    expect(events).toHaveLength(0);
  });

  it("surfaces a failed timeline write rather than reporting success", async () => {
    // The job IS confirmed at this point. Swallowing the event error would
    // leave the crew with a confirmed job and no line saying who confirmed it,
    // which is the silence docs/DECISIONS.md rules out.
    const { client } = db({ eventError: "insert exploded" });
    await expect(
      confirmAppointmentFromReply(client, {
        companyId: COMPANY,
        conversationId: CONVERSATION,
        messageId: REPLY,
        body: "C",
      }),
    ).rejects.toThrow(/insert exploded/);
  });

  it("makes no query at all for an obviously unrelated message", async () => {
    // The cheap-exit. This runs on EVERY inbound message in the product, so a
    // version that queried first and matched second would put two reads on the
    // hot path of every text a customer sends.
    const spy = vi.fn();
    const client = { from: spy, rpc: spy } as never;
    await confirmAppointmentFromReply(client, {
      companyId: COMPANY,
      conversationId: CONVERSATION,
      messageId: REPLY,
      body: "the boiler is making a noise again",
    });
    expect(spy).not.toHaveBeenCalled();
  });
});
