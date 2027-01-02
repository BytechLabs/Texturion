import { formatNanpNumber, readRejection } from "@loonext/shared";
import type { Locale, RejectionDomain } from "@loonext/shared";

import { inBothLanguages } from "../email/readers";
import type { WriteEmail } from "../email/readers";
import type { Env } from "../env";
import { dayOfMove } from "../notifications/number-notice-copy";
import { rejectionWords } from "./rejection-words";

/**
 * Emails about a business's numbers and its US registration (SPEC §4.3, §4.4, PORTING.md §9).
 * They go to whoever manages numbers, whatever their notification settings.
 */

const numbersPage = (env: Env) => `${env.APP_ORIGIN}/settings/numbers`;
const billingPage = (env: Env) => `${env.APP_ORIGIN}/settings/billing`;
const inboxPage = (env: Env) => `${env.APP_ORIGIN}/inbox`;

/** SPEC §4.3. */
export const provisioningDelayedCopy = (companyName: string): WriteEmail =>
  inBothLanguages({
    en: [
      "We're still setting up your Loonext number",
      `The number for ${companyName} is taking longer than usual to set up. We keep trying, and ` +
        "you don't need to do anything.",
    ],
    "fr-CA": [
      "Nous préparons encore votre numéro Loonext",
      `La préparation du numéro de ${companyName} prend plus de temps que d’habitude. Nous ` +
        "continuons d’essayer, et vous n’avez rien à faire.",
    ],
  });

// ---------------------------------------------------------------------------
// The US registration
// ---------------------------------------------------------------------------

export const usTextingLiveCopy = (companyName: string, env: Env): WriteEmail =>
  inBothLanguages({
    en: [
      "US texting is live",
      `The US carriers approved ${companyName}'s registration. You can text US numbers now.`,
      `Open your inbox: ${inboxPage(env)}`,
    ],
    "fr-CA": [
      "Vous pouvez texter aux États-Unis",
      `Les fournisseurs américains ont approuvé l’inscription de ${companyName}. Vous pouvez ` +
        "maintenant texter des numéros américains.",
      `Ouvrir la boîte de réception : ${inboxPage(env)}`,
    ],
  });

/**
 * #525: the same approval while the plan is paused, when nothing sends. It leads with the
 * approval, because that is done for good, and then says what the texts wait for.
 */
export const usTextingApprovedWhilePausedCopy = (companyName: string, env: Env): WriteEmail =>
  inBothLanguages({
    en: [
      "US texting is approved and waiting for you",
      `The US carriers approved ${companyName}'s registration, and that does not expire.`,
      "Your plan is paused, so no texts go out yet. Your number and your history are being held. " +
        "Once you resume, US texts send straight away.",
      `Resume your plan: ${billingPage(env)}`,
    ],
    "fr-CA": [
      "Les textos vers les États-Unis sont approuvés et vous attendent",
      `Les fournisseurs américains ont approuvé l’inscription de ${companyName}, et cette ` +
        "approbation n’expire pas.",
      "Votre forfait est en pause, donc aucun texto ne part pour l’instant. Nous gardons votre " +
        "numéro et votre historique. Dès la reprise, vos textos vers les États-Unis partiront.",
      `Reprendre votre forfait : ${billingPage(env)}`,
    ],
  });

/** What a carrier wrote is in English, so a French reader is told so. */
const theirWords = (locale: Locale, reason: string | null) =>
  reason !== null &&
  (locale === "fr-CA" ? `Leur réponse, en anglais :\n${reason}` : `What they told us:\n${reason}`);

/**
 * What they turned down and how to mend it, in the words the page behind the button has. A
 * code nobody can act on is left out, as it is there.
 */
function whatToMend(domain: RejectionDomain, locale: Locale, reason: string): (string | false)[] {
  const { known, said } = readRejection(domain, reason);
  if (known.length === 0 && said === null) {
    return [
      locale === "fr-CA"
        ? "Ils n’ont pas donné de raison claire. Vérifiez vos renseignements et renvoyez-les, ou " +
          "répondez à ce courriel et nous le leur demanderons."
        : "They didn't give a clear reason. Check your details and send them again, or reply to this " +
          "email and we'll ask them.",
    ];
  }
  return [
    ...known.map(({ whatKey, fixKey }) => rejectionWords(locale, whatKey, fixKey)),
    theirWords(locale, said),
  ];
}

