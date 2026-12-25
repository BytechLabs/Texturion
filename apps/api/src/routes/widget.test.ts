/**
 * #232 — the widget intake, which is a public write endpoint on other people's
 * websites that spends money per use.
 *
 * So what this suite defends is mostly REFUSALS. The happy path is one test;
 * the rest are the ways a stranger, a bot or a broken embed must be stopped
 * before anything costs a segment.
 */
import { readFileSync } from "node:fs";

import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  hashWidgetCode,
  mintWidgetCode,
  normaliseVisitorNumber,
  WIDGET_CODE_TTL_SECONDS,
  WIDGET_CODES_PER_NUMBER_PER_DAY,
  WIDGET_CODES_PER_COMPANY_PER_DAY,
  WIDGET_CODES_PER_NETWORK_PER_DAY,
  widgetRoutes,
} from "./widget";
import type { AppEnv } from "../context";
import type { Env } from "../env";
import { ApiError } from "../http/errors";
import { runPreSendGates, sendSystemText } from "../messaging/send";
import type * as Send from "../messaging/send";
import { widgetBudgetCopy } from "../notifications/widget-budget";
import { supabaseStub } from "../test/routes-harness";
import { clearedFor, completeEnv, stubFetch } from "../test/support";
import { resolveWidgetNumber } from "./widget-number";
import type * as WidgetNumber from "./widget-number";

vi.mock("../messaging/send", async (importOriginal) => ({
  ...(await importOriginal<typeof Send>()),
  runPreSendGates: vi.fn(),
  sendSystemText: vi.fn(),
}));
vi.mock("./widget-number", async (importOriginal) => ({
  ...(await importOriginal<typeof WidgetNumber>()),
  resolveWidgetNumber: vi.fn(),
}));

describe("the number a visitor typed", () => {
  it("accepts the shapes a person actually types", () => {
    // One field on somebody's plumber's website, filled in by a homeowner on a
    // phone. Every one of these is the same number.
    for (const typed of [
      "5551234567",
      "555 123 4567",
      "(555) 123-4567",
      "555-123-4567",
      "15551234567",
      "+1 555 123 4567",
    ]) {
      expect(normaliseVisitorNumber(typed)).toBe("+15551234567");
    }
  });

  it("refuses what it cannot text, rather than guessing", () => {
    // The alternative to refusing is texting somebody else, which is worse than
    // an error message on a form.
    for (const typed of ["", "123", "abcdefghij", "555-12", "+", "++15551234567"]) {
      expect(normaliseVisitorNumber(typed)).toBeNull();
    }
  });

  it("keeps a longer international number when it is written as one", () => {
    // The send gates refuse non-NANP anyway, and refusing it HERE would report
    // "that is not a number" about a number that plainly is one.
    expect(normaliseVisitorNumber("+442071234567")).toBe("+442071234567");
  });
});

describe("the code", () => {
  it("is six digits, keeping a leading zero", () => {
    // A five-digit code that happens to start with a zero is a quietly weaker
    // code, and the padding is the only thing preventing it.
    for (let i = 0; i < 200; i += 1) {
      expect(mintWidgetCode()).toMatch(/^\d{6}$/);
    }
  });

  it("is not the same code twice in a row", () => {
    // Not a randomness test — a guard against the plausible mistake of minting
    // once at module scope, which would hand every visitor the same code.
    const drawn = new Set(Array.from({ length: 200 }, () => mintWidgetCode()));
    expect(drawn.size).toBeGreaterThan(150);
  });

  it("hashes with the row's id, so two identical codes do not collide", async () => {
    // Six digits means collisions are ordinary, not exotic. Without the salt,
    // one rainbow table covers every code this product will ever send.
    const [a, b, again] = await Promise.all([
      hashWidgetCode("11111111-1111-4111-8111-111111111111", "123456"),
      hashWidgetCode("22222222-2222-4222-8222-222222222222", "123456"),
      hashWidgetCode("11111111-1111-4111-8111-111111111111", "123456"),
    ]);
    expect(a).not.toBe(b);
    expect(a).toBe(again);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toContain("123456");
  });
});

describe("the numbers this feature is bounded by", () => {
  it("caps a single number well below a company's day", () => {
    // The per-number budget is the one that stops the platform becoming an
    // amplifier: without it, a widget is a way to text one person once per
    // workspace, and there is no ceiling on the number of workspaces.
    expect(WIDGET_CODES_PER_NUMBER_PER_DAY).toBeLessThan(10);
  });

  it("expires a code in minutes, not hours", () => {
    // Long enough for a phone in another room; short enough that a code read
    // over somebody's shoulder is worthless by the time it is used.
    expect(WIDGET_CODE_TTL_SECONDS).toBeLessThanOrEqual(900);
    expect(WIDGET_CODE_TTL_SECONDS).toBeGreaterThanOrEqual(120);
  });
});

