/**
 * #233 — the firing job, at the moments where it decides NOT to send.
 *
 * The sending half is the easy half, and the SQL suite already pins it
 * (exactly-once, cancel-beats-fire, the lease). What lives here is the
 * judgement this file makes that nothing else can: given a gate failure at fire
 * time, is this message still going or not?
 *
 * That distinction is the whole of #233's acceptance criteria and the whole of
 * the binding rule in docs/DECISIONS.md. Get it wrong in one direction and a
 * customer who sent STOP gets a text; get it wrong in the other and a
 * workspace's follow-ups vanish because a card expired for an afternoon.
 */
import {
  SCHEDULED_HOLD_REASON_KEYS,
  SCHEDULED_HOLD_REASONS,
} from "@loonext/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { pgError, supabaseStub } from "../test/routes-harness";
import { completeEnv, requireString, stubFetch } from "../test/support";
// The "cross-track-doubles" project resolves this to a vi.fn double that
// answers all-clear by default (src/test/telnyx-doubles/registration.ts), which
// is the lever for the gate states below. Reading the real companies row would
// not work here: index.ts's imports are aliased in this project.
import { getSendGates } from '../telnyx/registration';
import type { AupEnforcement } from '../telnyx/registration';
import { runScheduledSendJob } from "./scheduled-send";

const env = completeEnv();
const COMPANY_ID = "cccccccc-0000-4000-8000-00000000000c";
const CONVERSATION_ID = "bbbbbbbb-0000-4000-8000-00000000000b";
const SCHEDULED_ID = "dddddddd-0000-4000-8000-00000000000d";
const OWNER = "10000000-aaaa-4000-8000-000000000001";

const NOW = new Date("2026-08-03T13:00:00Z");

afterEach(() => {
  vi.unstubAllGlobals();
});

function scheduledRow(overrides: Record<string, unknown> = {}) {
  return {
    id: SCHEDULED_ID,
    company_id: COMPANY_ID,
    conversation_id: CONVERSATION_ID,
    body: "Still thinking about that quote?",
    send_at: "2026-08-03T12:00:00Z",
    inbound_watermark: "2026-08-01T09:00:00Z",
    ...overrides,
  };
}

interface HarnessOptions {
  /** Texts held this run because their author can no longer text from the line. */
  withoutAuthor?: Record<string, unknown>[];
  due?: Record<string, unknown>[];
  expired?: Record<string, unknown>[];
  /** Newest inbound in the thread, at fire time. */
  newestInbound?: string | null;
  numberStatus?: string;
  /** Gate state, through the cross-track double. */
  gates?: {
    subscriptionActive?: boolean;
    usApproved?: boolean;
    caAllowed?: boolean;
    /** #303: the enforcement ladder step this workspace is under. */
    aupEnforcement?: AupEnforcement;
  };
  optOuts?: Record<string, unknown>[];
  /** Make the fire RPC blow up, to test that one bad row does not stop the rest. */
  fireThrows?: boolean;
  /** #245: the atomic fire-time task/calendar check can overrule stale reads. */
  fireResult?: Record<string, unknown>;
  /** #722: what the hold RPC reports; a re-claim of the same hold is false. */
  holdEntered?: boolean;
  /**
   * #237: the job a reminder is about, as the fire-time check reads it.
   *  means no task row at all (deleted outright).
   */
  task?: Record<string, unknown> | null;
  /** #237: make the job read error, to pin the send-anyway direction. */
  taskReadFails?: boolean;
  /** #245: live calendar mirrors for the claimed reminder's task. */
  calendarLinks?: Record<string, unknown>[];
  /** #245: provider connections referenced by those mirrors. */
  calendarConnections?: Record<string, unknown>[];
  /** #245: durable provider writes not yet reflected in the calendar. */
  calendarOutbox?: Record<string, unknown>[];
  /** #245/D137: provider-state uncertainty must hold, never send. */
  calendarOutboxReadFails?: boolean;
  calendarLinkReadFails?: boolean;
  calendarConnectionReadFails?: boolean;
  /** The disclosure audience lookup fails, so no notice can be composed. */
  audienceReadFails?: boolean;
  /** The workspace's automatic-text settings; absent columns mean the defaults. */
  settings?: Record<string, unknown>;
  settingsReadFails?: boolean;
}

