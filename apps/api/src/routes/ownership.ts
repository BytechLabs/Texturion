/**
 * #332 — ownership can move.
 *
 * The owner role controls spending, numbers, and US texting, and until now it
 * could not be handed to anybody. That made a good safety property (an admin
 * cannot lock out the person who pays) into a single point of failure: a
 * founder who retires, sells, dies, or simply loses their email left a
 * workspace nobody could fully run, and the only fix was a hand-written SQL
 * statement against production.
 *
 *   GET  /v1/company/ownership          M   who owns it, who is named as
 *                                           backup, what is in flight
 *   POST /v1/company/ownership/backup   O   name (or clear) the backup owner
 *   POST /v1/company/ownership/offer    O   offer ownership to a member
 *   POST /v1/company/ownership/claim    —   the NAMED BACKUP starts a claim
 *   POST /v1/company/ownership/accept   —   the recipient takes it
 *   POST /v1/company/ownership/cancel   —   the owner vetoes, or the
 *                                           recipient declines
 *
 * The three unmarked routes are mounted at `member` and gated inside the SQL,
 * because the person entitled to act is not a ROLE — it is one specific user
 * (the named backup; the named recipient), and a role gate would either be
 * too loose or would lock out a backup who is a plain member.
 *
 * #515: that reasoning was right and the UI ignored it. Every control these
 * routes serve lived on the Team settings card, behind `team.manage`, so the
 * backup who is a plain member could reach the API and not the button. The
 * clients now host the same booleans on a surface any member can open (web
 * /ownership; the settings index on both phones), and the emails below point
 * there — see `handoverLink`.
 *
 * Every one of them tells the whole crew afterwards. That is not politeness:
 * a handover nobody was told about is indistinguishable from a takeover, and
 * the people best placed to notice a wrong one are the people who work there.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { Hono } from 'hono';
import type { Context } from 'hono';
import { z } from "zod";

import { recordAuditFromRequest } from "../audit/log";
import { sendProofCode } from "../auth/account-notices";
import { requireCapability } from "../auth/company";
import {
  CONFIRMABLE_ACTIONS,
  PROVED_ACTIONS,
  requireActionConfirmation,
  requireSignInProof,
} from "../auth/confirm-action";
import { tellLeaders } from "../auth/not-me";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { byLanguage, emailReaders, inBothLanguages, readerOf, sendWords } from "../email/readers";
import type { Reader, WriteEmail } from "../email/readers";
import { getEnv } from '../env';
import type { Env } from '../env';
import { reportHandledFailure } from "../observability/capture";
import { finishAnyway } from "../http/after-response";
import { errorResponse } from "../http/errors";
import { parseJsonBody, unwrap } from "./core/http";

export const ownershipRoutes = new Hono<AppEnv>();

const backupSchema = z.object({
  /** Null clears the nomination — "nobody" is a valid answer. */
  member_id: z.uuid().nullable(),
});

const offerSchema = z.object({
  member_id: z.uuid(),
  /** #537: present when the caller is confirming by emailed code. */
  confirmation_code: z.string().trim().regex(/^\d{6}$/).optional(),
});

const proofSchema = z.object({
  /** What a proof lasts for. Every other code goes with its own request. */
  action: z.enum(PROVED_ACTIONS),
  code: z.string().trim().min(1).max(16),
});

/** #537: claim and accept carry no other input, only the code. */
const confirmOnlySchema = z.object({
  confirmation_code: z.string().trim().regex(/^\d{6}$/).optional(),
});

/**
 * #537 — which handover step a requested code is for.
 *
 * Scoped, because a code issued to hand the business over must not accept it
 * instead: those are opposite decisions made by different people.
 */
const codeRequestSchema = z.object({
  action: z.enum([...CONFIRMABLE_ACTIONS, ...PROVED_ACTIONS]),
});

interface OwnershipState {
  owner_user_id: string;
  owner_member_id: string | null;
  backup_owner_user_id: string | null;
  backup_member_id: string | null;
  pending: {
    id: string;
    kind: "offer" | "claim";
    from_user_id: string;
    to_user_id: string;
    to_member_id: string | null;
    ripens_at: string;
    expires_at: string;
    created_at: string;
  } | null;
}

