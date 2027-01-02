/**
 * Team routes (SPEC §7, §10):
 *
 *   GET    /v1/members         M   — members + roles + profile display names.
 *   PATCH  /v1/members/:id     O/A — { role: 'admin'|'member' }; the owner
 *          role is never assignable and the owner row is immutable.
 *   DELETE /v1/members/:id     O/A — deactivate (sets deactivated_at, frees
 *          the seat) — never a row delete.
 *   GET    /v1/invites         O/A — list.
 *   POST   /v1/invites         O/A — { email, role }; SEAT FORMULA enforced
 *          here AND at acceptance: active members (deactivated_at IS NULL) +
 *          pending unexpired invites ≤ plan seats, else 409. New addresses get
 *          an email with a Supabase verification link. Existing users
 *          receive the in-app accept link. If that send fails, `email_sent`
 *          is false and the UI offers Copy link.
 *   DELETE /v1/invites/:id     O/A — revoke.
 *   GET    /v1/invites/mine    any (company-exempt) — the caller's own PENDING
 *          invites matched on their CONFIRMED email (citext, case-insensitive),
 *          each carrying the inviting company's name (#109) — powers the
 *          in-app "you've been invited — Join" banner. An unconfirmed email
 *          matches nothing (never act on an unverified address).
 *   POST   /v1/invites/accept  any (company-exempt) — { invite_id }; the
 *          JWT's verified email must equal invites.email; seat re-check with
 *          the same formula; creates the membership AND a notification_prefs
 *          row (defaults true/true).
 */
import {
  ASSIGNABLE_ROLES,
  isDowngrade,
  roleHasCapability,
  SELF_DOWNGRADE_ACK,
  SELF_DOWNGRADE_REQUIRED_MESSAGE_KEY,
  shouldShowOrientation,
  stateMachines,
} from "@loonext/shared";
import type { AssignableRole, MemberRole } from "@loonext/shared";
import { Hono } from "hono";
import { cors } from "hono/cors";
import type { Context } from "hono";
import { z } from "zod";

import { recordAuditFromRequest } from "../audit/log";
import { PENDING_PLAN_SEAT_LIMIT } from "../billing/pending-plan";
import { hasLiveSubscription } from "../billing/plans";
import type { LocalSubscriptionStatus } from "../billing/plans";
import { emailLayout, escapeHtml } from "../email/html";
import { emailTeam, letter, readerOf, sendWords } from "../email/readers";
import type { WriteEmail } from "../email/readers";
import { capture } from "../analytics/posthog";
import { requireCapability } from "../auth/company";
import { requireProofToGiveRole } from "../auth/confirm-action";
import { notWhileStopped, refusedToSendAway, refusedWhileStopped } from "../auth/not-me";
import { revokeSessions } from "../auth/revoke-sessions";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { sendEmail } from "../email/send";
import { getEnv } from '../env';
import type { Env } from '../env';
import { notifyAssigned } from "../notifications/assignment";
import { reportHandledFailure } from "../observability/capture";
import { revokeMemberTelephonyCredential } from "./webrtc";
import { ApiError, errorResponse } from "../http/errors";
import {
  executionCtxOf,
  expectOk,
  isUniqueViolation,
  parseJsonBody,
  parseWith,
  pathUuid,
  unwrap,
} from "./core/http";
import { seatLimit } from "./core/plans";
import { publicLinkGuard, publicLinkNotAvailable } from "../public-links/guard";
import { generateToken, hashToken } from "../public-links/tokens";

const SELF_DOWNGRADE_REQUIRED_MESSAGE =
  "Confirm that you understand what you're giving up before changing your own role.";

const MEMBER_COLUMNS = "id,user_id,role,deactivated_at,created_at";
const INVITE_COLUMNS =
  "id,company_id,email,name,role,invited_by,expires_at,accepted_at,revoked_at,created_at," +
  // #521: the inviter's own words. Read by the team list so an owner can see
  // what they said, and by the accept path so it can reach the new member.
  "note,numbers";

/** D237: what they can do on each number, by its id. A number left out follows its own rules. */
const inviteNumbersSchema = z.record(z.uuid(), z.enum(["text", "note", "none"]));

/** An address to email, or none for a link the inviter passes on themselves (D225). */
const inviteSchema = z.object({
  email: z.email().nullable().optional(),
  /** Who a link is for, so the inviter can tell two of them apart. */
  name: z.string().trim().min(1).max(80).optional(),
  role: z.enum(ASSIGNABLE_ROLES),
  /**
   * #521: why this person is being added, in the inviter's own words.
   *
   * Trimmed to null rather than kept as an empty string, so "left blank" and
   * "typed spaces" are the same thing to everything downstream - the email
   * decides whether to render a paragraph by asking whether there is a note,
   * and `''` would answer yes.
   *
   * 500 matches the column's check constraint. Enforced here too so an
   * over-long note is a 422 naming the field rather than a constraint
   * violation arriving as a 500.
   */
  note: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .optional()
    .transform((value) => (value || null)),
  numbers: inviteNumbersSchema.optional(),
});

const inviteChangeSchema = z.object({
  role: z.enum(ASSIGNABLE_ROLES).optional(),
  numbers: inviteNumbersSchema.optional(),
}).refine((change) => change.role !== undefined || change.numbers !== undefined, {
  error: "Nothing to change.",
});

/** An emailed invite is named by its id and checked against the address. A link carries its own secret. */
const acceptSchema = z.union([
  z.object({ invite_id: z.uuid() }),
  z.object({ token: z.string().min(40).max(64) }),
]);

const roleSchema = z.object({
  role: z.enum(ASSIGNABLE_ROLES),
  /**
   * #538: the caller has seen what they are giving up.
   *
   * Only required when the target is the CALLER and the change takes something
   * away — see the route. Optional here so promoting somebody else, which is the
   * overwhelming majority of calls, needs no new field.
   */
  [SELF_DOWNGRADE_ACK]: z.boolean().optional(),
  /** Who takes over when the new role can't answer customers, or nobody (D348). Left out, the work stays. */
  reassign_to: z.uuid().nullable().optional(),
});

type Db = ReturnType<typeof getDb>;

/**
 * The SPEC §7 seat count: active members + pending unexpired invites.
 * Both creation and acceptance compare this same number to the plan's seats.
 */
async function seatUsage(
  db: Db,
  companyId: string,
): Promise<{ active: number; pending: number }> {
  const members = await db
    .from("company_members")
    .select("id", { count: "exact", head: true })
    .eq("company_id", companyId)
    .is("deactivated_at", null);
  if (members.error) {
    throw new Error(`member count failed: ${members.error.message}`);
  }
  const invites = await db
    .from("invites")
    .select("id", { count: "exact", head: true })
    .eq("company_id", companyId)
    .is("accepted_at", null)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString());
  if (invites.error) {
    throw new Error(`invite count failed: ${invites.error.message}`);
  }
  return { active: members.count ?? 0, pending: invites.count ?? 0 };
}

async function companyPlan(db: Db, companyId: string) {
  const [company] = unwrap<{
    plan: string | null; pending_plan?: string | null; locale?: string; subscription_status: LocalSubscriptionStatus;
  }[]>(
    await db
      .from("companies")
      .select("plan,pending_plan,locale,subscription_status")
      .eq("id", companyId)
      .is("deleted_at", null)
      .limit(1),
    "company lookup",
  );
  if (!company) {
    throw new ApiError("not_found", "No such company.");
  }
  const { plan, pending_plan: pending, locale, subscription_status: status } = company;
  return {
    plan, seatPlan: pending ?? plan, locale: locale === "fr-CA" ? locale : "en", subscribed: hasLiveSubscription(status),
  };
}

export const teamRoutes = new Hono<AppEnv>();