/** SPEC §4.4 R4. */
export const registrationRejectedCopy = (companyName: string, reason: string, env: Env): WriteEmail =>
  inBothLanguages({
    en: [
      "US registration needs a fix",
      `The US carriers turned ${companyName}'s registration down for now.`,
      ...whatToMend("registration", "en", reason),
      `Correct your registration: ${numbersPage(env)}`,
    ],
    "fr-CA": [
      "Votre inscription américaine est à corriger",
      `Les fournisseurs américains ont refusé l’inscription de ${companyName} pour l’instant.`,
      ...whatToMend("registration", "fr-CA", reason),
      `Corriger votre inscription : ${numbersPage(env)}`,
    ],
  });

/** #423: nothing about their details changed, so this asks for a reply and not for a form. */
export const registrationSuspendedCopy = (companyName: string, reason: string): WriteEmail =>
  inBothLanguages({
    en: [
      "Your US texts have stopped",
      `The carriers suspended ${companyName}'s US registration, so texts to US numbers don't go out.`,
      theirWords("en", readRejection("registration", reason).said),
      "Texts to Canadian numbers and your calls still work, and nothing is lost.",
      "Reply to this email and we'll take it up with the carriers. We'll write again when your US " +
        "texts are back.",
    ],
    "fr-CA": [
      "Vos textos vers les États-Unis sont arrêtés",
      `Les fournisseurs ont suspendu l’inscription américaine de ${companyName}. Les textos vers ` +
        "les numéros américains ne partent donc plus.",
      theirWords("fr-CA", readRejection("registration", reason).said),
      "Les textos vers les numéros canadiens et vos appels fonctionnent toujours, et rien n’est perdu.",
      "Répondez à ce courriel et nous nous en occuperons avec les fournisseurs. Nous vous écrirons " +
        "quand vos textos vers les États-Unis repartiront.",
    ],
  });

export const registrationReinstatedCopy = (companyName: string, env: Env): WriteEmail =>
  inBothLanguages({
    en: [
      "US texting is back on",
      `The carriers cleared ${companyName}'s US registration. Texts to US numbers send again.`,
      `Open your inbox: ${inboxPage(env)}`,
    ],
    "fr-CA": [
      "Vos textos vers les États-Unis repartent",
      `Les fournisseurs ont rétabli l’inscription américaine de ${companyName}. Les textos vers ` +
        "les numéros américains partent de nouveau.",
      `Ouvrir la boîte de réception : ${inboxPage(env)}`,
    ],
  });

/** #525: a paused plan sends nothing, so this one names the resume. */
export const registrationReinstatedWhilePausedCopy = (companyName: string, env: Env): WriteEmail =>
  inBothLanguages({
    en: [
      "US texting is cleared again",
      `The carriers cleared ${companyName}'s US registration. Your plan is paused, so texts send ` +
        "once you resume it.",
      `Resume your plan: ${billingPage(env)}`,
    ],
    "fr-CA": [
      "Votre inscription américaine est rétablie",
      `Les fournisseurs ont rétabli l’inscription américaine de ${companyName}. Votre forfait est ` +
        "en pause, donc les textos partiront à sa reprise.",
      `Reprendre votre forfait : ${billingPage(env)}`,
    ],
  });

/** SPEC §4.2 and §11, once for each submission. */
export const otpNudgeCopy = (companyName: string, env: Env): WriteEmail =>
  inBothLanguages({
    en: [
      "One step left to finish your US texting registration",
      `Enter the code we texted to your mobile number, and ${companyName}'s registration goes to ` +
        "the US carriers. The code works for 24 hours, and you can ask for a new one.",
      `Enter the code: ${numbersPage(env)}`,
    ],
    "fr-CA": [
      "Il reste une étape à votre inscription américaine",
      `Entrez le code reçu par texto sur votre cellulaire, et l’inscription de ${companyName} ira ` +
        "aux fournisseurs américains. Le code est valide 24 heures, et vous pouvez en demander un autre.",
      `Entrer le code : ${numbersPage(env)}`,
    ],
  });