async function loadState(db: SupabaseClient, companyId: string): Promise<OwnershipState> {
  const { data, error } = await db.rpc("api_ownership_state", {
    p_company_id: companyId,
  });
  if (error) throw new Error(`ownership state failed: ${error.message}`);
  return data as OwnershipState;
}

/**
 * What the caller may do, decided server-side rather than by three clients
 * each re-deriving it from ids. `can_claim` in particular is the one a client
 * would get subtly wrong, and getting it wrong means showing somebody a
 * button that takes a business.
 */
function viewFor(state: OwnershipState, userId: string) {
  const isOwner = state.owner_user_id === userId;
  const {pending} = state;
  return {
    owner_member_id: state.owner_member_id,
    backup_member_id: state.backup_member_id,
    /** True only when the nomination is this caller's. */
    i_am_backup: state.backup_owner_user_id === userId,
    i_am_owner: isOwner,
    pending: pending
      ? {
          kind: pending.kind,
          to_member_id: pending.to_member_id,
          ripens_at: pending.ripens_at,
          expires_at: pending.expires_at,
          created_at: pending.created_at,
          /** The recipient's turn has come (an offer, or a ripe claim). */
          mine: pending.to_user_id === userId,
          ready: Date.parse(pending.ripens_at) <= Date.now(),
        }
      : null,
    can_offer: isOwner && pending === null,
    can_claim:
      !isOwner &&
      pending === null &&
      state.backup_owner_user_id === userId &&
      state.backup_member_id !== null,
    /** The owner's veto, and the recipient's decline, are the same button. */
    can_cancel:
      pending !== null && (isOwner || pending.to_user_id === userId),
  };
}

ownershipRoutes.get("/company/ownership", requireCapability("workspace.access"), async (c) => {
  const db = getDb(getEnv(c.env));
  const state = await loadState(db, c.get("companyId"));
  return c.json(viewFor(state, c.get("userId")));
});

ownershipRoutes.post(
  "/company/ownership/backup",
  requireCapability("workspace.own"),
  async (c) => {
    const body = await parseJsonBody(c, backupSchema);
    const unproved = await requireSignInProof(c, "name_backup");
    if (unproved) return unproved;
    const companyId = c.get("companyId");
    const db = getDb(getEnv(c.env));

    const { data, error } = await db.rpc("api_set_backup_owner", {
      p_company_id: companyId,
      p_actor: c.get("userId"),
      p_member_id: body.member_id,
    });
    if (error) throw new Error(`api_set_backup_owner failed: ${error.message}`);
    const result = data as { outcome: string };

    switch (result.outcome) {
      case "not_found": {
        return errorResponse(c, "not_found", "No such workspace.");
      }
      case "forbidden": {
        return errorResponse(c, "forbidden", "Only the owner can name a backup.", { key: "apiRefusals.ownerOnlyBackup" });
      }
      case "no_member": {
        return errorResponse(
          c,
          "validation_failed",
          "Name someone who is still on the team.",
          { key: "apiRefusals.personNotOnTeam" },
        );
      }
      case "self": {
        return errorResponse(
          c,
          "validation_failed",
          "You cannot be your own backup. Choose somebody else.",
          { key: "apiRefusals.backupIsYou" },
        );
      }
    }

    await recordAuditFromRequest(db, c, {
      companyId,
      action: "ownership.backup_named",
      targetType: "company",
      targetId: companyId,
      after: { backup_member_id: body.member_id },
    });

    // The person named is told, because a standing right to take over a
    // business is not something to discover on the day you need it.
    if (body.member_id) {
      await notify(c, async (env, database) => {
        const { user_id: userId } = result as { user_id?: string };
        const reader = userId ? await readerOf(database, userId) : null;
        if (!reader) return;
        const name = await companyName(database, companyId);
        const link = handoverLink(env);
        await sendWords(env, [reader.email], reader.locale, inBothLanguages({
          en: [
            `You are the backup owner for ${name}`,
            `The owner of ${name} named you as their backup. Nothing changes today.`,
            "If they ever can't act, you can ask to take over the workspace. They get a week to say " +
              "no, and everybody on the team is told.",
            link,
          ],
          "fr-CA": [
            `Vous êtes propriétaire de relève de ${name}`,
            `Le propriétaire de ${name} vous a nommé propriétaire de relève. Rien ne change aujourd’hui.`,
            "S’il ne peut plus agir un jour, vous pourrez demander à reprendre l’espace de travail. Il " +
              "aura une semaine pour refuser, et toute l’équipe sera avertie.",
            link,
          ],
        }));
      });
    }

    return c.json(viewFor(await loadState(db, companyId), c.get("userId")));
  },
);

