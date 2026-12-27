/**
 * After-hours / away auto-reply (FEATURE-GAPS Step 1). Fires ONE owner-authored
 * away message when away_enabled AND outside company business hours AND the
 * shared guard passes; skips when disabled, unauthored, within business hours,
 * or on a STOP keyword. Merge-fields applied at send time. The only stubbed
 * thing is the network edge (global fetch).
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { getDb } from "../db";
import type { Env } from "../env";
import { messageRow, restMatch, rpcMatch, stubRoute } from '../test/messaging-support';
import type { Stub } from '../test/messaging-support';
import { completeEnv, requireString, stubFetch } from '../test/support';
import { maybeSendAwayReply } from "./away-reply";

const env: Env = completeEnv();
const COMPANY_ID = "cccccccc-0000-4000-8000-00000000000c";
const CONVERSATION_ID = "bbbbbbbb-0000-4000-8000-00000000000b";
const NUMBER = "+16135550100";
const CONTACT = "+16135551000";

// Company business hours 08:00–17:00 America/Toronto, Mon–Fri.
const BUSINESS_HOURS = {
  mon: { open: "08:00", close: "17:00" },
  tue: { open: "08:00", close: "17:00" },
  wed: { open: "08:00", close: "17:00" },
  thu: { open: "08:00", close: "17:00" },
  fri: { open: "08:00", close: "17:00" },
};
// 2026-07-01 is a Wednesday. 03:00Z → 23:00 Tue Toronto (after-hours).
const AFTER_HOURS = new Date("2026-07-01T03:00:00.000Z");
// 16:00Z → 12:00 Wed Toronto (open).
const OPEN_HOURS = new Date("2026-07-01T16:00:00.000Z");

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

/** companies row for the away-settings lookup (select includes away_enabled). */
function awayCompanyStub(overrides: {
  away_enabled?: boolean;
  away_message?: string | null;
  business_hours?: unknown;
  business_hours_exceptions?: unknown;
  auto_reply_cooldown_minutes?: number;
} = {}): Stub {
  return stubRoute(
    restMatch(
      env,
      "GET",
      "companies",
      (url) => url.searchParams.get("select")?.includes("away_enabled") ?? false,
    ),
    () => [
      {
        timezone: "America/Toronto",
        business_hours: overrides.business_hours ?? BUSINESS_HOURS,
        business_hours_exceptions: overrides.business_hours_exceptions ?? null,
        away_enabled: overrides.away_enabled ?? true,
        away_message:
          "away_message" in overrides
            ? overrides.away_message
            : "Hi {first_name}, thanks for texting {business_name}. For an emergency reply URGENT.",
        name: "Ace Plumbing",
        ...(overrides.auto_reply_cooldown_minutes === undefined
          ? {}
          : { auto_reply_cooldown_minutes: overrides.auto_reply_cooldown_minutes }),
      },
    ],
  );
}

/** The conversation lookup the away branch does (from number + contact). */
function convStub(
  numberOverrides?: {
    label?: string | null;
    away_message?: string | null;
    away_enabled?: boolean | null;
    timezone?: string | null;
    business_hours?: unknown;
  },
): Stub {
  return stubRoute(
    restMatch(
      env,
      "GET",
      "conversations",
      (url) => url.searchParams.get("select")?.includes("phone_numbers") ?? false,
    ),
    () => [
      {
        id: CONVERSATION_ID,
        phone_numbers: {
          number_e164: NUMBER,
          status: "active",
          // #307: null on every one is every number until somebody
          // overrides one, and null must resolve to the company's value.
          label: null,
          away_message: null,
          away_enabled: null,
          timezone: null,
          business_hours: null,
          business_hours_exceptions: null,
          ...numberOverrides,
        },
        contacts: { name: "Dana Whitfield", phone_e164: CONTACT },
      },
    ],
  );
}

/** getSendGates: registration companies select + messaging_registrations. */
function sendGateStubs(): Stub[] {
  const gatesCompany = stubRoute(
    restMatch(
      env,
      "GET",
      "companies",
      (url) =>
        url.searchParams.get("select")?.includes("subscription_status") ??
        false,
    ),
    () => [
      {
        id: COMPANY_ID,
        name: "Ace Plumbing",
        country: "CA",
        us_texting_enabled: true,
        subscription_status: "active",
      },
    ],
  );
  const registrations = stubRoute(
    restMatch(env, "GET", "messaging_registrations"),
    () => [],
  );
  // The pre-send gates end with the opt-out check: nobody in these fixtures
  // has opted out.
  const optOuts = stubRoute(restMatch(env, "GET", "opt_outs"), () => []);
  return [gatesCompany, registrations, optOuts];
}

