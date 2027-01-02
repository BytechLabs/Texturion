/**
 * POST /v1/support: a message to us from somebody signed in (D215). They write the message. The
 * server adds who they are, their workspace and plan, and the app adds what it knows.
 */
import { SUPPORT_EMAIL, SUPPORT_MESSAGE_MAX } from "@loonext/shared";
import { Hono } from "hono";
import { z } from "zod";

import { recordAuditFromRequest } from "../audit/log";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { emailLayout, toHtml } from "../email/html";
import { sendEmail } from "../email/send";
import { getEnv } from "../env";
import { errorResponse } from "../http/errors";
import { parseJsonBody } from "./core/http";

/** The newest failures are what made somebody write in. */
const ERROR_LINES = 6;

/**
 * What one workspace can send in a day. The burst limiter only slows a script down; each message
 * is an email we pay for and somebody has to read. Per workspace, so nobody can use up another's.
 */
export const SUPPORT_DAILY_CAP = 20;

const supportSchema = z
  .object({
    message: z.string().trim().max(SUPPORT_MESSAGE_MAX),
    platform: z.enum(["web", "android", "ios"]),
    app_version: z.string().trim().max(40).optional(),
    /** What was on screen, such as `usage_cap`, when a notice there opened the form. */
    about: z.string().regex(/^[a-z_]{1,40}$/).optional(),
    recent_errors: z.array(z.string().trim().max(300)).max(50).optional(),
  })
  .refine((body) => body.message !== "" || body.about !== undefined, {
    path: ["message"],
    error: "Write a message first.",
  });

export const supportRoutes = new Hono<AppEnv>();

supportRoutes.post("/support", async (c) => {
  const env = getEnv(c.env);
  const userId = c.get("userId");
  const companyId = c.get("companyId");
  if (env.VERIFY_RATE_LIMITER) {
    const { success } = await env.VERIFY_RATE_LIMITER.limit({ key: `support:${userId}` });
    if (!success) {
      return errorResponse(
        c,
        "rate_limited",
        "That's a lot of messages at once. Wait a minute and try again.",
        { key: "apiRefusals.supportTooFast" },
      );
    }
  }
  const body = await parseJsonBody(c, supportSchema);

  const db = getDb(env);
  const { count, error: countError } = await db
    .from("audit_log")
    .select("id", { count: "exact", head: true })
    .eq("company_id", companyId)
    .eq("action", "support.message_sent")
    .gte("occurred_at", new Date(Date.now() - 24 * 60 * 60_000).toISOString());
  if (countError) throw new Error(`support message count failed: ${countError.message}`);
  if ((count ?? 0) >= SUPPORT_DAILY_CAP) {
    return errorResponse(
      c,
      "rate_limited",
      `Your team has sent a lot of messages today. Email ${SUPPORT_EMAIL} instead.`,
      { key: "apiRefusals.supportTooMany" },
    );
  }
  const [user, profile, company] = await Promise.all([
    db.auth.admin.getUserById(userId),
    db.from("profiles").select("display_name").eq("user_id", userId).maybeSingle(),
    db.from("companies").select("name,plan").eq("id", companyId).single(),
  ]);
  if (company.error) throw new Error(`company lookup failed: ${company.error.message}`);
  const failed = user.error ?? profile.error;
  if (failed) throw new Error(`support sender lookup failed: ${failed.message}`);

  const email = user.data.user?.email;
  if (!email) throw new Error("support sender has no email address");
  const { name: workspace, plan } = company.data;
  const errors = (body.recent_errors ?? []).filter(Boolean).slice(0, ERROR_LINES);
  const text = [
    body.message || "(no words, only the report)",
    "",
    "---",
    `From: ${profile.data?.display_name ?? "(no name)"} <${email}>, ${c.get("role")}`,
    `Workspace: ${workspace} (${companyId})`,
    `Plan: ${plan ?? "none"}`,
    `App: ${[body.platform, body.app_version].filter(Boolean).join(" ")}`,
    ...(errors.length > 0 ? ["Recent errors on this device (newest first):", ...errors] : []),
  ].join("\n");

  // Before the email, so messages that fail to go out count too. Never what was written.
  await recordAuditFromRequest(db, c, {
    companyId,
    action: "support.message_sent",
    targetType: "company",
    targetId: companyId,
  });
  await sendEmail(env, {
    to: SUPPORT_EMAIL,
    replyTo: email,
    // The same for everybody who reports the same thing, so one search finds them all.
    subject: body.about ? `Problem: ${body.about.replaceAll("_", " ")}` : `Message from ${workspace}`,
    text,
    html: emailLayout(toHtml(text), "en"),
    locale: "en",
    orThrow: true,
  });
  return c.json({ reply_to: email }, 201);
});
