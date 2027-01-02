/**
 * #314 — the second factor, and the recovery that makes it safe to turn on.
 *
 *   GET  /v1/mfa                    any  what is enrolled, how many recovery
 *                                        codes are left, and this token's
 *                                        assurance level
 *   POST /v1/mfa/proof              any  may this sign-in change the second
 *                                        step now, or what it has to prove
 *   DELETE /v1/mfa                  any  turn it off
 *   POST /v1/mfa/recovery-codes     any  issue a fresh set. Plaintext is
 *                                        returned ONCE and never again.
 *   POST /v1/mfa/recover            any  burn a code and remove the factor
 *   PUT  /v1/company/mfa            O    require MFA for the workspace
 *
 * ENROLMENT IS NOT HERE, and that is the D8 boundary rather than an omission:
 * the client calls `supabase.auth.mfa.enroll/challenge/verify` against GoTrue
 * directly, exactly as it calls `signInWithPassword`. The Worker never brokers
 * login. What GoTrue does not give us — recovery codes, a workspace policy,
 * and a brute-force floor on recovery — is what this file is.
 *
 * The first three are BEARER-ONLY on purpose. A member who is being told to
 * enrol has to be able to reach the thing that fixes it, and a member locked
 * out of every workspace still owns their account.
 */
import type { Locale } from "@loonext/shared";
import { Hono } from "hono";
import { z } from "zod";

import { recordAuditFromRequest } from "../audit/log";
import { requireCapability } from "../auth/company";
import { requireActionConfirmation, requireSignInProof } from "../auth/confirm-action";
import { requireStepUpForEnrolled } from "../auth/step-up";
import { sendWorkspaceMfaNotices } from "../auth/workspace-mfa-notices";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { sendEmail } from "../email/send";
import { renderEmailHtml } from "../email/html";
import { getEnv } from '../env';
import type { Env } from '../env';
import { reportHandledFailure } from "../observability/capture";
import { errorResponse } from "../http/errors";
import { localeOf, secondStepRemovedEmail } from "../sign-in/emails";
import type { SignInEmail } from "../sign-in/emails";
import { keyedHash, signInOf, toHex } from "../sign-in/secrets";
import { parseJsonBody } from "./core/http";

export const mfaRoutes = new Hono<AppEnv>();

/**
 * Ten codes, each 10 characters of Crockford-ish base32.
 *
 * Ten because the failure this guards is a person working through a printout
 * in a panic, not an attacker — and because a set small enough to write on one
 * card is a set somebody will actually keep. 50 bits each: unguessable on its
 * own, and the endpoint locks after ten wrong tries regardless.
 */
const CODE_COUNT = 10;
const CODE_LENGTH = 10;
/** No I, L, O, U — a code read aloud off a phone screen must not be ambiguous. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function generateCodes(): string[] {
  const bytes = new Uint8Array(CODE_COUNT * CODE_LENGTH);
  crypto.getRandomValues(bytes);
  const codes: string[] = [];
  for (let i = 0; i < CODE_COUNT; i += 1) {
    let code = "";
    for (let j = 0; j < CODE_LENGTH; j += 1) {
      // Rejection-free modulo is fine here: 256 % 32 === 0, so the mapping is
      // uniform with no bias to correct for.
      code += ALPHABET[bytes[i * CODE_LENGTH + j] % ALPHABET.length];
    }
    codes.push(`${code.slice(0, 5)}-${code.slice(5)}`);
  }
  return codes;
}

/** Normalised before hashing so case and the dash never decide a match. */
function normalise(code: string): string {
  return code.trim().toUpperCase().replaceAll(/[^0-9A-Z]/g, "");
}

/**
 * With our own sign-in the hash needs SIGN_IN_SECRET too: fifty random bits are few
 * enough to try them all against a copy of the database.
 */
async function hash(env: Env, code: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(normalise(code)),
  );
  const plain = toHex(new Uint8Array(digest));
  const signIn = signInOf(env);
  return signIn === null ? plain : `keyed1:${toHex(await keyedHash(signIn, "recovery-code", plain))}`;
}

interface FactorRow {
  id: string;
  factor_type: string;
  status: string;
  friendly_name?: string | null;
  created_at?: string;
}

