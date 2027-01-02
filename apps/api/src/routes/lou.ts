/**
 * POST /v1/lou/answers: one question for Lou, and its answer (D267).
 *
 *   { said: [{ role: "user" | "assistant", content }] }
 *   200 { outcome, answer, parts, looked_at, words, waiting, lost }
 *
 * `said` is the conversation so far with the question last. Nothing else is
 * taken from the request: who is asking, their role, the workspace, its plan,
 * its name, its time zone and its language are read from the sign-in and the
 * database. A body that named any of them would be naming whose records to read.
 *
 * Off for every workspace until one is switched on (`rollout:lou`), and off with
 * the AI switch. A workspace that is off is answered as a server where Lou was
 * never set up.
 *
 * A screen shows `parts`, each as what it is, as text only: a record's words
 * are never a link, a picture or markup. `outcome` says when there is nothing
 * to show and why, and the screen has its own words for each.
 *
 * `waiting` is what Lou proposed, one card each, in the server's words for the
 * person's language, beside the proposal's own id, which a press names. No
 * request and no record's id is in it. `lost` says that Lou proposed something
 * and none of it waits. Lou proposes only where the workspace is also switched
 * on for that (`rollout:lou-acts`). Elsewhere it is not handed the tool.
 *
 * What a person does with a proposal, each by the proposal's own id and nothing
 * else (`ai/lou-press.ts`):
 *
 *   POST /v1/lou/proposals/:id/press    200 { outcome, code, undo }
 *   POST /v1/lou/sets/:id/press         { proposals: [id] }
 *                                       200 { outcome, results: [{ id, outcome, code, undo }], waiting: [id] }
 *   POST /v1/lou/proposals/:id/dismiss  200 { outcome, dismissed }
 *   POST /v1/lou/proposals/:id/undo     200 { outcome, code }
 *
 * A press runs the request the server kept, through the app's own routes, with
 * the sign-in of the person who pressed. Nothing of the request comes from the
 * press, and nothing a route answers is kept but its status and the kind of a
 * refusal. No model is part of any of these.
 */
import { resolveLocale } from "@loonext/shared";
import { Hono } from "hono";
import { z } from "zod";

import { louBegin, louHolding } from "../ai/lou-asking";
import { LOU_SAID_CHARS, LOU_SAID_TURNS, louAnswer, louProblem, louZone } from "../ai/lou-answer";
import type { LouAnswer, LouAnswerOutcome, LouAsker } from "../ai/lou-answer";
import { louScreenWords } from "../ai/lou-facts";
import { LOU_PRESS_SET_MOST, LOU_SAYS_WHY, louDismiss, louPressOne, louPressSet, louUndo } from "../ai/lou-press";
import type { LouPressing, LouSent, LouStands, LouTook } from "../ai/lou-press";
import { louReaderFor, LouUnavailableError } from "../ai/lou-reader";
import { requireCapability } from "../auth/company";
import { loadConnectAccount } from "../billing/connect";
import { hasLiveSubscription, PLAN_IDS, SUBSCRIPTION_STATUSES } from "../billing/plans";
import type { LocalSubscriptionStatus, PlanId } from "../billing/plans";
import type { Context } from "hono";

import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { isFlagOn, isKilled } from "../flags/evaluate";
import { afterResponse } from "../http/after-response";
import { ownApp } from "../http/own-app";
import { parseJsonBody, pathUuid, unwrap } from "./core/http";
import { workspaceCurrency } from "./payments";

/** The most turns a request may send. Lou reads the last {@link LOU_SAID_TURNS} of them. */
export const LOU_SAID_SENT = LOU_SAID_TURNS * 2;

const bodySchema = z.strictObject({
  said: z
    .array(z.strictObject({ role: z.enum(["user", "assistant"]), content: z.string().max(LOU_SAID_CHARS) }))
    .min(1)
    .max(LOU_SAID_SENT),
});

/** How a question ended, for the screen. `busy` is the route's own: the question was not let in. */
export type LouShownOutcome = LouAnswerOutcome | "busy";

/**
 * What a screen is given. What the answer cost and which tools ran stay on the server. With an
 * answer come the server's own words for drawing it, in the answer's language: a screen writes
 * neither the line over a draft nor the mark beside Lou's own working itself.
 */