function harness(options: HarnessOptions = {}) {
  const sb = supabaseStub(env);
  const holds: Record<string, unknown>[] = [];
  const fails: Record<string, unknown>[] = [];
  const fires: Record<string, unknown>[] = [];

  sb.on("POST", "/rest/v1/rpc/api_hold_scheduled_texts_without_author", () =>
    options.withoutAuthor ?? [],
  );
  sb.on("POST", "/rest/v1/rpc/api_expire_scheduled_messages", () =>
    options.expired ?? [],
  );
  sb.on("POST", "/rest/v1/rpc/api_claim_due_scheduled_messages", () =>
    options.due ?? [scheduledRow()],
  );
  sb.on("POST", "/rest/v1/rpc/api_hold_scheduled_message", (call) => {
    holds.push(call.body as Record<string, unknown>);
    return { outcome: "held", entered: options.holdEntered ?? true };
  });
  sb.on("POST", "/rest/v1/rpc/api_fail_scheduled_message", (call) => {
    fails.push(call.body as Record<string, unknown>);
    return { outcome: "failed" };
  });
  sb.on("POST", "/rest/v1/rpc/api_fire_scheduled_message", (call) => {
    fires.push(call.body as Record<string, unknown>);
    // An option rather than a re-registration: this harness is first-match-
    // wins, so a later `sb.on` for the same path never runs.
    if (options.fireThrows) throw new Error("boom");
    if (options.fireResult) return options.fireResult;
    return {
      outcome: "fired",
      message: {
        id: "eeeeeeee-0000-4000-8000-00000000000e",
        company_id: COMPANY_ID,
        conversation_id: CONVERSATION_ID,
        direction: "outbound",
        status: "queued",
        body: "Still thinking about that quote?",
        segments: 1,
      },
    };
  });

  // The destination lookup, then the newest-inbound probe. First match wins in
  // this harness, so the more specific `select` is registered first.
  //
  // #291: discriminated on `contact_phone_e164`, which IS the destination now.
  // Keyed on the word "contacts" this stopped matching the moment the select
  // changed, and every scheduled send fell through to the newest-inbound shape
  // and reported no number — a fixture failing for a reason unrelated to what
  // it was written to assert.
  sb.on("GET", "/rest/v1/conversations", (call) => {
    if (
      (call.url.searchParams.get("select") ?? "").includes(
        "contact_phone_e164",
      )
    ) {
      return [
        {
          contact_phone_e164: "+16135551000",
          contacts: { name: "Dana Whitfield", address: null, timezone: null, locale: null },
          companies: { name: "Reed Roofing", locale: "en", timezone: "America/Toronto" },
          phone_numbers: {
            number_e164: "+16135550000",
            status: options.numberStatus ?? "active",
          },
        },
      ];
    }
    if (options.audienceReadFails) return pgError("57014", "statement timeout");
    return [{ phone_number_id: null }];
  });
  sb.on("GET", "/rest/v1/companies", () =>
    options.settingsReadFails
      ? pgError("57014", "statement timeout")
      : [{ id: COMPANY_ID, ...options.settings }],
  );
  sb.on("GET", "/rest/v1/messages", () =>
    options.newestInbound ? [{ created_at: options.newestInbound }] : [],
  );
  // #237: the fire-time job check. Only reached for a row with origin
  // 'reminder' and a task_id, so an ordinary scheduled send never asks.
  sb.on("GET", "/rest/v1/tasks", () => {
    if (options.taskReadFails) return pgError("57014", "statement timeout");
    return options.task ? [options.task] : [];
  });
  sb.on("GET", "/rest/v1/calendar_outbox", () => {
    if (options.calendarOutboxReadFails) {
      return pgError("57014", "statement timeout");
    }
    return (options.calendarOutbox ?? [])
      .filter((row) => row.state === "queued" || row.state === "leased")
      .map((row) => ({ id: row.id }));
  });
  sb.on("GET", "/rest/v1/task_calendar_links", () => {
    if (options.calendarLinkReadFails) {
      return pgError("57014", "statement timeout");
    }
    return options.calendarLinks ?? [];
  });
  sb.on("GET", "/rest/v1/calendar_connections", () => {
    if (options.calendarConnectionReadFails) {
      return pgError("57014", "statement timeout");
    }
    return options.calendarConnections ?? [];
  });

  // The gates, through the cross-track double rather than a companies row:
  // this project aliases `telnyx/registration`, so stubbing the REST read the
  // real `getSendGates` would make is stubbing a function that never runs.
  vi.mocked(getSendGates).mockResolvedValue({ aupEnforcement: "none", paused: false, isLocked: false, subscriptionActive: true,
    usApproved: true,
    caAllowed: true,
    ...options.gates,
  });
  sb.on("GET", "/rest/v1/opt_outs", () => options.optOuts ?? []);
  // The dispatch tail: the row flipped off 'queued' once the carrier has it.
  sb.on("PATCH", "/rest/v1/messages", () => [
    { id: "eeeeeeee-0000-4000-8000-00000000000e", status: "sent" },
  ]);
  sb.on("GET", "/rest/v1/company_members", () => [
    { user_id: OWNER, role: "owner" },
  ]);
  sb.on("POST", "/rest/v1/rpc/member_number_levels", () => []);
  sb.on("GET", "/rest/v1/notification_prefs", () => []);
  sb.on("GET", "/rest/v1/push_subscriptions", () => []);
  sb.on("GET", "/rest/v1/device_push_tokens", () => []);
  sb.on("GET", "/rest/v1/feature_flag_overrides", () => []);
  sb.on("GET", "/rest/v1/feature_flags", () => []);

  return { sb, holds, fails, fires };
}

describe("#233 a STOP between scheduling and firing", () => {
  it("kills the message rather than holding it, and says only they can undo it", async () => {
    // The acceptance criterion, and the one place being generous would be
    // illegal rather than merely wrong. Binding: an opt-out is carrier truth
    // and can only be lifted by the customer — so this must FAIL, not hold,
    // because a hold means "we will send this when we can".
    const { sb, holds, fails } = harness({
      optOuts: [{ id: "opt-1" }],
    });
    stubFetch(sb.route);

    const summary = await runScheduledSendJob(env, NOW);

    expect(summary.sent).toBe(0);
    expect(summary.failed).toBe(1);
    expect(holds).toHaveLength(0);
    expect(fails).toHaveLength(1);
    expect(String(fails[0].p_reason)).toMatch(/only they can/i);
  });
});

