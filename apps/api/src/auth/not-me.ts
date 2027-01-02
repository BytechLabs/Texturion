/**
 * "This wasn't me" (D331): an email about each of a workspace's biggest changes, to the
 * people who ran it a week ago, with one button. The button signs everybody out and stops
 * more changes like it for 72 hours.
 *
 * The database decides who is told and at which address (api_workspace_leaders).
 */
import { resolveLocale } from "@loonext/shared";
import type { Locale } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Context } from "hono";
import { defineMiddleware } from "hono/handler";

import type { AppEnv } from "../context";
import { getDb } from "../db";
import { emailButton, emailLayout, toHtml } from "../email/html";
import { sendEmail } from "../email/send";
import { getEnv } from "../env";
import type { Env } from "../env";
import { errorResponse } from "../http/errors";
import { reportHandledFailure } from "../observability/capture";
import { unwrap } from "../routes/core/http";

/** What is told, with what its email says about it. */
export type BigChange =
  | { event: "workspace_closed"; erasedOn: string | null }
  /** A landline keeps its calls with its own carrier, so only its texts stop. */
  | { event: "number_released"; number: string; isLandline: boolean }
  | { event: "ownership_offered" }
  | { event: "ownership_claimed" }
  | { event: "ownership_taken" }
  | { event: "many_deleted" };

export interface LinkedLeader {
  user_id: string;
  email: string;
  locale: Locale;
  url: string;
}

interface Told {
  subject: string;
  what: string;
}

/** The day a deadline falls on for the workspace. */
function dayFor(locale: Locale, at: string, timeZone: string): string {
  return new Intl.DateTimeFormat(locale === "en" ? "en-CA" : locale, { dateStyle: "long", timeZone })
    .format(new Date(at));
}

const LONGEST_NAME = 60;

/** A name somebody typed, for a sentence of ours: one short line that carries no link. */
export function nameInEmail(name: string | null | undefined): string {
  const line = (name ?? "")
    .replaceAll(/\S*(?:https?:\/\/|www\.|\.[a-z]{2,}\/)\S*/gi, " ")
    .replaceAll(/\s+/g, " ")
    .trim();
  return line.length > LONGEST_NAME ? `${line.slice(0, LONGEST_NAME - 1).trimEnd()}…` : line;
}

function english(change: BigChange, who: string, workspace: string, timeZone: string): Told {
  switch (change.event) {
    case "workspace_closed": {
      return {
        subject: `${workspace} was closed`,
        what:
          [
            `${who} closed ${workspace}.`,
            change.erasedOn
              ? `Everything in it is erased on ${dayFor("en", change.erasedOn, timeZone)}. Until then the owner can sign in and reopen it.`
              : "The owner can sign in and reopen it for 30 days.",
          ].join(" "),
      };
    }
    case "number_released": {
      return {
        subject: change.isLandline ? `Texting was taken off ${change.number}` : `${change.number} was released`,
        what:
          change.isLandline
            ? `${who} took texting off ${change.number}, a landline of ${workspace}. Its calls work as before.`
            : `${who} released ${change.number}, a number of ${workspace}. It gets no texts or calls ` +
              "any more. If that's a mistake, reply to this email today. The phone company may still have it.",
      };
    }
    case "ownership_offered": {
      return {
        subject: `${workspace} was offered to a new owner`,
        what:
          `${who} offered ${workspace} to somebody else on the team. If they accept, they are ` +
          "the owner, and decide about billing, numbers and the team.",
      };
    }
    case "ownership_claimed": {
      return {
        subject: `Somebody is asking to take over ${workspace}`,
        what:
          `${who} asked to take over ${workspace} as its backup owner. Nothing changes for 7 ` +
          "days, and until then the owner can say no.",
      };
    }
    case "ownership_taken": {
      return {
        subject: `${workspace} has a new owner`,
        what:
          `${who === "You" ? "You are" : `${who} is`} the owner of ${workspace} now. The owner ` +
          "decides about billing, numbers and the team. The one before stays as an admin.",
      };
    }
    case "many_deleted": {
      return {
        subject: `A lot was deleted in ${workspace}`,
        what:
          `${who} deleted a lot in ${workspace} in a short time. What is still in the Trash can ` +
          "be put back for 30 days. If something is missing there, reply to this email.",
      };
    }
  }
}