function shownTo(
  answer: Pick<LouAnswer, "answer" | "parts" | "lookedAt" | "waiting"> & { readonly outcome: LouShownOutcome },
  locale: LouAsker["locale"] = "en",
) {
  return {
    outcome: answer.outcome,
    answer: answer.answer,
    parts: answer.parts,
    looked_at: answer.lookedAt,
    words: answer.parts.length > 0 ? louScreenWords(locale) : null,
    waiting: answer.waiting.cards.map((one) => ({ id: one.id, set: one.set, card: one.card })),
    lost: answer.waiting.lost,
  };
}

const nothing = (outcome: LouShownOutcome) => shownTo({ outcome, answer: null, parts: [], lookedAt: [], waiting: { cards: [], lost: false } });

const NOT_SET_UP = nothing("not_set_up");
/** Lou is still answering this person's, or this workspace's, earlier questions. */
const BUSY = nothing("busy");
const STEPPED_BACK = nothing("stepped_back");

interface CompanyRow {
  name: string | null;
  plan: string | null;
  subscription_status: string | null;
  timezone: string | null;
  locale: string | null;
}

/** The plan, while the workspace has a live subscription. */
function livePlan(company: CompanyRow | undefined): PlanId | null {
  const status = company?.subscription_status;
  const live =
    typeof status === "string" &&
    (SUBSCRIPTION_STATUSES as readonly string[]).includes(status) &&
    hasLiveSubscription(status as LocalSubscriptionStatus);
  const plan = company?.plan;
  return live && typeof plan === "string" && (PLAN_IDS as readonly string[]).includes(plan) ? (plan as PlanId) : null;
}

/** Who is asking, from the sign-in and the database and nothing else. */
async function askerOf(c: Context<AppEnv>, db: ReturnType<typeof getDb>): Promise<LouAsker> {
  const companyId = c.get("companyId");
  const userId = c.get("userId");
  const [companies, profiles] = await Promise.all([
    db.from("companies").select("name,plan,subscription_status,timezone,locale").eq("id", companyId).limit(1),
    db.from("profiles").select("display_name,locale").eq("user_id", userId).limit(1),
  ]);
  const [company] = unwrap<CompanyRow[]>(companies, "company lookup for Lou");
  const [profile] = unwrap<{ display_name: string | null; locale: string | null }[]>(profiles, "profile lookup for Lou");
  return {
    companyId,
    userId,
    role: c.get("role"),
    plan: livePlan(company),
    ...(profile?.display_name ? { name: profile.display_name } : {}),
    ...(company?.name ? { workspace: company.name } : {}),
    ...(company?.timezone ? { timezone: company.timezone } : {}),
    locale: resolveLocale(profile?.locale, company?.locale).startsWith("fr") ? "fr" : "en",
  };
}

export const louRoutes = new Hono<AppEnv>();

louRoutes.post("/lou/answers", requireCapability("conversations.read"), async (c) => {
  const env = getEnv(c.env);
  const companyId = c.get("companyId");
  const userId = c.get("userId");
  const { said } = await parseJsonBody(c, bodySchema);
  const db = getDb(env);

  if ((await isKilled(env, "kill:ai", companyId, db)) || !(await isFlagOn(env, "rollout:lou", companyId, db))) {
    return c.json(NOT_SET_UP);
  }

  const who = await askerOf(c, db);

  // A person has a few questions running at most. One that cannot be counted is not run.
  const room = await louBegin(db, companyId, userId);
  if (!room.allowed) return c.json(room.why === "busy" ? BUSY : STEPPED_BACK);
  const holding = louHolding(db, room.id);
  // The whole question is handed over to be finished, whether or not the caller waits for
  // the answer. A person who closes the screen would otherwise stop it half way, with what
  // it took from the workspace's purse never put back and its place still counted.
  const work = (async () => {
    try {
      // The currency an amount on a card is said in, asked for only where Lou proposed something.
      const currency = async () => workspaceCurrency(db, companyId, await loadConnectAccount(db, companyId));
      // Lou is handed the tool that proposes only where the workspace is switched on for it.
      const proposes = await isFlagOn(env, "rollout:lou-acts", companyId, db);
      return shownTo(await louAnswer(env, db, who, said, { holding, currency, proposes }), who.locale);
    } finally {
      await holding.close();
    }
  })();
  afterResponse(
    c,
    work.catch(() => null),
  );
  return c.json(await work);
});

/**
 * The headers of the person's own request that say who they are, which app they use and where
 * they are, so the change is recorded as theirs in full. No others are passed on.
 */
const PASSED_ON = ["Authorization", "X-Client", "X-App-Version", "Accept-Language", "User-Agent", "CF-Connecting-IP", "CF-IPCountry"] as const;

/** The most of a refusal that is read to find its kind. */
const REFUSAL_CHARS = 4000;