describe("what the two endpoints refuse to tell a caller", () => {
  it("answers every failed code the same way", () => {
    // Wrong, expired, spent, unknown id — one sentence. A visitor standing on a
    // plumber's website can act on none of the distinctions, and a caller who
    // COULD tell them apart would learn which verification ids exist and which
    // codes are still live.
    //
    // Asserted against the source because the alternative is a route test that
    // stubs five failure modes and proves only that the stubs were written.
    const source = readFileSync(
      new URL("widget.ts", import.meta.url),
      "utf8",
    );
    const answerBranch = source.slice(source.indexOf("api_answer_widget_verification"));
    const messages = [...answerBranch.matchAll(/"([^"]*did not work[^"]*)"/g)];
    expect(messages).toHaveLength(1);
    // And the reason the RPC gave is never handed back.
    expect(answerBranch).not.toContain("result.reason");
  });

  it("spends the code before the message is threaded", () => {
    // A code answered correctly is used up whether or not everything after it
    // succeeds. The other order leaves a live code behind whenever threading
    // fails — a replayable credential created by an error path.
    const source = readFileSync(
      new URL("widget.ts", import.meta.url),
      "utf8",
    );
    const verify = source.indexOf("api_answer_widget_verification");
    expect(verify).toBeGreaterThanOrEqual(0);
    expect(source.indexOf('"thread_widget_message"')).toBeGreaterThan(verify);
  });

  it("threads a widget submission with its verification key", () => {
    const source = readFileSync(
      new URL("widget.ts", import.meta.url),
      "utf8",
    );
    expect(source).toContain('"thread_widget_message"');
    expect(source).toContain("p_idempotency_key: `widget:${body.verificationId}`");
  });

  it("uses the inbound workflow only after threading a new widget message", () => {
    const route = readFileSync(new URL("widget.ts", import.meta.url), "utf8");
    const pipeline = readFileSync(new URL("../messaging/inbound.ts", import.meta.url), "utf8");
    const guard = route.indexOf("if (!landed.created)");
    const thread = route.indexOf('"thread_widget_message"');
    expect(thread).toBeGreaterThanOrEqual(0);
    expect(guard).toBeGreaterThan(thread);
    expect(route.indexOf("await finishThreadedInbound")).toBeGreaterThan(guard);
    const shared = pipeline.slice(pipeline.indexOf("export async function finishThreadedInbound"));
    expect(shared).toContain("await maybeSendAwayReply(env, db,");
    expect(shared).toContain("await notifyInboundMessage(");
  });

  it("resolves the line once, for both halves of a submission", () => {
    // The code is sent in one request and the message threaded in another,
    // minutes later. Two copies of "oldest active" agreed by accident; the
    // moment a workspace can choose, two copies are two chances to disagree —
    // and the visitor would prove their phone against one line while the
    // crew's reply arrived from another.
    const source = readFileSync(
      new URL("widget.ts", import.meta.url),
      "utf8",
    );
    const calls = [...source.matchAll(/resolveWidgetNumber\(/g)];
    expect(calls).toHaveLength(2);
    // And neither half went back to querying numbers for itself.
    expect(source).not.toContain('.from("phone_numbers")');
  });
});

const KEY = "11111111-1111-4111-8111-111111111111";
const COMPANY = "22222222-2222-4222-8222-222222222222";
const OWNER = "33333333-3333-4333-8333-333333333333";
const CLAIM = "44444444-4444-4444-8444-444444444444";

function startWorld(env: Env, claim: Record<string, unknown> = { allowed: true, id: CLAIM }) {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_company_for_widget_key", () => Response.json(COMPANY));
  sb.on("POST", "/rest/v1/rpc/api_claim_widget_verification", () => claim);
  sb.on("PATCH", "/rest/v1/widget_verifications", () => []);
  sb.on("GET", "/rest/v1/companies", () => ({ name: "Acme Plumbing", locale: "en" }));
  sb.on("GET", "/rest/v1/company_members", () => [{ user_id: OWNER }]);
  sb.on("GET", `/auth/v1/admin/users/${OWNER}`, () => ({ id: OWNER, email: "owner@example.com" }));
  const emails: Record<string, unknown>[] = [];
  const captchaSecrets: (string | null)[] = [];
  stubFetch(
    sb.route,
    async (url, request) => {
      if (url.href !== "https://api.resend.com/emails") return undefined;
      emails.push(await request.clone().json<Record<string, unknown>>());
      return Response.json({ id: "email_1" });
    },
    async (url, request) => {
      if (url.hostname !== "challenges.cloudflare.com") return undefined;
      captchaSecrets.push(new URLSearchParams(await request.clone().text()).get("secret"));
      return Response.json({ success: true, action: "widget", hostname: "app.loonext.com" });
    },
  );
  return { sb, emails, captchaSecrets };
}

function start(env: Env, body: Record<string, unknown> = {}) {
  return new Hono<AppEnv>().route("/", widgetRoutes).request(
    "/widget/start",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "2001:db8:1:2::9" },
      body: JSON.stringify({ widgetKey: KEY, phone: "5551234567", ...body }),
    },
    env,
  );
}