/** #40: sent when one submission is left. */
export const submissionsNearlyUsedCopy = (
  companyName: string,
  cause: "review" | "reactivation",
  env: Env,
): WriteEmail =>
  cause === "reactivation"
    ? inBothLanguages({
        en: [
          "Your US registration can be sent once more for free",
          `We sent ${companyName}'s registration to the US carriers again, because you came back. ` +
            "Your plan includes one more restart like this. After that, write to us.",
          `See your registration: ${numbersPage(env)}`,
        ],
        "fr-CA": [
          "Votre inscription américaine peut être envoyée encore une fois sans frais",
          `Nous avons renvoyé l’inscription de ${companyName} aux fournisseurs américains, parce ` +
            "que vous êtes de retour. Votre forfait comprend encore un envoi comme celui-ci. Après cela, " +
            "il faudra nous écrire.",
          `Voir votre inscription : ${numbersPage(env)}`,
        ],
      })
    : inBothLanguages({
        en: [
          "One more try at US registration is included",
          `The US carriers are looking at ${companyName}'s registration again. Your fee includes one ` +
            "more try after this one. If they say no after that, we'll finish it with you, and " +
            "nothing more is charged unless you agree.",
          `See your registration: ${numbersPage(env)}`,
        ],
        "fr-CA": [
          "Il vous reste un essai pour votre inscription américaine",
          `Les fournisseurs américains examinent de nouveau l’inscription de ${companyName}. Vos ` +
            "frais comprennent encore un essai après celui-ci. S’ils refusent ensuite, nous la " +
            "terminerons avec vous, et rien de plus ne sera facturé sans votre accord.",
          `Voir votre inscription : ${numbersPage(env)}`,
        ],
      });

/** #40: all submissions are used, so nothing is sent or charged until we have talked. */
export const submissionsUsedCopy = (companyName: string): WriteEmail =>
  inBothLanguages({
    en: [
      "Write to us to finish your US registration",
      `The US carriers haven't approved ${companyName}, and every try that is included has been ` +
        "used. We've stopped sending the registration, and nothing more is charged.",
      "Reply to this email and we'll finish it with you.",
    ],
    "fr-CA": [
      "Écrivez-nous pour terminer votre inscription américaine",
      `Les fournisseurs américains n’ont pas approuvé ${companyName}, et tous les essais compris ` +
        "ont servi. Nous avons cessé d’envoyer l’inscription, et rien de plus n’est facturé.",
      "Répondez à ce courriel et nous terminerons l’inscription avec vous.",
    ],
  });

// ---------------------------------------------------------------------------
// Moving a number to Loonext (PORTING.md §9)
// ---------------------------------------------------------------------------

/** A Canadian mobile carrier asks the owner by text, and gives up after 90 minutes (D362). */
export const portSubmittedCopy = (e164: string, env: Env, asksByText = false): WriteEmail => {
  const number = formatNanpNumber(e164);
  return asksByText
    ? inBothLanguages({
        en: [
          "Reply Yes to your carrier's text within 90 minutes",
          `We've asked your carrier to move ${number} to Loonext. They will text that number. ` +
            "Reply Yes within 90 minutes of getting it, or they cancel the transfer.",
          "Leave your current SIM in your phone until the number moves. Your number works as before until then.",
          `Track the transfer: ${numbersPage(env)}`,
        ],
        "fr-CA": [
          "Répondez Oui au texto de votre fournisseur dans les 90 minutes",
          `Nous avons demandé à votre fournisseur de transférer le ${number} à Loonext. Il enverra ` +
            "un texto à ce numéro. Répondez Oui (ou Yes, s’il est en anglais) dans les 90 minutes après l’avoir reçu, sinon il annule " +
            "le transfert.",
          "Laissez votre carte SIM actuelle dans votre téléphone tant que le numéro n’est pas " +
            "transféré. D’ici là, votre numéro fonctionne comme avant.",
          `Suivre le transfert : ${numbersPage(env)}`,
        ],
      })
    : inBothLanguages({
        en: [
          "Your number transfer is underway",
          `We've asked your carrier to move ${number} to Loonext. They usually answer within a ` +
            "business day or two. Your number works as before until it moves.",
          `Track the transfer: ${numbersPage(env)}`,
        ],
        "fr-CA": [
          "Le transfert de votre numéro est en cours",
          `Nous avons demandé à votre fournisseur de transférer le ${number} à Loonext. Il répond ` +
            "d’habitude en un jour ouvrable ou deux. D’ici là, votre numéro fonctionne comme avant.",
          `Suivre le transfert : ${numbersPage(env)}`,
        ],
      });
};