describe("#233 the customer answered in the meantime", () => {
  it("holds rather than talking over them", async () => {
    // "Still thinking about that quote?" arriving after they already said yes
    // reads as a robot. A HOLD, not a cancel: the owner may well still want to
    // send it, and deciding that for them is how a message disappears.
    const { sb, holds, fires } = harness({
      newestInbound: "2026-08-03T11:00:00Z", // after the watermark
    });
    stubFetch(sb.route);

    const summary = await runScheduledSendJob(env, NOW);

    expect(summary.held).toBe(1);
    expect(summary.sent).toBe(0);
    expect(fires).toHaveLength(0);
    expect(String(holds[0].p_reason)).toMatch(/wrote back/i);
  });

  it("tells people once, not every minute it stays held", async () => {
    // A held row is claimed again every minute. The first hold pushes; the
    // same hold on the next pass must not, or one held text is a push a minute.
    const first = harness({ newestInbound: "2026-08-03T11:00:00Z" });
    stubFetch(first.sb.route);
    await runScheduledSendJob(env, NOW);
    expect(first.sb.find("GET", "/rest/v1/push_subscriptions").length).toBeGreaterThan(0);

    const again = harness({
      newestInbound: "2026-08-03T11:00:00Z",
      holdEntered: false,
      due: [
        scheduledRow({
          status: "held",
          held_reason_key: "domain.scheduledHoldCustomerReplied",
        }),
      ],
    });
    stubFetch(again.sb.route);
    const summary = await runScheduledSendJob(env, NOW);
    expect(summary.held).toBe(1);
    expect(again.holds).toHaveLength(1);
    expect(again.sb.find("GET", "/rest/v1/push_subscriptions")).toHaveLength(0);
  });

  it("doesn't take a thumbs-up for an answer", async () => {
    const { sb } = harness({ newestInbound: "2026-08-01T09:00:00Z" });
    stubFetch(sb.route);

    await runScheduledSendJob(env, NOW);

    expect(sb.find("GET", "/rest/v1/messages")[0].url.searchParams.get("reaction_to_message_id")).toBe("is.null");
  });

  it("sends when the newest inbound is the one it was written against", async () => {
    // The other half, so the check cannot pass by holding everything.
    const { sb, holds, fires } = harness({
      newestInbound: "2026-08-01T09:00:00Z", // equal to the watermark
    });
    stubFetch(sb.route, async (url, request) =>
      request.method === "POST" && url.href === "https://api.telnyx.com/v2/messages"
        ? Response.json({ data: { id: "telnyx-scheduled-1" } })
        : undefined,
    );

    const summary = await runScheduledSendJob(env, NOW);

    expect(holds).toHaveLength(0);
    expect(fires).toHaveLength(1);
    expect(summary.sent).toBe(1);
  });

  it("treats any inbound as new when the thread had none at scheduling time", async () => {
    const { sb, holds } = harness({
      due: [scheduledRow({ inbound_watermark: null })],
      newestInbound: "2026-08-03T11:00:00Z",
    });
    stubFetch(sb.route);

    await runScheduledSendJob(env, NOW);
    expect(requireString(holds[0]?.p_reason ?? "")).toMatch(/wrote back/i);
  });
});

it("holds a late text until quiet hours end at the destination", async () => {
  const { sb, holds, fires } = harness({
    due: [scheduledRow({
      origin: "human",
      send_at: "2026-08-03T06:00:00Z",
      claimed_at: "2026-08-03T07:00:00Z",
    })],
  });
  stubFetch(sb.route);

  const summary = await runScheduledSendJob(env, new Date("2026-08-03T07:00:00Z"));

  expect(summary.held).toBe(1);
  expect(fires).toHaveLength(0);
  expect(holds).toEqual([expect.objectContaining({
    p_reason_key: SCHEDULED_HOLD_REASON_KEYS.quiet_hours,
    p_not_before: "2026-08-03T12:00:00.000Z",
    p_claimed_at: "2026-08-03T07:00:00Z",
  })]);
});

it("sends what somebody pressed Send for, at night and with a calendar nobody has checked", async () => {
  const { sb, fires } = harness({
    due: [scheduledRow({
      origin: "correction", approved_at: "2026-08-03T07:00:00Z", task_id: "33333333-0000-4000-8000-000000000003",
      send_at: "2026-08-03T07:00:00Z", claimed_at: "2026-08-03T07:01:00Z",
    })],
    calendarOutbox: [{ id: "waiting" }],
  });
  stubFetch(sb.route);
  await runScheduledSendJob(env, new Date("2026-08-03T07:01:00Z"));
  expect(fires).toHaveLength(1);
});