/** `who` is null when the reader's own account did it. */
function french(change: BigChange, who: string | null, workspace: string, timeZone: string): Told {
  const has = who === null ? "Vous avez" : `${who} a`;
  switch (change.event) {
    case "workspace_closed": {
      return {
        subject: `${workspace} a été fermé`,
        what:
          [
            `${has} fermé ${workspace}.`,
            change.erasedOn
              ? `Tout son contenu sera effacé le ${dayFor("fr-CA", change.erasedOn, timeZone)}. D’ici là, le propriétaire peut se connecter et le rouvrir.`
              : "Le propriétaire peut se connecter et le rouvrir pendant 30 jours.",
          ].join(" "),
      };
    }
    case "number_released": {
      return {
        subject: change.isLandline
          ? `Les textos ont été retirés du ${change.number}`
          : `Le ${change.number} a été libéré`,
        what:
          change.isLandline
            ? `${has} retiré les textos du ${change.number}, une ligne fixe de ${workspace}. Ses appels fonctionnent comme avant.`
            : `${has} libéré le ${change.number}, un numéro de ${workspace}. Il ne reçoit plus de textos ` +
              "ni d’appels. Si c’est une erreur, répondez à ce courriel dès aujourd’hui. La compagnie de " +
              "téléphone l’a peut-être encore.",
      };
    }
    case "ownership_offered": {
      return {
        subject: `${workspace} a été proposé à un nouveau propriétaire`,
        what:
          `${has} proposé ${workspace} à une autre personne de l’équipe. Si elle accepte, elle ` +
          "en devient propriétaire et décide de la facturation, des numéros et de l’équipe.",
      };
    }
    case "ownership_claimed": {
      return {
        subject: `Quelqu’un demande à reprendre ${workspace}`,
        what:
          `${has} demandé à reprendre ${workspace} à titre de propriétaire de relève. Rien ` +
          "ne change avant 7 jours, et le propriétaire peut refuser d’ici là.",
      };
    }
    case "ownership_taken": {
      return {
        subject: `${workspace} a un nouveau propriétaire`,
        what:
          `${who === null ? "Vous êtes" : `${who} est`} maintenant propriétaire de ${workspace}. ` +
          "La facturation, les numéros et l’équipe dépendent du nouveau propriétaire. " +
          "L’ancien reste administrateur.",
      };
    }
    case "many_deleted": {
      return {
        subject: `Beaucoup d’éléments ont été supprimés dans ${workspace}`,
        what:
          `${has} supprimé beaucoup d’éléments dans ${workspace} en peu de temps. Ce qui est ` +
          "encore dans la corbeille peut être récupéré pendant 30 jours. S’il y manque quelque " +
          "chose, répondez à ce courriel.",
      };
    }
  }
}

/** What the button does. In a closed workspace nothing arrives to begin with. */
function buttonDoes(locale: Locale, closed: boolean): string {
  const isFrench = locale === "fr-CA";
  const [known, press, arriving] = isFrench
    ? [
        "Si vous étiez au courant, vous n’avez rien à faire.",
        "Sinon, appuyez sur le bouton. Tout le monde sera déconnecté et, pendant 72 heures, personne " +
          "ne pourra supprimer, exporter, fermer l’espace de travail ni modifier l’équipe.",
        "Les textos et les appels de vos clients continuent d’arriver.",
      ]
    : [
        "If you know about this, there is nothing to do.",
        "If you don't, press the button. Everybody will be signed out, and for 72 hours nobody can " +
          "delete, export, close the workspace or change the team.",
        "Texts and calls from your customers keep arriving.",
      ];
  return `${known}\n\n${closed ? press : `${press} ${arriving}`}`;
}