export const portFocConfirmedCopy = (e164: string, day: string | null, env: Env): WriteEmail => {
  const number = formatNanpNumber(e164);
  const [on, le] = [dayOfMove("en", day), dayOfMove("fr-CA", day)];
  return inBothLanguages({
    en: [
      on ? `Your number moves on ${on}` : "Your number moves to Loonext soon",
      on
        ? `${number} moves to Loonext on ${on}. It works as before until then, and we'll write when it has moved.`
        : `Your carrier confirmed the transfer of ${number}. It works as before until ` +
          "it moves, and we'll write when it has.",
      `Track the transfer: ${numbersPage(env)}`,
    ],
    "fr-CA": [
      le ? `Votre numéro arrive le ${le}` : "Votre numéro passera bientôt à Loonext",
      le
        ? `Le ${number} passe à Loonext le ${le}. D’ici là, il fonctionne comme avant, et nous vous ` +
          "écrirons quand il sera transféré."
        : `Votre fournisseur a confirmé le transfert du ${number}. Jusqu’au transfert, il ` +
          "fonctionne comme avant, et nous vous écrirons quand il sera transféré.",
      `Suivre le transfert : ${numbersPage(env)}`,
    ],
  });
};

export const portExceptionCopy = (e164: string, reason: string, env: Env): WriteEmail => {
  const number = formatNanpNumber(e164);
  return inBothLanguages({
    en: [
      "Your number transfer needs a quick fix",
      `Your carrier turned down the transfer of ${number}. Sending it again is free.`,
      ...whatToMend("port", "en", reason),
      `Correct the transfer: ${numbersPage(env)}`,
    ],
    "fr-CA": [
      "Le transfert de votre numéro est à corriger",
      `Votre fournisseur a refusé le transfert du ${number}. Vous pouvez renvoyer la demande sans frais.`,
      ...whatToMend("port", "fr-CA", reason),
      `Corriger le transfert : ${numbersPage(env)}`,
    ],
  });
};

export const portMessagingExceptionCopy = (e164: string): WriteEmail => {
  const number = formatNanpNumber(e164);
  return inBothLanguages({
    en: [
      "Your number moved, but texting is taking a little longer",
      `${number} is with Loonext now, but your old provider hasn't let its texting go yet. We're ` +
        "chasing them, and it usually takes a business day or two. You don't need to do anything.",
    ],
    "fr-CA": [
      "Votre numéro est transféré, mais les textos prendront plus de temps",
      `Le ${number} est maintenant chez Loonext, mais votre ancien fournisseur n’a pas ` +
        "encore libéré les textos de ce numéro. Nous le relançons, et cela prend d’habitude un jour ouvrable ou deux. Vous n’avez rien à faire.",
    ],
  });
};

/**
 * The one texting fault after a transfer that only the customer can solve: their old provider
 * still has the number in its campaign. Sent once (`assignmentFailureNotified`).
 */