function telnyxStub(): Stub {
  return stubRoute(
    (url, request) =>
      request.method === "POST" &&
      url.href === "https://api.telnyx.com/v2/messages",
    () => ({ data: { id: "telnyx-away-1" } }),
  );
}

function serve(...stubs: Stub[]) {
  stubFetch(...stubs.map((s) => s.route));
}

function call(triggerBody = "no hot water", atUtc = AFTER_HOURS, emergency = false) {
  const db = getDb(env);
  return maybeSendAwayReply(env, db, {
    companyId: COMPANY_ID,
    conversationId: CONVERSATION_ID,
    fromE164: CONTACT,
    triggerBody,
    emergency,
    atUtc,
  });
}

describe("maybeSendAwayReply — fires after hours", () => {
  it("sends one merged away message via the guard when after-hours + enabled", async () => {
    const company = awayCompanyStub();
    const conv = convStub();
    const gates = sendGateStubs();
    const telnyx = telnyxStub();
    let claimBody: Record<string, unknown> | undefined;
    const claim = stubRoute(rpcMatch(env, "claim_auto_reply"), (c) => {
      claimBody = c.body as Record<string, unknown>;
      return { message: messageRow({ status: "queued" }) };
    });
    const persist = stubRoute(
      (url, request) =>
        request.method === "PATCH" && url.pathname === "/rest/v1/messages",
      () => [messageRow({ telnyx_message_id: "telnyx-away-1" })],
    );
    serve(company, conv, ...gates, claim, telnyx, persist);

    await call();

    // The claim RPC got the MERGE-APPLIED body ({first_name}/{business_name}).
    expect(claim.calls).toHaveLength(1);
    expect(claimBody?.p_body).toBe(
      "Hi Dana, thanks for texting Ace Plumbing. For an emergency reply URGENT.",
    );
    // Dispatched via Telnyx from the company number to the contact.
    expect(telnyx.calls).toHaveLength(1);
    expect(telnyx.calls[0].body).toMatchObject({ from: NUMBER, to: CONTACT });
  });

  it.each([
    [undefined, 3 * 60 * 60],
    [45, 45 * 60],
  ])("throttles repeat replies with the workspace cooldown (%s minutes)", async (minutes, seconds) => {
    const company = awayCompanyStub({ auto_reply_cooldown_minutes: minutes });
    const conv = convStub();
    const gates = sendGateStubs();
    const telnyx = telnyxStub();
    let claimBody: Record<string, unknown> | undefined;
    const claim = stubRoute(rpcMatch(env, "claim_auto_reply"), (c) => {
      claimBody = c.body as Record<string, unknown>;
      return { message: messageRow({ status: "queued" }) };
    });
    const persist = stubRoute(
      (url, request) =>
        request.method === "PATCH" && url.pathname === "/rest/v1/messages",
      () => [messageRow({ telnyx_message_id: "telnyx-away-1" })],
    );
    serve(company, conv, ...gates, claim, telnyx, persist);

    await call();

    expect(claimBody?.p_throttle_seconds).toBe(seconds);
  });

  it("#414 ask 5: sends the product default when the owner wrote nothing", async () => {
    // This used to return early and send NOTHING, while all three clients
    // previewed the default as though it would go out. Each client guards
    // against saving that state, so it is only reachable through the API — but
    // "the UI stops you" is not a reason for the send path to read a
    // switched-ON feature as silence. The toggle decides WHETHER; the message
    // always exists, exactly as MCTB has worked since #192.
    const company = awayCompanyStub({ away_message: null });
    const conv = convStub();
    const gates = sendGateStubs();
    const telnyx = telnyxStub();
    let claimBody: Record<string, unknown> | undefined;
    const claim = stubRoute(rpcMatch(env, "claim_auto_reply"), (c) => {
      claimBody = c.body as Record<string, unknown>;
      return { message: messageRow({ status: "queued" }) };
    });
    const persist = stubRoute(
      (url, request) =>
        request.method === "PATCH" && url.pathname === "/rest/v1/messages",
      () => [messageRow({ telnyx_message_id: "telnyx-away-2" })],
    );
    serve(company, conv, ...gates, claim, telnyx, persist);

    await call();

    expect(claim.calls).toHaveLength(1);
    // The product default went out, merged — and it still carries the
    // emergency invitation, which is only honest because URGENT is handled.
    expect(String(claimBody?.p_body)).toContain("reply URGENT");
  });
});