teamRoutes.get("/members", requireCapability("workspace.access"), async (c) => {
  const db = getDb(getEnv(c.env));
  interface MemberRow {
    id: string;
    user_id: string;
    role: string;
    deactivated_at: string | null;
    created_at: string;
  }
  const members = unwrap<MemberRow[]>(
    await db
      .from("company_members")
      .select(MEMBER_COLUMNS)
      .eq("company_id", c.get("companyId"))
      .order("created_at", { ascending: true }),
    "members list",
  );

  // profiles has no FK to company_members, so PostgREST cannot embed it —
  // merge display names with a second query.
  const displayNames = new Map<string, string>();
  if (members.length > 0) {
    const profiles = unwrap<{ user_id: string; display_name: string }[]>(
      await db
        .from("profiles")
        .select("user_id,display_name")
        .in(
          "user_id",
          members.map((m) => m.user_id),
        ),
      "profiles lookup",
    );
    for (const profile of profiles) {
      displayNames.set(profile.user_id, profile.display_name);
    }
  }

  return c.json({
    data: members.map((member) => ({
      ...member,
      display_name: displayNames.get(member.user_id) ?? "",
    })),
    next_cursor: null,
  });
});

teamRoutes.patch("/members/:id", requireCapability("team.manage"), async (c) => {
  const id = pathUuid(c, "id");
  const body = await parseJsonBody(c, roleSchema);
  const companyId = c.get("companyId");
  const db = getDb(getEnv(c.env));

  const rows = unwrap<{ id: string; role: string; user_id: string }[]>(
    await db
      .from("company_members")
      // #538: `user_id` so the route can tell "changing somebody" from "changing
      // myself", which are the same request with very different consequences.
      .select("id,role,user_id")
      .eq("company_id", companyId)
      .eq("id", id)
      .limit(1),
    "member lookup",
  );
  const [target] = rows;
  if (!target) {
    return errorResponse(c, "not_found", "No such member.");
  }
  if (target.role === "owner") {
    // The owner membership row is immutable (SPEC §10).
    return errorResponse(c, "conflict", "The owner role cannot be changed.", { key: "apiRefusals.teamOwnerRoleFixed" });
  }

  // #538 — TAKING POWERS OFF YOURSELF HAS TO BE DELIBERATE.
  //
  // An admin setting their own role to member loses `team.manage` in the same
  // stroke, which is the capability that would let them change it back. The way
  // out is to find an owner. Nothing asked and nothing warned, so a dropdown
  // could cost an afternoon.
  //
  // Enforced HERE rather than only in a dialog, because a warning that lives in
  // one client is a warning the other two skip. The acknowledgement is the
  // server's evidence that somebody was actually told.
  //
  // Only for the caller's OWN row: an owner demoting an admin is a decision about
  // somebody else, they can undo it, and asking them to tick a box about access
  // they are not losing would be a lie.
  const isSelf = target.user_id === c.get("userId");
  const downgrade = isDowngrade(
    target.role as MemberRole,
    body.role,
  );
  if (isSelf && downgrade && body[SELF_DOWNGRADE_ACK] !== true) {
    return errorResponse(
      c,
      "validation_failed",
      SELF_DOWNGRADE_REQUIRED_MESSAGE,
      { key: SELF_DOWNGRADE_REQUIRED_MESSAGE_KEY },
    );
  }
  const refused =
    (await (downgrade ? refusedToSendAway(c, id) : refusedWhileStopped(c))) ??
    (await requireProofToGiveRole(c, body.role, target.role as MemberRole));
  if (refused) return refused;

  const stopsAnswering = roleHasCapability(target.role as MemberRole, "conversations.send") &&
    !roleHasCapability(body.role, "conversations.send");
  const justChanged = () => errorResponse(
    c,
    "conflict",
    "This person's role just changed. Refresh and try again.",
    { key: "apiRefusals.teamRoleJustChanged" },
  );
  interface Moved { conversations: number; tasks: number; bookings: number }
  let moved: Moved | null = null;
  if (stopsAnswering && body.reassign_to !== undefined) {
    const { data, error } = await db.rpc("change_role_and_hand_over", {
      p_company_id: companyId,
      p_member_id: id,
      p_was: target.role,
      p_role: body.role,
      p_reassign_to: body.reassign_to,
    });
    if (error) throw new Error(`change_role_and_hand_over failed: ${error.message}`);
    const { outcome, ...work } = data as { outcome: "done" | "changed" | "bad_destination" } & Moved;
    if (outcome === "changed") return justChanged();
    if (outcome === "bad_destination") return badDestination(c);
    moved = work;
  }

  const updated = unwrap<Record<string, unknown>[]>(
    moved
      ? await db.from("company_members").select(MEMBER_COLUMNS)
          .eq("company_id", companyId)
          .eq("id", id)
      : await db.from("company_members").update({ role: body.role })
          .eq("company_id", companyId)
          .eq("id", id)
          // Still the role read above: a handover finishing in between makes this
          // member the owner, and the owner's role is not changed here.
          .eq("role", target.role)
          .select(MEMBER_COLUMNS),
    "member role update",
  );
  if (updated.length === 0) return justChanged();
  /**
   * #581 — a role change that takes away the phone has to take the phone away.
   *
   * The softphone credential is minted once and lives at Telnyx; the token cut
   * from it is good for up to 24 hours and neither is re-checked against the
   * member's role. So demoting somebody to `read_only` or `bookkeeper` removed
   * their inbox access immediately and left them able to place and answer calls
   * as the business until that token expired — which is the whole of the next
   * working day, and precisely the window a demotion exists to close.
   *
   * Only when the new role actually loses the capability, so an owner→admin
   * change (both of which keep it) does not sign a working colleague out of
   * their softphone mid-call for no reason.
   *
   * Best-effort by the same reasoning the deactivation path already uses: a
   * Telnyx outage must not make a role change fail. The ring audience above now
   * filters on the same capability, so even an orphaned credential stops being
   * offered a call.
   */
  if (stopsAnswering) {
    await revokeMemberTelephonyCredential(
      getEnv(c.env),
      companyId,
      target.user_id,
    );
  }

  // #231: who can do what is the first thing anyone reconstructs after an
  // incident.
  await recordAuditFromRequest(db, c, {
    companyId,
    // #538: a distinct action for the self-downgrade. "Who took this admin's
    // access away" is the first question after an incident, and an entry that
    // reads the same whether somebody was demoted or demoted themselves cannot
    // answer it.
    action:
      isSelf && downgrade ? "member.self_downgraded" : "member.role_changed",
    targetType: "member",
    targetId: id,
    before: { role: target.role },
    after: {
      role: body.role,
      ...(moved && {
        reassigned_to: body.reassign_to,
        conversations_moved: moved.conversations,
        tasks_moved: moved.tasks,
        bookings_moved: moved.bookings,
      }),
    },
  });
  if (moved && body.reassign_to) {
    await sayWhoTakesOver(c, { companyId, assigneeUserId: body.reassign_to, leaverUserId: target.user_id, ...moved });
  }
  return c.json(updated[0]);
});

/**
 * #276: what a member is holding, so the offboarding flow can ask where it
 * should go instead of silently orphaning it. Also takes any member — including
 * one deactivated long ago — which is how an owner finds work already left
 * behind by people who have gone.
 */
teamRoutes.get("/members/:id/holdings", requireCapability("team.manage"), async (c) => {
  const id = pathUuid(c, "id");
  const companyId = c.get("companyId");
  const db = getDb(getEnv(c.env));

  const rows = unwrap<{ user_id: string }[]>(
    await db
      .from("company_members")
      .select("user_id")
      .eq("company_id", companyId)
      .eq("id", id)
      .limit(1),
    "member lookup",
  );
  if (!rows[0]) return errorResponse(c, "not_found", "No such member.");

  const { data, error } = await db.rpc("api_member_holdings", {
    p_company_id: companyId,
    p_user_id: rows[0].user_id,
  });
  if (error) throw new Error(`api_member_holdings failed: ${error.message}`);
  const holdings = data as { conversations: number; tasks: number };
  return c.json({
    conversations: (holdings.conversations ?? 0),
    tasks: (holdings.tasks ?? 0),
  });
});

/** Where a leaver's open work goes. Omitted = released to the whole crew. */
export const offboardSchema = z.object({
  reassign_to: z.uuid().nullable().optional(),
});

