/**
 * #371 — the paper trail for a deletion.
 *
 * An export emails when it is ready; a deletion said nothing at all. Under
 * PIPEDA and Law 25 the evidence that a request was honoured, and when, is the
 * artefact a regulator asks for — and until now the only record was a
 * `purged_at` timestamp and an audit row, neither of which the customer has.
 *
 * It matters outside compliance too. Closing a workspace takes effect at once
 * but finishes 30 days later, and the person who clicked had nothing in
 * writing saying which date that is or that it can still be undone until then.
 *
 * ONE SOURCE FOR THE COPY. The consequences below are docs/DELETION.md's
 * "What the customer is told", written once here and used by all three
 * emails, because the failure this file exists to prevent is the emails, the
 * confirmation screens and the public page drifting into three different
 * promises about the same operation.
 *
 * NOTHING HERE CAN FAIL A DELETION. Every send goes through
 * {@link sendDeletionEmail}, which reports the error to PostHog. A deletion
 * that reversed itself because email was down would be the worse bug by far:
 * the customer asked to leave, and telling them about it is our problem.
 */
import type { Locale } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

import { notMeEnding } from "../auth/not-me";
import { emailButton, emailLayout, escapeHtml, linkifyUrls, toHtml } from "../email/html";
import { readerOf, sendWords } from "../email/readers";
import type { EmailWords, Reader, WriteEmail } from "../email/readers";
import type { Env } from "../env";
import { captureException, workerEnv } from "../observability/capture";

/**
 * What outlives the workspace, and why. docs/DELETION.md, *What survives*:
 * total erasure is not available to us, and a deletion feature that claims it
 * is lying. Said in every deletion email, so nobody learns it later.
 */
const WHAT_SURVIVES: Record<Locale, readonly string[]> = {
  en: [
    "Anyone who told you to stop texting stays on the do-not-text list, because the law says so.",
    "A record that consent existed is kept for three years, with names and " +
      "message contents removed. Canadian anti-spam law requires it.",
  ],
  "fr-CA": [
    "Les personnes qui vous ont demandé de ne plus leur texter restent désabonnées, parce que la " +
      "loi l’exige.",
    "Une preuve que le consentement existait est gardée trois ans, sans les noms ni le contenu " +
      "des messages. La loi canadienne antipourriel l’exige.",
  ],
};

