/**
 * The page behind "This wasn't me" (D331). Public: whoever presses may be the one who can't
 * sign in any more. The link in their email is the proof, so opening the page changes
 * nothing, and only a press does.
 */
import { resolveLocale } from "@loonext/shared";
import type { Locale } from "@loonext/shared";
import { Hono } from "hono";
import { cors } from "hono/cors";

import { recordAudit } from "../audit/log";
import { endNewWaysIn, namesFor, stoppedUntilIn } from "../auth/not-me";
import type { NewWaysIn } from "../auth/not-me";
import { revokeSessions, signMemberOut } from "../auth/revoke-sessions";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { emailButton, emailLayout, toHtml } from "../email/html";
import { sendEmail } from "../email/send";
import { getEnv } from "../env";
import type { Env } from "../env";
import { afterResponse, finishAnyway } from "../http/after-response";
import { reportHandledFailure } from "../observability/capture";
import { callerIp, publicLinkGuard, publicLinkNotAvailable } from "../public-links/guard";
import { hashToken } from "../public-links/tokens";
import { unwrap } from "./core/http";

type Db = ReturnType<typeof getDb>;

interface LinkView {
  company_id: string;
  user_id: string;
  company_name: string;
  timezone: string;
  locale: string | null;
  event: string;
  stopped_until: string | null;
}

interface Pressed extends LinkView {
  stopped_until: string;
  first: boolean;
  sign_out: boolean;
}

/** How many people are signed out at once. Each may take a call to the phone company. */
const SIGN_OUTS_AT_ONCE = 5;

export const notMeRoutes = new Hono<AppEnv>();

notMeRoutes.use("/not-me/:token", cors({
  origin: (origin, c) => (origin === getEnv(c.env).APP_ORIGIN ? origin : null),
  allowMethods: ["GET", "POST"],
}));

function pageView(link: LinkView) {
  const locale = resolveLocale(link.locale, null);
  return {
    locale,
    company_name: link.company_name,
    is_closed: link.event === "workspace_closed",
    stopped_until: link.stopped_until && stoppedUntilIn(locale, link.stopped_until, link.timezone),
  };
}

notMeRoutes.get("/not-me/:token", publicLinkGuard({ saysTooMany: true }), async (c) => {
  const { data, error } = await getDb(getEnv(c.env)).rpc("api_read_not_me_link", {
    p_token_hash: await hashToken(c.req.param("token")),
  });
  if (error) throw new Error(`api_read_not_me_link failed: ${error.message}`);
  const link = data as LinkView | null;
  return link ? c.json(pageView(link)) : publicLinkNotAvailable(c);
});

notMeRoutes.post("/not-me/:token", publicLinkGuard({ saysTooMany: true }), finishAnyway(async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const { data, error } = await db.rpc("api_stop_changes", {
    p_token_hash: await hashToken(c.req.param("token") ?? ""),
  });
  if (error) throw new Error(`api_stop_changes failed: ${error.message}`);
  const pressed = data as Pressed | null;
  if (!pressed) return publicLinkNotAvailable(c);

  if (pressed.sign_out) {
    const ended = await endNewWaysIn(env, pressed.company_id);
    if (pressed.first) {
      afterResponse(c, tellItStopped(env, db, pressed, ended));
      await recordAudit(db, {
        companyId: pressed.company_id,
        actorUserId: pressed.user_id,
        action: "workspace.changes_stopped",
        targetType: "company",
        targetId: pressed.company_id,
        after: { event: pressed.event, until: pressed.stopped_until, ...ended },
        actorIp: callerIp(c),
        actorAgent: c.req.header("User-Agent") ?? null,
      });
    }
    // Nobody gets in with an old sign-in any more. This ends the sign-ins themselves, and
    // answers with an error when one is left, so that pressing again tries once more.
    await signEverybodyOut(env, db, pressed);
  }
  return c.json(pageView(pressed));
}));

/** Everybody leaves this workspace. The one who pressed is signed out everywhere. */
async function signEverybodyOut(env: Env, db: Db, { company_id, user_id }: Pressed): Promise<void> {
  const members = unwrap<{ id: string; user_id: string }[]>(
    await db
      .from("company_members")
      .select("id,user_id")
      .eq("company_id", company_id)
      .is("deactivated_at", null),
    "workspace members lookup",
  );
  const signOuts = [
    () => revokeSessions(db, env, {
      userId: user_id,
      sessionIds: null,
      except: null,
      actor: user_id,
      reason: "sign_out_all",
    }),
    ...members
      .filter((member) => member.user_id !== user_id)
      .map((member) => () => signMemberOut(db, env, {
        companyId: company_id,
        memberId: member.id,
        userId: member.user_id,
        actor: user_id,
      })),
  ];
  const failures: unknown[] = [];
  for (let at = 0; at < signOuts.length; at += SIGN_OUTS_AT_ONCE) {
    const results = await Promise.allSettled(
      signOuts.slice(at, at + SIGN_OUTS_AT_ONCE).map((signOut) => signOut()),
    );
    for (const result of results) {
      if (result.status === "rejected") failures.push(result.reason);
    }
  }
  if (failures.length > 0) throw new AggregateError(failures, "not everybody was signed out");
}