/**
 * DELETE /v1/members/me (#406) — leave this workspace yourself.
 *
 * Every membership action was something done TO a member and never BY one, so
 * a tech who quit on Friday still had the customer list on Monday: the app kept
 * working until an owner — running a business, not administering software —
 * remembered to open settings. **The person with the strongest reason to sever
 * the connection was the only one who could not.**
 *
 * D48 gave the BUSINESS a way out. This is the one for the PERSON.
 *
 * Reuses `offboard_member` rather than adding a second path, so the soft-mark,
 * the reassignment, the session clearing and the attribution-preservation are
 * identical to an owner removing someone. Two ways to leave that behaved
 * slightly differently is how #383 happened.
 *
 * The work is RELEASED to unassigned rather than handed to a named person: the
 * one leaving should not be choosing who inherits, and unassigned is visible in
 * triage rather than pointing at somebody who is gone.
 *
 * The owner cannot use this. Their row is immutable and untransferable, which
 * is #332's problem — a self-leave that stranded a workspace with no owner
 * would be worse than the gap it closed.
 */
teamRoutes.delete("/members/me", requireCapability("workspace.access"), notWhileStopped, async (c) => {
  const companyId = c.get("companyId");
  const userId = c.get("userId");
  const env = getEnv(c.env);
  const db = getDb(env);

  const rows = unwrap<{ id: string; role: string }[]>(
    await db
      .from("company_members")
      .select("id,role")
      .eq("company_id", companyId)
      .eq("user_id", userId)
      .is("deactivated_at", null)
      .limit(1),
    "own membership lookup",
  );
  const [membership] = rows;
  if (!membership) {
    return errorResponse(c, "not_found", "You are not on this workspace.");
  }
  if (membership.role === "owner") {
    return errorResponse(
      c,
      "conflict",
      "An owner can't leave their own workspace. Close it in settings, or contact us to move it to someone else.",
      { key: "apiRefusals.teamOwnerCannotLeave" },
    );
  }

  const { data, error } = await db.rpc("offboard_member", {
    p_company_id: companyId,
    p_member_id: membership.id,
    p_reassign_to: null,
  });
  if (error) throw new Error(`offboard_member failed: ${error.message}`);
  const result = data as {
    outcome: "deactivated" | "already" | "not_found" | "owner" | "bad_destination";
    conversations?: number;
    tasks?: number;
    tasks_nobody_has?: number;
    bookings?: number;
  };
  if (result.outcome === "not_found" || result.outcome === "owner") {
    return errorResponse(c, "conflict", "You can't leave this workspace.", { key: "apiRefusals.teamCannotLeave" });
  }

  const moved = {
    conversations: (result.conversations ?? 0),
    tasks: (result.tasks ?? 0),
    bookings: (result.bookings ?? 0),
  };

  // Same best-effort tail as an owner-initiated removal, and for the same
  // reason: leaving has to mean the access is over, not that the name is
  // hidden from a list (#236).
  try {
    await revokeMemberTelephonyCredential(env, companyId, userId);
  } catch (error_) {
    void reportHandledFailure(env, "member-softphone-revoke", error_, {
      ids: { companyId, source: "self-leave" },
    });
  }
  const ended = await endMemberAccess(db, env, userId);

  await recordAuditFromRequest(db, c, {
    companyId,
    action: "member.left",
    targetType: "member",
    targetId: membership.id,
    before: { active: true },
    after: {
      active: false,
      self: true,
      conversations_released: moved.conversations,
      tasks_released: moved.tasks,
      bookings_moved: moved.bookings,
      sessions_ended: ended.sessions,
      push_devices_removed: ended.devices,
      // A softphone that kept ringing after somebody was removed is exactly the
      // kind of thing asked about weeks later, so the number is on the record.
      voice_credentials_revoked: ended.voice,
    },
  });

  // #406 ask 3: a seat just freed and work just landed in triage. The owner
  // should not learn that by noticing threads going unanswered.
  await notifyOwnerOfDeparture(env, db, companyId, userId, { ...moved, tasks: result.tasks_nobody_has ?? moved.tasks });

  return c.json({
    conversations_released: moved.conversations,
    tasks_released: moved.tasks,
    sessions_ended: ended.sessions,
    push_devices_removed: ended.devices,
  });
});

export function departureWords(
  email: string | undefined,
  companyName: string | undefined,
  { conversations, tasks, bookings }: { conversations: number; tasks: number; bookings: number },
  appOrigin: string,
): WriteEmail {
  return (locale) => {
    if (locale === "fr-CA") {
      const [who, name] = [email ?? "Un membre", companyName ?? "votre espace de travail"];
      const open = [
        conversations > 0 && `${conversations} ${conversations === 1 ? "conversation" : "conversations"}`,
        tasks > 0 && `${tasks} ${tasks === 1 ? "tâche" : "tâches"}`,
      ].filter(Boolean).join(" et ");
      return {
        subject: `${who} a quitté ${name}`,
        text: letter(
          `${who} a quitté ${name}. Son accès est terminé et sa place est libre.`,
          open && `À reprendre par l’équipe, car plus personne ne s’en occupe : ${open}.`,
          bookings > 0 &&
            (bookings === 1
              ? "Plus personne n’est prévu pour 1 visite à venir."
              : `Plus personne n’est prévu pour ${bookings} visites à venir.`),
          "Ce que cette personne a envoyé reste à son nom.",
          bookings > 0
            ? `Ouvrir le Planificateur : ${appOrigin}/tasks/planner`
            : open && (conversations > 0
              ? `Ouvrir la boîte de réception : ${appOrigin}/inbox?assignee=none`
              : `Ouvrir les tâches : ${appOrigin}/tasks?unassigned=1`),
        ),
      };
    }
    const [who, name] = [email ?? "A member", companyName ?? "your workspace"];
    const open = [
      conversations > 0 && `${conversations} ${conversations === 1 ? "conversation" : "conversations"}`,
      tasks > 0 && `${tasks} ${tasks === 1 ? "task" : "tasks"}`,
    ].filter(Boolean).join(" and ");
    return {
      subject: `${who} has left ${name}`,
      text: letter(
        `${who} has left ${name}. Their access has ended and their seat is free.`,
        open && `For the team to pick up, because nobody has them now: ${open}.`,
        bookings > 0 &&
          (bookings === 1
            ? "Nobody is going to 1 coming visit any more."
            : `Nobody is going to ${bookings} coming visits any more.`),
        "What they sent stays under their name.",
        bookings > 0
          ? `Open Planner: ${appOrigin}/tasks/planner`
          : open && (conversations > 0
            ? `Open your inbox: ${appOrigin}/inbox?assignee=none`
            : `Open your tasks: ${appOrigin}/tasks?unassigned=1`),
      ),
    };
  };
}

/**
 * Tell the owner and admins somebody left. Best-effort: the person IS out by
 * the time this runs, and failing the request would say otherwise.
 */
async function notifyOwnerOfDeparture(
  env: Env,
  db: Db,
  companyId: string,
  userId: string,
  moved: { conversations: number; tasks: number; bookings: number },
): Promise<void> {
  try {
    const [{ data: user }, companies] = await Promise.all([
      db.auth.admin.getUserById(userId),
      db.from("companies").select("name").eq("id", companyId).limit(1),
    ]);
    const who = user?.user?.email;
    const name = (companies.data?.[0] as { name?: string } | undefined)?.name;
    await emailTeam(env, db, companyId, "team.manage", departureWords(who, name, moved, env.APP_ORIGIN));
  } catch (error) {
    void reportHandledFailure(env, "team-departure-notification", error, {
      ids: { companyId },
    });
  }
}