/**
 * POST /v1/company/ownership/confirm-code — #537. Send me a code.
 *
 * ## Why this exists
 *
 * The step-up on the handover routes asks for a second factor from anybody who
 * holds one. Most owners hold none, so the protection the issue asked for would
 * have reached a minority of the people who need it most. This is the other half:
 * six digits to the address on the account.
 *
 * ## Why the path still says "ownership"
 *
 * The #537 audit widened this to every action that ends or hands over a business —
 * closing the workspace, releasing a number, lowering the crew's two-factor
 * requirement — so the name is now narrower than the job. It stays anyway: the
 * phones already shipped calling this path, app builds are not deployed with the
 * server, and a rename would break the confirmation on every installed copy for the
 * sake of a URL no customer reads.
 *
 * ## Why it is not gated on being the owner
 *
 * `workspace.access`, because the steps a code can satisfy are not all the owner's.
 * A named backup starting a claim is routinely a plain member, and a recipient
 * accepting is by definition not the owner yet. Asking for a code is harmless in
 * itself: it proves nothing and unlocks nothing until the code is presented
 * alongside an action the SQL already gates.
 *
 * ## It always answers the same way
 *
 * Nothing in the response says whether a code was sent, whether the caller could
 * have done the action anyway, or whether they hold a second factor. A request
 * that reported "you are not the owner" would be a way to enumerate who is.
 */
ownershipRoutes.post(
  "/company/ownership/confirm-code",
  requireCapability("workspace.access"),
  async (c) => {
    const body = await parseJsonBody(c, codeRequestSchema);
    const companyId = c.get("companyId");
    const userId = c.get("userId");
    const env = getEnv(c.env);
    const db = getDb(env);

    // #574: minting was free, and minting reset the five-guess ceiling — so the
    // ceiling was five guesses per request and requests were unlimited. The RPC now
    // carries a failure count across reissues, and this stops the window being
    // walked through at machine speed before that count bites.
    //
    // Keyed per person per action rather than per IP: the caller is authenticated,
    // so the account is the thing to bound, and an attacker with a stolen session
    // can change IP freely. Absent binding (local dev, tests) skips the gate, the
    // same as every other limiter here.
    // A code that belongs to one sign-in is counted for it, so that no other device can
    // use up its requests.
    const proved = PROVED_ACTIONS.find((action) => action === body.action);
    if (env.VERIFY_RATE_LIMITER) {
      const { success } = await env.VERIFY_RATE_LIMITER.limit({
        key: `ownership-code:${companyId}:${userId}:${proved ? c.get("sessionId") : body.action}`,
      });
      if (!success) {
        return errorResponse(
          c,
          "rate_limited",
          "Too many code requests. Wait a minute and try again.",
          { key: "apiRefusals.tooManyCodeRequests" },
        );
      }
    }

    const { data, error } = proved
      ? await db.rpc("api_issue_proof_code", {
          p_user_id: userId,
          p_session_id: c.get("sessionId") ?? null,
        })
      : await db.rpc("api_issue_ownership_code", {
          p_company_id: companyId,
          p_user_id: userId,
          p_action: body.action,
        });
    if (error) throw new Error(`issuing a confirmation code failed: ${error.message}`);
    if (proved && data === null) {
      return errorResponse(c, "rate_limited", "Too many codes for one day. Try again tomorrow.", {
        key: "apiRefusals.tooManyCodesToday",
      });
    }
    const code = String(data ?? "");

    // To the CALLER's own address and nobody else's. `announce` mails the whole
    // crew, which is right for "a handover is happening" and catastrophic for a
    // code — it would hand every teammate the confirmation.
    await notify(c, async (innerEnv, innerDb) => {
      if (proved) {
        await sendProofCode(innerEnv, innerDb, { userId, companyId, code, action: proved });
        return;
      }
      const reader = await readerOf(innerDb, userId);
      if (!reader) return;
      const name = await companyName(innerDb, companyId);
      const link = handoverLink(innerEnv);
      await sendWords(innerEnv, [reader.email], reader.locale, inBothLanguages({
        en: [
          `${name}: your confirmation code`,
          `Your code is ${code}`,
          "It works once, for 10 minutes, for this one action. If you didn't ask for it, somebody " +
            "may have your password. Change it now, and tell your team.",
          link,
        ],
        "fr-CA": [
          `${name} : votre code de confirmation`,
          `Votre code est ${code}`,
          "Il sert une seule fois, pendant 10 minutes, pour cette action. Si vous ne l’avez pas " +
            "demandé, quelqu’un a peut-être votre mot de passe. Changez-le maintenant et avertissez " +
            "votre équipe.",
          link,
        ],
      }));
    });

    // #537: the request itself is worth recording. "A code was asked for at
    // 14:02 and the handover happened at 14:03" is the shape of an incident
    // review, and a code nobody remembers requesting is the first sign.
    await recordAuditFromRequest(db, c, {
      companyId,
      action: "ownership.code_requested",
      targetType: "company",
      targetId: companyId,
      after: { for: body.action },
    });

    // Deliberately no detail. See the docblock.
    return c.json({ sent: true });
  },
);