it("answers a customer at any hour, even when they write something after", async () => {
  const at = new Date("2026-08-03T07:00:00Z");
  const answer = { origin: "correction", is_answer: true, claimed_at: at.toISOString() };
  const now = harness({ due: [scheduledRow({ ...answer, send_at: at.toISOString() })], newestInbound: "2026-08-03T06:59:00Z" });
  stubFetch(now.sb.route, async (url) => url.origin === "https://api.telnyx.com" ? Response.json({ data: { id: "telnyx-answer" } }) : undefined);
  expect((await runScheduledSendJob(env, at)).sent).toBe(1);

  // Hours later it is no answer any more, and waits like everything else.
  const late = harness({ due: [scheduledRow({ ...answer, send_at: "2026-08-03T04:00:00Z" })] });
  stubFetch(late.sb.route);
  expect((await runScheduledSendJob(env, at)).held).toBe(1);
  expect(late.fires).toHaveLength(0);
});

describe("the workspace decides whether a reply holds an automatic text", () => {
  const replied = "2026-08-03T11:00:00Z";

  it("holds each kind by default", async () => {
    for (const origin of ["human", "reminder", "rating"]) {
      const { sb, holds, fires } = harness({
        newestInbound: replied,
        due: [scheduledRow({ origin })],
      });
      stubFetch(sb.route);
      await runScheduledSendJob(env, NOW);
      expect(holds, origin).toHaveLength(1);
      expect(fires, origin).toHaveLength(0);
    }
  });

  it.each([
    ["human", "hold_scheduled_on_reply"],
    ["reminder", "hold_reminders_on_reply"],
    ["rating", "hold_rating_ask_on_reply"],
  ])("sends a %s text over a reply when %s is off", async (origin, setting) => {
    const { sb, holds, fires } = harness({
      newestInbound: replied,
      due: [scheduledRow({ origin })],
      settings: { [setting]: false },
      task: { deleted_at: null, reminders_off: false, appointment_at: "2026-08-06T13:00:00Z", done_state: null },
    });
    stubFetch(sb.route);

    const summary = await runScheduledSendJob(env, NOW);

    expect(summary.sent).toBe(1);
    expect(holds).toHaveLength(0);
    expect(fires).toHaveLength(1);
  });

  it("turns off only the kind that was named", async () => {
    const { sb, holds } = harness({
      newestInbound: replied,
      due: [scheduledRow({ origin: "rating" })],
      settings: { hold_scheduled_on_reply: false, hold_reminders_on_reply: false },
    });
    stubFetch(sb.route);

    await runScheduledSendJob(env, NOW);

    expect(holds).toHaveLength(1);
  });

  it("falls back to holding when the settings cannot be read", async () => {
    const { sb, holds } = harness({
      newestInbound: replied,
      due: [scheduledRow()],
      settingsReadFails: true,
    });
    stubFetch(sb.route);
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});

    await runScheduledSendJob(env, NOW);

    expect(holds).toHaveLength(1);
    quiet.mockRestore();
  });
});

describe("names and the visit in a text that goes later", () => {
  const template = (body: string) => scheduledRow({ body, inbound_watermark: null, created_by: OWNER });

  async function goes(options: HarnessOptions) {
    const world = harness(options);
    const texts: string[] = [];
    stubFetch(world.sb.route, async (url, request) => {
      if (url.href !== "https://api.telnyx.com/v2/messages") return undefined;
      texts.push((await request.json<{ text: string }>()).text);
      return Response.json({ data: { id: "telnyx-scheduled-1" } });
    });
    const summary = await runScheduledSendJob(env, NOW);
    return { ...world, texts, summary };
  }

  it("fill in when it goes, with the visit as it is by then, on the business's clock", async () => {
    const said = "Hi Dana, Reed Roofing will be there Thursday at 9:00 AM.";
    const { texts, fires } = await goes({
      due: [template("Hi {first_name}, {business_name} will be there {job_day} at {job_time}.")],
      task: { appointment_at: "2026-08-06T13:00:00Z", appointment_on: null },
    });
    expect(texts).toEqual([said]);
    expect(fires[0], "the conversation keeps what the customer read").toMatchObject({ p_body: said });
  });

  it("leave an ordinary text exactly as it was written", async () => {
    const { fires } = await goes({ due: [template("Still thinking about that quote?")] });
    expect(fires[0]).not.toHaveProperty("p_body");
  });

  it("stop a text that was only about a visit that is gone", async () => {
    const { texts, fails, summary } = await goes({ due: [template("{job_day}")], task: null });
    expect(texts).toEqual([]);
    expect(summary.failed).toBe(1);
    expect(fails[0]?.p_reason).toBe(SCHEDULED_HOLD_REASONS.job_no_longer_scheduled);
  });
});

describe("#233 a block that will clear versus one that will not", () => {
  it("holds a lapsed subscription, because it resumes on reinstatement", async () => {
    // Binding rule 1: held, not dropped. A workspace whose card failed on
    // Friday must not lose Monday's follow-ups.
    const { sb, holds, fails } = harness({
      gates: { aupEnforcement: "none", subscriptionActive: false },
    });
    stubFetch(sb.route);

    const summary = await runScheduledSendJob(env, NOW);

    expect(summary.held).toBe(1);
    expect(fails).toHaveLength(0);
    expect(String(holds[0].p_reason)).toMatch(/subscription/i);
  });

  it("fails a number it can no longer send from", async () => {
    // A released number will not become sendable by waiting, and the gates do
    // not catch this — they check the workspace, not which of its numbers the
    // thread is on.
    const { sb, fails, fires } = harness({ numberStatus: "released" });
    stubFetch(sb.route);

    const summary = await runScheduledSendJob(env, NOW);

    expect(summary.failed).toBe(1);
    expect(fires).toHaveLength(0);
    expect(String(fails[0].p_reason)).toMatch(/cannot text/i);
  });
});