teamRoutes.delete("/members/:id", requireCapability("team.manage"), async (c) => {
  const id = pathUuid(c, "id");
  const companyId = c.get("companyId");
  const env = getEnv(c.env);
  const db = getDb(env);

  // #276: the destination rides as a query param so DELETE keeps its shape for
  // every existing client. Omitting it RELEASES the work to unassigned, which
  // is a real choice a person can make — what is not on the table any more is
  // leaving it pointing at someone who is gone.
  const query = parseWith(offboardSchema, c.req.query());
  const stopped = await refusedToSendAway(c, id);
  if (stopped) return stopped;

  const { data, error } = await db.rpc("offboard_member", {
    p_company_id: companyId,
    p_member_id: id,
    p_reassign_to: query.reassign_to ?? null,
  });
  if (error) throw new Error(`offboard_member failed: ${error.message}`);
  const result = data as {
    outcome: "deactivated" | "already" | "not_found" | "owner" | "bad_destination";
    user_id?: string;
    conversations?: number;
    tasks?: number;
    bookings?: number;
  };

  if (result.outcome === "not_found") {
    return errorResponse(c, "not_found", "No such member.");
  }
  if (result.outcome === "owner") {
    // The owner membership cannot be deactivated (SPEC §10).
    return errorResponse(c, "conflict", "The owner can't be removed.", { key: "apiRefusals.teamOwnerCannotDeactivate" });
  }
  if (result.outcome === "bad_destination") {
    return badDestination(c);
  }

  const userId = result.user_id!;
  const moved = {
    conversations: (result.conversations ?? 0),
    tasks: (result.tasks ?? 0),
    bookings: (result.bookings ?? 0),
  };

  // Removing someone has to mean their access is over, not that they are
  // hidden from lists (#236). All three are best-effort AFTER the atomic
  // deactivate+reassign above: a Telnyx or GoTrue blip must not leave the
  // member half-removed, and every one of these is safely repeatable.
  try {
    // D43 (#135): the softphone dies with the seat.
    await revokeMemberTelephonyCredential(env, companyId, userId);
  } catch (error_) {
    void reportHandledFailure(env, "member-softphone-revoke", error_, {
      ids: { companyId, source: "deactivation" },
    });
  }
  const ended = await endMemberAccess(db, env, userId);

  // #231/#276: the offboarding and everything it moved, on the record.
  await recordAuditFromRequest(db, c, {
    companyId,
    action: "member.deactivated",
    targetType: "member",
    targetId: id,
    before: { active: result.outcome === "deactivated" },
    after: {
      active: false,
      reassigned_to: query.reassign_to ?? null,
      conversations_moved: moved.conversations,
      tasks_moved: moved.tasks,
      bookings_moved: moved.bookings,
      sessions_ended: ended.sessions,
      push_devices_removed: ended.devices,
      // A softphone that kept ringing after somebody was removed is exactly the
      // kind of thing asked about weeks later, so the number is on the record.
      voice_credentials_revoked: ended.voice,
    },
  });

  if (query.reassign_to) {
    await sayWhoTakesOver(c, { companyId, assigneeUserId: query.reassign_to, leaverUserId: userId, ...moved });
  }

  return c.json({
    conversations_moved: moved.conversations,
    tasks_moved: moved.tasks,
    sessions_ended: ended.sessions,
    push_devices_removed: ended.devices,
  });
});

function badDestination(c: Context<AppEnv>) {
  return errorResponse(
    c,
    "validation_failed",
    "Hand the work to someone who is still on the team, or leave it unassigned.",
    { key: "apiRefusals.teamHandoffRequiresActiveMember" },
  );
}

type TakenOver = { companyId: string; assigneeUserId: string; leaverUserId: string; conversations: number; tasks: number };

async function sayWhoTakesOver(c: Context<AppEnv>, work: TakenOver): Promise<void> {
  const env = getEnv(c.env);
  const tell = tellWhoTakesOver(env, getDb(env), { actorUserId: c.get("userId"), ...work });
  const ctx = executionCtxOf(c);
  if (ctx) ctx.waitUntil(tell);
  else await tell;
}

/** One alert for everything somebody was handed. Best-effort: the work has already moved. */
async function tellWhoTakesOver(
  env: Env,
  db: Db,
  { leaverUserId, ...handed }: TakenOver & { actorUserId: string },
): Promise<void> {
  try {
    const { data } = await db.from("profiles").select("display_name").eq("user_id", leaverUserId).maybeSingle();
    const leaverName = data?.display_name?.trim() || null;
    await notifyAssigned(env, { kind: "take_over", leaverName, ...handed }, db);
  } catch (error) {
    await reportHandledFailure(env, "take-over-alert", error, { ids: { companyId: handed.companyId } });
  }
}

/**
 * #236/#276: end the person's sessions and stop push reaching their devices.
 *
 * Best-effort and never throws — the member IS deactivated by the time this
 * runs, and failing the request would tell the owner the removal did not
 * happen when it did. Each step is safely repeatable, so a retry (or the next
 * removal attempt) finishes the job.
 */
async function endMemberAccess(
  db: Db,
  env: Env,
  userId: string,
): Promise<{ sessions: number; devices: number; voice: number }> {
  let sessions = 0;
  let devices = 0;
  let voice = 0;
  try {
    // Through the shared path, which also deletes softphone credentials at Telnyx.
    //
    // The caller has already deleted the credential for THIS workspace
    // (`revokeMemberTelephonyCredential`, which is company-scoped). Revoking
    // sessions is not company-scoped — a session belongs to the person, not to one
    // workspace — so the sweep behind this call deletes the rows for every OTHER
    // workspace they belong to as well. Those ids used to be thrown away by
    // `api_revoke_user_sessions`, a wrapper that returns a bare count, and the
    // credentials stayed alive at Telnyx: a phone that had already registered went
    // on ringing for those workspaces and could answer a customer as the business.
    const result = await revokeSessions(db, env, {
      userId,
      sessionIds: null,
      except: null,
      actor: null,
      reason: "member_removed",
    });
    ({ sessions, voice } = result);
    devices += result.devices;
  } catch (error) {
    void reportHandledFailure(env, "member-session-revoke", error);
  }
  // Push rows are per person, not per company: a token left behind keeps
  // delivering another workspace's customer messages to a phone we have just
  // said goodbye to (the same leak #264 fixed on the web).
  for (const table of ["push_subscriptions", "device_push_tokens"] as const) {
    const { data, error } = await db
      .from(table)
      .delete()
      .eq("user_id", userId)
      .select("id");
    if (error) {
      console.error(`${table} cleanup on deactivation failed:`, error.message);
      continue;
    }
    devices += (data ?? []).length;
  }
  return { sessions, devices, voice };
}

type InviteRow = {
  email: string | null;
  name: string | null;
  accepted_at: string | null;
  revoked_at: string | null;
  expires_at: string | null;
};

type InviteDetails = {
  expires_at: string;
  invited_by: string;
  role: AssignableRole;
  note: string | null;
};

type InviteCreation =
  | {
      outcome: "created";
      invite: InviteDetails & { id: string; email: string | null; name: string | null; numbers?: Record<string, string> };
      previous_invite: (InviteDetails & { last_resent_at: string | null }) | null;
    }
  | { outcome: "seat_limit"; active: number; pending: number }
  | { outcome: "not_found" | "invite_not_found" | "plan_changed" | "duplicate" | "revoke_cooldown" | "daily_limit" | "resend_limit" };

/** Apps from before links read `email` as text that is always there, so a link's is empty. */
function publicInvite<T extends { email: string | null }>(row: T) {
  return { ...row, email: row.email ?? "", kind: row.email === null ? "link" : "email" } as const;
}

/** The derived invite state; the same rule as SQL invite_state(). */
function inviteState(row: InviteRow, now: Date): stateMachines.InviteState {
  if (row.accepted_at !== null) return "accepted";
  if (row.revoked_at !== null) return "revoked";
  if (row.expires_at !== null && new Date(row.expires_at).getTime() <= now.getTime()) {
    return "expired";
  }
  return "pending";
}

teamRoutes.get("/invites", requireCapability("team.manage"), async (c) => {
  const db = getDb(getEnv(c.env));
  const rows = unwrap<unknown>(
    await db
      .from("invites")
      .select(INVITE_COLUMNS)
      .eq("company_id", c.get("companyId"))
      .order("created_at", { ascending: false }),
    "invites list",
  ) as InviteRow[];
  const role = c.get("role");
  const now = new Date();
  return c.json({
    data: rows.map((row) => ({
      ...publicInvite(row),
      // #722: what this member may do to the invite now, from the shared machine.
      allowed_actions: stateMachines.allowedActions(
        stateMachines.inviteMachine,
        inviteState(row, now),
        role,
      ),
    })),
    next_cursor: null,
  });
});

