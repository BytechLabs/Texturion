/**
 * The pages behind the emails about giving a workspace back (D337): objecting, showing that
 * somebody still reads their old address, and a colleague's word. The link is what lets
 * somebody in, so opening a page changes nothing and only a press does.
 */
import { Hono } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";

import { requireStepUpForEnrolled } from "../auth/step-up";
import { doSupportWork } from "../auth/support-requests";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { afterResponse } from "../http/after-response";
import { errorResponse } from "../http/errors";
import { publicLinkGuard, publicLinkNotAvailable } from "../public-links/guard";
import { hashToken } from "../public-links/tokens";
import { stepOf } from "../sign-in/authenticator";
import { decrypt, signInOf } from "../sign-in/secrets";

type Db = ReturnType<typeof getDb>;

interface SupportLink {
  kind: "object" | "email" | "colleague";
  email: string;
  company_name: string;
  /** Whose workspace it is, by the name they gave us. */
  person: string | null;
  used: boolean;
  objected: boolean;
  given_back: boolean;
  locked: boolean;
  second_step: boolean;
}

async function ask<T>(db: Db, name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(`${name} failed: ${error.message}`);
  return data as T;
}

const readLink = (db: Db, hash: string) =>
  ask<SupportLink | null>(db, "api_read_support_link", { p_token_hash: hash });

export const publicRecoveryRoutes = new Hono<AppEnv>();

publicRecoveryRoutes.use("/recovery/*", cors({
  origin: (origin, c) => (origin === getEnv(c.env).APP_ORIGIN ? origin : null),
  allowMethods: ["GET", "POST"],
  allowHeaders: ["Content-Type"],
}));

publicRecoveryRoutes.get("/recovery/:token", publicLinkGuard({ saysTooMany: true }), async (c) => {
  const link = await readLink(getDb(getEnv(c.env)), await hashToken(c.req.param("token")));
  return link ? c.json(link) : publicLinkNotAvailable(c);
});

publicRecoveryRoutes.post("/recovery/:token", publicLinkGuard({ saysTooMany: true }), async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const hash = await hashToken(c.req.param("token"));
  const link = await readLink(db, hash);
  // A colleague says no without signing in, and yes only after it.
  const does = link?.kind === "email" ? "api_support_prove_email" : "api_support_object";
  if (!link || !(await ask<boolean>(db, does, { p_token_hash: hash }))) return publicLinkNotAvailable(c);
  // We hear of an objection at once.
  if (link.kind !== "email") afterResponse(c, doSupportWork(env));
  return c.json(await readLink(db, hash));
});

const codeSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/) });

/** The code of the authenticator app the account had before. Each one counts once. */
publicRecoveryRoutes.post("/recovery/:token/code", publicLinkGuard({ saysTooMany: true }), async (c) => {
  const wrong = () => errorResponse(c, "conflict", "That code is wrong. Try the next one.", { key: "apiRefusals.recoveryCodeWrong" });
  const body = codeSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return wrong();
  const env = getEnv(c.env);
  const db = getDb(env);
  const hash = await hashToken(c.req.param("token"));
  const factor = await ask<{ factor_id: string; secret: string } | null>(db, "api_support_second_step", { p_token_hash: hash });
  const signIn = signInOf(env);
  if (!factor || !signIn) return publicLinkNotAvailable(c);
  const step = await stepOf(body.data.code, await decrypt(signIn, "factor", factor.secret));
  const isProved = step !== null && (await ask<boolean>(db, "api_support_prove_second_step", {
    p_token_hash: hash, p_factor: factor.factor_id, p_step: step,
  }));
  return isProved ? c.json({ ok: true }) : wrong();
});

export const recoveryRoutes = new Hono<AppEnv>();

/** "Yes, it's really them", from somebody who ran the workspace with them and has signed in. */
recoveryRoutes.post("/recovery/vouch", async (c) => {
  const body = z.object({ token: z.string().min(1).max(200) }).safeParse(await c.req.json().catch(() => null));
  const stepUp = await requireStepUpForEnrolled(c, "telling us who wrote to us");
  if (stepUp) return stepUp;
  const isTaken = body.success && (await ask<boolean>(getDb(getEnv(c.env)), "api_support_vouch", {
    p_token_hash: await hashToken(body.data.token),
    p_user: c.get("userId"),
    p_session: c.get("sessionId") ?? null,
  }));
  if (isTaken) return c.json({ ok: true });
  return errorResponse(c, "forbidden", "This link belongs to somebody else. Sign in with the address we wrote to.", {
    key: "apiRefusals.recoveryNotYours",
  });
});