describe("a closed date with a note", () => {
  const HOLIDAY_NOTE = "Closed for the holiday, back Monday.";
  const AWAY_MESSAGE =
    "Hi Dana, thanks for texting Ace Plumbing. For an emergency reply URGENT.";

  async function sentBody(closedOn: string): Promise<unknown> {
    const company = awayCompanyStub({
      business_hours_exceptions: [
        { from: closedOn, to: closedOn, hours: null, note: HOLIDAY_NOTE },
      ],
    });
    let claimBody: Record<string, unknown> | undefined;
    const claim = stubRoute(rpcMatch(env, "claim_auto_reply"), (c) => {
      claimBody = c.body as Record<string, unknown>;
      return { message: messageRow({ status: "queued" }) };
    });
    const persist = stubRoute(
      (url, request) =>
        request.method === "PATCH" && url.pathname === "/rest/v1/messages",
      () => [messageRow({ telnyx_message_id: "telnyx-away-1" })],
    );
    serve(company, convStub(), ...sendGateStubs(), claim, telnyxStub(), persist);

    await call();
    return claimBody?.p_body;
  }

  it("opens the reply with the note on that date", async () => {
    await expect(sentBody("2026-06-30")).resolves.toBe(`${HOLIDAY_NOTE}\n\n${AWAY_MESSAGE}`);
  });

  it("leaves the note out on every other evening", async () => {
    await expect(sentBody("2026-12-26")).resolves.toBe(AWAY_MESSAGE);
  });
});

describe("maybeSendAwayReply — skips", () => {
  it("does nothing when away is disabled", async () => {
    // #307 changed WHERE this is decided: the toggle is now resolved per
    // number, so the conversation is read alongside the company rather than
    // after it. The company read can no longer short-circuit on its own, and
    // this test no longer asserts that it does — the two reads are issued
    // together, which is one round trip where the old order paid two.
    const company = awayCompanyStub({ away_enabled: false });
    const conv = convStub();
    const claim = stubRoute(rpcMatch(env, "claim_auto_reply"), () => ({}));
    serve(company, conv, claim);
    await call();
    expect(claim.calls).toHaveLength(0);
  });

  it("leaves a text with one of the business's own emergency words to the emergency reply", async () => {
    const claim = stubRoute(rpcMatch(env, "claim_auto_reply"), () => ({}));
    serve(awayCompanyStub(), convStub(), ...sendGateStubs(), claim);
    await call("LEAK in the basement", AFTER_HOURS, true);
    expect(claim.calls).toHaveLength(0);
  });

  it("does nothing during business hours (company-local clock)", async () => {
    const company = awayCompanyStub();
    const conv = convStub();
    const claim = stubRoute(rpcMatch(env, "claim_auto_reply"), () => ({}));
    serve(company, conv, claim);
    await call("no hot water", OPEN_HOURS);
    expect(claim.calls).toHaveLength(0);
  });

  it("AW-N1: a line that switched away OFF stays silent while the workspace is on", async () => {
    // The service line runs an after-hours reply and the sales line does not.
    // Before #307 the toggle was company-wide, so the sales line answered at
    // 9pm with the service line's text and there was no setting that stopped
    // it. This is the case the per-number toggle exists for.
    const company = awayCompanyStub({ away_enabled: true });
    const conv = convStub({ away_enabled: false });
    const claim = stubRoute(rpcMatch(env, "claim_auto_reply"), () => ({}));
    serve(company, conv, claim);
    await call();
    expect(claim.calls).toHaveLength(0);
  });

  it("AW-N2: a line keeps its OWN hours, not the workspace's", async () => {
    // OPEN_HOURS is inside the company's schedule, so the company clock says
    // "open" and no reply is due. The line is open only on Sunday morning, so
    // its own clock says after-hours and the reply IS due. Resolving the
    // message but not the clock would have sent the sales line's text on the
    // service line's schedule — worse than not supporting it, because it looks
    // configured. (`{}` would mean the line has no hours at all, #721.)
    const company = awayCompanyStub();
    const conv = convStub({ business_hours: { sun: { open: "09:00", close: "10:00" } } });
    const gates = sendGateStubs();
    const telnyx = telnyxStub();
    const claim = stubRoute(rpcMatch(env, "claim_auto_reply"), () => ({
      message: messageRow({ status: "queued" }),
    }));
    const persist = stubRoute(
      (url, request) =>
        request.method === "PATCH" && url.pathname === "/rest/v1/messages",
      () => [messageRow({ telnyx_message_id: "telnyx-away-n2" })],
    );
    serve(company, conv, ...gates, claim, telnyx, persist);
    await call("no hot water", OPEN_HOURS);
    expect(claim.calls).toHaveLength(1);
  });

  it("does not fire on a STOP keyword even after-hours (guard blocks)", async () => {
    const company = awayCompanyStub();
    const conv = convStub();
    const gates = sendGateStubs();
    const claim = stubRoute(rpcMatch(env, "claim_auto_reply"), () => ({}));
    serve(company, conv, ...gates, claim);
    await call("STOP");
    // The guard's keyword check runs before the RPC, so it is never called.
    expect(claim.calls).toHaveLength(0);
  });

  it("honors the opt-out mirror via the guard (RPC skips)", async () => {
    const company = awayCompanyStub();
    const conv = convStub();
    const gates = sendGateStubs();
    const telnyx = telnyxStub();
    const claim = stubRoute(rpcMatch(env, "claim_auto_reply"), () => ({
      skipped: "recipient_opted_out",
    }));
    serve(company, conv, ...gates, claim, telnyx);
    await call();
    expect(claim.calls).toHaveLength(1);
    expect(telnyx.calls).toHaveLength(0); // never dispatched to an opted-out contact
  });
});

