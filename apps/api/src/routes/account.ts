/**
 * #346 — deleting your own account.
 *
 * Apple 5.1.1(v) requires in-app ACCOUNT deletion for any app with account
 * creation, and Play asks the same. Every deletion path we had was about
 * deleting a workspace, which most users cannot do: that is owner-only, and a
 * crew of field staff will never be one. A tech who wants to leave had no
 * mechanism at all — they could be removed by somebody else (#276), which is
 * not the same thing.
 *
 * COMPANY-EXEMPT, deliberately. This is about the person, not one of their
 * workspaces, and someone with no membership at all must still be able to
 * leave. Both routes act on the caller's own `userId` and nothing else — there
 * is no id parameter to get wrong.
 *
 * The shape is severance, not erasure: the personal data goes and the person
 * can never sign in again, while messages sent, tasks created, consent
 * attested and audit entries stay, attributed to a nameless former member.
 * They have to — 11 restrict foreign keys point at the auth user through those
 * records, the history belongs to the business, and the consent part of it is
 * under the CASL three-year floor.
 */
import { resolveLocale } from "@loonext/shared";
import { Hono } from "hono";

import { recordAudit } from "../audit/log";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { releaseTelnyxCredentials, revokeSessions } from "../auth/revoke-sessions";
import { requireRecentProof } from "../auth/confirm-action";
import { getEnv } from "../env";
import type { Env } from "../env";
import { finishAnyway } from "../http/after-response";
import { ApiError, errorResponse } from "../http/errors";
import {
  accountDeletedEmail,
  accountDeletionPlannedEmail,
  lookupReader,
  sendDeletionEmail,
} from "../workspace/deletion-emails";
import { captureException, reportHandledFailure, workerEnv } from "../observability/capture";

export const accountRoutes = new Hono<AppEnv>();

type Db = ReturnType<typeof getDb>;

interface Preview {
  blocked_by: "owner" | null;
  owned?: { id: string; name: string }[];
  memberships?: number;
  conversations?: number;
  tasks?: number;
}

/**
 * What deleting this account would do — so the confirmation can say it before
 * anything happens, including the one case where the answer is "not yet".
 */
accountRoutes.get("/account/deletion-preview", async (c) => {
  const db = getDb(getEnv(c.env));
  const { data, error } = await db.rpc("account_deletion_preview", {
    p_user_id: c.get("userId"),
  });
  if (error) {
    throw new Error(`account_deletion_preview failed: ${error.message}`);
  }
  const preview = data as Preview;
  return c.json({
    blocked_by: preview.blocked_by,
    owned_workspaces: preview.owned ?? [],
    memberships: preview.memberships ?? 0,
    open_conversations: preview.conversations ?? 0,
    open_tasks: preview.tasks ?? 0,
  });
});

accountRoutes.delete("/account", finishAnyway(async (c) => {
  // #496: the one company-exempt route that is both irreversible and NOT an
  // exit from an MFA state, so it asks for proof itself.
  const refused = await requireRecentProof(c);
  if (refused) return refused;

  const userId = c.get("userId");
  const env = getEnv(c.env);
  const db = getDb(env);

  const { data: previewData, error: previewError } = await db.rpc(
    "account_deletion_preview",
    { p_user_id: userId },
  );
  if (previewError) {
    throw new Error(`account_deletion_preview failed: ${previewError.message}`);
  }
  const preview = previewData as Preview;
  if (preview.blocked_by === "owner") {
    // Specific, not generic: an owner deleting their account would strand a
    // workspace with no owner. Name the workspaces, and say what to do about
    // them — since #332 the handover is a real route the person can take
    // themselves, not a support ticket.
    const names = (preview.owned ?? []).map((row) => row.name).join(", ");
    return errorResponse(
      c,
      "conflict",
      `You own ${names}. Hand each one to someone else in Settings → Team → Ownership, or close it, and then you can delete your account.`,
      { key: "apiRefusals.accountOwnsWorkspaces", vars: { names } },
    );
  }

  const waits = await staysUntil(db, userId);
  return c.json(await (waits ? deleteLater(env, db, userId, waits) : deleteNow(env, db, userId)));
}));

/** When an account may go, or null when that is now (D331). */
async function staysUntil(db: Db, userId: string): Promise<string | null> {
  const { data, error } = await db.rpc("api_account_stays_until", { p_user_id: userId });
  if (error) throw new Error(`account deletion date lookup failed: ${error.message}`);
  return (data as { until: string }[])[0]?.until ?? null;
}

/** They are signed out now. The hourly job deletes the account, unless they sign in before. */
async function deleteLater(env: Env, db: Db, userId: string, dueAt: string) {
  // First, so that no sign-in from before counts as coming back.
  const ended = await revokeSessions(db, env, {
    userId, sessionIds: null, except: null, actor: userId, reason: "sign_out_all",
  });
  const { data, error } = await db.rpc("api_delete_account_later", { p_user_id: userId, p_due_at: dueAt });
  if (error) throw new Error(`account deletion not planned: ${error.message}`);
  const planned = accountDeletionPlannedEmail({ dueAt, signInUrl: `${env.APP_ORIGIN}/login` });
  const locale = resolveLocale((await lookupReader(db, userId))?.locale, null);
  let isEmailed = false;
  for (const email of data as string[]) {
    const { sent } = await sendDeletionEmail(env, { email, locale }, planned, `account deletion ${userId}`);
    isEmailed ||= sent;
  }
  const memberships = await listMemberships(db, userId);
  return {
    deleted: true,
    deletes_at: dueAt,
    workspaces_left: memberships.length,
    personal_rows_removed: 0,
    voice_credentials_revoked: ended.voice,
    receipt_emailed: isEmailed,
  };
}