export const portAssignmentBlockedCopy = (e164: string, env: Env): WriteEmail => {
  const number = formatNanpNumber(e164);
  return inBothLanguages({
    en: [
      "One step left to start texting",
      `${number} is with Loonext now, but your old texting provider still has it ` +
        "registered for texting. Ask them to remove it. We keep trying, and texting starts once they have.",
      `See your numbers: ${numbersPage(env)}`,
    ],
    "fr-CA": [
      "Il reste une étape avant de texter",
      `Le ${number} est maintenant chez Loonext, mais il est encore inscrit chez votre ancien ` +
        "fournisseur de textos. Demandez-lui de retirer ce numéro de son inscription. Nous continuons " +
        "d’essayer, et les textos partiront dès que ce sera fait.",
      `Voir vos numéros : ${numbersPage(env)}`,
    ],
  });
};

export const portCompletedCopy = (e164: string, env: Env): WriteEmail => {
  const number = formatNanpNumber(e164);
  return inBothLanguages({
    en: [
      "Your number is live on Loonext",
      `${number} has moved. You can text and call your customers from it now.`,
      `Open your inbox: ${inboxPage(env)}`,
    ],
    "fr-CA": [
      "Votre numéro est chez Loonext",
      `Le ${number} est transféré. Vous pouvez maintenant texter et appeler vos clients avec ce numéro.`,
      `Ouvrir la boîte de réception : ${inboxPage(env)}`,
    ],
  });
};

/** Sent once after paying, because the papers can only be uploaded then (§3.5). */
export const portDocumentsNeededCopy = (e164: string, env: Env): WriteEmail => {
  const number = formatNanpNumber(e164);
  return inBothLanguages({
    en: [
      "We need two documents to move your number",
      `To move ${number}, we need a signed letter of authorization and a recent bill from your ` +
        "carrier. Your number keeps working during the whole transfer.",
      `Upload the documents: ${numbersPage(env)}`,
    ],
    "fr-CA": [
      "Il nous faut deux documents pour transférer votre numéro",
      `Pour transférer le ${number}, il nous faut une lettre d’autorisation signée et une facture ` +
        "récente de votre fournisseur. Votre numéro continue de fonctionner pendant tout le transfert.",
      `Téléverser les documents : ${numbersPage(env)}`,
    ],
  });
};

/** #319: the transfer stopped and the temporary number didn't. Its owner decides what happens to it. */
export const portBridgeAfterCancelCopy = (attempted: string, temporary: string, env: Env): WriteEmail => {
  const [number, bridge] = [formatNanpNumber(attempted), formatNanpNumber(temporary)];
  return inBothLanguages({
    en: [
      "Your temporary number is still yours",
      `The transfer of ${number} was cancelled. Your temporary number, ${bridge}, still works and ` +
        "counts towards your plan.",
      "Keep it, release it, or start the transfer again.",
      `See your numbers: ${numbersPage(env)}`,
    ],
    "fr-CA": [
      "Vous avez toujours votre numéro temporaire",
      `Le transfert du ${number} est annulé. Votre numéro temporaire, le ${bridge}, fonctionne ` +
        "toujours et compte dans votre forfait.",
      "Gardez-le, libérez-le ou relancez le transfert.",
      `Voir vos numéros : ${numbersPage(env)}`,
    ],
  });
};

/** Once, when the real number arrives. Nothing is released by itself. */
export const portBridgeReleaseNudgeCopy = (ported: string, temporary: string, env: Env): WriteEmail => {
  const [number, bridge] = [formatNanpNumber(ported), formatNanpNumber(temporary)];
  return inBothLanguages({
    en: [
      "You can release your temporary number",
      `${number} has moved to Loonext, so you may not need ${bridge} any more. The temporary ` +
        "number counts towards your plan until you release it, and its conversations stay.",
      `See your numbers: ${numbersPage(env)}`,
    ],
    "fr-CA": [
      "Vous pouvez libérer votre numéro temporaire",
      `Le ${number} est transféré à Loonext, et vous n’avez peut-être plus besoin du ${bridge}. Le ` +
        "numéro temporaire compte dans votre forfait tant que vous ne le libérez pas. Ses conversations restent.",
      `Voir vos numéros : ${numbersPage(env)}`,
    ],
  });
};