/**
 * #307 — the away reply is the LINE's, not the workspace's.
 *
 * AR-1 is the deploy-day guarantee: every number is all-null when this ships,
 * so the reply a customer receives must be byte-for-byte what they received
 * before. AR-3 is the coherence the issue is about — the name merged into the
 * text is the same one the caller hears on that line's greeting.
 */
describe("#307 a second line replies as itself", () => {
  /** Runs the away branch with the given number overrides, returning the body sent. */
  async function bodyFor(
    overrides: { label?: string | null; away_message?: string | null },
  ): Promise<string> {
    const company = awayCompanyStub();
    const conv = convStub(overrides);
    const gates = sendGateStubs();
    const telnyx = telnyxStub();
    let claimBody: Record<string, unknown> | undefined;
    const claim = stubRoute(rpcMatch(env, "claim_auto_reply"), (c) => {
      claimBody = c.body as Record<string, unknown>;
      return { message: messageRow({ status: "queued" }) };
    });
    const persist = stubRoute(
      (url, request) =>
        request.method === "PATCH" && url.pathname === "/rest/v1/messages",
      () => [messageRow({ telnyx_message_id: "telnyx-away-1" })],
    );
    serve(company, conv, ...gates, claim, telnyx, persist);

    await call();
    return requireString(claimBody?.p_body ?? "");
  }

  it("AR-1: a number with no overrides sends exactly what it sent before", async () => {
    // The deploy-day guarantee. Every number is all-null when this ships, so
    // the reply a customer receives is byte-for-byte the one they got before.
    await expect(bodyFor({})).resolves.toBe(
      "Hi Dana, thanks for texting Ace Plumbing. For an emergency reply URGENT.",
    );
  });

  it("AR-2: the line's own away message wins", async () => {
    const body = await bodyFor({ away_message: "Sales is closed. We open at 8." });
    expect(body).toBe("Sales is closed. We open at 8.");
  });

  it("AR-3: the name merged in is the LINE's name", async () => {
    // The coherence the issue is about: somebody who rings the sales line and
    // then texts it should meet ONE business, not two.
    const body = await bodyFor({ label: "Ace Plumbing Sales" });
    expect(body).toContain("Ace Plumbing Sales");
  });

  it("AR-5: the line's columns are actually asked for", async () => {
    // The stub returns them whatever the select requests, so AR-1..AR-4 would
    // all pass against a query that never fetched them — the resolver reads
    // undefined, treats it as inherit, and no override could ever take
    // effect. Found by breaking it.
    const company = awayCompanyStub();
    const conv = convStub({ away_message: "Sales is closed." });
    const gates = sendGateStubs();
    const telnyx = telnyxStub();
    const claim = stubRoute(rpcMatch(env, "claim_auto_reply"), () => ({
      message: messageRow({ status: "queued" }),
    }));
    const persist = stubRoute(
      (url, request) =>
        request.method === "PATCH" && url.pathname === "/rest/v1/messages",
      () => [messageRow({ telnyx_message_id: "telnyx-away-1" })],
    );
    serve(company, conv, ...gates, claim, telnyx, persist);

    await call();

    const select = conv.calls[0]?.url.searchParams.get("select") ?? "";
    expect(select).toContain("label");
    expect(select).toContain("away_message");
  });

  it("AR-4: a blank override is not an override", async () => {
    // A form posting "" when a box is cleared must not send an empty reply,
    // nor merge an empty business name into one.
    const body = await bodyFor({ label: "   ", away_message: "" });
    expect(body).toBe(
      "Hi Dana, thanks for texting Ace Plumbing. For an emergency reply URGENT.",
    );
  });
});