describe("#233 expiry is disclosed, not silent", () => {
  it("runs before the claim, so a stale message expires instead of sending late", async () => {
    // Rule 3. If expiry ran after, a message whose window closed while it was
    // held would be attempted once more — arriving late, which is the thing
    // the rule forbids.
    const { sb } = harness({
      expired: [scheduledRow({ id: "ffffffff-0000-4000-8000-00000000000f" })],
      due: [],
    });
    stubFetch(sb.route);

    const summary = await runScheduledSendJob(env, NOW);
    expect(summary.expired).toBe(1);
    expect(summary.sent).toBe(0);
  });

  it("still sends the due ones when an expiry notice cannot be delivered", async () => {
    const { sb, fires } = harness({
      expired: [scheduledRow({ id: "ffffffff-0000-4000-8000-00000000000f" })],
      due: [scheduledRow()],
      audienceReadFails: true,
    });
    stubFetch(sb.route);

    const summary = await runScheduledSendJob(env, NOW);
    expect(summary.expired).toBe(1);
    expect(summary.sent).toBe(1);
    expect(fires).toHaveLength(1);
  });
});

describe("a text whose author can no longer text from the line", () => {
  const lost = () => scheduledRow({ id: "ffffffff-0000-4000-8000-0000000000aa" });

  it("is held before the claim, and everybody on the conversation is told", async () => {
    const { sb } = harness({ withoutAuthor: [lost()], due: [] });
    stubFetch(sb.route);

    await expect(runScheduledSendJob(env, NOW)).resolves.toMatchObject({ held: 1, sent: 0, failed: 0 });
    // The audience is looked up for the conversation, not taken from the author.
    expect(sb.find("GET", "/rest/v1/company_members").length).toBeGreaterThan(0);
  });

  it("does not stop the run when the notice cannot be delivered", async () => {
    const { sb, fires } = harness({
      withoutAuthor: [lost()],
      due: [scheduledRow()],
      audienceReadFails: true,
    });
    stubFetch(sb.route);

    await expect(runScheduledSendJob(env, NOW)).resolves.toMatchObject({ held: 1, sent: 1 });
    expect(fires).toHaveLength(1);
  });

  it("is held when the author lost the line between the check and the send", async () => {
    const { sb } = harness({
      fireResult: {
        outcome: "held",
        reason_key: "author_lost_access",
        entered: true,
        scheduled_message: scheduledRow(),
      },
    });
    stubFetch(sb.route);
    await expect(runScheduledSendJob(env, NOW)).resolves.toMatchObject({ held: 1, sent: 0 });
  });
});

describe("#233 one workspace cannot stop the others", () => {
  it("keeps going after a failure and reports it at the end", async () => {
    // #387: collected rather than thrown per row, so a single broken send does
    // not leave every other workspace's message unsent for that minute — but
    // still thrown, so a broken run is reported.
    const { sb } = harness({
      fireThrows: true,
      due: [
        scheduledRow({ id: "11111111-0000-4000-8000-000000000011" }),
        scheduledRow({ id: "22222222-0000-4000-8000-000000000022" }),
      ],
    });
    stubFetch(sb.route);

    await expect(runScheduledSendJob(env, NOW)).rejects.toThrow(
      /2 of 2 failed/,
    );
  });
});

