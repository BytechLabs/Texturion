/**
 * #341 / D48 / D206 — closing a workspace, and undoing it.
 *
 * What the customer experiences as deletion happens here and completes here:
 * the workspace closes, every member is signed out and their push
 * registrations go, and nothing more is charged. The erasure itself (phase 2,
 * docs/DELETION.md) runs after a 30-day window. Until then the phone numbers
 * are held and the owner can sign in and reopen it.
 *
 * THE SPLIT IS FORCED, not a preference. Storage, Stripe and Telnyx are not
 * transactional, so a synchronous "delete everything now" across 38
 * company-referencing relationships and three buckets can fail halfway with no
 * way back — a workspace left half-erased, some data gone, the row intact, the
 * customer told nothing useful. One transactional state change plus a
 * resumable job is the only shape that cannot do that.
 *
 * OWNER ONLY, both ways. An admin can remove members; ending the business's
 * account is the owner's alone.
 */
import { billingCurrencyOf, formatMoney, roleHasCapability } from "@loonext/shared";
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";

import { recordAuditFromRequest } from "../audit/log";
import { requireCapability } from "../auth/company";
import { linkLeaders, nameInEmail, tellLeaders } from "../auth/not-me";
import { revokeSessions } from "../auth/revoke-sessions";
import { requireActionConfirmation } from "../auth/confirm-action";
import { requireStepUpForEnrolled } from "../auth/step-up";
import { collectHeldInvoices, restartClosedPlan, stopClosedPlan } from "../billing/closed-plan";
import type { HeldCharge, ReopenedPlan } from "../billing/closed-plan";
import { billedExtraQuantity, claimNumberAllowance } from "../billing/number-allowance";
import { PLAN_LIMITS } from "../billing/plans";
import { getStripe } from "../billing/stripe";
import type { Stripe } from "../billing/stripe";
import type { AppEnv, MemberRole } from "../context";
import { getDb } from "../db";
import { getEnv } from '../env';
import type { Env } from '../env';
import { finishAnyway } from "../http/after-response";
import { errorResponse } from "../http/errors";
import { parseOptionalJsonBody } from "./core/http";
import {
  lookupReader,
  sendDeletionEmail,
  workspaceClosedEmail,
  workspaceReopenedEmail,
} from "../workspace/deletion-emails";
import { subscriptionPlan } from "../webhooks/stripe";
import { captureException, reportHandledFailure } from "../observability/capture";

export const workspaceClosureRoutes = new Hono<AppEnv>();

type Db = ReturnType<typeof getDb>;

interface CloseResult {
  outcome: "closed" | "already" | "not_found";
  purge_after?: string;
  user_ids?: string[];
  /** The numbers held until the erasure. */
  phone_number_ids?: string[];
  stripe_subscription_id?: string | null;
}

interface ClosedMembership {
  role: MemberRole;
  companies: {
    name: string;
    deleted_at: string | null;
    locked_at: string | null;
    purge_after: string | null;
    subscription_status: string;
    stripe_subscription_id: string | null;
    plan_returns_on_reopen: boolean;
  };
}

/**
 * The body exists only to carry the confirmation code (#537). A DELETE with a body is
 * already how `/v1/device-push-tokens` works, and the alternative — a code in a query
 * string — puts a credential in every access log between here and the customer.
 */
const closeSchema = z.object({
  confirmation_code: z.string().trim().min(1).max(16).optional(),
});

