/**
 * Emails about who can get in: a new authenticator, being signed out by a workspace,
 * and a new way for another app to reach a workspace's messages.
 *
 * Each one is sent after the thing it describes has happened, so a failed send is
 * reported and never fails the request.
 */
import { isLocale, registeredAppOfId, resolveLocale } from "@loonext/shared";
import type { Locale } from "@loonext/shared";
import type { Context } from "hono";
import { z } from "zod";

import type { AppEnv } from "../context";
import { getDb } from "../db";
import { renderEmailHtml } from "../email/html";
import { sendEmail } from "../email/send";
import { getEnv } from "../env";
import type { Env } from "../env";
import { afterResponse } from "../http/after-response";
import { reportHandledFailure } from "../observability/capture";
import { unwrap } from "../routes/core/http";
import type { ProvedAction } from "./confirm-action";

const SEND_INTERVAL_MS = 550;

type Db = ReturnType<typeof getDb>;

interface Notice {
  subject: string;
  body: string;
  /** A path in the app where the reader can act on it. */
  path: string;
}

interface Recipient {
  email: string;
  locale: Locale;
}

/** A way for another app to reach a workspace's messages. */
export type AppAccess =
  | { kind: "api_key"; id: string; name: string }
  | { kind: "webhook"; id: string; url: string };

interface SecondFactorNotice {
  factor_id: string;
  user_id: string;
  email: string;
  locale: string | null;
}

const SECOND_FACTOR_ADDED: Record<Locale, Notice> = {
  en: {
    subject: "A second step was added to your sign-in",
    body:
      "A passkey or an authenticator app was just added to your Loonext account. From " +
      "now on, signing in asks for it after your password.\n\n" +
      "If this was you, there is nothing to do.\n\n" +
      "If it was not, change your password now, then sign your other devices out. If you " +
      "can't sign in, reply to this email.",
    path: "/settings/devices",
  },
  "fr-CA": {
    subject: "Une deuxième étape a été ajoutée à votre connexion",
    body:
      "Une clé d’accès ou une application d’authentification vient d’être ajoutée à votre " +
      "compte Loonext. Elle sera maintenant demandée après votre mot de passe.\n\n" +
      "Si c’était vous, vous n’avez rien à faire.\n\n" +
      "Sinon, changez votre mot de passe maintenant, puis déconnectez vos autres appareils. " +
      "Si vous n’arrivez pas à vous connecter, répondez à ce courriel.",
    path: "/settings/devices",
  },
};

function signedOutNotice(locale: Locale, workspace: string): Notice {
  return locale === "fr-CA"
    ? {
        subject: `Vous avez été déconnecté de ${workspace}`,
        body:
          `Un administrateur de ${workspace} vous a déconnecté de cet espace de travail ` +
          "sur tous vos appareils. Connectez-vous de nouveau pour continuer.",
        path: "/login",
      }
    : {
        subject: `You were signed out of ${workspace}`,
        body:
          `An admin of ${workspace} signed you out of the workspace on all your devices. ` +
          "Sign in again to carry on.",
        path: "/login",
      };
}

function appAccessNotice(locale: Locale, workspace: string, access: AppAccess): Notice {
  const french = locale === "fr-CA";
  if (access.kind === "api_key") {
    return french
      ? {
          subject: `Nouvelle clé API pour ${workspace}`,
          body:
            `Une clé API nommée « ${access.name} » vient d’être créée pour ${workspace}. ` +
            "Une application qui la possède peut accéder à cet espace de travail.\n\n" +
            "Si vous ne vous y attendiez pas, désactivez-la.",
          path: "/settings/api-keys",
        }
      : {
          subject: `New API key for ${workspace}`,
          body:
            `An API key named "${access.name}" was just created for ${workspace}. ` +
            "An app that holds it can reach this workspace.\n\n" +
            "If you were not expecting this, turn it off.",
          path: "/settings/api-keys",
        };
  }
  // The host alone: the rest of the address often carries that app's own password.
  const { host } = new URL(access.url);
  return french
    ? {
        subject: `${workspace} envoie maintenant ses messages à une autre application`,
        body:
          `${workspace} vient d’être connecté à ${host}. Ce qui se passe dans l’espace de ` +
          "travail y est maintenant envoyé.\n\n" +
          "Si vous ne vous y attendiez pas, supprimez la connexion.",
        path: "/settings/webhooks",
      }
    : {
        subject: `${workspace} now sends to another app`,
        body:
          `${workspace} was just connected to ${host}. What happens in the workspace is ` +
          "now sent there.\n\n" +
          "If you were not expecting this, remove the connection.",
        path: "/settings/webhooks",
      };
}