teamRoutes.post("/invites", requireCapability("team.manage"), notWhileStopped, createOrResendInvite);
teamRoutes.post("/invites/:id/resend", requireCapability("team.manage"), notWhileStopped, createOrResendInvite);

async function createOrResendInvite(c: Context<AppEnv>) {
  const companyId = c.get("companyId");
  const invitedBy = c.get("userId");
  const env = getEnv(c.env);
  const limiter = env.INVITE_RATE_LIMITER;
  if (limiter) {
    const [workspace, inviter] = await Promise.all([
      limiter.limit({ key: `workspace:${companyId}` }),
      limiter.limit({ key: `inviter:${invitedBy}` }),
    ]);
    if (!workspace.success || !inviter.success) {
      await capture(env, "team_invite_refused", companyId, {
        reason: workspace.success ? "inviter_rate_limit" : "workspace_rate_limit",
      });
      return errorResponse(c, "rate_limited", "Too many invite attempts. Wait a minute and try again.", { key: "apiRefusals.tooManyInvites" });
    }
  }
  const resendInviteId = c.req.param("id") ? pathUuid(c, "id") : null;
  const body = resendInviteId ? null : await parseJsonBody(c, inviteSchema);
  if (body && !body.email && roleHasCapability(body.role, "team.manage")) return linkNeedsAnEmail(c);
  if (body && !body.email && !body.name) {
    return errorResponse(c, "validation_failed", "Say who the link is for.", { key: "apiRefusals.teamLinkNeedsName" });
  }
  const refused = body && (await requireProofToGiveRole(c, body.role));
  if (refused) return refused;
  const db = getDb(env);
  // Used only when the invite turns out to be a link.
  const token = generateToken();

  const { plan, seatPlan, locale, subscribed } = await companyPlan(db, companyId);
  // Anybody can make a workspace, so an unpaid one doesn't get to email people it chose.
  if (body?.email && !subscribed) {
    return errorResponse(c, "subscription_inactive", "Invites by email need an active plan. You can share a link instead.", {
      key: "apiRefusals.teamInviteNeedsPlan",
    });
  }
  const seats = seatLimit(seatPlan);
  const reservation = await db.rpc("api_create_invite", {
    p_company_id: companyId,
    p_invited_by: invitedBy,
    p_email: body?.email ?? null,
    p_role: body?.role ?? null,
    p_note: body?.note ?? null,
    p_plan: plan,
    p_seats: seats,
    p_token_hash: await hashToken(token),
    p_name: body?.email ? null : (body?.name ?? null),
    ...(resendInviteId ? { p_resend_invite_id: resendInviteId } : {}),
  });
  if (reservation.error?.code === PENDING_PLAN_SEAT_LIMIT) {
    await capture(env, "team_invite_refused", companyId, { reason: "seat_limit" });
    return errorResponse(c, "conflict", "This workspace has reached the seat limit for its scheduled plan.", { key: "apiRefusals.teamInviteScheduledSeatLimit" });
  }
  const result = unwrap<InviteCreation>(reservation, "invite create");

  if (result.outcome !== "created") {
    await capture(env, "team_invite_refused", companyId, { reason: result.outcome });
  }
  if (result.outcome === "seat_limit") {
    return errorResponse(
      c,
      "conflict",
      `Seat limit reached: ${seats} seats on the ${seatPlan ?? "starter"} plan ` +
        `(${result.active} active members, ${result.pending} pending invites).`,
      {
        key: "apiRefusals.teamInviteSeatLimit",
        vars: {
          seats: String(seats),
          plan: seatPlan === "pro" ? "Pro" : "Starter",
          active: String(result.active),
          pending: String(result.pending),
        },
      },
    );
  }
  if (result.outcome === "duplicate") {
    return errorResponse(c, "conflict", "A pending invite for this email already exists.", {
      key: "apiRefusals.inviteAlreadyPending",
    });
  }
  if (result.outcome === "not_found") return errorResponse(c, "not_found", "No such company.");
  if (result.outcome === "invite_not_found") return errorResponse(c, "not_found", "No invite to resend.");
  if (result.outcome === "plan_changed") {
    return errorResponse(c, "conflict", "Your plan changed. Try the invite again.", { key: "apiRefusals.teamInvitePlanChanged" });
  }
  if (result.outcome === "revoke_cooldown" || result.outcome === "daily_limit" || result.outcome === "resend_limit") {
    const messages = {
      revoke_cooldown: "Wait 10 minutes after revoking an invite before inviting this address again.",
      daily_limit: "Your workspace reached its invite limit for the past 24 hours.",
      resend_limit: "That invite was just sent. Wait 10 minutes to send it again.",
    };
    return errorResponse(c, "rate_limited", messages[result.outcome]);
  }
  if (result.outcome !== "created") throw new Error("Unknown invite creation outcome.");

  const { invite } = result;
  const { id: inviteId, email, note, role } = invite;
  const chosen = body?.numbers ?? {};
  // An invite that ran out and is made again takes what was chosen this time.
  if (Object.keys(chosen).length > 0 || (body && result.previous_invite)) {
    invite.numbers = chosen;
    expectOk(
      await db.from("invites").update({ numbers: invite.numbers }).eq("company_id", companyId).eq("id", inviteId),
      "invite numbers",
    );
  }
  if (email === null) {
    await recordAuditFromRequest(db, c, {
      companyId,
      action: "member.invite_link_made",
      targetType: "invite",
      targetId: inviteId,
      after: { role, name: invite.name },
    });
    if (!resendInviteId) await capture(env, "team_invited", companyId, { role, by: "link" });
    return c.json(
      // The ONLY time the link exists outside the hands it is given to.
      { ...publicInvite(invite), email_sent: false, link: new URL(`/invite/${token}`, env.APP_ORIGIN).href },
      resendInviteId ? 200 : 201,
    );
  }
  const { data: linkData, error } = await db.auth.admin.generateLink({
    type: "invite",
    email,
    options: { data: { locale } },
  });
  const alreadyRegistered = error?.code === "email_exists";
  const tokenHash = linkData.properties?.hashed_token;
  let emailSent = false;
  if (alreadyRegistered || tokenHash) {
    const acceptPath = `/invite/${inviteId}`;
    const link = new URL(alreadyRegistered ? acceptPath : "/auth/confirm", env.APP_ORIGIN);
    if (!alreadyRegistered && tokenHash) {
      link.searchParams.set("token_hash", tokenHash);
      link.searchParams.set("type", "invite");
      link.searchParams.set("next", acceptPath);
    }
    emailSent = await sendWorkspaceInvite(db, env, {
      email,
      inviteId,
      companyId,
      link: link.href,
      note,
      invitedBy: invite.invited_by,
    });
  }
  if (!emailSent && (resendInviteId || !alreadyRegistered)) {
    const previous = result.previous_invite;
    expectOk(
      previous
        ? await db.from("invites")
            .update({
              expires_at: previous.expires_at,
              last_resent_at: previous.last_resent_at,
              invited_by: previous.invited_by,
              role: previous.role,
              note: previous.note,
            })
            .eq("company_id", companyId)
            .eq("id", inviteId)
            .eq("expires_at", invite.expires_at)
            .is("accepted_at", null)
            .is("revoked_at", null)
        : await db.from("invites").delete()
            .eq("company_id", companyId)
            .eq("id", inviteId)
            .eq("expires_at", invite.expires_at)
            .is("accepted_at", null)
            .is("revoked_at", null),
      "invite rollback",
    );
    throw new Error("Invite email could not be sent.");
  }

  // #231: an invite is the front door — who opened it, for whom, at what role.
  await recordAuditFromRequest(db, c, {
    companyId,
    action: resendInviteId ? "member.invite_resent" : "member.invited",
    targetType: "invite",
    targetId: inviteId,
    after: { email, role, email_sent: emailSent },
  });

  // #281 item 3: the approved-to-first-send span was one opaque window, and
  // inviting the crew is one of the two things a workspace actually does inside
  // it. Emitted per invite rather than once per workspace: a workspace sends a
  // handful ever, PostHog funnels read the first occurrence, and two more
  // stamped columns to save a few events would be the wrong trade. The ROLE is
  // the interesting property — inviting an admin is a different act from
  // inviting a tech.
  if (!resendInviteId) await capture(env, "team_invited", companyId, { role });

  return c.json({ ...publicInvite(invite), email_sent: emailSent }, resendInviteId ? 200 : 201);
}