workspaceClosureRoutes.delete("/company", requireCapability("workspace.own"), finishAnyway(async (c) => {
  const companyId = c.get("companyId");
  const env = getEnv(c.env);
  const db = getDb(env);

  // #537 audit: being the owner is not the same as being who you say you are, and a
  // stolen session answers the first question perfectly. Everybody is about to be
  // signed out and the business's phone line goes quiet.
  const body = await parseOptionalJsonBody(c, closeSchema);
  const refused = await requireActionConfirmation(
    c,
    "close_workspace",
    "closing this workspace",
    body.confirmation_code,
  );
  if (refused) return refused;

  const { data, error } = await db.rpc("close_workspace", {
    p_company_id: companyId,
  });
  if (error) throw new Error(`close_workspace failed: ${error.message}`);
  const result = data as CloseResult;

  if (result.outcome === "not_found") {
    return errorResponse(c, "not_found", "No such workspace.");
  }
  if (result.outcome === "already") {
    // Idempotent: a retried request must not extend the window or re-run the
    // teardown. Report the state truthfully rather than pretending it just
    // happened.
    return c.json({
      already_closed: true,
      purge_after: result.purge_after ?? null,
      receipt_emailed: false,
    });
  }

  const numbersHeld = (result.phone_number_ids ?? []).length;
  // #371: the written record, sent to the owner who did it. Before the slow steps, because
  // it also tells everybody who runs the workspace.
  const receiptEmailed = await mailTheOwner(env, db, {
    ownerUserId: c.get("userId"),
    companyId,
    numbersHeld,
    purgeAfter: result.purge_after ?? null,
  });
  const access = await endEveryMembersAccess(db, env, result.user_ids ?? []);
  const planStopped = await stopPlan(env, companyId, result.stripe_subscription_id ?? null);

  // #231: the end of a business's account is the single most consequential
  // thing anyone does in this product.
  await recordAuditFromRequest(db, c, {
    companyId,
    action: "workspace.closed",
    targetType: "company",
    targetId: companyId,
    after: {
      purge_after: result.purge_after ?? null,
      sessions_ended: access.sessions,
      push_devices_removed: access.devices,
      // The softphones too — a handset still ringing for a closed workspace is
      // exactly what somebody asks about afterwards.
      voice_credentials_revoked: access.voice,
      numbers_held: numbersHeld,
      plan_stopped: planStopped,
      receipt_emailed: receiptEmailed,
    },
  });

  return c.json({
    already_closed: false,
    purge_after: result.purge_after ?? null,
    receipt_emailed: receiptEmailed,
  });
}));

/**
 * The owner changes their mind before the erasure. Everybody can sign in again, the numbers
 * are the business's own again, and a month already paid for carries on.
 *
 * It asks for no emailed code. Somebody who has an authenticator finishes signing in
 * with it first, because this starts the plan again and stops the deletion. Setting one
 * up for a workspace that requires it waits until the workspace is open.
 */
workspaceClosureRoutes.post("/company/reopen", async (c) => {
  const header = z.uuid().safeParse(c.req.header("X-Company-Id"));
  if (!header.success) {
    return errorResponse(c, "validation_failed", "X-Company-Id header must be a UUID.");
  }
  const companyId = header.data;
  const env = getEnv(c.env);
  const db = getDb(env);

  const { data, error } = await db
    .from("company_members")
    .select(
      "role,companies!inner(name,deleted_at,locked_at,purge_after,subscription_status,stripe_subscription_id,plan_returns_on_reopen)",
    )
    .eq("company_id", companyId)
    .eq("user_id", c.get("userId"))
    .is("deactivated_at", null)
    .maybeSingle();
  if (error) throw new Error(`closed workspace lookup failed: ${error.message}`);
  const membership = data as unknown as ClosedMembership | null;
  if (!membership || !roleHasCapability(membership.role, "workspace.own")) {
    return errorResponse(c, "forbidden", "Only the owner can reopen this workspace.", {
      key: "apiRefusals.workspaceReopenOwnerOnly",
    });
  }
  const company = membership.companies;
  const stepUp = await requireStepUpForEnrolled(c, "reopening the workspace");
  if (stepUp) return stepUp;
  if (company.locked_at) return lockedBySupport(c);
  if (company.deleted_at === null) {
    return c.json({ plan_running: company.subscription_status === "active" });
  }
  if (company.purge_after === null || Date.parse(company.purge_after) <= Date.now()) {
    return tooLateToReopen(c);
  }

  // Stripe first: with the workspace open and the plan still stopped, the owner would be
  // asked to pay again for a month they have already paid for.
  const subscriptionId = company.stripe_subscription_id;
  const plan: ReopenedPlan = subscriptionId
    ? await restartClosedPlan(getStripe(env), subscriptionId, company.plan_returns_on_reopen)
    : { running: null, endedAt: null };

  const reopened = await db.rpc("reopen_workspace", {
    p_company_id: companyId,
    p_plan_running: plan.running !== null,
    p_plan_ended_at: plan.endedAt,
  });
  const outcome = (reopened.data as { outcome?: string } | null)?.outcome;
  if (reopened.error || outcome === "too_late" || outcome === "locked") {
    if (plan.running) await stopPlan(env, companyId, subscriptionId);
    if (reopened.error) throw new Error(`reopen_workspace failed: ${reopened.error.message}`);
    return outcome === "locked" ? lockedBySupport(c) : tooLateToReopen(c);
  }

  if (plan.running) await bringNumbersBack(env, db, companyId, plan.running);
  const charged = subscriptionId ? await collectInvoices(env, companyId, subscriptionId) : null;

  await recordAuditFromRequest(db, c, {
    companyId,
    action: "workspace.reopened",
    targetType: "company",
    targetId: companyId,
    before: { purge_after: company.purge_after },
    after: { plan_running: plan.running !== null },
  });
  await sendDeletionEmail(
    env,
    await lookupReader(db, c.get("userId")),
    workspaceReopenedEmail({
      companyName: company.name,
      planRunning: plan.running !== null,
      billingUrl: `${env.APP_ORIGIN}/settings/billing`,
      charged:
        charged === null
          ? null
          : (locale) => formatMoney(charged.cents, billingCurrencyOf(charged.currency), undefined, locale),
    }),
    `workspace reopen ${companyId}`,
  );

  return c.json({ plan_running: plan.running !== null });
});