async function send(
  env: Env,
  recipient: Recipient,
  notice: Notice,
  idempotencyKey?: string,
): Promise<void> {
  const text = `${notice.body}\n\n${env.APP_ORIGIN}${notice.path}`;
  await sendEmail(env, {
    to: recipient.email,
    subject: notice.subject,
    text,
    html: renderEmailHtml(text, recipient.locale),
    locale: recipient.locale,
    critical: true,
    ...(idempotencyKey ? { idempotencyKey } : {}),
  });
}

async function accountHolder(db: Db, userId: string): Promise<Recipient | null> {
  const [{ data, error }, profile] = await Promise.all([
    db.auth.admin.getUserById(userId),
    db.from("profiles").select("locale").eq("user_id", userId).maybeSingle(),
  ]);
  if (error) throw new Error(`account holder lookup failed: ${error.message}`);
  const email = data.user?.email;
  if (!email) return null;
  const savedLocale: unknown = data.user?.user_metadata?.locale;
  return {
    email,
    locale: resolveLocale(profile.data?.locale, isLocale(savedLocale) ? savedLocale : null),
  };
}

async function workspaceNamed(
  db: Db,
  companyId: string,
): Promise<{ name: string; owner_user_id: string }> {
  const [company] = unwrap<{ name: string; owner_user_id: string }[]>(
    await db.from("companies").select("name,owner_user_id").eq("id", companyId).limit(1),
    "notice workspace lookup",
  );
  if (!company) throw new Error("notice workspace lookup found nothing");
  return { ...company, name: company.name.replaceAll(/\s+/g, " ").trim() };
}

/** What the emailed code is for, as each language says it. */
const PROOF_WORDS: Record<ProvedAction, Record<Locale, { subject: string; purpose: string; not: string }>> = {
  delete_records: {
    en: { subject: "to delete", purpose: "to delete in", not: "you are not deleting anything" },
    "fr-CA": {
      subject: "pour supprimer",
      purpose: "pour supprimer dans",
      not: "vous n’êtes pas en train de supprimer quelque chose",
    },
  },
  make_admin: {
    en: { subject: "to add an admin", purpose: "to make somebody an admin of", not: "you are not adding an admin" },
    "fr-CA": {
      subject: "pour nommer un administrateur",
      purpose: "pour nommer un administrateur de",
      not: "vous n’êtes pas en train de nommer un administrateur",
    },
  },
  change_second_step: {
    en: {
      subject: "to change how you sign in",
      purpose: "to change your password or two-factor authentication in",
      not: "you are not changing your password or two-factor authentication",
    },
    "fr-CA": {
      subject: "pour modifier votre connexion",
      purpose: "pour modifier votre mot de passe ou la double authentification dans",
      not: "vous n’êtes pas en train de modifier votre mot de passe ou la double authentification",
    },
  },
  name_backup: {
    en: { subject: "to change the backup owner", purpose: "to change the backup owner of", not: "you are not changing the backup owner" },
    "fr-CA": {
      subject: "pour changer le propriétaire de relève",
      purpose: "pour changer le propriétaire de relève de",
      not: "vous n’êtes pas en train de changer le propriétaire de relève",
    },
  },
  export_data: {
    en: { subject: "to export data", purpose: "to export data from", not: "you are not exporting anything" },
    "fr-CA": {
      subject: "pour exporter des données",
      purpose: "pour exporter des données de",
      not: "vous n’êtes pas en train d’exporter quelque chose",
    },
  },
  open_payments: {
    en: { subject: "to open payment details", purpose: "to open the payment details of", not: "you are not opening payment details" },
    "fr-CA": {
      subject: "pour ouvrir les informations de paiement",
      purpose: "pour ouvrir les informations de paiement de",
      not: "vous n’êtes pas en train d’ouvrir les informations de paiement",
    },
  },
  connect_app: {
    en: { subject: "to connect an app", purpose: "to connect an app to", not: "you are not connecting an app" },
    "fr-CA": {
      subject: "pour connecter une application",
      purpose: "pour connecter une application à",
      not: "vous n’êtes pas en train de connecter une application",
    },
  },
};