mfaRoutes.get("/mfa", async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const userId = c.get("userId");

  const { data, error } = await db.auth.admin.mfa.listFactors({ userId });
  if (error) throw new Error(`mfa listFactors failed: ${error.message}`);
  const factors = ((data?.factors ?? []) as FactorRow[]).filter(
    (factor) => factor.status === "verified",
  );

  const { data: remaining, error: countError } = await db.rpc(
    "api_mfa_recovery_remaining",
    { p_user_id: userId },
  );
  if (countError) {
    throw new Error(`recovery code count failed: ${countError.message}`);
  }

  return c.json({
    factors: factors.map((factor) => ({
      id: factor.id,
      type: factor.factor_type,
      name: factor.friendly_name ?? null,
      created_at: factor.created_at ?? null,
    })),
    enrolled: factors.length > 0,
    recovery_codes_remaining: Number(remaining ?? 0),
    /** This token's assurance level, so a client knows whether to re-challenge. */
    aal: c.get("aal"),
  });
});

/**
 * The apps ask this before they add a second step with sign-in itself. A refusal here is the
 * one their request path already knows how to ask about. Sign-in refuses it on its own as well.
 */
mfaRoutes.post("/mfa/proof", async (c) => {
  const refused = (await requireStepUpForEnrolled(c, "changing two-factor authentication"))
    ?? (await requireSignInProof(c, "change_second_step"));
  return refused ?? c.body(null, 204);
});

/** Takes away one after the other, whatever kind they are. A setup nobody finished goes with the last. */
async function removeEveryFactor(db: ReturnType<typeof getDb>, userId: string): Promise<number> {
  const { data, error } = await db.auth.admin.mfa.listFactors({ userId });
  if (error) throw new Error(`mfa listFactors failed: ${error.message}`);
  let removed = 0;
  for (const { id, status } of data?.factors ?? []) {
    if (status !== "verified") continue;
    const { error: deleteError } = await db.auth.admin.mfa.deleteFactor({ id, userId });
    // Another request took it away first.
    if (deleteError?.code === "mfa_factor_not_found") continue;
    if (deleteError) throw new Error(`mfa deleteFactor failed: ${deleteError.message}`);
    removed += 1;
  }
  return removed;
}

/** Turns two-factor off. */
mfaRoutes.delete("/mfa", async (c) => {
  const refused = (await requireStepUpForEnrolled(c, "turning two-factor authentication off"))
    ?? (await requireSignInProof(c, "change_second_step"));
  if (refused) return refused;

  const env = getEnv(c.env);
  const db = getDb(env);
  const userId = c.get("userId");
  if (await removeEveryFactor(db, userId) > 0) {
    await notifyAccount(env, db, userId, (person) =>
      secondStepRemovedEmail(localeOf(person), person.email, env.APP_ORIGIN));
  }
  return c.body(null, 204);
});