/**
 * POST /v1/company/ownership/confirm: the emailed code, for the requests a proof lasts
 * for. The app then repeats what was refused. Nothing is unlocked here: that request
 * still has to be allowed on its own.
 */
ownershipRoutes.post(
  "/company/ownership/confirm",
  requireCapability("workspace.access"),
  async (c) => {
    const body = await parseJsonBody(c, proofSchema);
    const { data, error } = await getDb(getEnv(c.env)).rpc("api_prove_sign_in", {
      p_user_id: c.get("userId"),
      p_session_id: c.get("sessionId") ?? null,
      p_code: body.code,
    });
    if (error) throw new Error(`api_prove_sign_in failed: ${error.message}`);
    if (data !== true) {
      return errorResponse(
        c,
        "confirmation_code_required",
        "That code did not work. Ask for a new one and try again.",
      );
    }
    return c.json({ confirmed: true });
  },
);

ownershipRoutes.post(
  "/company/ownership/offer",
  requireCapability("workspace.own"),
  finishAnyway(async (c) => {
    // #537 — PROVE IT IS YOU BEFORE ARMING A TRANSFER OF THE BUSINESS.
    //
    // The company gate already demands a second factor from anybody holding one,
    // but that is a SESSION check made once at sign-in. This is asked at the
    // moment of the act, because offering is the step a stolen session can use to
    // start an irreversible handover — and the owner's window to veto lasts only
    // as long as it takes the recipient to tap accept, which can be seconds.
    const body = await parseJsonBody(c, offerSchema);
    const refused = await requireActionConfirmation(
      c,
      "offer",
      "handing the workspace over",
      body.confirmation_code,
    );
    if (refused) return refused;

    const companyId = c.get("companyId");
    const db = getDb(getEnv(c.env));

    const { data, error } = await db.rpc("api_offer_ownership", {
      p_company_id: companyId,
      p_actor: c.get("userId"),
      p_member_id: body.member_id,
    });
    if (error) throw new Error(`api_offer_ownership failed: ${error.message}`);
    const result = data as { outcome: string; to_user_id?: string };

    switch (result.outcome) {
      case "not_found": {
        return errorResponse(c, "not_found", "No such workspace.");
      }
      case "forbidden": {
        return errorResponse(c, "forbidden", "Only the owner can hand it over.", { key: "apiRefusals.ownerOnlyHandOver" });
      }
      case "no_member": {
        return errorResponse(
          c,
          "validation_failed",
          "Hand it to someone who is still on the team.",
          { key: "apiRefusals.personNotOnTeam" },
        );
      }
      case "self": {
        return errorResponse(c, "validation_failed", "You already own it.", { key: "apiRefusals.alreadyOwner" });
      }
      case "in_flight": {
        return errorResponse(
          c,
          "conflict",
          "A handover is already in progress. Cancel that one first.",
          { key: "apiRefusals.handoverRunning" },
        );
      }
    }

    await recordAuditFromRequest(db, c, {
      companyId,
      action: "ownership.offered",
      targetType: "company",
      targetId: companyId,
      after: { to_member_id: body.member_id },
    });

    const told = await tellLeaders(getEnv(c.env), {
      companyId,
      actorId: c.get("userId"),
      change: { event: "ownership_offered" },
    });
    await announce(c, companyId, (link, name) => inBothLanguages({
      en: [
        `${name}: ownership has been offered to a teammate`,
        `The owner of ${name} offered it to somebody on the team. Nothing has changed yet. It ` +
          "happens only if they accept, and the owner can cancel until then.",
        "If you didn't expect this, ask the owner now.",
        `See the handover: ${link}`,
      ],
      "fr-CA": [
        `${name} est offert à un nouveau propriétaire`,
        `Le propriétaire de ${name} a offert la propriété à un membre de l’équipe. Rien n’a encore ` +
          "changé. Le transfert se fait seulement si cette personne accepte, et le propriétaire " +
          "peut annuler d’ici là.",
        "Si vous ne vous y attendiez pas, parlez-en au propriétaire maintenant.",
        `Voir le transfert : ${link}`,
      ],
    }), told);

    return c.json(viewFor(await loadState(db, companyId), c.get("userId")));
  }),
);