describe("POST /widget/start", () => {
  beforeEach(() => {
    vi.mocked(resolveWidgetNumber).mockResolvedValue({ id: "line", number_e164: "+15550001111" });
    vi.mocked(runPreSendGates).mockResolvedValue(clearedFor("+15551234567"));
    vi.mocked(sendSystemText).mockResolvedValue({ ok: true, telnyxMessageId: "msg" } as Awaited<ReturnType<typeof sendSystemText>>);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("gives every refusal the same answer", async () => {
    const env = completeEnv();
    startWorld(env, { allowed: false, reason: "ip_cap" });
    const capped = await start(env);
    const expected = await capped.json();
    expect(capped.status).toBe(403);

    for (const code of ["recipient_opted_out", "sending_suspended", "registration_pending"] as const) {
      vi.mocked(runPreSendGates).mockRejectedValueOnce(new ApiError(code, "The real reason."));
      const res = await start(env);
      expect(res.status, code).toBe(403);
      await expect(res.json(), code).resolves.toEqual(expected);
    }
  });

  it("answers a French button in French", async () => {
    const env = completeEnv();
    startWorld(env, { allowed: false, reason: "ip_cap" });
    const res = await start(env, { lang: "fr-CA" });
    expect(res.status).toBe(403);
    expect((await res.json<{ error: { message: string } }>()).error.message).toContain("texter ce numéro");
  });

  it("counts the visitor's whole network against its share of the day", async () => {
    const env = completeEnv();
    const { sb, emails } = startWorld(env);
    expect((await start(env)).status).toBe(202);
    expect(sb.find("POST", "/rest/v1/rpc/api_claim_widget_verification")[0].body).toMatchObject({
      p_ip: "2001:db8:1:2::/64",
      p_ip_cap: WIDGET_CODES_PER_NETWORK_PER_DAY,
      p_company_cap: WIDGET_CODES_PER_COMPANY_PER_DAY,
    });
    expect(emails).toHaveLength(0);
  });

  it("tells the owner when the day's codes are gone and nobody finished", async () => {
    const env = completeEnv();
    const { emails } = startWorld(env, { allowed: true, id: CLAIM, spent_unverified: true });
    expect((await start(env)).status).toBe(202);
    await vi.waitFor(() => expect(emails).toHaveLength(1));
    expect(emails[0]).toMatchObject({
      to: ["owner@example.com"],
      subject: "Acme Plumbing: your website button is paused for today",
    });
    expect(emails[0].text).toContain("https://app.loonext.com/settings/numbers");
  });

  it("checks the captcha with the button's own secret once both keys are set", async () => {
    const shared: Env = { ...completeEnv(), TURNSTILE_SECRET_KEY: "shared-secret" };
    const own: Env = { ...shared, TURNSTILE_WIDGET_SITE_KEY: "own-key", TURNSTILE_WIDGET_SECRET_KEY: "own-secret" };
    const { captchaSecrets } = startWorld(shared);
    expect((await start(shared, { turnstileToken: "token" })).status).toBe(202);
    expect((await start(own, { turnstileToken: "token" })).status).toBe(202);
    expect(captchaSecrets).toEqual(["shared-secret", "own-secret"]);

    const app = new Hono<AppEnv>().route("/", widgetRoutes);
    await expect((await app.request("/widget/challenge-key", {}, shared)).json()).resolves.toEqual({ site_key: null });
    await expect((await app.request("/widget/challenge-key", {}, own)).json()).resolves.toEqual({ site_key: "own-key" });
  });
});

describe(widgetBudgetCopy, () => {
  it("writes to a French reader in French", () => {
    const { subject, text } = widgetBudgetCopy("Acme", 50, "https://app.loonext.com", "fr-CA");
    expect(subject).toBe("Acme : le bouton de votre site est en pause pour aujourd'hui");
    expect(text).toContain("Remplacer la clé");
  });
});
