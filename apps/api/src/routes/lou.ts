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
 * and none of it waits. Lou proposes nothing here yet: this route does not
 * hand it the tool.
 */
import { resolveLocale } from "@loonext/shared";
import { Hono } from "hono";
import { z } from "zod";

import { louBegin, louHolding } from "../ai/lou-asking";
import { LOU_SAID_CHARS, LOU_SAID_TURNS, louAnswer } from "../ai/lou-answer";
import type { LouAnswer, LouAnswerOutcome, LouAsker } from "../ai/lou-answer";
import { louScreenWords } from "../ai/lou-facts";
import { requireCapability } from "../auth/company";
import { loadConnectAccount } from "../billing/connect";
import { hasLiveSubscription, PLAN_IDS, SUBSCRIPTION_STATUSES } from "../billing/plans";
import type { LocalSubscriptionStatus, PlanId } from "../billing/plans";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { isFlagOn, isKilled } from "../flags/evaluate";
import { afterResponse } from "../http/after-response";
import { parseJsonBody, unwrap } from "./core/http";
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

  const [companies, profiles] = await Promise.all([
    db.from("companies").select("name,plan,subscription_status,timezone,locale").eq("id", companyId).limit(1),
    db.from("profiles").select("display_name,locale").eq("user_id", userId).limit(1),
  ]);
  const [company] = unwrap<CompanyRow[]>(companies, "company lookup for Lou");
  const [profile] = unwrap<{ display_name: string | null; locale: string | null }[]>(profiles, "profile lookup for Lou");
  const who: LouAsker = {
    companyId,
    userId,
    role: c.get("role"),
    plan: livePlan(company),
    ...(profile?.display_name ? { name: profile.display_name } : {}),
    ...(company?.name ? { workspace: company.name } : {}),
    ...(company?.timezone ? { timezone: company.timezone } : {}),
    locale: resolveLocale(profile?.locale, company?.locale).startsWith("fr") ? "fr" : "en",
  };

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
      return shownTo(await louAnswer(env, db, who, said, { holding, currency }), who.locale);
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