function linkNeedsAnEmail(c: Context<AppEnv>) {
  return errorResponse(c, "validation_failed", "An admin can only be invited by email.", {
    key: "apiRefusals.teamAdminInviteNeedsEmail",
  });
}

/** PATCH /v1/invites/:id: the role and the numbers they will join with, while nobody has joined yet. */
teamRoutes.patch("/invites/:id", requireCapability("team.manage"), notWhileStopped, async (c) => {
  const id = pathUuid(c, "id");
  const { role, numbers } = await parseJsonBody(c, inviteChangeSchema);
  const companyId = c.get("companyId");
  const db = getDb(getEnv(c.env));
  const [current] = unwrap<{ email: string | null; name: string | null; role: string }[]>(
    await db.from("invites").select("email,name,role")
      .eq("company_id", companyId).eq("id", id).is("accepted_at", null).is("revoked_at", null)
      .limit(1),
    "invite lookup",
  );
  if (!current) return errorResponse(c, "not_found", "No pending invite to change.", { key: "apiRefusals.teamInviteGone" });
  if (role && current.email === null && roleHasCapability(role, "team.manage")) return linkNeedsAnEmail(c);
  const refused = role && (await requireProofToGiveRole(c, role, current.role as MemberRole));
  if (refused) return refused;

  const changed = unwrap<unknown>(
    await db.from("invites").update({ role, numbers })
      .eq("company_id", companyId).eq("id", id).is("accepted_at", null).is("revoked_at", null)
      .select(INVITE_COLUMNS),
    "invite update",
  ) as InviteRow[];
  if (changed.length === 0) return errorResponse(c, "not_found", "No pending invite to change.", { key: "apiRefusals.teamInviteGone" });
  await recordAuditFromRequest(db, c, {
    companyId,
    action: role ? "member.invite_role_changed" : "member.invite_numbers_changed",
    targetType: "invite",
    targetId: id,
    ...(role ? { before: { role: current.role } } : {}),
    after: { ...(role ? { role } : {}), ...(current.name ? { name: current.name } : {}) },
  });
  return c.json({
    ...publicInvite(changed[0]),
    allowed_actions: stateMachines.allowedActions(
      stateMachines.inviteMachine, inviteState(changed[0], new Date()), c.get("role"),
    ),
  });
});

async function sendWorkspaceInvite(
  db: Db,
  env: Env,
  args: {
    email: string;
    inviteId: string;
    companyId: string;
    link: string;
    note: string | null;
    invitedBy: string;
  },
): Promise<boolean> {
  try {
    const [companies, profiles] = await Promise.all([
      db
        .from("companies")
        .select("name,locale")
        .eq("id", args.companyId)
        .limit(1),
      db
        .from("profiles")
        .select("display_name")
        .eq("user_id", args.invitedBy)
        .limit(1),
    ]);
    const [company] = unwrap<{ name: string | null; locale: string }[]>(
      companies,
      "invite workspace lookup",
    );
    const [profile] = unwrap<{ display_name: string | null }[]>(
      profiles,
      "inviter name lookup",
    );
    const locale = company?.locale === "fr-CA" ? "fr-CA" : "en";
    const french = locale === "fr-CA";
    const companyName = company?.name?.trim().replaceAll(/\s+/g, " ") ||
      (french ? "un espace de travail" : "a Loonext workspace");
    const inviter = profile?.display_name?.trim().replaceAll(/\s+/g, " ");
    const subject = french
      ? `${inviter ? `${inviter} vous invite` : "Vous êtes invité"} à rejoindre ${companyName} sur Loonext`
      : `${inviter ? `${inviter} invited you` : "You've been invited"} to join ${companyName} on Loonext`;
    const action = french ? "Accepter l'invitation" : "Accept the invite";
    const expiry = french
      ? "Vous avez 7 jours pour rejoindre l’espace de travail. Si le lien expire, demandez à votre équipe de vous en envoyer un nouveau."
      : "You have 7 days to join the workspace. If this link expires, ask your team to send a new one.";
    const noteHtml = args.note ? `<blockquote>${escapeHtml(args.note)}</blockquote>` : "";
    const sent = await sendEmail(env, {
      to: [args.email],
      subject,
      locale,
      text: [subject, args.note, `${action}\n${args.link}`, expiry].filter(Boolean).join("\n\n"),
      html: emailLayout(
        `<p>${escapeHtml(subject)}.</p>${noteHtml}` +
          `<p><a href="${escapeHtml(args.link)}" style="color:#66801F;text-decoration:underline;">${escapeHtml(action)}</a></p>` +
          `<p>${escapeHtml(expiry)}</p>`,
        locale,
      ),
      orThrow: true,
    });
    return sent.id !== null;
  } catch (error) {
    void reportHandledFailure(env, "workspace-invite-email", error, {
      ids: { companyId: args.companyId, inviteId: args.inviteId },
    });
    return false;
  }
}

teamRoutes.delete("/invites/:id", requireCapability("team.manage"), async (c) => {
  const id = pathUuid(c, "id");
  const db = getDb(getEnv(c.env));
  const rows = unwrap<{ id: string; name: string | null }[]>(
    await db
      .from("invites")
      .update({ revoked_at: new Date().toISOString() })
      .eq("company_id", c.get("companyId"))
      .eq("id", id)
      .is("accepted_at", null)
      .is("revoked_at", null)
      .select("id,name"),
    "invite revoke",
  );
  // #722: revoke is allowed from pending and expired, which is exactly what the
  // conditional update above matches (not accepted, not revoked). The database
  // filter is the atomic check, so no extra read: a miss is a wrong state.
  if (rows.length === 0) {
    return errorResponse(c, "not_found", "No pending invite to revoke.", { key: "apiRefusals.teamInviteGone" });
  }
  await recordAuditFromRequest(db, c, {
    companyId: c.get("companyId"),
    action: "member.invite_revoked",
    targetType: "invite",
    targetId: id,
    ...(rows[0].name ? { after: { name: rows[0].name } } : {}),
  });
  return c.body(null, 204);
});