/** The code asked for before a step that takes proof, to the person who asked. */
export async function sendProofCode(
  env: Env,
  db: Db,
  request: { userId: string; companyId: string; code: string; action: ProvedAction },
): Promise<void> {
  const { code } = request;
  const [person, { name }] = await Promise.all([
    accountHolder(db, request.userId),
    workspaceNamed(db, request.companyId),
  ]);
  if (!person) return;
  const words = PROOF_WORDS[request.action][person.locale];
  await send(
    env,
    person,
    person.locale === "fr-CA"
      ? {
          subject: `${name} : votre code ${words.subject}`,
          body:
            `Votre code est ${code}\n\n` +
            `Entrez-le dans Loonext ${words.purpose} ${name}. Il fonctionne une fois, ` +
            "pendant 10 minutes.\n\n" +
            `Si ${words.not}, quelqu’un d’autre utilise votre compte. Ne donnez ce code à ` +
            "personne, changez votre mot de passe et déconnectez vos autres appareils.",
          path: "/settings/devices",
        }
      : {
          subject: `${name}: your code ${words.subject}`,
          body:
            `Your code is ${code}\n\n` +
            `Enter it in Loonext ${words.purpose} ${name}. It works once, for 10 minutes.\n\n` +
            `If ${words.not}, somebody else is using your account. Don't give this code to ` +
            "anyone, change your password, and sign your other devices out.",
          path: "/settings/devices",
        },
  );
}

/** Tell the owner that another app can now reach the workspace, whoever set it up. */
export function announceAppAccess(c: Context<AppEnv>, access: AppAccess): void {
  const env = getEnv(c.env);
  const db = getDb(env);
  const companyId = c.get("companyId");
  const work = async () => {
    const company = await workspaceNamed(db, companyId);
    const owner = await accountHolder(db, company.owner_user_id);
    if (owner) await send(env, owner, appAccessNotice(owner.locale, company.name, access));
  };
  afterResponse(
    c,
    work().catch((error: unknown) => reportHandledFailure(env, "app-access-notice", error)),
  );
}

/**
 * Where an email about a connected app leads. The page where a connection is
 * ended is not built yet, and an email links only to a page that exists, so
 * until then this is Settings, where that page will be listed. No app goes on
 * our list before this is the page itself: account-notices.test.ts holds that.
 */
export const APP_CONNECTIONS_PATH = "/settings";

/** Who an email about a connected app is written to. */
type AppConnectedTold =
  | { as: "the_person_whose_app_it_is" }
  | { as: "the_owner_of_a_member"; member: string | null }
  | { as: "the_workspace" };