/** To the owner who closed it, as far as we know. They can open it again at once. */
const IF_NOT_THE_OWNER: Record<Locale, string> = {
  en:
    "If this wasn't you, press the button. It signs everybody out and stops changes for 72 hours. " +
    "Then sign in to reopen the workspace. Nothing in it is erased yet.",
  "fr-CA":
    "Si ce n’était pas vous, appuyez sur le bouton. Il déconnecte tout le monde et arrête les " +
    "changements pendant 72 heures. Ensuite, connectez-vous pour rouvrir l’espace de travail. Rien " +
    "n’y est encore effacé.",
};

const NOT_ME_LABEL: Record<Locale, string> = {
  en: "This wasn't me",
  "fr-CA": "Ce n’était pas moi",
};

/** The end of an email with the button, in both of its parts. */
export function notMeEnding(
  locale: Locale,
  url: string,
  closed: boolean,
  /** This reader did it, as far as we know, so it only speaks to somebody who didn't. */
  theirs = false,
): { text: string; html: string } {
  const words = theirs ? IF_NOT_THE_OWNER[locale] : buttonDoes(locale, closed);
  return {
    text: `${words}\n\n${NOT_ME_LABEL[locale]}${locale === "fr-CA" ? " " : ""}: ${url}`,
    html: toHtml(words) + emailButton(NOT_ME_LABEL[locale], url),
  };
}

/** A link for everybody who is told about this change. Empty when they were told today already. */
export async function linkLeaders(
  env: Env,
  db: SupabaseClient,
  change: { companyId: string; actorId: string; event: BigChange["event"]; onceADay?: boolean },
): Promise<LinkedLeader[]> {
  const rows = unwrap<{ user_id: string; email: string; locale: string | null; token: string }[]>(
    await db.rpc("api_link_leaders", {
      p_company_id: change.companyId,
      p_actor: change.actorId,
      p_event: change.event,
      p_once_a_day: change.onceADay ?? false,
    }),
    "workspace leaders lookup",
  );
  return rows.map(({ token, locale, ...leader }) => ({
    ...leader,
    locale: resolveLocale(locale, null),
    url: `${env.APP_ORIGIN}/not-me/${token}`,
  }));
}

/**
 * Tells everybody who ran the workspace a week ago, and answers with the addresses it wrote
 * to. Never throws: the change has happened, and an email can't undo it.
 */
export async function tellLeaders(
  env: Env,
  told: {
    companyId: string;
    actorId: string;
    change: BigChange;
    onceADay?: boolean;
    /** Who to write to, when the caller has their links already. */
    leaders?: LinkedLeader[];
  },
): Promise<string[]> {
  const { companyId, actorId, change } = told;
  const written: string[] = [];
  try {
    const db = getDb(env);
    if (told.leaders?.length === 0) return written;
    // The names first: once there are links, this change counts as told.
    const { workspace, timeZone, actorName } = await namesFor(db, companyId, actorId);
    const leaders =
      told.leaders ??
      (await linkLeaders(env, db, { companyId, actorId, event: change.event, onceADay: told.onceADay }));
    for (const leader of leaders) {
      const own = leader.user_id === actorId;
      const { subject, what } =
        leader.locale === "fr-CA"
          ? french(change, own ? null : actorName ?? "Quelqu’un", workspace, timeZone)
          : english(change, own ? "You" : actorName ?? "Somebody", workspace, timeZone);
      const ending = notMeEnding(leader.locale, leader.url, change.event === "workspace_closed");
      await sendEmail(env, {
        to: leader.email,
        subject,
        text: `${what}\n\n${ending.text}`,
        html: emailLayout(toHtml(what) + ending.html, leader.locale),
        locale: leader.locale,
        critical: true,
      });
      written.push(leader.email.toLowerCase());
    }
  } catch (error) {
    void reportHandledFailure(env, "big-change-notice", error, { ids: { companyId } });
  }
  return written;
}

/** The names of the workspace and of the person who did it, for a sentence. */
export async function namesFor(
  db: SupabaseClient,
  companyId: string,
  userId: string,
): Promise<{ workspace: string; timeZone: string; actorName: string | null }> {
  const [company, person] = await Promise.all([
    db.from("companies").select("name,timezone").eq("id", companyId).limit(1),
    db.from("profiles").select("display_name").eq("user_id", userId).limit(1),
  ]);
  const [{ name, timezone }] = unwrap<{ name: string; timezone: string }[]>(company, "workspace name lookup");
  const [profile] = unwrap<{ display_name: string | null }[]>(person, "person name lookup");
  return {
    workspace: nameInEmail(name) || "Loonext",
    timeZone: timezone,
    actorName: nameInEmail(profile?.display_name) || null,
  };
}

