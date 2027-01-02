/**
 * #401 — the daily notification budget, said honestly, per channel.
 *
 * #343 split one budget into two: a metered EMAIL ceiling (100/day on starter,
 * 250 on pro) and a much higher PUSH one (2000/5000) that exists only as a
 * runaway guard, because push costs us nothing. The threading RPC has reported
 * both ladders ever since, in `notification_alerts`.
 *
 * The alerting layer was never moved across, and it left two faults that only
 * show up on the day they matter most — the freeze, the heat wave, the storm
 * that #401 is written about:
 *
 * **A push crossing was announced to nobody.** The RPC stamps `push_warned_at`
 * and `push_capped_at` under the counter's lock and returns the crossing in
 * `notification_alerts`, which was read nowhere in the repo. Only
 * `notification_alert` — the legacy scalar, set by the EMAIL ladder alone —
 * reached an inbox. So the channel that keeps working after email caps could
 * itself stop, and the crew simply stopped being buzzed. #401 names that exact
 * ending: *"their phone simply stops buzzing on the busiest day of their year"*.
 *
 * **And the email alert told them something false.** Its copy said *"Email and
 * push alerts for new texts are paused"* — written when there was one budget,
 * left behind when there were two. At the email ceiling push is fine and keeps
 * delivering for another 1,900 claims. An owner who believes that sentence
 * stops trusting their phone on the busiest day of their year, which is a
 * worse outcome than the cap itself and one we caused.
 *
 * ---------------------------------------------------------------------------
 * WHAT THE COPY HAS TO DO (#401 ask 3).
 *
 * *"At 80% on a freeze day, 'you are approaching your notification limit' is
 * alarming and unactionable. What the owner needs is that the messages are
 * still arriving and still in the inbox — the alerts stop, the texts do not."*
 *
 * So every message here states, in this order: which channel, what still works,
 * and where to look. The two are never described together again, because they
 * pause at very different heights and conflating them is what made the old copy
 * wrong.
 *
 * **A spike is also a signal (#401 ask 4).** A workspace crossing 80% is having
 * its best day, so the warnings offer to raise the ceiling rather than only
 * warning. That is a real offer: the limits are ops-overridable per company via
 * `companies.notify_email_limit` / `notify_push_limit`, a column write rather
 * than a deploy. It is deliberately not a plan pitch — this is a transactional
 * email arriving mid-emergency.
 */

import { letter } from "../email/readers";
import type { EmailWords, WriteEmail } from "../email/readers";

/** One 80%/100% crossing the threading RPC reported, for one channel. */
export interface BudgetCrossing {
  channel: "email" | "push";
  threshold: 80 | 100;
}

/** Only the fields of the RPC result this reads. */
export interface BudgetAlertSource {
  notification_alert?: number | null;
  notification_alerts?: { channel?: unknown; threshold?: unknown }[] | null;
}

/**
 * Every crossing this claim reported.
 *
 * Prefers the per-channel array. Falls back to the legacy scalar as an EMAIL
 * crossing, which is exactly what it has always meant — a Worker running against
 * an older database mid-deploy keeps its current behaviour rather than going
 * silent, and the SQL comment pins that reading: *"legacy scalar: the EMAIL
 * crossing, for back-compat"*.
 *
 * Defensive about the array's shape on purpose: this runs inside the inbound
 * webhook, and a surprising payload must not throw where a customer's text is
 * being threaded.
 */
export function budgetCrossings(source: BudgetAlertSource): BudgetCrossing[] {
  const raw = source.notification_alerts;
  if (Array.isArray(raw)) {
    const crossings: BudgetCrossing[] = [];
    for (const entry of raw) {
      const channel = entry?.channel;
      const threshold = entry?.threshold;
      if (
        (channel === "email" || channel === "push") &&
        (threshold === 80 || threshold === 100)
      ) {
        crossings.push({ channel, threshold });
      }
    }
    return crossings;
  }
  const legacy = source.notification_alert;
  if (legacy === 80 || legacy === 100) {
    return [{ channel: "email", threshold: legacy }];
  }
  return [];
}

export interface BudgetCopyArgs {
  companyName: string;
  channel: "email" | "push";
  threshold: 80 | 100;
  /** The ceiling actually in force — per plan, or this company's override. */
  limit: number;
  inboxUrl: string;
}

/**
 * What the owner and admins are told: which alerts, what still works, and where to look.
 *
 * The limit is quoted, because it is the thing to argue with when they reply asking for more.
 * "Midnight" is theirs: the day ends where the business is (#343).
 */
export const budgetAlertCopy = (args: BudgetCopyArgs): WriteEmail => (locale) =>
  locale === "fr-CA" ? french(args) : english(args);