function appConnectedNotice(locale: Locale, workspace: string, app: string, told: AppConnectedTold): Notice {
  const french = locale === "fr-CA";
  const path = APP_CONNECTIONS_PATH;
  if (told.as === "the_person_whose_app_it_is") {
    return french
      ? {
          subject: `${app} est maintenant connecté à votre compte Loonext`,
          body:
            `Vous venez de permettre à ${app} de voir ce que vous voyez dans ${workspace}. ` +
            "Ce qu’il veut modifier attend votre confirmation dans Loonext.\n\n" +
            "Si ce n’était pas vous, déconnectez-le, changez votre mot de passe et " +
            "déconnectez vos autres appareils.",
          path,
        }
      : {
          subject: `${app} is now connected to your Loonext account`,
          body:
            `You just let ${app} see what you see in ${workspace}. What it wants to change ` +
            "waits for you to confirm it in Loonext.\n\n" +
            "If this was not you, disconnect it, change your password, and sign your other " +
            "devices out.",
          path,
        };
  }
  if (told.as === "the_owner_of_a_member") {
    const member = told.member ?? (french ? "Un membre de votre équipe" : "Somebody on your team");
    return french
      ? {
          subject: `${app} est maintenant connecté à un compte de ${workspace}`,
          body:
            `${member} vient de permettre à ${app} de voir ce que cette personne voit dans ` +
            `${workspace}. Ce qu’il veut modifier attend sa confirmation dans Loonext.\n\n` +
            "Si vous ne vous y attendiez pas, déconnectez-le.",
          path,
        }
      : {
          subject: `${app} is now connected to an account in ${workspace}`,
          body:
            `${member} just let ${app} see what they see in ${workspace}. What it wants to ` +
            "change waits for them to confirm it in Loonext.\n\n" +
            "If you were not expecting this, disconnect it.",
          path,
        };
  }
  return french
    ? {
        subject: `${app} est maintenant connecté à ${workspace}`,
        body:
          `${app} vient d’être connecté à ${workspace}. Il peut travailler dans cet espace de ` +
          "travail jusqu’à ce que quelqu’un le déconnecte.\n\n" +
          "Si vous ne vous y attendiez pas, déconnectez-le.",
        path,
      }
    : {
        subject: `${app} is now connected to ${workspace}`,
        body:
          `${app} was just connected to ${workspace}. It can work in this workspace until ` +
          "somebody disconnects it.\n\n" +
          "If you were not expecting this, disconnect it.",
        path,
      };
}

/** How many of these one run sends. The next run is five minutes later. */
const APP_NOTICES_PER_RUN = 50;

/** One email the press on Allow wrote down, as `app_notices_claim` answers it. */
const appNoticeSchema = z.strictObject({
  id: z.uuid(),
  email: z.string().min(1),
  locale: z.string().nullable(),
  workspace: z.string(),
  registered_app: z.string().min(1),
  for_person: z.boolean(),
  /** This one is to the person who pressed. */
  pressed: z.boolean(),
  /** The address of the person who pressed, for the others' email. */
  member: z.string().nullable(),
});

/** What one email says: a bot is the workspace's, and a person's own app is theirs or a member's. */
function toldAs(notice: z.infer<typeof appNoticeSchema>): AppConnectedTold {
  if (!notice.for_person) return { as: "the_workspace" };
  if (notice.pressed) return { as: "the_person_whose_app_it_is" };
  return { as: "the_owner_of_a_member", member: notice.member };
}

/**
 * Tells people that an app was let in (D275), every time. Who is told, and at
 * which address, was written down by the press itself (`app_tell_of_press`):
 * the person who pressed, whoever runs the workspace and whoever ran it a week
 * ago. This sends what is written and says which went. What did not go stays
 * written and is tried again, by the task that runs this every five minutes.
 *
 * After three days an email is given up, and we hear how many were.
 */
export async function sendAppNotices(env: Env): Promise<void> {
  // Whatever goes wrong with giving up, what is due is still sent.
  const givingUp = await giveUpOldAppNotices(env).catch((error: unknown) => ({ error }));
  await sendWrittenAppNotices(env, null);
  if (givingUp) throw givingUp.error;
}

/**
 * The same for one connection, and only what no server has tried yet: the
 * server that answered a press sends its emails right after it.
 */
export async function sendAppNoticesOf(env: Env, connectionId: string): Promise<void> {
  await sendWrittenAppNotices(env, connectionId);
}