/** The most of a yes that is read for the word that says what became of the thing itself. */
const BECAME_CHARS = 200_000;

/** What stands in an answer at the end of these names, or nothing where a name leads nowhere. */
function standsAt(answer: unknown, names: readonly string[]): unknown {
  let at = answer;
  for (const name of names) {
    if (typeof at !== "object" || at === null || Array.isArray(at) || !Object.hasOwn(at, name)) return undefined;
    at = (at as Record<string, unknown>)[name];
  }
  return at;
}

/**
 * The word an answer holds at the first of these places that holds anything, and whether a
 * reason stands beside it. No word where none does, or what stands there is no short word.
 */
function becameOf(answer: unknown, places: readonly (readonly string[])[]): { became: string | null; why: boolean } {
  for (const names of places) {
    const at = standsAt(answer, names);
    if (at === undefined || at === null) continue;
    if (typeof at !== "string" || at.length > 64) break;
    const reason = standsAt(answer, [...names.slice(0, -1), LOU_SAYS_WHY]);
    return { became: at, why: typeof reason === "string" && reason !== "" };
  }
  return { became: null, why: false };
}

/** How many an answer says were done: the number that stands there, or how many things a list there holds. Of a list nothing else is read. */
function didOf(answer: unknown, names: readonly string[]): number | null {
  const at = standsAt(answer, names);
  if (Array.isArray(at)) return at.length;
  return typeof at === "number" && Number.isInteger(at) && at >= 0 ? at : null;
}

/**
 * How many of the things a request adds stand in the list an answer holds, each under what
 * names it, with its words, and not as what it must not be. Nothing where no list stands there.
 */
function standOf(answer: unknown, stands: LouStands): number | null {
  const list = standsAt(answer, stands.at);
  if (!Array.isArray(list)) return null;
  const there = new Map<string, Record<string, unknown>>();
  for (const one of list as unknown[]) {
    if (typeof one !== "object" || one === null || Array.isArray(one)) return null;
    const by = (one as Record<string, unknown>)[stands.by];
    if (typeof by !== "string") return null;
    there.set(by.toLowerCase(), one as Record<string, unknown>);
  }
  return stands.each.filter((asked) => {
    const found = there.get(asked.by);
    if (asked.holds === null) return found === undefined;
    const { holds } = asked;
    return found !== undefined && Object.keys(holds).every((field) => found[field] === holds[field]);
  }).length;
}

/** A yes read whole, or undefined where it is too long or cannot be read. */
async function yesOf(response: Response): Promise<unknown> {
  try {
    const text = await response.text();
    return text.length > BECAME_CHARS ? undefined : (JSON.parse(text) as unknown);
  } catch {
    return undefined;
  }
}

/**
 * Sends a request through the app's own routes as the person who pressed: their own
 * sign-in, in the workspace they pressed in. Every check a request of theirs passes from
 * outside, it passes here. Of the answer, the status and the kind of a refusal are read, and
 * for a route whose yes says what became of the thing itself, that one word.
 */
function sendAs(c: Context<AppEnv>): (request: LouSent) => Promise<LouTook> {
  const serve = ownApp();
  const headers = new Headers({ "X-Company-Id": c.get("companyId"), Accept: "application/json" });
  for (const name of PASSED_ON) {
    const value = c.req.header(name);
    if (value !== undefined) headers.set(name, value);
  }
  let platform: ExecutionContext | undefined;
  try {
    platform = c.executionCtx as ExecutionContext;
  } catch {
    // No execution context where a test calls the app directly.
  }
  return async function send({ method, path, body, key, went, many, stands }) {
    // No way to send is not a yes, and neither is a press that brought no sign-in.
    if (serve === null || !headers.has("Authorization")) throw new Error("lou: nothing to send through");
    const sent = new Headers(headers);
    if (key !== null) sent.set("Idempotency-Key", key);
    const holds = method !== "GET" && method !== "DELETE" && body !== null;
    if (holds) sent.set("Content-Type", "application/json");
    const request = new Request(new URL(path, c.req.url), { method, headers: sent, ...(holds ? { body: JSON.stringify(body) } : {}) });
    const response = await serve(request, c.env, platform);
    let code: string | null = null;
    let became: string | null = null;
    let why = false;
    let did: number | null = null;
    if (response.status >= 200 && response.status <= 299 && (went !== null || many !== undefined || stands !== undefined)) {
      const answer = await yesOf(response);
      if (went !== null) ({ became, why } = becameOf(answer, went));
      if (many !== undefined) did = didOf(answer, many.at);
      if (stands !== undefined) did = standOf(answer, stands);
    } else if (response.status >= 400) {
      try {
        const refusal: unknown = JSON.parse((await response.text()).slice(0, REFUSAL_CHARS));
        const kind = typeof refusal === "object" && refusal !== null ? (refusal as { error?: { code?: unknown } }).error?.code : null;
        if (typeof kind === "string") code = kind;
      } catch {
        // A refusal that is not the app's own form has no kind.
      }
    } else {
      await response.body?.cancel().catch(() => {});
    }
    return many === undefined && stands === undefined ? { status: response.status, code, became, why } : { status: response.status, code, became, why, did };
  };
}

