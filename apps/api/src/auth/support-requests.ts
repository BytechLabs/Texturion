/**
 * What the server does for the support portal (D337): the emails about a request to give a
 * workspace back, the phone lines of one that was locked, and the files of one that was restored. The portal can send
 * nothing itself. It writes down what has to happen, and the database decides who is told.
 */
import { resolveLocale, SUPPORT_EMAIL } from "@loonext/shared";
import type { Locale } from "@loonext/shared";

import { getDb } from "../db";
import { emailButton, emailLayout, toHtml } from "../email/html";
import { sendEmail } from "../email/send";
import type { Env } from "../env";
import { reportHandledFailure } from "../observability/capture";
import { nameInEmail } from "./not-me";
import { releaseTelnyxCredentials } from "./revoke-sessions";

type Template =
  | "asked" | "email" | "colleague" | "given_back" | "given_back_told" | "dropped" | "objection_cleared" | "no_written_down"
  | "alert_asked" | "alert_given_back" | "alert_objected" | "alert_cleared" | "alert_answered";

interface About {
  id: number;
  request_id: string;
  company_name: string;
  timezone: string;
  person: string | null;
  /** Null for an address that is new since the trouble: it may be whoever got in. */
  asked_from: string | null;
  return_address: string | null;
  free_at: string | null;
}

interface Mail extends About {
  kind: "email";
  template: Template;
  to?: string;
  locale?: string;
  token: string | null;
}

interface Lines extends About {
  kind: "lines";
  ids: string[];
}

interface Files extends About {
  kind: "files";
}

/** What the keeper Worker (src/keeper) is asked: look for these in locked storage and copy them back. */
export interface FilesToBringBack {
  company: string;
  /** Keys in the bucket of stored files. */
  files: string[];
}

interface Written {
  subject: string;
  text: string;
  /** A page of the website, or a whole address. */
  button?: { label: string; path: string };
}

/** Where support works (src/ops). */
const PORTAL = "https://ops.loonext.com";

const AT_ONCE = 20;

/** Every minute, and as soon as the portal asks. A failure is tried again later. */
export async function doSupportWork(env: Env): Promise<void> {
  const db = getDb(env);
  const { data, error } = await db.rpc("api_support_work", { p_limit: AT_ONCE });
  if (error) throw new Error(`api_support_work failed: ${error.message}`);
  for (const item of data as (Mail | Lines | Files)[]) {
    try {
      if (item.kind === "files") {
        await bringFilesBack(env, item.id);
        continue;
      }
      let isReached = true;
      if (item.kind === "email") isReached = await sendOne(env, item);
      else await releaseTelnyxCredentials(env, item.ids, "a workspace that support locked");
      const done = await db.rpc("api_support_work_done", { p_id: item.id, p_reached: isReached });
      if (done.error) throw new Error(`api_support_work_done failed: ${done.error.message}`);
    } catch (error_) {
      void reportHandledFailure(env, "support-work", error_, { ids: { requestId: item.request_id } });
    }
  }
}

/** Each file takes a few calls to R2, and one run of the keeper may make a thousand. */
const FILES_IN_A_MESSAGE = 50;
/** Each holds a connection, and a Worker has six. */
const LOOKING_AT_ONCE = 5;

/**
 * Five hundred files a minute, once the records that name them are back. First the keeper is
 * asked for all of them, and then each is looked for. The database says what is left.
 */
async function bringFilesBack(env: Env, work: number): Promise<void> {
  const { FILES: bucket, FILES_BACK: queue } = env;
  if (bucket === undefined || queue === undefined) throw new Error("No file was brought back, because FILES or FILES_BACK is missing");
  const db = getDb(env);
  const { data, error } = await db.rpc("api_support_files", { p_work: work });
  if (error) throw new Error(`api_support_files failed: ${error.message}`);
  const { round, company_id: company, files } = data as { round: number; company_id: string; files: string[] };
  const inTurn = (size: number) =>
    Array.from({ length: Math.ceil(files.length / size) }, (_, index) => files.slice(index * size, (index + 1) * size));
  const seen: { file: string; size: number; type: string }[] = [];
  if (round === 0 && files.length > 0) {
    await queue.sendBatch(inTurn(FILES_IN_A_MESSAGE).map((some) => ({ body: { company, files: some } })));
  } else {
    for (const some of inTurn(LOOKING_AT_ONCE)) {
      // oxlint-disable-next-line no-await-in-loop -- as many at once as a Worker may
      const found = await Promise.all(some.map((file) => bucket.head(file)));
      for (const file of found) {
        if (file !== null) seen.push({ file: file.key, size: file.size, type: file.httpMetadata?.contentType ?? "application/octet-stream" });
      }
    }
  }
  const kept = await db.rpc("api_support_files_seen", { p_work: work, p_seen: seen, p_after: files.at(-1) ?? null });
  if (kept.error) throw new Error(`api_support_files_seen failed: ${kept.error.message}`);
}