/** When changes may go on, where the workspace is, for somebody whose language we know. */
export function stoppedUntilIn(locale: Locale, at: string, timeZone: string): string {
  return new Intl.DateTimeFormat(locale === "en" ? "en-CA" : locale, {
    month: "long", day: "numeric", hour: "numeric", minute: "2-digit", timeZone,
  }).format(new Date(at));
}

/** `2026-12-31 15:20`, for a refusal, which each app says in its own language. */
export function stoppedUntil(at: string, timeZone: string): string {
  return new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeStyle: "short", timeZone })
    .format(new Date(at));
}

/**
 * The refusal while somebody's "This wasn't me" holds, or null. Asked before anything is
 * deleted, closed, exported or connected, and before the team changes.
 */
export async function refusedWhileStopped(
  c: Context<AppEnv>,
  companyId: string = c.get("companyId"),
): Promise<Response | null> {
  const [company] = unwrap<{ changes_stopped_until: string | null; timezone: string }[]>(
    await getDb(getEnv(c.env))
      .from("companies")
      .select("changes_stopped_until,timezone")
      .eq("id", companyId)
      .limit(1),
    "stopped changes lookup",
  );
  const at = company?.changes_stopped_until;
  if (!at || Date.parse(at) <= Date.now()) return null;
  const until = stoppedUntil(at, company.timezone);
  return errorResponse(
    c,
    "conflict",
    `Somebody who runs this workspace said a change wasn’t theirs. Nobody can delete, export, close it or change the team until ${until}.`,
    { key: "apiRefusals.changesStopped", vars: { until } },
  );
}

/** The same, in front of a route. */
export const notWhileStopped = defineMiddleware<AppEnv>(async (c, next) => {
  const stopped = await refusedWhileStopped(c);
  if (stopped) return stopped;
  await next();
});

/**
 * The same, before somebody is taken off the team or given a smaller role. Whoever ran the
 * workspace before the trouble may do that to a person who is new this week, because that
 * may be who got in.
 */
export async function refusedToSendAway(
  c: Context<AppEnv>,
  memberId: string,
): Promise<Response | null> {
  const stopped = await refusedWhileStopped(c);
  if (!stopped) return null;
  const isNew = unwrap<boolean>(
    await getDb(getEnv(c.env)).rpc("api_may_send_away", {
      p_company_id: c.get("companyId"),
      p_actor: c.get("userId"),
      p_member_id: memberId,
    }),
    "new member lookup",
  );
  return isNew ? null : stopped;
}

/** What somebody could have left behind to come back with, ended. How many of each. */
export type NewWaysIn = Partial<Record<"invites" | "api_keys" | "webhooks" | "apps" | "calendars", number>>;

/** Never throws: changes are stopped by then, and the hourly job asks again. */
export async function endNewWaysIn(env: Env, companyId: string): Promise<NewWaysIn> {
  const { data, error } = await getDb(env).rpc("api_end_new_ways_in", { p_company_id: companyId });
  const { failed = error?.message, ...ended } = (data ?? {}) as NewWaysIn & { failed?: string };
  if (failed) {
    void reportHandledFailure(env, "end-new-ways-in", new Error(failed), { ids: { companyId } });
  }
  return ended;
}

/** The hourly job, for what was being made just as somebody pressed. */
export async function sweepStoppedWorkspaces(env: Env): Promise<void> {
  const { data, error } = await getDb(env).rpc("api_stopped_workspaces");
  if (error) throw new Error(`stopped workspaces lookup failed: ${error.message}`);
  for (const companyId of data as string[]) await endNewWaysIn(env, companyId);
}

/** The daily job that forgets old links and old addresses. */
export async function pruneNotMeLinks(env: Env): Promise<void> {
  const { error } = await getDb(env).rpc("api_prune_not_me");
  if (error) throw new Error(`pruning not-me links failed: ${error.message}`);
}