/**
 * The closure receipt (#371), and the address for the one that follows it.
 *
 * Two sends, 30 days apart, and only this moment has both an owner to ask and
 * a `company_members` row to ask it from — the purge deletes that table long
 * before it finishes. So the address is written to the workspace here and read
 * back by the sweep.
 *
 * Returns whether the customer has it in writing. Never throws: the workspace
 * is already closed, and a mail failure that surfaced as a 500 would tell an
 * owner their deletion did not happen when it entirely did.
 */
async function mailTheOwner(
  env: Env,
  db: Db,
  { ownerUserId, companyId, numbersHeld, purgeAfter }: {
    ownerUserId: string;
    companyId: string;
    numbersHeld: number;
    purgeAfter: string | null;
  },
): Promise<boolean> {
  const [owner, leaders] = await Promise.all([
    lookupReader(db, ownerUserId),
    linkLeaders(env, db, { companyId, actorId: ownerUserId, event: "workspace_closed" }).catch(
      (error: unknown) => {
        void reportHandledFailure(env, "big-change-notice", error, { ids: { companyId } });
        return [];
      },
    ),
  ]);
  // The receipt carries the button for the owner, unless their address changed this week.
  // Then the old one gets an email of its own.
  const own = leaders.find((leader) => leader.user_id === ownerUserId && leader.email === owner?.email);
  await tellLeaders(env, {
    companyId,
    actorId: ownerUserId,
    change: { event: "workspace_closed", erasedOn: purgeAfter },
    leaders: leaders.filter((leader) => leader !== own),
  });
  if (!owner) return false;

  // Stored before the send, not after: a failed send is chased by us from
  // PostHog, and an address we never wrote down is one nobody can retry.
  const { data: company, error } = await db
    .from("companies")
    .update({ purge_receipt_email: owner.email })
    .eq("id", companyId)
    .select("name")
    .maybeSingle();
  if (error) {
    void captureException(
      env,
      `workspace close: receipt address not stored for ${companyId}: ${error.message}`,
      { source: "api" },
    );
  }

  const receipt = await sendDeletionEmail(
    env,
    owner,
    workspaceClosedEmail({
      companyName: nameInEmail((company as { name?: string } | null)?.name) || null,
      purgeAfter,
      numbersHeld,
      signInUrl: `${env.APP_ORIGIN}/login`,
      notMeUrl: own?.url ?? null,
    }),
    `workspace close ${companyId}`,
  );

  // #386 ask 4: store the id the delivery outcome will be recorded against.
  // A Law 25 or PIPEDA request asks whether we RESPONDED — this turns "we
  // handed it to a queue" into "delivered at 14:02", or into an honest "it
  // bounced" that somebody can act on while the address still exists.
  if (receipt.emailId) {
    const { error: stampError } = await db
      .from("companies")
      .update({ purge_receipt_email_id: receipt.emailId })
      .eq("id", companyId);
    if (stampError) {
      // Never fatal: the receipt was sent, and losing the reference costs
      // evidence rather than the response itself.
      void captureException(
        env,
        `workspace close: receipt id not stored for ${companyId}: ${stampError.message}`,
        { source: "api" },
      );
    }
  }
  return receipt.sent;
}