/** False when we may not write to this address, because it bounced or called us spam. */
async function sendOne(env: Env, mail: Mail): Promise<boolean> {
  const locale = resolveLocale(mail.locale ?? null, null);
  const { subject, text, button } = write(mail, locale);
  const url = button?.path.startsWith("/")
    ? `${env.APP_ORIGIN}${button.path}${locale === "fr-CA" ? "?lang=fr-CA" : ""}`
    : button?.path;
  const ending = button && url ? `\n\n${button.label}${locale === "fr-CA" ? " " : ""}: ${url}` : "";
  const sent = await sendEmail(env, {
    to: mail.to ?? SUPPORT_EMAIL,
    subject,
    text: text + ending,
    html: emailLayout(toHtml(text) + (button && url ? emailButton(button.label, url) : ""), locale),
    locale,
    critical: true,
    // Kept here until it went out, because the day for objecting starts then.
    orThrow: true,
  });
  return sent.id !== null;
}

function write(mail: Mail, locale: Locale): Written {
  const workspace = nameInEmail(mail.company_name) || "Loonext";
  const link = `/recovery/${mail.token}`;
  const askedFrom = mail.asked_from;
  switch (mail.template) {
    case "alert_asked": {
      return {
        subject: `Support: somebody asks for ${workspace}`,
        text: `${askedFrom} says that ${workspace} belongs to ${nameInEmail(mail.person) || "them"}.`,
        button: { label: "Stop giving it back", path: link },
      };
    }
    case "alert_given_back": {
      return {
        subject: `Support: ${workspace} was given back`,
        text: `${nameInEmail(mail.person) || "Its owner"} signs in to ${workspace} with ${mail.return_address} now.`,
        button: { label: "Lock it again", path: link },
      };
    }
    case "alert_objected": {
      return {
        subject: `Support: somebody objected about ${workspace}`,
        text: "Nothing goes on until you have looked at it.",
        button: { label: "Look at it", path: `${PORTAL}/request/${mail.request_id}` },
      };
    }
    case "alert_answered": {
      return {
        subject: `Support: somebody was asked about ${workspace}`,
        text: "No email reaches somebody who ran it before. Somebody in support wrote down that they have nothing against it, or couldn’t be reached.",
        button: { label: "Stop giving it back", path: link },
      };
    }
    case "alert_cleared": {
      return {
        subject: `Support: an objection about ${workspace} was set aside`,
        text: `Somebody in support decided that it came from whoever got in.`,
        button: { label: "Stop giving it back", path: link },
      };
    }
    default: {
      const isFrench = locale === "fr-CA";
      const person = nameInEmail(mail.person) || (isFrench ? "son propriétaire" : "its owner");
      return (isFrench ? french : english)(mail.template, { workspace, person, link, askedFrom, canStop: mail.token !== null });
    }
  }
}

interface Words {
  workspace: string;
  person: string;
  askedFrom: string | null;
  link: string;
  /** Whether this email has a link. */
  canStop: boolean;
}

type ForPeople = Exclude<Template, `alert_${string}`>;

function english(template: ForPeople, { workspace, person, askedFrom, link, canStop }: Words): Written {
  switch (template) {
    case "asked": {
      return {
        subject: `Somebody asked us to give back ${workspace}`,
        text:
          `Somebody wrote to us${askedFrom === null ? "" : ` from ${askedFrom}`}. They say that ${workspace} belongs to ${person}, and that ` +
          `somebody else got into the account. ${workspace} may be locked while we check who they are.\n\n` +
          "If that's right, there is nothing to do. If it isn't, press the button. Nothing goes on until one of us has looked.",
        button: { label: "Stop it", path: link },
      };
    }
    case "email": {
      return {
        subject: `Show us that ${workspace} is yours`,
        text:
          `You asked us to give you back ${workspace}. Press the button to show that you read the emails at this ` +
          "address. The link works for two days.\n\nIf you didn't ask us, reply to this email.",
        button: { label: "This is my address", path: link },
      };
    }
    case "colleague": {
      return {
        subject: `Is it really ${person} who wrote to us?`,
        text:
          `${person} wrote to us from ${askedFrom}, and says that somebody else got into ${workspace}. Call them, on a ` +
          "number you know, and ask whether it was them. Then press the button and sign in to tell us. The link works for two days.",
        button: { label: "Tell us", path: link },
      };
    }
    case "given_back": {
      return {
        subject: `${workspace} is yours again`,
        text:
          "Choose a new password, and then sign in.\n\nEverybody and everything added after somebody got in is switched off. " +
          "Look at the team, the numbers and where payments go, and reply to this email if something is missing.",
        button: { label: "Choose a new password", path: "/reset-password" },
      };
    }
    case "given_back_told": {
      return {
        subject: `${workspace} was given back to ${person}`,
        text: `We checked who they are, and ${person} runs ${workspace} again.\n\nIf that's not right, ${
          canStop
            ? "press the button within 7 days. That locks the workspace again until one of us has looked."
            : "reply to this email."}`,
        ...(canStop && { button: { label: "Lock it again", path: link } }),
      };
    }
    case "objection_cleared": {
      return {
        subject: `We looked into what you told us about ${workspace}`,
        text:
          `You told us not to give ${workspace} back to ${person}. We checked again who wrote to us, and we go on.\n\n` +
          "If that's still not right, press the button. Nothing goes on until one of us has looked again.",
        button: { label: "It's still not right", path: link },
      };
    }
    case "no_written_down": {
      return {
        subject: `You told us not to give ${workspace} back`,
        text:
          `Somebody called us in your name and said that we shouldn't give ${workspace} back to ${person}. We stopped, and look into it.\n\n` +
          "If that wasn't you, reply to this email.",
      };
    }
    case "dropped": {
      return {
        subject: `${workspace} stays as it is`,
        text:
          `Somebody asked us to give ${workspace} to ${person}. We looked into it, and nothing changes. If you were ` +
          "signed out, sign in as before.\n\nIf that's not right, reply to this email.",
      };
    }
  }
}