ownershipRoutes.post(
  "/company/ownership/claim",
  requireCapability("workspace.access"),
  finishAnyway(async (c) => {
    // #537: the same reasoning as the offer. A claim starts the transfer of a
    // whole business to the person making it, so it is asked of them at the
    // moment they make it.
    const claimBody = await parseJsonBody(c, confirmOnlySchema);
    const refused = await requireActionConfirmation(
      c,
      "claim",
      "claiming the workspace",
      claimBody.confirmation_code,
    );
    if (refused) return refused;

    const companyId = c.get("companyId");
    const db = getDb(getEnv(c.env));

    const { data, error } = await db.rpc("api_claim_ownership", {
      p_company_id: companyId,
      p_actor: c.get("userId"),
    });
    if (error) throw new Error(`api_claim_ownership failed: ${error.message}`);
    const result = data as { outcome: string; ripens_at?: string };

    switch (result.outcome) {
      case "not_found": {
        return errorResponse(c, "not_found", "No such workspace.");
      }
      case "forbidden": {
        // Says nothing about who the backup IS. Somebody probing this route
        // learns only that it is not them.
        return errorResponse(
          c,
          "forbidden",
          "Only the person the owner named as backup can do this.",
          { key: "apiRefusals.backupOnly" },
        );
      }
      case "in_flight": {
        return errorResponse(
          c,
          "conflict",
          "A handover is already in progress.",
          { key: "apiRefusals.handoverInProgress" },
        );
      }
    }

    await recordAuditFromRequest(db, c, {
      companyId,
      action: "ownership.claim_started",
      targetType: "company",
      targetId: companyId,
      after: { ripens_at: result.ripens_at ?? null },
    });

    // The loudest message in this file, and the one the whole design rests
    // on: the owner has a week, and one click, to stop this.
    const told = await tellLeaders(getEnv(c.env), {
      companyId,
      actorId: c.get("userId"),
      change: { event: "ownership_claimed" },
    });
    await announce(c, companyId, (link, name) => inBothLanguages({
      en: [
        `Somebody is asking to take over ${name}`,
        `The backup owner of ${name} asked to take it over. That is meant for when the owner can't act.`,
        "If you are the owner and didn't expect this, open the handover and cancel it. It stops straight away.",
        "If nobody cancels, it happens in 7 days.",
        `See the handover: ${link}`,
      ],
      "fr-CA": [
        `On demande à reprendre ${name}`,
        `Le propriétaire de relève de ${name} a demandé à reprendre l’espace de travail. C’est prévu ` +
          "pour quand le propriétaire ne peut pas agir.",
        "Si vous êtes le propriétaire et ne vous y attendiez pas, ouvrez le transfert et annulez la " +
          "demande. Elle s’arrête aussitôt.",
        "Si personne n’annule, le transfert se fait dans 7 jours.",
        `Voir le transfert : ${link}`,
      ],
    }), told);

    return c.json(viewFor(await loadState(db, companyId), c.get("userId")));
  }),
);