describe("#237 a reminder for a job that is no longer booked", () => {
  /** A queued reminder, as the claim RPC hands it back. */
  const reminderRow = (overrides: Record<string, unknown> = {}) =>
    scheduledRow({
      origin: "reminder",
      task_id: "aaaaaaaa-0000-4000-8000-0000000000aa",
      reminder_offset_minutes: 1440,
      body: "Reminder: we're booked for Thursday at 9am.",
      ...overrides,
    });

  /** A job that is still on the books. */
  const bookedJob = (overrides: Record<string, unknown> = {}) => ({
    deleted_at: null,
    reminders_off: false,
    appointment_at: "2026-08-06T13:00:00Z",
    done_state: null,
    ...overrides,
  });

  it("still sends when the job is booked", async () => {
    // The control. Without it every assertion below could pass because the
    // reminder path is broken outright rather than because the check works.
    const { sb, fires } = harness({ due: [reminderRow()], task: bookedJob() });
    stubFetch(sb.route);

    const summary = await runScheduledSendJob(env, NOW);
    expect(summary.sent).toBe(1);
    expect(fires).toHaveLength(1);
  });

  it.each([
    ["the job was deleted", { deleted_at: "2026-08-02T10:00:00Z" }],
    ["the job was marked done", { done_state: "2026-08-02T10:00:00Z" }],
    ["reminders were switched off for it", { reminders_off: true }],
    ["the job lost its date", { appointment_at: null }],
  ])("does not send when %s", async (_label, patch) => {
    const { sb, fires, fails } = harness({
      due: [reminderRow()],
      task: bookedJob(patch),
    });
    stubFetch(sb.route);

    const summary = await runScheduledSendJob(env, NOW);
    expect(fires, "a customer was told to expect somebody").toHaveLength(0);
    expect(summary.sent).toBe(0);
    expect(summary.failed).toBe(1);
    expect(fails[0]?.p_reason).toBe(
      SCHEDULED_HOLD_REASONS.job_no_longer_scheduled,
    );
  });

  it("does not send when the job is gone entirely", async () => {
    const { sb, fires } = harness({ due: [reminderRow()], task: null });
    stubFetch(sb.route);

    const summary = await runScheduledSendJob(env, NOW);
    expect(fires).toHaveLength(0);
    expect(summary.failed).toBe(1);
  });

  it("never asks about a job for a text a person wrote", async () => {
    // A hand-scheduled send shares this table, and no job's state has any
    // bearing on it. Asserted by the absence of the read: if this ever starts
    // asking, a task row that happens not to exist would cancel somebody's own
    // message.
    const { sb } = harness({ due: [scheduledRow()] });
    stubFetch(sb.route);

    await runScheduledSendJob(env, NOW);
    expect(sb.find("GET", "/rest/v1/tasks")).toHaveLength(0);
  });

  it("sends anyway when the job read FAILS, rather than cancelling silently", async () => {
    // A transient PostgREST error is not evidence the job is gone. The job WAS
    // booked when this was queued, and the recoverable direction here is to
    // send — a reminder that arrives for a cancelled job is a bad day, and one
    // silently cancelled by a blip is a no-show.
    //
    // `taskReadFails` rather than a second `sb.on`: this harness is
    // first-match-wins, so re-registering the path would never run.
    const { sb, fires } = harness({
      due: [reminderRow()],
      taskReadFails: true,
    });
    stubFetch(sb.route);

    const summary = await runScheduledSendJob(env, NOW);
    expect(summary.sent).toBe(1);
    expect(fires).toHaveLength(1);
  });

  describe("#245/D137 calendar round-trip freshness", () => {
    const CONNECTION_ID = "99999999-0000-4000-8000-000000000099";
    const calendarLink = {
      connection_id: CONNECTION_ID,
      link_state: "active",
    };
    const connection = (overrides: Record<string, unknown> = {}) => ({
      id: CONNECTION_ID,
      status: "active",
      revoked_at: null,
      last_verified_at: "2026-08-03T12:55:00Z",
      sync_due_at: "2026-08-03T13:05:00Z",
      pull_lease_owner: null,
      ...overrides,
    });

    it("holds a mirrored reminder with an unverified calendar and stores a stable reason key", async () => {
      const { sb, holds, fires } = harness({
        due: [reminderRow()],
        task: bookedJob(),
        calendarLinks: [calendarLink],
        calendarConnections: [connection({ last_verified_at: null })],
      });
      stubFetch(sb.route);

      const summary = await runScheduledSendJob(env, NOW);

      expect(summary.held).toBe(1);
      expect(summary.sent).toBe(0);
      expect(fires).toHaveLength(0);
      expect(holds[0]).toMatchObject({
        p_reason: SCHEDULED_HOLD_REASONS.calendar_unverified,
        p_reason_key: SCHEDULED_HOLD_REASON_KEYS.calendar_unverified,
      });
    });

    it.each([
      ["older than 15 minutes", connection({ last_verified_at: "2026-08-03T12:44:59Z" })],
      ["disconnected", connection({ status: "disconnected" })],
      ["revoked", connection({ status: "revoked", revoked_at: "2026-08-03T12:00:00Z" })],
    ])("holds when the linked calendar is %s", async (_label, calendar) => {
      const { sb, holds, fires } = harness({
        due: [reminderRow()],
        task: bookedJob(),
        calendarLinks: [calendarLink],
        calendarConnections: [calendar],
      });
      stubFetch(sb.route);

      const summary = await runScheduledSendJob(env, NOW);

      expect(summary.held).toBe(1);
      expect(holds[0]?.p_reason_key).toBe(
        SCHEDULED_HOLD_REASON_KEYS.calendar_unverified,
      );
      expect(fires).toHaveLength(0);
    });

    it.each(["conflict", "event_removed", "refused"])(
      "holds when the calendar link needs %s attention despite a fresh connection",
      async (linkState) => {
        const { sb, holds, fires } = harness({
          due: [reminderRow()],
          task: bookedJob(),
          calendarLinks: [{ ...calendarLink, link_state: linkState }],
          calendarConnections: [connection()],
        });
        stubFetch(sb.route);

        const summary = await runScheduledSendJob(env, NOW);

        expect(summary.held).toBe(1);
        expect(holds[0]?.p_reason_key).toBe(
          SCHEDULED_HOLD_REASON_KEYS.calendar_unverified,
        );
        expect(fires).toHaveLength(0);
      },
    );

    it.each([
      ["provider notification is waiting", { sync_due_at: "2026-08-03T13:00:00Z" }],
      ["provider pull is in flight", { pull_lease_owner: "calendar-worker" }],
    ])("holds when a %s", async (_label, calendarPatch) => {
      const { sb, holds, fires } = harness({
        due: [reminderRow()],
        task: bookedJob(),
        calendarLinks: [calendarLink],
        calendarConnections: [connection(calendarPatch)],
      });
      stubFetch(sb.route);

      const summary = await runScheduledSendJob(env, NOW);

      expect(summary.held).toBe(1);
      expect(holds[0]?.p_reason_key).toBe(
        SCHEDULED_HOLD_REASON_KEYS.calendar_unverified,
      );
      expect(fires).toHaveLength(0);
    });

    it.each(["queued", "leased"])(
      "holds while a %s provider write has not committed",
      async (state) => {
        const { sb, holds, fires } = harness({
          due: [reminderRow()],
          task: bookedJob(),
          calendarOutbox: [{ id: "outbox-live", state }],
          calendarLinks: [calendarLink],
          calendarConnections: [connection()],
        });
        stubFetch(sb.route);

        const summary = await runScheduledSendJob(env, NOW);

        expect(summary.held).toBe(1);
        expect(holds[0]?.p_reason_key).toBe(
          SCHEDULED_HOLD_REASON_KEYS.calendar_unverified,
        );
        expect(fires).toHaveLength(0);
      },
    );

    it("holds an initial create before its first calendar link exists", async () => {
      const { sb, holds, fires } = harness({
        due: [reminderRow()],
        task: bookedJob(),
        calendarOutbox: [{ id: "outbox-create", state: "queued" }],
        calendarLinks: [],
      });
      stubFetch(sb.route);

      const summary = await runScheduledSendJob(env, NOW);

      expect(summary.held).toBe(1);
      expect(holds[0]?.p_reason_key).toBe(
        SCHEDULED_HOLD_REASON_KEYS.calendar_unverified,
      );
      expect(fires).toHaveLength(0);
      expect(sb.find("GET", "/rest/v1/task_calendar_links")).toHaveLength(0);
    });

    it.each(["completed", "cancelled"])(
      "does not hold for a %s provider write",
      async (state) => {
        const { sb, holds, fires } = harness({
          due: [reminderRow()],
          task: bookedJob(),
          calendarOutbox: [{ id: "outbox-terminal", state }],
          calendarLinks: [calendarLink],
          calendarConnections: [connection()],
        });
        stubFetch(sb.route);

        const summary = await runScheduledSendJob(env, NOW);

        expect(summary.sent).toBe(1);
        expect(holds).toHaveLength(0);
        expect(fires).toHaveLength(1);
      },
    );

    it("fires a preserved overdue reminder after abandoned cleanup unlinks the dead calendar", async () => {
      const { sb, holds, fires } = harness({
        due: [reminderRow()],
        task: bookedJob(),
        calendarOutbox: [],
        calendarLinks: [],
        calendarConnections: [],
      });
      stubFetch(sb.route);

      const summary = await runScheduledSendJob(env, NOW);

      expect(summary.sent).toBe(1);
      expect(holds).toHaveLength(0);
      expect(fires).toHaveLength(1);
    });

    it("honours an atomic calendar hold when a webhook lands after the read-side check", async () => {
      const claimed = reminderRow();
      const { sb, holds, fires } = harness({
        due: [claimed],
        task: bookedJob(),
        calendarLinks: [calendarLink],
        calendarConnections: [connection()],
        fireResult: {
          outcome: "held",
          reason_key: "calendar_unverified",
          entered: true,
          scheduled_message: claimed,
        },
      });
      stubFetch(sb.route);

      const summary = await runScheduledSendJob(env, NOW);

      expect(summary).toMatchObject({ sent: 0, held: 1, failed: 0 });
      expect(fires).toHaveLength(1);
      // The fire RPC performed the state change under the row lock; the TS
      // layer must disclose it, not issue a second non-atomic hold.
      expect(holds).toHaveLength(0);
      expect(
        sb.find("POST", "/rest/v1/rpc/api_fire_scheduled_message"),
      ).toHaveLength(1);
    });

    it("sends over an unverified calendar when the workspace turned that hold off", async () => {
      const { sb, holds, fires } = harness({
        due: [reminderRow()],
        task: bookedJob(),
        calendarLinks: [calendarLink],
        calendarConnections: [connection({ last_verified_at: null })],
        settings: { hold_reminders_unverified_calendar: false },
      });
      stubFetch(sb.route);

      const summary = await runScheduledSendJob(env, NOW);

      expect(summary.sent).toBe(1);
      expect(holds).toHaveLength(0);
      expect(fires).toHaveLength(1);
    });

    it("tells people once when the atomic calendar hold repeats on an already held row", async () => {
      // The read-side check passes, the locked fire-time check does not, and the
      // row is claimed again next minute. The row was already held for this
      // reason, so the second pass changes nothing anyone needs to hear.
      const claimed = reminderRow({
        status: "held",
        held_reason_key: SCHEDULED_HOLD_REASON_KEYS.calendar_unverified,
      });
      const { sb, holds } = harness({
        due: [claimed],
        task: bookedJob(),
        calendarLinks: [calendarLink],
        calendarConnections: [connection()],
        fireResult: {
          outcome: "held",
          reason_key: "calendar_unverified",
          entered: false,
          scheduled_message: claimed,
        },
      });
      stubFetch(sb.route);

      const summary = await runScheduledSendJob(env, NOW);

      expect(summary.held).toBe(1);
      expect(holds).toHaveLength(0);
      expect(sb.find("GET", "/rest/v1/push_subscriptions")).toHaveLength(0);
    });

    it("tells people the first time the atomic calendar hold lands", async () => {
      const claimed = reminderRow();
      const { sb } = harness({
        due: [claimed],
        task: bookedJob(),
        calendarLinks: [calendarLink],
        calendarConnections: [connection()],
        fireResult: {
          outcome: "held",
          reason_key: "calendar_unverified",
          entered: true,
          scheduled_message: claimed,
        },
      });
      stubFetch(sb.route);

      await runScheduledSendJob(env, NOW);

      expect(
        sb.find("GET", "/rest/v1/push_subscriptions").length,
      ).toBeGreaterThan(0);
    });

    it("honours an atomic booking failure when the task changes after its read", async () => {
      const claimed = reminderRow();
      const { sb, fails, fires } = harness({
        due: [claimed],
        task: bookedJob(),
        fireResult: {
          outcome: "failed",
          reason_key: "job_no_longer_scheduled",
          scheduled_message: claimed,
        },
      });
      stubFetch(sb.route);

      const summary = await runScheduledSendJob(env, NOW);

      expect(summary).toMatchObject({ sent: 0, held: 0, failed: 1 });
      expect(fires).toHaveLength(1);
      expect(fails).toHaveLength(0);
    });

    it("fails closed when the live provider-write read is unavailable", async () => {
      const { sb, holds, fires } = harness({
        due: [reminderRow()],
        task: bookedJob(),
        calendarOutboxReadFails: true,
      });
      stubFetch(sb.route);

      const summary = await runScheduledSendJob(env, NOW);

      expect(summary.held).toBe(1);
      expect(holds[0]?.p_reason_key).toBe(
        SCHEDULED_HOLD_REASON_KEYS.calendar_unverified,
      );
      expect(fires).toHaveLength(0);
    });

    it("accepts a successful round trip exactly 15 minutes old", async () => {
      const { sb, holds, fires } = harness({
        due: [reminderRow()],
        task: bookedJob(),
        calendarLinks: [calendarLink],
        calendarConnections: [
          connection({ last_verified_at: "2026-08-03T12:45:00Z" }),
        ],
      });
      stubFetch(sb.route);

      const summary = await runScheduledSendJob(env, NOW);

      expect(summary.sent).toBe(1);
      expect(holds).toHaveLength(0);
      expect(fires).toHaveLength(1);
    });

    it.each(["links", "connections"])(
      "fails closed when the calendar %s read is unavailable",
      async (failedRead) => {
        const { sb, holds, fires } = harness({
          due: [reminderRow()],
          task: bookedJob(),
          calendarLinks: [calendarLink],
          calendarConnections: [connection()],
          calendarLinkReadFails: failedRead === "links",
          calendarConnectionReadFails: failedRead === "connections",
        });
        stubFetch(sb.route);

        const summary = await runScheduledSendJob(env, NOW);

        expect(summary.held).toBe(1);
        expect(holds[0]?.p_reason_key).toBe(
          SCHEDULED_HOLD_REASON_KEYS.calendar_unverified,
        );
        expect(fires).toHaveLength(0);
      },
    );
  });
});