/** A date a person can read, in the one form both stores and regulators use. */
function readableDate(locale: Locale, value: string | Date): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return locale === "fr-CA" ? "la date prévue" : "the scheduled date";
  return new Intl.DateTimeFormat(locale === "en" ? "en-CA" : locale, {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}

interface Parts {
  subject: string;
  opening: string[];
  bullets: readonly string[];
  closing: string[];
  /** The button somebody needs at once, above everything that explains. */
  urgent?: { text: string; html: string } | null;
  ending?: { text: string; html: string } | null;
}

/**
 * Plain-text copy is written first and the HTML renders the same sentences —
 * a bulleted list rather than one paragraph, because these are the terms of
 * the thing and a wall of text is how terms go unread.
 */
function build(locale: Locale, { subject, opening, urgent, bullets, closing, ending }: Parts): EmailWords {
  const text = [
    ...opening,
    ...(urgent ? [urgent.text] : []),
    ...bullets.map((line) => `- ${line}`),
    ...closing,
    ...(ending ? [ending.text] : []),
  ].join("\n\n");
  const paragraphs = opening.map((line) => `<p>${escapeHtml(line)}</p>`).join("");
  const items = bullets.map((line) => `<li style="margin-bottom:8px;">${escapeHtml(line)}</li>`).join("");
  const small = closing
    .map((line) => `<p style="font-size:14px;color:#6E7163;">${linkifyUrls(escapeHtml(line))}</p>`)
    .join("");
  const html = emailLayout(
    paragraphs +
      (urgent?.html ?? "") +
      (items && `<ul style="padding-left:20px;margin:16px 0;">${items}</ul>`) +
      small +
      (ending?.html ?? ""),
    locale,
  );
  return { subject, text: `${text}\n`, html };
}

/** One thing to press, with the sentence above it. */
function press(locale: Locale, label: string, url: string, above = ""): { text: string; html: string } {
  return {
    text: `${above && `${above}\n\n`}${label}${locale === "fr-CA" ? " " : ""}: ${url}`,
    html: (above && toHtml(above)) + emailButton(label, url),
  };
}

/**
 * Sent the moment a workspace closes. Its job is to be the written version of
 * a screen the person has already navigated away from: what stopped now, what
 * happens on which date, and that there is still a way back until then.
 */
export function workspaceClosedEmail(args: {
  /** Null when it couldn't be read. */
  companyName: string | null;
  purgeAfter: string | null;
  numbersHeld: number;
  signInUrl: string;
  /** Where "This wasn't me" goes, for somebody who may press it (D331). */
  notMeUrl: string | null;
}): WriteEmail {
  const { companyName, purgeAfter, numbersHeld, signInUrl, notMeUrl } = args;
  return (locale) => {
    const when = purgeAfter ? readableDate(locale, purgeAfter) : null;
    const ending = notMeUrl ? notMeEnding(locale, notMeUrl, true, true) : null;
    if (locale === "fr-CA") {
      const name = companyName ?? "Votre espace de travail";
      return build(locale, {
        subject: `${name} est fermé`,
        opening: [
          `Vous avez fermé ${companyName ?? "votre espace de travail"}. Ce courriel en est la preuve écrite.`,
        ],
        bullets: [
          "Personne dans l’équipe ne peut plus l’utiliser.",
          "Plus rien ne vous sera facturé, sauf si vous le rouvrez.",
          `Tout son contenu sera effacé ${when ? `le ${when}` : "après 30 jours"} : messages, photos, ` +
            "messages vocaux, contacts, tâches et notes.",
          ...(numbersHeld === 0
            ? []
            : [
                numbersHeld === 1
                  ? "Votre numéro de téléphone vous est réservé jusque-là. Ensuite, il retourne au " +
                    "fournisseur et ne peut plus être récupéré."
                  : "Vos numéros de téléphone vous sont réservés jusque-là. Ensuite, ils retournent " +
                    "au fournisseur et ne peuvent plus être récupérés.",
              ]),
          ...WHAT_SURVIVES[locale],
        ],
        closing: [
          `Vous avez changé d’avis ? Connectez-vous ${when ? `avant le ${when}` : "d’ici 30 jours"} pour ` +
            `le rouvrir : ${signInUrl}`,
          "Nous vous écrirons une dernière fois, le jour où l’effacement sera terminé.",
        ],
        urgent: ending,
      });
    }
    return build(locale, {
      subject: `${companyName ?? "Your workspace"} is closed`,
      opening: [
        `You closed ${companyName ?? "your workspace"}. This email is your record of it.`,
      ],
      bullets: [
        "Nobody on the crew can use it any more.",
        "You will not be charged again unless you reopen it.",
        `Everything in the workspace is erased ${when ? `on ${when}` : "after 30 days"}: messages, ` +
          "photos, voicemails, contacts, tasks and notes.",
        ...(numbersHeld === 0
          ? []
          : [
              numbersHeld === 1
                ? "Your phone number is held for you until then. After that it goes back to " +
                  "the carrier and cannot be got back."
                : "Your phone numbers are held for you until then. After that they go back to " +
                  "the carrier and cannot be got back.",
            ]),
        ...WHAT_SURVIVES[locale],
      ],
      closing: [
        `Changed your mind? Sign in ${when ? `before ${when}` : "within 30 days"} to reopen it: ${signInUrl}`,
        "We will email you once more, on the day the erasure finishes.",
      ],
      urgent: ending,
    });
  };
}

/** Sent to the owner who reopened it, so a stolen password can't do it unnoticed. */
export function workspaceReopenedEmail(args: {
  companyName: string;
  planRunning: boolean;
  /** What was used before closing and charged now, as money, or null. */
  charged: ((locale: Locale) => string) | null;
  billingUrl: string;
}): WriteEmail {
  const { companyName, planRunning, charged, billingUrl } = args;
  return (locale) =>
    locale === "fr-CA"
      ? build(locale, {
          subject: `${companyName} est rouvert`,
          opening: [`Vous avez rouvert ${companyName}. Rien n’y sera effacé.`],
          bullets: [
            "Toute l’équipe peut se connecter de nouveau.",
            planRunning
              ? "Votre forfait reprend où il en était."
              : "Votre forfait a pris fin pendant la fermeture. Choisissez-en un " +
                "pour texter et appeler de nouveau.",
            ...(charged
              ? [`Nous avons facturé ${charged(locale)} pour les textos et les appels supplémentaires d’avant la fermeture.`]
              : []),
          ],
          closing: ["Si ce n’était pas vous, changez votre mot de passe et répondez à ce courriel."],
          ending: planRunning ? null : press(locale, "Choisir un forfait", billingUrl),
        })
      : build(locale, {
          subject: `${companyName} is open again`,
          opening: [`You reopened ${companyName}. Nothing in it will be erased.`],
          bullets: [
            "Everyone on the crew can sign in again.",
            planRunning
              ? "Your plan carries on where it left off."
              : "Your plan ended while it was closed. Choose one to text and call again.",
            ...(charged
              ? [`We charged ${charged(locale)} for extra texts and calls from before it closed.`]
              : []),
          ],
          closing: ["If this wasn't you, change your password and reply to this email."],
          ending: planRunning ? null : press(locale, "Choose a plan", billingUrl),
        });
}

/**
 * The receipt proper: sent when the purge completes. This is the one a
 * regulator asks for, so it names the date the erasure finished rather than
 * the date it was requested.
 */
export function workspacePurgedEmail(args: {
  companyName: string | null;
  purgedAt: Date;
  calendarCleanupUnconfirmed?: boolean;
  calendarCleanupUnconfirmedCount?: number;
}): WriteEmail {
  const copies = args.calendarCleanupUnconfirmed
    ? Math.max(1, args.calendarCleanupUnconfirmedCount ?? 1)
    : 0;
  return (locale) => {
    const when = readableDate(locale, args.purgedAt);
    return locale === "fr-CA"
      ? build(locale, {
          subject: "Vos données Loonext sont effacées",
          opening: [
            `L’effacement de ${args.companyName ?? "votre espace de travail"} s’est terminé le ${when}.`,
            "Gardez ce courriel. Il confirme que la suppression a été faite, et à quelle date.",
          ],
          bullets: [
            "Les messages, photos, messages vocaux, contacts, tâches et notes ne sont plus dans notre " +
              "base de données ni dans nos fichiers.",
            "Vos dossiers de facturation chez notre fournisseur de paiement sont supprimés.",
            ...(copies > 0
              ? [
                  `Nous n’avons pas pu confirmer que ${
                    copies === 1
                      ? "1 événement copié dans votre calendrier a été retiré"
                      : `${copies} événements copiés dans votre calendrier ont été retirés`
                  }. ` +
                    "Vérifiez ce calendrier et retirez ce qui reste de Loonext. Ce courriel " +
                    "confirme seulement l’effacement chez Loonext.",
                ]
              : []),
            ...WHAT_SURVIVES[locale],
          ],
          closing: [
            "C’est le dernier courriel que vous recevrez de nous au sujet de ce compte. Il n’y a " +
              "plus de compte auquel se connecter.",
            "Si vous avez une question à ce sujet, vous pouvez encore répondre à ce courriel.",
          ],
        })
      : build(locale, {
          subject: "Your Loonext data has been erased",
          opening: [
            `The erasure of ${args.companyName ?? "your workspace"} finished on ${when}.`,
            "Keep this email. It is your confirmation that the deletion was carried out, and on what date.",
          ],
          bullets: [
            "Messages, photos, voicemails, contacts, tasks and notes are gone from " +
              "our database and our file storage.",
            "Your billing records at our payment provider are deleted.",
            ...(copies > 0
              ? [
                  `We could not confirm that ${copies} ${copies === 1 ? "event" : "events"} we copied to your calendar ${copies === 1 ? "is" : "are"} gone. ` +
                    "Check that calendar and remove what is left of Loonext. " +
                    "This email confirms only what was erased at Loonext.",
                ]
              : []),
            ...WHAT_SURVIVES[locale],
          ],
          closing: [
            "This is the last email you will get from us about this account. " +
              "There is nothing left to sign in to.",
            "If you have a question about it, replying to this email still reaches us.",
          ],
        });
  };
}

/** The account of somebody who just closed a workspace or handed one over (D331). */
export function accountDeletionPlannedEmail(args: { dueAt: string; signInUrl: string }): WriteEmail {
  return (locale) => {
    const when = readableDate(locale, args.dueAt);
    return locale === "fr-CA"
      ? build(locale, {
          subject: `Votre compte Loonext sera supprimé le ${when}`,
          opening: [
            "Vous nous avez demandé de supprimer votre compte Loonext. Vous êtes déconnecté partout, et " +
              `le compte sera supprimé le ${when}.`,
          ],
          bullets: [],
          closing: [
            "Nous attendons parce qu’un de vos espaces de travail vient d’être fermé ou transféré, ou que " +
              "les changements y sont arrêtés pendant 72 heures. Si quelqu’un d’autre l’a fait, vous aurez encore votre " +
              "compte pour récupérer l’espace de travail.",
          ],
          urgent: press(locale, "Garder mon compte", args.signInUrl, "Pour garder votre compte, connectez-vous avant cette date."),
        })
      : build(locale, {
          subject: `Your Loonext account will be deleted on ${when}`,
          opening: [
            `You asked us to delete your Loonext account. You are signed out everywhere, and the account is deleted on ${when}.`,
          ],
          bullets: [],
          closing: [
            "We wait because a workspace of yours was just closed or handed over, or changes in it are stopped for 72 hours. If somebody else did that, you still have your account to get the workspace back.",
          ],
          urgent: press(locale, "Keep my account", args.signInUrl, "To keep your account, sign in before then."),
        });
  };
}

/**
 * Sent to the address being deleted, and therefore BEFORE the identity is
 * severed — after `severAuthIdentity` runs there is no address left to send
 * to. Easy ordering to get wrong, so it is stated here and asserted in the
 * tests.
 */
export function accountDeletedEmail({ workspacesLeft }: { workspacesLeft: number }): WriteEmail {
  return (locale) =>
    locale === "fr-CA"
      ? build(locale, {
          subject: "Votre compte Loonext est supprimé",
          opening: [
            "Votre compte Loonext est supprimé. Ce courriel en est la preuve écrite.",
            "Nous l’avons envoyé avant d’effacer cette adresse. C’est donc le dernier que vous recevrez.",
          ],
          bullets: [
            "Vous ne pouvez plus vous connecter, et votre nom, votre adresse courriel et votre numéro " +
              "de téléphone ne sont plus dans nos systèmes.",
            workspacesLeft > 0
              ? `Vous ne faites plus partie ${
                  workspacesLeft === 1 ? "de votre équipe" : `de vos ${workspacesLeft} équipes`
                }. Vos conversations et vos tâches ouvertes leur reviennent et ne sont pas ` +
                "supprimées, parce que c’est le travail de l’entreprise."
              : "Vous ne faisiez partie d’aucune équipe, donc il n’y avait rien à remettre.",
            "Les textos que vous avez envoyés à des clients restent à l’entreprise, au nom d’un ancien " +
              "membre anonyme. Une partie sert de preuve de consentement, que la loi canadienne " +
              "antipourriel oblige à garder trois ans.",
          ],
          closing: [
            "Si vous revenez un jour, vous vous inscrirez comme une nouvelle personne. Rien ne sera repris.",
          ],
        })
      : build(locale, {
          subject: "Your Loonext account is deleted",
          opening: [
            "Your Loonext account has been deleted. This email is your record of it.",
            "It was sent to this address before the address itself was removed, so it is the last one you will receive.",
          ],
          bullets: [
            "You can no longer sign in, and your name, email and phone number are " +
              "gone from our systems.",
            workspacesLeft > 0
              ? `You have been removed from ${
                  workspacesLeft === 1 ? "the crew you were on" : `the ${workspacesLeft} crews you were on`
                }. Anything you had open ` +
                "(conversations and tasks) went back to them rather than being " +
                "deleted, because it is the business's work rather than yours."
              : "You were not on any crew, so there was nothing to hand back.",
            "The texts you sent to customers stay with the business that sent " +
              "them, attributed to a former member with no name attached. They are " +
              "that business's records, and part of them is a consent record " +
              "Canadian anti-spam law requires be kept for three years.",
          ],
          closing: [
            "If you come back later, you will be signing up as a new person. " +
              "Nothing carries over.",
          ],
        });
}

/**
 * Send one, and never let it break the thing it is describing.
 *
 * A deletion is already done by the time we mail about it. Throwing here would
 * either fail a request whose work has completed or, worse, look like a reason
 * to roll one back. It reports to PostHog instead: an unsent receipt is our
 * obligation to chase, not the customer's problem to retry.
 */
export async function sendDeletionEmail(
  env: Env,
  reader: Reader | null,
  write: WriteEmail,
  context: string,
): Promise<{ sent: boolean; emailId: string | null }> {
  // No address is a legitimate outcome, not an error: an account with no email
  // on it, or one already severed by an earlier attempt. Callers pass the
  // lookup straight through rather than branching on it.
  if (!reader) return { sent: false, emailId: null };
  try {
    // #386: the id comes back so the caller can store it against the row this
    // receipt belongs to. PIPEDA and Law 25 care that we RESPONDED, and an
    // accepted-id only proves we handed a message to a queue — the id is what
    // turns that into "delivered at 14:02" once the webhook lands.
    const { id } = await sendWords(env, [reader.email], reader.locale, write);
    return { sent: true, emailId: id };
  } catch (error) {
    void captureException(
      env,
      `deletion receipt not sent (${context}): ${
        error instanceof Error ? error.message : String(error)
      }`,
      { source: "cron" },
    );
    return { sent: false, emailId: null };
  }
}

/** Who to write to, or null. Never throws, because a second try against a deleted account is no failure. */
export async function lookupReader(
  db: SupabaseClient,
  userId: string,
): Promise<Reader | null> {
  try {
    return await readerOf(db, userId);
  } catch (error) {
    void captureException(
      workerEnv(),
      `deletion receipt: could not resolve an address for ${userId}: ${
        error instanceof Error ? error.message : String(error)
      }`,
      { source: "cron", level: "warning" },
    );
    return null;
  }
}