async function giveUpOldAppNotices(env: Env): Promise<void> {
  const { data, error } = await getDb(env).rpc("app_notices_give_up");
  if (error) throw new Error(`app notices give up failed: ${error.message}`);
  if (typeof data !== "number" || !Number.isInteger(data) || data < 0) {
    throw new TypeError("app_notices_give_up answered a number this server does not understand");
  }
  if (data === 0) return;
  void reportHandledFailure(
    env,
    "app-connected-notice-given-up",
    new Error(`${data} emails about a connected app could not be sent for three days and were given up`),
  );
}

async function sendWrittenAppNotices(env: Env, connectionId: string | null): Promise<void> {
  const db = getDb(env);
  const claim = await db.rpc("app_notices_claim", {
    p_limit: APP_NOTICES_PER_RUN,
    p_connection_id: connectionId,
  });
  if (claim.error) throw new Error(`app notices claim failed: ${claim.error.message}`);
  const claimed: unknown = claim.data;
  if (!Array.isArray(claimed)) throw new TypeError("app_notices_claim answered no list of rows");

  const told: string[] = [];
  let strange = 0;
  for (const row of claimed) {
    const read = appNoticeSchema.safeParse(row);
    // A row this server does not understand goes to nobody, and holds up no other.
    if (!read.success) {
      strange += 1;
      continue;
    }
    const notice = read.data;
    const locale = resolveLocale(isLocale(notice.locale) ? notice.locale : null, null);
    // An app that left our list since is still named, by the id it had there.
    const app = registeredAppOfId(notice.registered_app)?.name ?? notice.registered_app;
    const workspace = notice.workspace.replaceAll(/\s+/g, " ").trim();
    try {
      await send(
        env,
        { email: notice.email, locale },
        appConnectedNotice(locale, workspace, app, toldAs(notice)),
        `app-connected:${notice.id}`,
      );
      told.push(notice.id);
    } catch (error) {
      void reportHandledFailure(env, "app-connected-notice", error);
    }
  }
  if (told.length > 0) {
    const gone = await db.rpc("app_notices_told", { p_ids: told });
    // Still written means sent again next time, and the key of each keeps that from being a second email.
    if (gone.error) throw new Error(`app notices told failed: ${gone.error.message}`);
    if (gone.data !== told.length) {
      throw new TypeError("app_notices_told answered a number this server does not understand");
    }
  }
  if (strange > 0) {
    throw new TypeError(`app_notices_claim answered ${strange} rows this server does not understand`);
  }
}

/** Tell a member that an admin signed them out, so it does not look like a fault. */
export function announceSignedOut(c: Context<AppEnv>, userId: string): void {
  const env = getEnv(c.env);
  const db = getDb(env);
  const companyId = c.get("companyId");
  const work = async () => {
    const [company, member] = await Promise.all([
      workspaceNamed(db, companyId),
      accountHolder(db, userId),
    ]);
    if (member) await send(env, member, signedOutNotice(member.locale, company.name));
  };
  afterResponse(
    c,
    work().catch((error: unknown) => reportHandledFailure(env, "signed-out-notice", error)),
  );
}

/** Supabase Auth adds an authenticator without telling the API, so a job looks for new ones. */
export async function sendSecondFactorNotices(env: Env): Promise<void> {
  const db = getDb(env);
  const notices = unwrap<SecondFactorNotice[]>(
    await db.rpc("claim_second_factor_notices"),
    "claim second factor notices",
  );

  let failures = 0;
  for (const [index, notice] of notices.entries()) {
    if (index > 0) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, SEND_INTERVAL_MS);
      });
    }
    const locale = resolveLocale(isLocale(notice.locale) ? notice.locale : null, null);
    try {
      await send(
        env,
        { email: notice.email, locale },
        SECOND_FACTOR_ADDED[locale],
        `second-factor-added:${notice.factor_id}`,
      );
    } catch (error) {
      void reportHandledFailure(env, "second-factor-notice-send", error);
      const release = await db.rpc("release_second_factor_notice", {
        p_factor_id: notice.factor_id,
      });
      if (release.error) {
        void reportHandledFailure(env, "second-factor-notice-release", release.error);
      }
      failures += 1;
    }
  }
  if (failures > 0) throw new Error(`Second factor notice errors: ${failures}.`);
}