type Connected = Exclude<keyof NewWaysIn, "invites">;

const CONNECTED: Record<Locale, Record<Connected, string>> = {
  en: { api_keys: "API keys", webhooks: "webhooks", apps: "apps", calendars: "calendars" },
  "fr-CA": { api_keys: "clés API", webhooks: "webhooks", apps: "applications", calendars: "agendas" },
};

/** What the press ended, naming only what there was. */
function endedLines(locale: Locale, ended: NewWaysIn): string[] {
  const isFrench = locale === "fr-CA";
  const names = Object.entries(CONNECTED[locale])
    .filter(([kind]) => (ended[kind as Connected] ?? 0) > 0)
    .map(([, name]) => name)
    .join(", ");
  const lines: string[] = [];
  if (ended.invites) {
    lines.push(isFrench ? "Les invitations en attente ont été annulées." : "Open invites were canceled.");
  }
  if (names) {
    lines.push(
      isFrench
        ? `Désactivés, car ajoutés ces 7 derniers jours : ${names}.`
        : `Switched off, because they were added in the last 7 days: ${names}.`,
    );
  }
  return lines;
}

function stoppedEmail(
  locale: Locale,
  { who, workspace, until, ended, hasOlderKeys }: {
    who: string | null;
    workspace: string;
    until: string;
    ended: NewWaysIn;
    hasOlderKeys: boolean;
  },
): { subject: string; text: string; newPassword: string } {
  const lines = locale === "fr-CA"
    ? {
        subject: `${workspace} : les changements sont bloqués pendant 72 heures`,
        stopped:
          `${who ?? "Quelqu’un"} a signalé un changement qui n’était pas le sien. Tout le monde a été ` +
          "déconnecté et personne ne peut supprimer, exporter, fermer l’espace de travail ni " +
          `modifier l’équipe avant le ${until}.`,
        next:
          "Choisissez un nouveau mot de passe avant de vous reconnecter. Vérifiez ensuite l’équipe " +
          "dans les paramètres : vous pouvez encore en retirer une personne inconnue qui " +
          "l’a rejointe cette semaine.",
        olderKeys: "Vérifiez-y aussi les clés API et les webhooks.",
        missing: "S’il manque quelque chose, répondez à ce courriel.",
        newPassword: "Choisir un nouveau mot de passe",
      }
    : {
        subject: `${workspace}: changes are stopped for 72 hours`,
        stopped:
          `${who ?? "Somebody"} said a change wasn't theirs. Everybody was signed out. Until ${until}, ` +
          "nobody can delete, export, close the workspace or change the team.",
        next:
          "Choose a new password before you sign in again. Then look at the team in Settings: you " +
          "can still remove somebody you don't know who joined this week.",
        olderKeys: "Check the API keys and webhooks there too.",
        missing: "If something is missing, reply to this email.",
        newPassword: "Choose a new password",
      };
  const next = hasOlderKeys ? `${lines.next} ${lines.olderKeys}` : lines.next;
  const paragraphs = [lines.stopped, endedLines(locale, ended).join(" "), next, lines.missing];
  return {
    subject: lines.subject,
    text: paragraphs.filter(Boolean).join("\n\n"),
    newPassword: lines.newPassword,
  };
}

/** Everybody who could have pressed, and the owner, hears that somebody did. Never throws. */
async function tellItStopped(
  env: Env,
  db: Db,
  pressed: Pressed,
  ended: NewWaysIn,
): Promise<void> {
  try {
    const [{ actorName, workspace }, leaders, keys, webhooks] = await Promise.all([
      namesFor(db, pressed.company_id, pressed.user_id),
      db.rpc("api_hear_of_a_stop", { p_company_id: pressed.company_id }),
      db.from("api_keys").select("id").eq("company_id", pressed.company_id).is("revoked_at", null).limit(1),
      db.from("webhook_endpoints").select("id").eq("company_id", pressed.company_id).eq("active", true).limit(1),
    ]);
    // Not knowing is no reason to say nothing about them.
    const hasOlderKeys = [keys, webhooks].some(({ data, error }) => error !== null || data.length > 0);
    for (const leader of unwrap<{ email: string; locale: string | null }[]>(leaders, "workspace leaders lookup")) {
      const locale = resolveLocale(leader.locale, null);
      const { subject, text, newPassword } = stoppedEmail(locale, {
        who: actorName,
        workspace,
        until: stoppedUntilIn(locale, pressed.stopped_until, pressed.timezone),
        ended,
        hasOlderKeys,
      });
      const url = `${env.APP_ORIGIN}/reset-password`;
      await sendEmail(env, {
        to: leader.email,
        subject,
        text: `${text}\n\n${newPassword}${locale === "fr-CA" ? " " : ""}: ${url}`,
        html: emailLayout(toHtml(text) + emailButton(newPassword, url), locale),
        locale,
        critical: true,
      });
    }
  } catch (error) {
    void reportHandledFailure(env, "changes-stopped-notice", error, {
      ids: { companyId: pressed.company_id },
    });
  }
}