mfaRoutes.post("/mfa/recovery-codes", async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const userId = c.get("userId");

  // #545: MINTING requires the second factor. Burning a code (POST /mfa/recover
  // below) must stay reachable at aal1 — that is the entire point of recovery —
  // but issuing a fresh set is not a way back in, it is the creation of ten new
  // ways in, and a password-only session was able to do it.
  //
  // The attack it closes, in two requests: sign in with a stolen password (GoTrue
  // issues aal1 on a password login and leaves the second factor to us), POST
  // here to mint ten codes, then POST /mfa/recover with one of them — which
  // deletes every verified factor through the service-role admin API, bypassing
  // GoTrue's own aal2 requirement for unenrolment. The control whose whole
  // purpose is surviving a stolen password was defeated by a stolen password,
  // and the victim's real printout was silently voided on the way through.
  //
  // This cannot lock anybody out, which is why it is safe where a blanket gate
  // would not be: the handler below refuses unless a VERIFIED factor already
  // exists, so anyone entitled to mint can by definition satisfy aal2. Somebody
  // who has lost their authenticator uses a code they already hold, not a new
  // one. All three clients already re-read a fresh aal2 session before calling
  // this, and all three route on `mfa_challenge_required`.
  //
  // Note this route is company-EXEMPT by design (#314), so `companyContext`
  // returns before both of its aal gates — that early return is correct for the
  // locked-out member it exists for, and is why the check has to live here.
  const stepUp = await requireStepUpForEnrolled(c, "issuing new recovery codes");
  if (stepUp) return stepUp;

  // Only for somebody who has actually enrolled. Codes without a factor are
  // not recovery, they are a second password with a worse UI.
  const { data, error } = await db.auth.admin.mfa.listFactors({ userId });
  if (error) throw new Error(`mfa listFactors failed: ${error.message}`);
  const verified = ((data?.factors ?? []) as FactorRow[]).some(
    (factor) => factor.status === "verified",
  );
  if (!verified) {
    return errorResponse(
      c,
      "conflict",
      "Set up a passkey or an authenticator app first. Recovery codes are for getting back in past it.",
      { key: "apiRefusals.recoveryCodesNeedSecondStep" },
    );
  }

  // A code takes the second step away, so new ones take the proof that removing it does.
  const refused = await requireSignInProof(c, "change_second_step", { isAfterAdding: true });
  if (refused) return refused;

  const codes = generateCodes();
  const hashes = await Promise.all(codes.map(async (code) => hash(env, code)));
  const { error: storeError } = await db.rpc("api_mfa_set_recovery_codes", {
    p_user_id: userId,
    p_hashes: hashes,
  });
  if (storeError) {
    throw new Error(`recovery code store failed: ${storeError.message}`);
  }

  // Issuing a new set silently invalidates the old one, so the person is told
  // in the same breath — a printout they still trust is worse than none.
  await notifyAccount(env, db, userId, plainEmail({
    en: {
      subject: "New recovery codes for your account",
      body:
        "You got new recovery codes for your Loonext account. Codes you wrote down before no longer work.\n\n" +
        "If this wasn't you, somebody is in your account. Change your password now, and sign your " +
        "other devices out.",
    },
    "fr-CA": {
      subject: "De nouveaux codes de récupération pour votre compte",
      body:
        "Votre compte Loonext a de nouveaux codes de récupération. Ceux que vous aviez notés ne " +
        "fonctionnent plus.\n\n" +
        "Si ce n’était pas vous, quelqu’un est dans votre compte. Changez votre mot de passe maintenant " +
        "et déconnectez vos autres appareils.",
    },
  }, `${env.APP_ORIGIN}/settings/devices`));

  // The ONLY time the plaintext exists outside the person's hands.
  return c.json({ codes });
});

const recoverSchema = z.object({ code: z.string().min(4).max(64) });

mfaRoutes.post("/mfa/recover", async (c) => {
  const body = await parseJsonBody(c, recoverSchema);
  const env = getEnv(c.env);
  const db = getDb(env);
  const userId = c.get("userId");

  const { data, error } = await db.rpc("api_mfa_consume_recovery_code", {
    p_user_id: userId,
    p_hash: await hash(env, body.code),
  });
  if (error) throw new Error(`recovery code consume failed: ${error.message}`);
  const result = data as { outcome: string };

  if (result.outcome === "locked") {
    return errorResponse(
      c,
      "rate_limited",
      "Too many wrong codes. Try again in an hour.",
      { key: "apiRefusals.tooManyWrongCodes" },
    );
  }
  if (result.outcome !== "ok") {
    // Deliberately identical whether the code is wrong or already spent:
    // telling the difference would let somebody enumerate which codes exist.
    return errorResponse(c, "forbidden", "That code is not valid.", { key: "apiRefusals.codeNotValid" });
  }

  // The code buys REMOVAL of the factor, never elevation of this session.
  //
  // That distinction is the whole safety of the mechanism: a recovery code
  // that granted aal2 would turn a stolen password plus a stolen printout
  // into a silent full bypass. Removing the factor is loud — the person is
  // emailed, and their next sign-in is password-only until they enrol again.
  const removed = await removeEveryFactor(db, userId);

  await notifyAccount(env, db, userId, plainEmail({
    en: {
      subject: "Two-factor authentication was removed from your account",
      body:
        "Somebody used a recovery code to remove two-factor authentication from your Loonext account. " +
        "Signing in needs only your password now.\n\n" +
        "If this was you, set it up again soon. If it wasn't, change your password now, and sign your " +
        "other devices out.",
    },
    "fr-CA": {
      subject: "La double authentification a été retirée de votre compte",
      body:
        "Un code de récupération a servi à retirer la double authentification de votre compte Loonext. " +
        "Votre mot de passe suffit maintenant pour vous connecter.\n\n" +
        "Si c’était vous, configurez-la de nouveau bientôt. Sinon, changez votre mot de passe " +
        "maintenant et déconnectez vos autres appareils.",
    },
  }, `${env.APP_ORIGIN}/settings/account`));

  return c.json({
    removed_factors: removed,
    // They end with the last second step.
    recovery_codes_remaining: 0,
  });
});

