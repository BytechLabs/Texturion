/**
 * POST /v1/lou/ask: a question from somebody on the crew, and Lou's answer
 * with the records behind it.
 *
 * The server holds a key that can read everything, so what a person may see is
 * decided by the routes. That is why Lou reads through those routes, in this
 * process, with the asker's own sign-in: it can only find what they could find
 * themselves. Questions and answers are not stored.
 */
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";

import { companySettingDefault } from "@loonext/shared";

import { captureUnusableModelOutput } from "../ai/output";
import { loadAiSettings } from "../ai/settings";
import { requireCapability } from "../auth/company";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { ASK_LOU_ANSWER_CHARS, ASK_LOU_EARLIER, ASK_LOU_FEATURE_SPEC, ASK_LOU_QUESTION_CHARS, askLou } from "../lou/ask";
import type { LouPerson, LouRead } from "../lou/lookups";
import { executionCtxOf, parseJsonBody } from "./core/http";

type AppContext = Parameters<Hono<AppEnv>["fetch"]>[2];

/** The whole app, so a read goes through the same sign-in and access checks as any other request. */
type Dispatch = (request: Request, env: AppEnv["Bindings"], ctx?: AppContext) => Response | Promise<Response>;

const askSchema = z.object({
  question: z.string().trim().min(1).max(ASK_LOU_QUESTION_CHARS),
  /** What was asked and answered just before, newest last. */
  earlier: z.array(z.object({
    question: z.string().max(ASK_LOU_QUESTION_CHARS),
    answer: z.string().max(ASK_LOU_ANSWER_CHARS),
  })).max(ASK_LOU_EARLIER).default([]),
});

function readerFor(c: Context<AppEnv>, dispatch: Dispatch): LouRead {
  const headers = new Headers();
  for (const name of ["Authorization", "X-Company-Id", "X-Client", "X-App-Version"]) {
    const value = c.req.header(name);
    if (value) headers.set(name, value);
  }
  const { origin } = new URL(c.req.url);
  const ctx = executionCtxOf(c) ? c.executionCtx : undefined;
  return async function read<T>(path: string): Promise<T | null> {
    const answer = await dispatch(new Request(`${origin}/v1${path}`, { headers }), c.env, ctx);
    if (answer.ok) return answer.json<T>();
    // Not theirs to see, or gone. Anything else is a fault, and an answer
    // written around a hole would say "nothing" where it means "no idea".
    if (answer.status === 403 || answer.status === 404) return null;
    throw new Error(`lou couldn't read ${path.split("?")[0]}: ${answer.status}`);
  };
}

export function louRoutes(dispatch: Dispatch): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();

  // Asking is reading, so whoever can open the conversations can ask. What they
  // can't open, the lookups can't either.
  routes.post("/lou/ask", requireCapability("conversations.read"), async (c) => {
    const { question, earlier } = await parseJsonBody(c, askSchema);
    const env = getEnv(c.env);
    const db = getDb(env);
    const companyId = c.get("companyId");
    const userId = c.get("userId");
    const refuse = (reason: string) => c.json({ answer: null, sources: [], reason });

    const settings = await loadAiSettings(db, companyId);
    if (!settings.ask_lou) return refuse("disabled");
    if (!env.AI) return refuse("unavailable");
    const [company, member] = await Promise.all([
      env.AI_REPLY_RATE_LIMITER?.limit({ key: companyId }),
      env.AI_MEMBER_RATE_LIMITER?.limit({ key: `${companyId}:${userId}` }),
    ]);
    if (company?.success === false || member?.success === false) return refuse("rate_limited");

    const read = readerFor(c, dispatch);
    const [workspace, team] = await Promise.all([
      read<{ timezone?: string | null }>("/company"),
      read<{ data: LouPerson[] }>("/members"),
    ]);
    const result = await askLou(env, db, {
      companyId, settings, question, earlier, read,
      timezone: workspace?.timezone ?? companySettingDefault("timezone"),
      now: Date.now(),
      asker: { userId, people: team?.data ?? [] },
    });
    if (result.ok) return c.json({ answer: result.answer, sources: result.sources, reason: null });
    if (result.reason === "unusable_output") {
      executionCtxOf(c)?.waitUntil(
        captureUnusableModelOutput(env, companyId, ASK_LOU_FEATURE_SPEC.key, result.raw, {}),
      );
    }
    return refuse(result.reason);
  });

  return routes;
}