/** The hourly job for the accounts that had to stay a while. */
export async function deleteDueAccounts(env: Env): Promise<void> {
  const db = getDb(env);
  const { data, error } = await db.rpc("api_account_deletions_due");
  if (error) throw new Error(`due account deletions lookup failed: ${error.message}`);
  for (const userId of data as string[]) {
    try {
      await deleteNow(env, db, userId);
      const { error: left } = await db.from("account_deletions").delete().eq("user_id", userId);
      if (left) throw new Error(left.message);
    } catch (error_) {
      // The next hour asks again.
      void reportHandledFailure(env, "planned-account-deletion", error_);
    }
  }
}

async function deleteNow(env: Env, db: Db, userId: string) {
  // Every workspace they belong to gets the #276 offboarding: open work
  // released to the crew, softphone revoked, the removal on the audit log.
  // Releasing rather than reassigning is the honest default — the person is
  // leaving and there is nobody to nominate on their behalf.
  const memberships = await listMemberships(db, userId);
  for (const membership of memberships) {
    const { data, error } = await db.rpc("offboard_member", {
      p_company_id: membership.company_id,
      p_member_id: membership.id,
      p_reassign_to: null,
    });
    if (error) {
      throw new Error(`offboard_member failed: ${error.message}`);
    }
    const result = data as { conversations?: number; tasks?: number; bookings?: number };
    // #231: the business's record of why one of its people vanished.
    await recordAudit(db, {
      companyId: membership.company_id,
      actorUserId: userId,
      action: "member.deactivated",
      targetType: "member",
      targetId: membership.id,
      after: {
        reason: "account_deleted",
        conversations_moved: (result.conversations ?? 0),
        tasks_moved: (result.tasks ?? 0),
        bookings_moved: (result.bookings ?? 0),
      },
    });
  }

  const { data, error } = await db.rpc("delete_account", { p_user_id: userId });
  if (error) throw new Error(`delete_account failed: ${error.message}`);
  const result = data as {
    outcome: string;
    personal_rows?: number;
    voice_credentials?: string[];
  };
  if (result.outcome === "owner") {
    // Raced: they became an owner between the preview and here.
    throw new ApiError(
      "conflict",
      "You own a workspace. Hand it to someone else, or close it, and then you can delete your account.",
      { key: "apiRefusals.accountOwnsWorkspace" },
    );
  }

  // #581/C7: and the softphone stops ringing at Telnyx, not just in our table.
  //
  // The rows are already gone — `delete_account` deleted them and handed back their
  // provider ids, because SQL cannot make an HTTP call. Until this runs, the credential
  // still exists at Telnyx and the login token minted from it stays valid, so a handset
  // that had already registered goes on ringing and can answer a customer as the
  // business, for somebody who has just deleted their account. And the row that held
  // the id is gone, so nobody could find the orphan afterwards either.
  //
  // Best-effort and loud, like every other path: the account IS deleted by now, and
  // failing here would tell somebody their deletion did not happen when it did.
  const voiceRevoked = await releaseTelnyxCredentials(
    env,
    result.voice_credentials ?? [],
    "account deletion",
  );

  // #371 — the receipt, and the ORDERING IS THE WHOLE POINT. `severAuthIdentity`
  // replaces the address with a non-routable `.invalid` one, so a receipt sent
  // afterwards has nowhere to go. It goes now, while the address still exists.
  const receipt = await sendDeletionEmail(
    env,
    await lookupReader(db, userId),
    accountDeletedEmail({ workspacesLeft: memberships.length }),
    `account deletion ${userId}`,
  );

  await severAuthIdentity(db, userId);

  return {
    deleted: true,
    workspaces_left: memberships.length,
    personal_rows_removed: (result.personal_rows ?? 0),
    voice_credentials_revoked: voiceRevoked,
    receipt_emailed: receipt.sent,
  };
}

async function listMemberships(
  db: Db,
  userId: string,
): Promise<{ id: string; company_id: string }[]> {
  const { data, error } = await db
    .from("company_members")
    .select("id,company_id,companies!inner(deleted_at)")
    .eq("user_id", userId)
    .is("companies.deleted_at", null);
  if (error) throw new Error(`membership lookup failed: ${error.message}`);
  return (data ?? []);
}

/**
 * The auth identity: email, password, linked sign-in providers, metadata.
 *
 * The row itself cannot go — 11 restrict foreign keys reach it — so it is
 * emptied instead and permanently banned. Afterwards there is no address to
 * mail, no credential to present and no provider to sign in with: the account
 * is gone in every sense a person experiences, and what is left is a foreign
 * key with nothing attached to it.
 *
 * Best-effort AFTER the data is already gone: failing the request here would
 * tell someone their deletion did not happen when most of it did. It reports to
 * PostHog instead, because an identity we failed to sever is ours to finish.
 */
async function severAuthIdentity(db: Db, userId: string): Promise<void> {
  try {
    const { error } = await db.auth.admin.updateUserById(userId, {
      // Unique and non-routable: RFC 2606 reserves .invalid for exactly this.
      email: `deleted-${userId}@account.invalid`,
      phone: "",
      user_metadata: {},
      app_metadata: {},
      // "none" is GoTrue's forever.
      ban_duration: "876000h",
    });
    if (error) throw new Error(error.message);
  } catch (error) {
    void captureException(
      workerEnv(),
      `account deletion: auth identity not severed for ${userId}: ${
        error instanceof Error ? error.message : String(error)
      }`,
      { source: "api" },
    );
  }
}