const companyMfaSchema = z.object({
  required: z.boolean(),
  /**
   * How long the crew has before it bites. Fixed at the moment it is switched
   * on and never moved by a later save.
   */
  grace_days: z.number().int().min(0).max(90).optional(),
  /** #537 audit — only ever read when this call turns the requirement OFF. */
  confirmation_code: z.string().trim().min(1).max(16).optional(),
});

mfaRoutes.put("/company/mfa", requireCapability("workspace.own"), async (c) => {
  const body = await parseJsonBody(c, companyMfaSchema);
  const companyId = c.get("companyId");
  const env = getEnv(c.env);
  const db = getDb(env);

  // #537 audit: turning this OFF lowers the whole crew's protection in one silent
  // call, which is the move an attacker makes first. So it asks for proof — while
  // turning it ON stays one tap, because friction belongs on the door that opens.
  //
  // The current state is read first: a save that leaves the requirement off, or
  // re-saves it on, is not a relaxation and must not be treated as one.
  if (!body.required) {
    const { data: current, error: readError } = await db
      .from("companies")
      .select("mfa_required_at")
      .eq("id", companyId)
      .maybeSingle();
    if (readError) throw new Error(`companies read failed: ${readError.message}`);
    // `mfa_required_at` is when it was switched on, and null is off — the same
    // reading the enforcement itself uses.
    const wasRequired =
      (current as { mfa_required_at?: string | null } | null)?.mfa_required_at != null;
    if (wasRequired) {
      const refused = await requireActionConfirmation(
        c,
        "relax_mfa",
        "turning two-factor authentication off for your team",
        body.confirmation_code,
      );
      if (refused) return refused;
    }
  }

  const { data, error } = await db.rpc("api_set_company_mfa", {
    p_company_id: companyId,
    p_actor: c.get("userId"),
    p_required: body.required,
    p_grace_days: body.grace_days ?? 14,
  });
  if (error) throw new Error(`api_set_company_mfa failed: ${error.message}`);
  const result = data as { outcome: string; grace_until?: string; changed?: boolean };

  if (result.outcome === "not_found") {
    return errorResponse(c, "not_found", "No such workspace.");
  }
  if (result.outcome === "forbidden") {
    return errorResponse(
      c,
      "forbidden",
      "Only the owner can require two-factor authentication.",
      { key: "apiRefusals.ownerOnlySecondStep" },
    );
  }

  await recordAuditFromRequest(db, c, {
    companyId,
    action: "settings.changed",
    targetType: "company",
    targetId: companyId,
    after: {
      mfa_required: body.required,
      mfa_grace_until: result.grace_until ?? null,
    },
  });

  if (result.changed) {
    c.executionCtx.waitUntil(sendWorkspaceMfaNotices(env, new Date(), companyId));
  }

  return c.json({
    required: result.outcome === "on",
    grace_until: result.grace_until ?? null,
  });
});

type Person = Parameters<typeof localeOf>[0] & { email: string };

const plainEmail = (words: Record<Locale, { subject: string; body: string }>, link: string) =>
  (person: Person): SignInEmail => {
    const locale = localeOf(person);
    const { subject, body } = words[locale];
    const text = `${body}\n\n${link}`;
    return { subject, text, html: renderEmailHtml(text, locale), locale };
  };

/**
 * Every one of these is a message about somebody's own account security, so it
 * goes to them and nobody else — not the owner, not the workspace.
 *
 * Best-effort: the action has already happened by the time this runs, and a
 * mail outage must not turn a completed recovery into a 500 that invites
 * somebody to burn a second code.
 */
async function notifyAccount(
  env: Env,
  db: ReturnType<typeof getDb>,
  userId: string,
  write: (person: Person) => SignInEmail,
): Promise<void> {
  try {
    const { data } = await db.auth.admin.getUserById(userId);
    const { email: to, user_metadata } = data?.user ?? {};
    if (!to) return;
    await sendEmail(env, { to, ...write({ email: to, user_metadata: user_metadata ?? {} }), critical: true });
  } catch (error) {
    void reportHandledFailure(env, "mfa-notification", error);
  }
}