ownershipRoutes.post(
  "/company/ownership/accept",
  requireCapability("workspace.access"),
  finishAnyway(async (c) => {
    // #537: the moment the business actually moves. Whoever is about to own it
    // proves they are themselves first — the offer told the crew this was coming,
    // and this is the step that cannot be undone.
    const acceptBody = await parseJsonBody(c, confirmOnlySchema);
    const refused = await requireActionConfirmation(
      c,
      "accept",
      "taking ownership",
      acceptBody.confirmation_code,
    );
    if (refused) return refused;

    const companyId = c.get("companyId");
    const db = getDb(getEnv(c.env));
    const before = await loadState(db, companyId);

    const { data, error } = await db.rpc("api_accept_ownership", {
      p_company_id: companyId,
      p_actor: c.get("userId"),
    });
    if (error) throw new Error(`api_accept_ownership failed: ${error.message}`);
    const result = data as {
      outcome: string;
      kind?: string;
      ripens_at?: string;
    };

    switch (result.outcome) {
      case "none": {
        return errorResponse(c, "not_found", "There is nothing to accept.", { key: "apiRefusals.nothingToAccept" });
      }
      case "forbidden": {
        return errorResponse(c, "forbidden", "This handover is not yours to take.", { key: "apiRefusals.handoverNotYours" });
      }
      case "expired": {
        return errorResponse(
          c,
          "conflict",
          "That offer has expired. Ask the owner to make it again.",
          { key: "apiRefusals.handoverExpired" },
        );
      }
      case "not_yet": {
        return errorResponse(
          c,
          "conflict",
          "The waiting period has not finished yet.",
          { key: "apiRefusals.waitingPeriodRunning" },
        );
      }
      case "no_member": {
        return errorResponse(
          c,
          "forbidden",
          "You are no longer on this team.",
        );
      }
    }

    await recordAuditFromRequest(db, c, {
      companyId,
      action: "ownership.transferred",
      targetType: "company",
      targetId: companyId,
      before: { owner_member_id: before.owner_member_id },
      after: {
        owner_member_id: before.pending?.to_member_id ?? null,
        kind: result.kind ?? null,
      },
    });

    const told = await tellLeaders(getEnv(c.env), {
      companyId,
      actorId: c.get("userId"),
      change: { event: "ownership_taken" },
    });
    await announce(c, companyId, (link, name) => inBothLanguages({
      en: [
        `${name} has a new owner`,
        `${name} has changed hands. The new owner decides about billing, numbers and the spending ` +
          "limit. The owner before is an admin now.",
        "If that isn't what you expected, say so now. It is in the workspace's history.",
        `See the handover: ${link}`,
      ],
      "fr-CA": [
        `${name} a un nouveau propriétaire`,
        `${name} a changé de mains. Le nouveau propriétaire décide de la facturation, des numéros et ` +
          "du plafond de dépenses. L’ancien est maintenant administrateur.",
        "Si vous ne vous y attendiez pas, dites-le maintenant. C’est noté dans l’historique de " +
          "l’espace de travail.",
        `Voir le transfert : ${link}`,
      ],
    }), told);

    return c.json(viewFor(await loadState(db, companyId), c.get("userId")));
  }),
);