function english({ companyName, channel, threshold, limit, inboxUrl }: BudgetCopyArgs): EmailWords {
  const busy = `${companyName} is having an unusually busy day for new texts.`;
  const inboxHolds = "Every text still lands in your Loonext inbox. Only the alerts have a limit.";
  const spam = "If you didn't expect this many texts, look for spam in the inbox.";
  const raiseIt = "If days like this are normal for you, reply to this email and we will raise your limit.";
  const inbox = `Open your inbox: ${inboxUrl}`;

  if (channel === "email") {
    return threshold === 80
      ? {
          subject: `${companyName} is nearing today's email alert limit`,
          text: letter(
            `${busy} You have used about 80% of today's ${limit} email alerts.`,
            "If it keeps up, email alerts pause until midnight. Your team's phones keep buzzing, " +
              "because those alerts have a much higher limit of their own.",
            inboxHolds,
            `${spam} ${raiseIt}`,
            inbox,
          ),
        }
      : {
          subject: `${companyName} has reached today's email alert limit`,
          text: letter(
            `${busy} You have used all ${limit} of today's email alerts, so email alerts are paused until midnight.`,
            "Your team's phones are still buzzing for new texts. Those alerts have a much higher limit of their own.",
            inboxHolds,
            inbox,
          ),
        };
  }
  return threshold === 80
    ? {
        subject: `${companyName} is nearing today's push alert limit`,
        text: letter(
          `${busy} You have used about 80% of today's ${limit} push alerts.`,
          "If it keeps up, your team's phones stop buzzing for new texts until midnight. If they " +
            "do go quiet, work from the inbox for the rest of the day.",
          inboxHolds,
          `${spam} ${raiseIt}`,
          inbox,
        ),
      }
    : {
        subject: `${companyName}'s phones have stopped buzzing for new texts today`,
        text: letter(
          `${busy} You have used all ${limit} of today's push alerts, so push alerts for new texts are paused until midnight.`,
          "Every text still lands in your Loonext inbox, so work from there for the rest of today.",
          `${spam} ${raiseIt}`,
          inbox,
        ),
      };
}

function french({ companyName, channel, threshold, limit, inboxUrl }: BudgetCopyArgs): EmailWords {
  const busy = `${companyName} reçoit beaucoup plus de nouveaux textos que d’habitude aujourd’hui.`;
  const inboxHolds =
    "Tous les textos arrivent toujours dans votre boîte de réception Loonext. Seules les alertes ont une limite.";
  const spam = "Si vous n’attendiez pas autant de textos, vérifiez s’il y a des textos indésirables dans la boîte de réception.";
  const raiseIt =
    "Si de telles journées sont normales pour vous, répondez à ce courriel et nous augmenterons votre limite.";
  const inbox = `Ouvrir la boîte de réception : ${inboxUrl}`;

  if (channel === "email") {
    return threshold === 80
      ? {
          subject: `${companyName} approche de la limite d’alertes par courriel d’aujourd’hui`,
          text: letter(
            `${busy} Vous avez utilisé environ 80 % des ${limit} alertes par courriel permises aujourd’hui.`,
            "Si cela continue, les alertes par courriel s’arrêteront jusqu’à minuit. Les téléphones de " +
              "votre équipe continueront de vibrer, car leurs alertes ont leur propre limite, bien plus haute.",
            inboxHolds,
            `${spam} ${raiseIt}`,
            inbox,
          ),
        }
      : {
          subject: `${companyName} a atteint la limite d’alertes par courriel d’aujourd’hui`,
          text: letter(
            `${busy} Vous avez utilisé les ${limit} alertes par courriel permises aujourd’hui. Elles sont ` +
              "donc arrêtées jusqu’à minuit.",
            "Les téléphones de votre équipe vibrent toujours pour les nouveaux textos. Leurs alertes " +
              "ont leur propre limite, bien plus haute.",
            inboxHolds,
            inbox,
          ),
        };
  }
  return threshold === 80
    ? {
        subject: `${companyName} approche de la limite d’alertes d’aujourd’hui sur les téléphones`,
        text: letter(
          `${busy} Vous avez utilisé environ 80 % des ${limit} alertes permises aujourd’hui sur les téléphones.`,
          "Si cela continue, les téléphones de votre équipe ne vibreront plus pour les nouveaux textos " +
            "jusqu’à minuit. Si cela arrive, travaillez dans la boîte de réception le reste de la journée.",
          inboxHolds,
          `${spam} ${raiseIt}`,
          inbox,
        ),
      }
    : {
        subject: `Les téléphones de ${companyName} ne vibrent plus pour les nouveaux textos aujourd’hui`,
        text: letter(
          `${busy} Vous avez utilisé les ${limit} alertes permises aujourd’hui sur les téléphones. Elles ` +
            "sont donc arrêtées jusqu’à minuit.",
          "Tous les textos arrivent toujours dans votre boîte de réception Loonext. Travaillez-y le " +
            "reste de la journée.",
          `${spam} ${raiseIt}`,
          inbox,
        ),
      };
}