/** Why no press is taken here, or everything a press needs of the person. */
async function pressingOf(c: Context<AppEnv>): Promise<LouPressing | "not_set_up" | "not_allowed" | "stepped_back"> {
  const env = getEnv(c.env);
  const companyId = c.get("companyId");
  const db = getDb(env);
  if ((await isKilled(env, "kill:ai", companyId, db)) || !(await isFlagOn(env, "rollout:lou", companyId, db)) || !(await isFlagOn(env, "rollout:lou-acts", companyId, db))) {
    return "not_set_up";
  }
  const who = await askerOf(c, db);
  let reader;
  try {
    reader = await louReaderFor(env, db, who);
  } catch (error) {
    if (!(error instanceof LouUnavailableError)) {
      louProblem("reader", error instanceof Error ? error.name : typeof error);
      return "stepped_back";
    }
    if (error.reason === "not_allowed") return "not_allowed";
    return error.reason === "database_busy" ? "stepped_back" : "not_set_up";
  }
  return {
    db,
    companyId,
    userId: who.userId,
    role: who.role,
    reader,
    showing: { timezone: louZone(who.timezone), locale: who.locale === "fr" ? "fr" : "en", now: new Date() },
    currency: async () => workspaceCurrency(db, companyId, await loadConnectAccount(db, companyId)),
    send: sendAs(c),
    onProblem: louProblem,
  };
}

/**
 * A press is finished whether or not the caller waits: one that stopped half way would
 * leave a proposal pressed and never said to be done.
 */
async function finished<T>(c: Context<AppEnv>, work: Promise<T>): Promise<T> {
  afterResponse(
    c,
    work.catch(() => null),
  );
  return work;
}

louRoutes.post("/lou/proposals/:id/press", requireCapability("conversations.read"), async (c) => {
  const id = pathUuid(c, "id");
  const pressing = await pressingOf(c);
  if (typeof pressing === "string") return c.json({ outcome: pressing, code: null, undo: false });
  const pressed = await finished(c, louPressOne(id, pressing));
  return c.json({ outcome: pressed.outcome, code: pressed.code, undo: pressed.undo });
});

/** The proposals the person was shown, by their own ids. An id may come in capitals, and is answered in small letters. */
const setSchema = z.strictObject({ proposals: z.array(z.uuid()).min(1).max(LOU_PRESS_SET_MOST) });

louRoutes.post("/lou/sets/:id/press", requireCapability("conversations.read"), async (c) => {
  const set = pathUuid(c, "id");
  const { proposals } = await parseJsonBody(c, setSchema);
  const pressing = await pressingOf(c);
  if (typeof pressing === "string") return c.json({ outcome: pressing, results: [], waiting: [] });
  const pressed = await finished(c, louPressSet(set, proposals, pressing));
  return c.json({
    outcome: pressed.outcome,
    results: pressed.results.map((one) => ({ id: one.id, outcome: one.outcome, code: one.code, undo: one.undo })),
    waiting: [...pressed.waiting],
  });
});

louRoutes.post("/lou/proposals/:id/dismiss", requireCapability("conversations.read"), async (c) => {
  const id = pathUuid(c, "id");
  const pressing = await pressingOf(c);
  if (typeof pressing === "string") return c.json({ outcome: pressing, dismissed: false });
  const dismissed = await louDismiss(id, pressing);
  return c.json({ outcome: dismissed ? "dismissed" : "gone", dismissed });
});

louRoutes.post("/lou/proposals/:id/undo", requireCapability("conversations.read"), async (c) => {
  const id = pathUuid(c, "id");
  const pressing = await pressingOf(c);
  if (typeof pressing === "string") return c.json({ outcome: pressing, code: null });
  const undone = await finished(c, louUndo(id, pressing));
  return c.json({ outcome: undone.outcome, code: undone.code });
});