/**
 * Every member signed out and unsubscribed from push — deactivated ones
 * included, because somebody removed last week can still hold a live session
 * and a workspace that is closed must be closed to all of them.
 *
 * Push rows are per person, not per workspace, so they are only removed for a
 * member whose LAST workspace this was; otherwise closing one workspace would
 * silence another one's customer messages on the same phone.
 */
async function endEveryMembersAccess(
  db: Db,
  env: Env,
  userIds: readonly string[],
): Promise<{ sessions: number; devices: number; voice: number }> {
  let ended = 0;
  let devices = 0;
  let voice = 0;
  for (const userId of userIds) {
    try {
      // Through the shared path, which also deletes each member's softphone
      // credential at Telnyx. This used to call `api_revoke_user_sessions`, a
      // wrapper returning a bare count, and nothing here ever spoke to Telnyx at
      // all — so closing a workspace deleted every credential ROW and left every
      // credential alive at the provider. A handset that had already registered
      // went on ringing for a business that no longer exists, and could answer a
      // customer as it.
      const result = await revokeSessions(db, env, {
        userId,
        sessionIds: null,
        except: null,
        actor: null,
        reason: "member_removed",
      });
      ended += result.sessions;
      devices += result.devices;
      voice += result.voice;
    } catch (error) {
      void captureException(
        env,
        `workspace close: session revoke failed for ${userId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
        { source: "api" },
      );
    }
    const { data: others, error: othersError } = await db
      .from("company_members")
      .select("company_id, companies!inner(deleted_at)")
      .eq("user_id", userId)
      .is("companies.deleted_at", null);
    if (othersError) continue;
    if ((others ?? []).length > 0) continue; // still somewhere else — keep push
    for (const table of ["push_subscriptions", "device_push_tokens"] as const) {
      // `.select()` is not decoration: PostgREST returns the removed rows only
      // when asked, and without it there is no way to say how many devices
      // actually went quiet.
      const { data, error } = await db
        .from(table)
        .delete()
        .eq("user_id", userId)
        .select("id");
      if (error) {
        void captureException(
          env,
          `workspace close: ${table} cleanup failed for ${userId}: ${error.message}`,
          { source: "api" },
        );
        continue;
      }
      devices += (data ?? []).length;
    }
  }
  return { sessions: ended, devices, voice };
}

function lockedBySupport(c: Context<AppEnv>): Response {
  return errorResponse(
    c,
    "conflict",
    "This workspace is locked while our support finds out whose it is. Nothing is sent from it.",
    { key: "apiRefusals.workspaceLocked" },
  );
}

function tooLateToReopen(c: Context) {
  return errorResponse(c, "conflict", "This workspace is being erased and can't be reopened.", {
    key: "apiRefusals.workspaceBeingErased",
  });
}

/** Never throws: a Stripe failure must not leave open a workspace the owner has closed. */
async function stopPlan(
  env: Env,
  companyId: string,
  subscriptionId: string | null,
): Promise<boolean> {
  if (!subscriptionId) return false;
  try {
    await stopClosedPlan(getStripe(env), subscriptionId);
    return true;
  } catch (error) {
    void captureException(
      env,
      `workspace close: plan not stopped for ${companyId}: ${
        error instanceof Error ? error.message : String(error)
      }`,
      { source: "api" },
    );
    return false;
  }
}

/** The workspace is open by now, so a failure here is reported and not shown as one. */
async function bringNumbersBack(
  env: Env,
  db: Db,
  companyId: string,
  subscription: Stripe.Subscription,
): Promise<void> {
  const plan = subscriptionPlan(env, subscription);
  try {
    await claimNumberAllowance(db, {
      companyId,
      included: plan ? PLAN_LIMITS[plan].numbers : null,
      paidExtras: plan ? billedExtraQuantity(env, subscription, plan) : 0,
    });
  } catch (error) {
    void reportHandledFailure(env, "workspace-reopen-numbers", error, { ids: { companyId } });
  }
}

async function collectInvoices(
  env: Env,
  companyId: string,
  subscriptionId: string,
): Promise<HeldCharge | null> {
  try {
    return await collectHeldInvoices(getStripe(env), subscriptionId);
  } catch (error) {
    void reportHandledFailure(env, "workspace-reopen-invoices", error, { ids: { companyId } });
    return null;
  }
}