// Company-exempt (SPEC §7): the invitee may not be a member of any company yet.
// #109: the caller's own PENDING invites, matched on their CONFIRMED email —
// the self-serve discovery path for existing accounts (the "you've been
// invited — Join" banner). Each row carries the inviting company's name so the
// banner can say who's asking.
teamRoutes.get("/invites/mine", async (c) => {
  const userId = c.get("userId");
  const db = getDb(getEnv(c.env));

  // The JWT carries only `sub`; the authoritative email + confirmation state
  // come from the Auth admin API (same rule as the accept route). An
  // unconfirmed email matches NOTHING — never surface invites for an address
  // the caller hasn't proven they own.
  const { data: userData, error: userError } =
    await db.auth.admin.getUserById(userId);
  if (userError || !userData?.user) {
    throw new Error(
      `auth user lookup failed: ${userError?.message ?? "no user"}`,
    );
  }
  const {user} = userData;
  if (!user.email || !user.email_confirmed_at) {
    return c.json({ data: [] });
  }

  interface MyInviteRow {
    companies: { name: string | null } | null;
    [key: string]: unknown;
  }
  // invites.email is citext → the eq match is case-insensitive at the DB.
  const rows = unwrap<unknown>(
    await db
      .from("invites")
      .select(`${INVITE_COLUMNS},companies(name)`)
      .eq("email", user.email)
      .is("accepted_at", null)
      .is("revoked_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false }),
    "my invites",
  ) as MyInviteRow[];
  const data = rows.map(({ companies, ...invite }) => ({
    ...invite,
    company_name: companies?.name ?? null,
  }));
  return c.json({ data });
});

// Company-exempt (SPEC §7): the caller is not yet a member.
teamRoutes.post("/invites/accept", async (c) => {
  const body = await parseJsonBody(c, acceptSchema);
  const userId = c.get("userId");
  const env = getEnv(c.env);
  const db = getDb(env);

  interface ExistingInviteRow {
    id: string;
    company_id: string;
    email: string | null;
    role: string;
    expires_at: string;
    accepted_at: string | null;
    revoked_at: string | null;
    /** #521: why the owner said they were adding this person, or null. */
    note: string | null;
    numbers: Record<string, string> | null;
  }
  const invites = unwrap<unknown>(
    "token" in body
      ? await db.from("invites").select(INVITE_COLUMNS).eq("token_hash", await hashToken(body.token)).limit(1)
      : await db.from("invites").select(INVITE_COLUMNS).eq("id", body.invite_id).limit(1),
    "invite lookup",
  ) as ExistingInviteRow[];
  const [invite] = invites;
  // A link's id is on the team page. Only the link itself lets somebody in.
  const byLink = "token" in body;
  if (!invite || (invite.email === null && !byLink)) {
    return errorResponse(c, "not_found", "No such invite.");
  }
  if (invite.accepted_at !== null) {
    // Joined, and the answer was lost on the way, or the link was opened again. They're in.
    const joined = unwrap<unknown>(
      await db.from("company_members").select(MEMBER_COLUMNS)
        .eq("company_id", invite.company_id).eq("user_id", userId).is("deactivated_at", null).limit(1),
      "membership of somebody who joined before",
    ) as Record<string, unknown>[];
    if (joined[0]) return c.json({ ...joined[0], company_id: invite.company_id }, 200);
  }
  if (
    invite.accepted_at !== null ||
    invite.revoked_at !== null ||
    new Date(invite.expires_at).getTime() <= Date.now()
  ) {
    return errorResponse(
      c,
      "conflict",
      "This invite has expired or was already used. Ask your team for a new one.",
      { key: "apiRefusals.teamInviteNoLongerValid" },
    );
  }

  const stopped = await refusedWhileStopped(c, invite.company_id);
  if (stopped) return stopped;

  // Email-match rule (SPEC §7): the JWT's VERIFIED email must equal the
  // invite's email. The token carries only `sub`; the authoritative email +
  // confirmation state come from the Auth admin API.
  const { data: userData, error: userError } =
    await db.auth.admin.getUserById(userId);
  if (userError || !userData?.user) {
    throw new Error(
      `auth user lookup failed: ${userError?.message ?? "no user"}`,
    );
  }
  const {user} = userData;
  if (
    !user.email ||
    !user.email_confirmed_at ||
    (invite.email !== null && user.email.toLowerCase() !== invite.email.toLowerCase())
  ) {
    return errorResponse(
      c,
      "forbidden",
      "This invite was issued to a different email address.",
      { key: "apiRefusals.inviteOtherAddress" },
    );
  }

  // Seat re-check, same formula (this invite is itself one of the pending
  // rows, so the comparison is against the plan's seats directly).
  const { seatPlan } = await companyPlan(db, invite.company_id);
  const seats = seatLimit(seatPlan);
  const { active, pending } = await seatUsage(db, invite.company_id);
  if (active + pending > seats) {
    return errorResponse(
      c,
      "conflict",
      `Seat limit reached: ${seats} seats on the ${seatPlan ?? "starter"} plan.`,
      {
        key: "apiRefusals.teamSeatLimit",
        vars: {
          seats: String(seats),
          plan: seatPlan === "pro" ? "Pro" : "Starter",
        },
      },
    );
  }

  if (invite.email === null) {
    const refused = await claimLink(c, db, invite, user.email);
    if (refused) return refused;
  }

  const insertResult = await db
    .from("company_members")
    .insert({
      company_id: invite.company_id,
      user_id: userId,
      role: invite.role,
      // #521: carried onto the membership rather than read back off the invite
      // later. The invite records a message that was sent; this records what
      // THIS member was told, and that has to stay true after the invite is
      // revoked, re-sent to the same address, or tidied away.
      joining_note: invite.note ?? null,
    })
    .select(MEMBER_COLUMNS);

  let memberRows: Record<string, unknown>[];
  if (isUniqueViolation(insertResult.error)) {
    // A membership row already exists — but "exists" is two different states.
    //
    // #383: offboarding (#276) does NOT delete this row. It stamps
    // `deactivated_at`, deliberately, because message attribution and audit
    // history point at it. Re-inviting someone who left is the supported way
    // back in, so refusing on the mere existence of the row locked them out
    // of a workspace they had been invited to rejoin, with "already a member"
    // and no access — the two features were correct alone and disagreed here.
    const existing = unwrap<
      { id: string; deactivated_at: string | null }[]
    >(
      await db
        .from("company_members")
        .select(MEMBER_COLUMNS)
        .eq("company_id", invite.company_id)
        .eq("user_id", userId)
        .limit(1),
      "membership lookup",
    );
    const [priorMembership] = existing;

    if (!priorMembership || priorMembership.deactivated_at === null) {
      // Genuinely an active member: a duplicate or stale invite. Consume the
      // invite so it stops counting toward the seat cap — otherwise it lingers
      // as a phantom pending seat that can block a real invite — then 409.
      await db
        .from("invites")
        .update({ accepted_at: new Date().toISOString() })
        .eq("id", invite.id);
      return errorResponse(c, "conflict", "Already a member of this company.", { key: "apiRefusals.teamAlreadyMember" });
    }

    // The page the invite was written on doesn't show which numbers they were given or kept
    // out of last time, so what the invite says is what counts.
    expectOk(
      await db.rpc("api_forget_member_numbers", { p_company_id: invite.company_id, p_user_id: userId }),
      "old number rules delete",
    );

    // They left and were invited back. Clear the mark and take the role from
    // THIS invite, not the one they held before — whoever re-invited them
    // chose it, and a returning admin should not silently regain admin.
    memberRows = unwrap<Record<string, unknown>[]>(
      await db
        .from("company_members")
        .update({ deactivated_at: null, role: invite.role })
        .eq("id", priorMembership.id)
        .select(MEMBER_COLUMNS),
      "membership reactivate",
    );
  } else {
    memberRows = unwrap<Record<string, unknown>[]>(
      insertResult,
      "membership create",
    );
  }

  // D237: before they can open anything, so a number they were left out of is never seen.
  if (Object.keys(invite.numbers ?? {}).length > 0) {
    expectOk(
      await db.rpc("api_apply_invite_numbers", { p_invite_id: invite.id, p_user_id: userId }),
      "invite numbers apply",
    );
  }

  // notification_prefs row, defaults true/true (SPEC §7).
  expectOk(
    await db
      .from("notification_prefs")
      .upsert(
        {
          user_id: userId,
          company_id: invite.company_id,
          email_enabled: true,
          push_enabled: true,
        },
        { onConflict: "user_id,company_id", ignoreDuplicates: true },
      ),
    "notification_prefs create",
  );

  expectOk(
    await db
      .from("invites")
      .update({ accepted_at: new Date().toISOString() })
      .eq("id", invite.id),
    "invite accept stamp",
  );

  // #231: the moment someone gains access. The actor is the joiner, which is
  // the truth of it — the inviter's row was written when they opened the door.
  await recordAuditFromRequest(db, c, {
    companyId: invite.company_id,
    action: "member.joined",
    targetType: "member",
    targetId: memberRows[0].id as string,
    after: { role: invite.role, invite_id: invite.id },
  });

  // #332: the workspace just stopped being a one-person operation, so there
  // is now somebody to name. Asking once, here, is far cheaper than the
  // human-in-the-loop recovery procedure an unreachable owner would otherwise
  // need — and this is the only moment where the ask is both warranted and
  // unmissable. The SQL claims it, so two invites accepted in the same second
  // cannot produce two emails.
  await promptForBackupOwner(env, db, invite.company_id);

  // #521: the note, to the people the joining orientation will never show it
  // to. See the function for why this is narrow rather than "email everybody".
  await emailNoteIfOrientationWillNotShowIt(env, db, {
    companyId: invite.company_id,
    role: invite.role,
    note: invite.note,
    userId,
  });

  return c.json(
    { ...memberRows[0], company_id: invite.company_id },
    201,
  );
});

/**
 * A link lets in whoever opens it first, so it takes that person's address before the
 * membership is made: two people pressing at once get one seat between them, and a join
 * that fails half way can be tried again. Somebody already on the team is told so and the
 * link stays good, because the boss often opens it to see what it does.
 */
async function claimLink(
  c: Context<AppEnv>,
  db: Db,
  invite: { id: string; company_id: string },
  email: string,
): Promise<Response | null> {
  const members = unwrap<{ id: string }[]>(
    await db.from("company_members").select("id")
      .eq("company_id", invite.company_id).eq("user_id", c.get("userId")).is("deactivated_at", null)
      .limit(1),
    "membership lookup",
  );
  if (members.length > 0) {
    return errorResponse(c, "conflict", "Already a member of this company.", { key: "apiRefusals.teamAlreadyMember" });
  }
  const claimed = unwrap<{ id: string }[]>(
    await db.from("invites").update({ email })
      .eq("id", invite.id).is("email", null).is("accepted_at", null).is("revoked_at", null)
      .select("id"),
    "invite link claim",
  );
  return claimed.length > 0 ? null : errorResponse(
    c, "conflict", "This invite is no longer valid (accepted, revoked, or expired).",
    { key: "apiRefusals.teamInviteNoLongerValid" },
  );
}

/** No account needed: who is asking, for the page a link opens. */
export const publicInviteRoutes = new Hono<AppEnv>();

// The app's own page asks from the browser, because somebody signed in never needs the answer.
publicInviteRoutes.use("/invite/:token", cors({
  origin: (origin, c) => (origin === getEnv(c.env).APP_ORIGIN ? origin : null),
  allowMethods: ["GET"],
}));
publicInviteRoutes.get("/invite/:token", publicLinkGuard(), async (c) => {
  const db = getDb(getEnv(c.env));
  const [invite] = unwrap<unknown>(
    await db.from("invites").select("name,invited_by,companies!inner(name,deleted_at)")
      .eq("token_hash", await hashToken(c.req.param("token")))
      .is("accepted_at", null).is("revoked_at", null).gt("expires_at", new Date().toISOString())
      .is("companies.deleted_at", null)
      .limit(1),
    "invite link lookup",
  ) as { name: string | null; invited_by: string; companies: { name: string | null } }[];
  if (!invite) return publicLinkNotAvailable(c);
  const [inviter] = unwrap<{ display_name: string | null }[]>(
    await db.from("profiles").select("display_name").eq("user_id", invite.invited_by).limit(1),
    "inviter name lookup",
  );
  return c.json({
    company_name: invite.companies.name?.trim() || null,
    invited_by: inviter?.display_name?.trim() || null,
    name: invite.name,
  });
});

/**
 * #521 — deliver the inviter's note to somebody the orientation will not show
 * it to.
 *
 * The note reaches a new member on the joining orientation. That
 * orientation is deliberately NOT shown to anybody holding `settings.manage`:
 * `shouldShowOrientation` in `packages/shared` argues that it is
 * about answering customers, and that somebody who runs the workspace was not
 * "told to use it" the way a tech was. That reasoning is sound and this does
 * not weaken it.
 *
 * But the invite form offers Admin, and an owner adding an admin has exactly as
 * much reason to say "you are covering the north side while Priya is away".
 * Without this, the note on an Admin invite was written to the membership row
 * and read by nobody: not in the app, because the orientation never opens, and
 * not in the invite mail either, because a brand-new address is emailed by
 * Supabase Auth from a template this repo does not control.
 *
 * So the fix is neither to widen the orientation nor to take the field away
 * from the owner. It is to use the one surface we fully control for exactly the
 * people the in-app path misses.
 *
 * NARROW ON PURPOSE. It sends only when there IS a note and only when the role
 * would not have been shown one, so nobody who is about to read it on screen
 * one gets a duplicate in their inbox.
 *
 * Best-effort and never throws, like the backup-owner prompt beside it: a
 * mail outage must not turn a successful join into a failed one.
 */
async function emailNoteIfOrientationWillNotShowIt(
  env: Env,
  db: Db,
  args: {
    companyId: string;
    role: string;
    note: string | null;
    userId: string;
  },
): Promise<void> {
  const { note } = args;
  if (!note) return;
  // `false` here means the orientation WOULD show it, so we must not.
  // `oriented: false` is the joiner's state at this exact moment.
  if (shouldShowOrientation(args.role as MemberRole, false)) return;

  try {
    const rows = unwrap<{ name: string | null }[]>(
      await db.from("companies").select("name").eq("id", args.companyId).limit(1),
      "company name lookup",
    );
    const company = rows[0]?.name?.trim();
    const reader = await readerOf(db, args.userId);
    if (!reader) return;
    await sendWords(env, [reader.email], reader.locale, (locale) => {
      const french = locale === "fr-CA";
      const joined = french
        ? `Vous avez rejoint ${company || "votre nouvel espace de travail"}`
        : `You've joined ${company || "your new workspace"}`;
      const said = french ? "Un mot de votre équipe :" : "A note from your team:";
      return {
        subject: joined,
        text: `${joined} ${french ? "sur" : "on"} Loonext.\n\n${said}\n${note}\n`,
        // Somebody's own words, so an address in them is not made into a link of ours.
        html: emailLayout(
          `<p>${escapeHtml(joined)} ${french ? "sur" : "on"} Loonext.</p>` +
            `<p>${said}</p><blockquote>${escapeHtml(note)}</blockquote>`,
          locale,
        ),
      };
    });
  } catch (error) {
    void reportHandledFailure(env, "team-joining-email", error, {
      ids: { companyId: args.companyId },
    });
  }
}

export const backupOwnerWords = (companyName: string | undefined, link: string): WriteEmail => (locale) =>
  locale === "fr-CA"
    ? {
        subject: `Nommez un propriétaire de relève pour ${companyName ?? "votre espace de travail"}`,
        text: [
          "Vous êtes la seule personne qui peut changer le plafond de dépenses, libérer un numéro, " +
            "activer les textos vers les États-Unis ou transférer l’espace de travail. Si vous ne " +
            "pouvez plus vous connecter un jour, personne d’autre ne peut le faire, et il nous faut " +
            "des semaines de vérification pour régler cela.",
          "Un propriétaire de relève ne change rien aujourd’hui. Si on ne peut plus vous joindre, cette " +
            "personne peut demander à prendre la suite. Vous avez une semaine pour refuser, et toute " +
            "l’équipe est avertie.",
          `Nommer un propriétaire de relève : ${link}`,
        ].join("\n\n"),
      }
    : {
        subject: `Name a backup owner for ${companyName ?? "your workspace"}`,
        text: [
          "Only you can change the spending limit, give up a number, turn on US texting or hand the " +
            "workspace over. If you ever can't get in, nobody else can do any of it, and sorting that " +
            "out takes us weeks of verification.",
          "A backup owner changes nothing today. If you can't be reached, that one person can ask to " +
            "take over. You get a week to say no, and everybody on the team is told.",
          `Name a backup owner: ${link}`,
        ].join("\n\n"),
      };

/**
 * Best-effort and never throws: somebody has just joined a workspace, and a
 * mail outage must not turn that into a failed invite acceptance.
 */
async function promptForBackupOwner(
  env: Env,
  db: Db,
  companyId: string,
): Promise<void> {
  try {
    const { data, error } = await db.rpc("api_claim_backup_owner_prompt", {
      p_company_id: companyId,
    });
    if (error) throw new Error(error.message);
    const ownerUserId = typeof data === "string" ? data : null;
    if (!ownerUserId) return; // already asked, already named, or still solo

    const reader = await readerOf(db, ownerUserId);
    if (!reader) return;

    const rows = unwrap<{ name: string }[]>(
      await db.from("companies").select("name").eq("id", companyId).limit(1),
      "company name lookup",
    );
    await sendWords(
      env, [reader.email], reader.locale,
      backupOwnerWords(rows[0]?.name, `${env.APP_ORIGIN}/settings/team`),
    );
  } catch (error) {
    void reportHandledFailure(env, "backup-owner-notification", error, {
      ids: { companyId },
    });
  }
}