ownershipRoutes.post(
  "/company/ownership/cancel",
  requireCapability("workspace.access"),
  async (c) => {
    const companyId = c.get("companyId");
    const db = getDb(getEnv(c.env));

    const { data, error } = await db.rpc("api_cancel_ownership_transfer", {
      p_company_id: companyId,
      p_actor: c.get("userId"),
    });
    if (error) {
      throw new Error(`api_cancel_ownership_transfer failed: ${error.message}`);
    }
    const result = data as { outcome: string; kind?: string };

    switch (result.outcome) {
      case "none": {
        return errorResponse(c, "not_found", "There is nothing in progress.");
      }
      case "forbidden": {
        return errorResponse(
          c,
          "forbidden",
          "Only the owner or the person it involves can stop this.",
        );
      }
    }

    const declined = result.outcome === "declined";
    await recordAuditFromRequest(db, c, {
      companyId,
      action: "ownership.canceled",
      targetType: "company",
      targetId: companyId,
      after: { kind: result.kind ?? null, declined },
    });

    await announce(c, companyId, (link, name) => inBothLanguages({
      en: [
        `${name}: the ownership handover was stopped`,
        `The handover of ${name} was ${declined ? "declined" : "cancelled"}. Nothing changed, and the ` +
          "owner is the same as before.",
        `See the handover: ${link}`,
      ],
      "fr-CA": [
        `Le transfert de ${name} est arrêté`,
        `Le transfert de propriété de ${name} a été ${declined ? "refusé" : "annulé"}. Rien n’a ` +
          "changé, et le propriétaire reste le même.",
        `Voir le transfert : ${link}`,
      ],
    }));

    return c.json(viewFor(await loadState(db, companyId), c.get("userId")));
  },
);

// ---------------------------------------------------------------------------
// Telling people
// ---------------------------------------------------------------------------

/**
 * Every one of these events goes to the WHOLE crew, not just the two people
 * involved. The person best placed to notice a handover that should not be
 * happening is a colleague who knows the owner is on holiday, not a system.
 */
async function announce(
  c: Context<AppEnv>,
  companyId: string,
  write: (link: string, name: string) => WriteEmail,
  /** Who got an email of their own about it. */
  told: readonly string[] = [],
): Promise<void> {
  await notify(c, async (env, db) => {
    const name = await companyName(db, companyId);
    const everybody = await workspaceReaders(db, companyId);
    const readers = everybody.filter(({ email }) => !told.includes(email.toLowerCase()));
    await emailReaders(env, byLanguage(readers), write(handoverLink(env), name));
  });
}

/**
 * Awaited inline, and never allowed to fail the request.
 *
 * Inline rather than deferred because on the claim path the email IS the
 * safety mechanism — the owner cannot exercise a veto they were never told
 * about — so it should be attempted before we report success, and its failure
 * should land in the same trace as the action that caused it. These are rare,
 * deliberate acts, not a hot path; the round trip costs nobody anything.
 *
 * Never allowed to fail because ownership has ALREADY moved by the time this
 * runs. An email outage must not turn a completed handover into a 500 that
 * invites somebody to press the button again.
 */
async function notify(
  c: Context<AppEnv>,
  work: (env: Env, db: SupabaseClient) => Promise<void>,
): Promise<void> {
  const env = getEnv(c.env);
  try {
    await work(env, getDb(env));
  } catch (error) {
    void reportHandledFailure(env, "ownership-notification", error);
  }
}

/**
 * Where every one of these emails points (#515).
 *
 * It used to be /settings/team, which is where the card lives — and where the
 * one person these emails exist for cannot go. The Team section is gated on
 * `team.manage`, and the named backup is routinely a plain member, because the
 * whole premise of #332 is that succession does not track rank. On the phones
 * there was no path at all. /ownership is mounted in the signed-in app outside
 * settings and needs only `workspace.access` — the same gate the routes in
 * this file already use — so an email can land a member, a read-only observer
 * or a bookkeeper directly on the button that is theirs.
 */
function handoverLink(env: Env): string {
  return `${env.APP_ORIGIN}/ownership`;
}

async function companyName(db: SupabaseClient, companyId: string): Promise<string> {
  const rows = unwrap<{ name: string }[]>(
    await db.from("companies").select("name").eq("id", companyId).limit(1),
    "company name lookup",
  );
  return rows[0]?.name ?? "your workspace";
}

async function workspaceReaders(db: SupabaseClient, companyId: string): Promise<Reader[]> {
  const rows = unwrap<{ user_id: string }[]>(
    await db
      .from("company_members")
      .select("user_id")
      .eq("company_id", companyId)
      .is("deactivated_at", null),
    "workspace members lookup",
  );
  // One account that can't be read must not keep the news from the others.
  const readers = await Promise.allSettled(rows.map((row) => readerOf(db, row.user_id)));
  return readers.flatMap((reader) => reader.status === "fulfilled" && reader.value ? [reader.value] : []);
}