it("sends the photos a scheduled text was written with", async () => {
  const media = [{ storage_path: `${COMPANY_ID}/files/0`, content_type: "image/jpeg", size_bytes: 9, sha256: "a" }];
  const { sb, fires } = harness({ due: [scheduledRow({ media })] });
  const sent: { media_urls?: string[] }[] = [];
  stubFetch(async (url, request) => {
    if (url.pathname.startsWith("/storage/v1/object/sign/mms-media/")) {
      return Response.json({ signedURL: `${url.pathname.replace("/storage/v1", "")}?token=t` });
    }
    if (url.href === "https://api.telnyx.com/v2/messages") {
      sent.push(await request.json());
      return Response.json({ data: { id: "telnyx-scheduled-photo" } });
    }
    return undefined;
  }, sb.route);

  const summary = await runScheduledSendJob(env, NOW);

  expect(summary.sent).toBe(1);
  expect(fires[0]).toMatchObject({ p_segments_estimate: 3 });
  expect(sent[0].media_urls).toEqual([expect.stringContaining(`${COMPANY_ID}/files/0`)]);
});

it("leaves a text waiting when its photos cannot be reached", async () => {
  const media = [{ storage_path: `${COMPANY_ID}/files/0`, content_type: "image/jpeg", size_bytes: 9, sha256: "a" }];
  const { sb, fires } = harness({ due: [scheduledRow({ media })] });
  stubFetch(
    async (url) =>
      url.pathname.startsWith("/storage/") ? Response.json({ message: "down" }, { status: 500 }) : undefined,
    sb.route,
  );

  await expect(runScheduledSendJob(env, NOW)).rejects.toThrow(/1 of 1 failed/);
  expect(fires).toHaveLength(0);
});