function french(template: ForPeople, { workspace, person, askedFrom, link, canStop }: Words): Written {
  switch (template) {
    case "asked": {
      return {
        subject: `Quelqu’un nous demande de rendre ${workspace}`,
        text:
          `Quelqu’un nous a écrit${askedFrom === null ? "" : ` de l’adresse ${askedFrom}`}. Selon cette personne, ${workspace} appartient à ${person} et ` +
          `quelqu’un d’autre est entré dans le compte. ${workspace} peut être verrouillé pendant que nous vérifions son identité.\n\n` +
          "Si c’est exact, vous n’avez rien à faire. Sinon, appuyez sur le bouton. Rien ne se fera avant que l’un de nous ait vérifié.",
        button: { label: "Tout arrêter", path: link },
      };
    }
    case "email": {
      return {
        subject: `Montrez-nous que ${workspace} est à vous`,
        text:
          `Vous nous avez demandé de vous rendre ${workspace}. Appuyez sur le bouton pour montrer que vous lisez les ` +
          "courriels de cette adresse. Le lien fonctionne pendant deux jours.\n\nSi vous n’avez rien demandé, répondez à ce courriel.",
        button: { label: "C’est mon adresse", path: link },
      };
    }
    case "colleague": {
      return {
        subject: `Est-ce bien ${person} qui nous a écrit ?`,
        text:
          `${person} nous a écrit de l’adresse ${askedFrom} et dit que quelqu’un d’autre est entré dans ${workspace}. ` +
          "Appelez cette personne à un numéro que vous connaissez et demandez-lui si c’était bien elle. Appuyez ensuite sur " +
          "le bouton et connectez-vous pour nous le dire. Le lien fonctionne pendant deux jours.",
        button: { label: "Nous répondre", path: link },
      };
    }
    case "given_back": {
      return {
        subject: `${workspace} est de nouveau à vous`,
        text:
          "Choisissez un nouveau mot de passe, puis connectez-vous.\n\nTout ce qui a été ajouté après l’intrusion est désactivé, " +
          "personnes comprises. Vérifiez l’équipe, les numéros et le compte qui reçoit les paiements, et répondez à ce courriel s’il manque quelque chose.",
        button: { label: "Choisir un nouveau mot de passe", path: "/reset-password" },
      };
    }
    case "given_back_told": {
      return {
        subject: `${workspace} a été rendu à ${person}`,
        text: `Nous avons vérifié son identité, et ${person} gère de nouveau ${workspace}.\n\nSi ce n’est pas exact, ${
          canStop
            ? "appuyez sur le bouton d’ici 7 jours. L’espace de travail sera de nouveau verrouillé jusqu’à ce que l’un de nous ait vérifié."
            : "répondez à ce courriel."}`,
        ...(canStop && { button: { label: "Verrouiller de nouveau", path: link } }),
      };
    }
    case "objection_cleared": {
      return {
        subject: `Nous avons vérifié ce que vous nous avez dit sur ${workspace}`,
        text:
          `Vous nous avez demandé de ne pas rendre ${workspace} à ${person}. Nous avons vérifié de nouveau qui nous a écrit, et nous ` +
          "continuons.\n\nSi ce n’est toujours pas exact, appuyez sur le bouton. Rien ne se fera avant que " +
          "l’un de nous ait vérifié de nouveau.",
        button: { label: "Ce n’est toujours pas exact", path: link },
      };
    }
    case "no_written_down": {
      return {
        subject: `Vous nous avez demandé de ne pas rendre ${workspace}`,
        text:
          `Quelqu’un nous a appelés en votre nom et nous a demandé de ne pas rendre ${workspace} à ${person}. Nous avons tout arrêté pour vérifier.\n\n` +
          "Si ce n’était pas vous, répondez à ce courriel.",
      };
    }
    case "dropped": {
      return {
        subject: `Rien ne change pour ${workspace}`,
        text:
          `Quelqu’un nous a demandé de rendre ${workspace} à ${person}. Nous avons vérifié, et rien ne change. Si vous avez été ` +
          "déconnecté, reconnectez-vous comme avant.\n\nSi ce n’est pas exact, répondez à ce courriel.",
      };
    }
  }
}
