import { formatResponseTime } from "@loonext/shared";
import type { MissedCallerTotals } from "@loonext/shared";

import { emailLedger, sendLedgered } from "../billing/send-ledgered";
import { getDb } from "../db";
import { readerOf, sendWords } from "../email/readers";
import type { Reader, WriteEmail } from "../email/readers";
import type { Env } from "../env";
import { captureException } from "../observability/capture";
import { loadResponseBaseline } from "./response-baseline";

/**
 * #482 / #239 — the monthly recap the owner actually reads.
 *
 * The arc is the most repeatable thing this product knows about itself: how
 * fast a crew answers a new customer, and whether that is moving. An owner who
 * only sees it when they open the app sees it less often than they should.
 *
 * # What makes this different from another view of the same data
 *
 * It is a SEND. That means its own copy, its own opt-out, and its own cost
 * centre, and each of those is a way to get it wrong that a screen does not
 * have.
 *
 * # The three guards, and why each exists
 *
 * A recap needs a baseline and a current window that starts after it closes.
 *
 * BOTH DIRECTIONS. A crew that got slower still gets told. The panel does not
 * hide the wrong direction and neither does this; a recap that only ever
 * congratulates is an advertisement, and people stop reading advertisements.
 *
 * CAPPED BEFORE IT IS PROMPTED. Email costs money per send, and this one goes
 * to every eligible workspace at once — the shape most likely to surprise
 * somebody with a bill. `MAX_RECAPS_PER_RUN` bounds one run; past it the rest
 * are deferred. The next two days retry the same monthly delivery keys.
 *
 * # Who gets it
 *
 * The owner, and only the owner. It is a business-shape number rather than an
 * operational one — a tech answering texts cannot act on a monthly median, and
 * the person who can is the one deciding whether to hire.
 *
 * Filtered on `notification_prefs.email_enabled`, which is the opt-out this
 * product already has. Inventing a second unsubscribe would mean an owner who
 * turned email off still hearing from us, which is the only outcome that
 * matters here.
 */

/** The window each recap covers. */
export const RECAP_WINDOW_DAYS = 30;

/**
 * How many recaps one run may send.
 *
 * Chosen to be well above today's tenant count and well below anything that
 * could surprise us: a run that wants to exceed it says so in the logs, which
 * is the alert-before-the-cap shape the rest of this product uses. Whatever is
 * skipped is not lost — the next month's run sees the same workspaces.
 */
export const MAX_RECAPS_PER_RUN = 500;

/**
 * A median has to move by more than this to be called a change.
 *
 * Without it, a workspace whose median wobbled by two seconds would be told it
 * had "improved", which is noise dressed as an insight and the fastest way to
 * teach somebody that this email means nothing. Ten percent is the smallest
 * move a person would recognise as real on a number like this.
 */
export const MEANINGFUL_CHANGE_RATIO = 0.1;

interface RecapStats {
  leads: number;
  answered: number;
  unanswered: number;
  missed_callers?: MissedCallerTotals;
  median_seconds: number | null;
}

export type RecapDirection = "faster" | "slower" | "steady";

/** Which way it moved, if it moved at all. Pure — tested directly. */
export function recapDirection(
  current: number | null,
  baseline: number | null,
): RecapDirection | null {
  // No arc to draw. The caller does not send at all in this case; returning
  // null rather than "steady" keeps "we have nothing to say" distinct from
  // "nothing changed", which are different emails.
  if (current === null || baseline === null || baseline <= 0) return null;
  const delta = baseline - current;
  if (Math.abs(delta) < baseline * MEANINGFUL_CHANGE_RATIO) return "steady";
  return delta > 0 ? "faster" : "slower";
}

const FRENCH_UNITS = { day: "jour", hour: "h", minute: "min", second: "s" };

const inFrench: Parameters<typeof formatResponseTime>[1] = (unit, count) =>
  `${count} ${FRENCH_UNITS[unit]}${unit === "day" && count > 1 ? "s" : ""}`;

/**
 * The whole email. Pure, so that a test can hold it to saying a slower month as plainly as a
 * faster one.
 */
export function recapWords(input: {
  companyName: string;
  current: RecapStats;
  baselineMedian: number | null;
  /** Where they are named, and where the calls are. */
  appOrigin: string;
  /** Where it is turned off. */
  settingsUrl: string;
}): WriteEmail {
  const { companyName, current, baselineMedian, appOrigin, settingsUrl } = input;
  const direction = recapDirection(current.median_seconds, baselineMedian);
  // A workspace can improve this by ignoring more customers, so those are always named.
  const { unanswered, leads } = current;
  const missed = current.missed_callers?.total ? current.missed_callers : null;
  // One button, to the people it is about.
  const [whoUrl, callsUrl] = [`${appOrigin}/for-you?panel=response_time`, `${appOrigin}/calls?outcome=missed`];
  const callsToReturn = unanswered === 0 && missed !== null && missed.unreached > 0;

  return (locale) => {
    if (locale === "fr-CA") {
      const first = formatResponseTime(baselineMedian, inFrench);
      const arc = {
        faster: `C’est plus rapide qu’à vos débuts (${first}).`,
        slower: `C’est plus lent qu’à vos débuts (${first}).`,
        steady: "C’est à peu près comme à vos débuts.",
      }[direction ?? "steady"];
      return {
        subject: `${companyName} : votre temps de réponse ce mois-ci`,
        text: [
          `Ces ${RECAP_WINDOW_DAYS} derniers jours, ${companyName} a répondu aux nouveaux clients en ` +
            `${formatResponseTime(current.median_seconds, inFrench)} en moyenne. ${arc}`,
          missed &&
            `Appels manqués : ${missed.total} ${missed.total === 1 ? "personne" : "personnes"}, dont ` +
              `${missed.reached} à qui vous avez répondu et ${missed.unreached} qui ` +
              `${missed.unreached === 1 ? "attend" : "attendent"} encore.`,
          unanswered > 0 &&
            (unanswered === 1
              ? `1 nouveau client sur ${leads} n’a pas eu de réponse.`
              : `${unanswered} nouveaux clients sur ${leads} n’ont pas eu de réponse.`),
          unanswered > 0 && `${unanswered === 1 ? "Voir qui c’est" : "Voir qui ils sont"} : ${whoUrl}`,
          callsToReturn && `Ouvrir les appels manqués : ${callsUrl}`,
          `Pour ne plus recevoir ce courriel, désactivez-le dans Paramètres : ${settingsUrl}`,
        ].filter(Boolean).join("\n\n"),
      };
    }
    const first = formatResponseTime(baselineMedian);
    const arc = {
      faster: `That is faster than when you started (${first}).`,
      slower: `That is slower than when you started (${first}).`,
      steady: "That is about the same as when you started.",
    }[direction ?? "steady"];
    return {
      subject: `${companyName}: how fast you answered this month`,
      text: [
        `${companyName} answered a new customer in ${formatResponseTime(current.median_seconds)} on ` +
          `average over the last ${RECAP_WINDOW_DAYS} days. ${arc}`,
        missed &&
          `${missed.total} ${missed.total === 1 ? "missed caller" : "missed callers"}, ` +
            `${missed.reached} reached and ${missed.unreached} still waiting for a call or text back.`,
        unanswered > 0 &&
          `${unanswered} of ${leads} new customer${leads === 1 ? "" : "s"} never got an answer.`,
        unanswered > 0 && `See who ${unanswered === 1 ? "it is" : "they are"}: ${whoUrl}`,
        callsToReturn && `Open missed calls: ${callsUrl}`,
        `To stop these emails, turn them off in Settings: ${settingsUrl}`,
      ].filter(Boolean).join("\n\n"),
    };
  };
}

/**
 * Send one month's recap to every workspace that has an arc worth reporting.
 *
 * Never throws for one workspace's sake: a company whose stats fail is skipped
 * and the run continues. A monthly job that dies on its ninth tenant has sent
 * eight recaps and hidden the reason.
 */
export async function runResponseTimeRecapJob(
  env: Env,
  now: Date = new Date(),
): Promise<void> {
  const db = getDb(env);
  const until = now;
  const since = new Date(
    now.getTime() - RECAP_WINDOW_DAYS * 24 * 60 * 60 * 1000,
  );

  const { data: companies, error } = await db
    .from("companies")
    .select("id,name")
    .eq("subscription_status", "active")
    .not("plan", "is", null)
    .is("deleted_at", null)
    .is("locked_at", null)
    // A stable order, so a run that stops at the ceiling picks up where the
    // last one left off instead of re-reading the same first workspaces.
    .order("id");
  if (error) throw new Error(`recap company list failed: ${error.message}`);

  let sent = 0;
  const delivery = { attempted: 0 };
  let skippedForCap = 0;

  for (const row of (companies ?? []) as {
    id: string;
    name: string;
  }[]) {
    if (delivery.attempted >= MAX_RECAPS_PER_RUN) {
      skippedForCap += 1;
      continue;
    }

    try {
      const first = await loadResponseBaseline(db, row.id, now);
      if (!("baseline" in first) || new Date(first.baseline.until) > since) continue;
      const current = await stats(db, row.id, since, until);
      if (!current || recapDirection(current.median_seconds, first.baseline.median_seconds) === null) continue;

      const owner = await ownerReader(db, row.id);
      if (!owner) continue;
      const key = `response_recap:${now.toISOString().slice(0, 7)}`;
      const delivered = await sendLedgered({
        ...emailLedger(db, row.id, key),
        send: async () => {
          delivery.attempted += 1;
          const result = await sendWords(
            env,
            [owner.email],
            owner.locale,
            recapWords({
              companyName: row.name,
              current,
              baselineMedian: first.baseline.median_seconds,
              appOrigin: env.APP_ORIGIN,
              settingsUrl: `${env.APP_ORIGIN}/settings/notifications`,
            }),
            { idempotencyKey: `${row.id}:${key}` },
          );
          return result.id !== null;
        },
      });
      if (delivered) sent += 1;
    } catch (recapError) {
      void captureException(env, recapError, { source: "cron", company_id: row.id });
    }
  }

  if (skippedForCap > 0) {
    console.warn(
      `response-time recap: sent ${sent} from ${delivery.attempted} attempts (the per-run ceiling of ` +
        `${MAX_RECAPS_PER_RUN}); ${skippedForCap} workspaces were deferred.`,
    );
  }
}

/** The same RPC the panel reads, so the two can never disagree. */
async function stats(
  db: ReturnType<typeof getDb>,
  companyId: string,
  from: Date,
  to: Date,
): Promise<RecapStats | null> {
  const { data, error } = await db.rpc("api_response_time_stats", {
    p_company_id: companyId,
    p_since: from.toISOString(),
    p_until: to.toISOString(),
    p_max_rows: 5000,
    /**
     * #581/#106 — null, and stated rather than omitted.
     *
     * This recap is addressed to the OWNER (see `recipient` below), and
     * `resolveNumberAccess` short-circuits owners and admins to unrestricted, so
     * resolving it here would compute null and cost a query to do it. Null is the
     * right answer.
     *
     * Written out anyway because the roster in
     * `auth/number-access-surfaces.test.ts` requires every call site of a
     * filtered RPC to name this parameter — the omission and the decision look
     * identical in a diff otherwise, and a defaulted parameter filters against
     * null perfectly happily while hiding nothing. If this recap is ever
     * addressed to anybody but the owner, this line is the one to change.
     */
    p_hidden_number_ids: null,
  });
  if (error) return null;
  return data as RecapStats;
}

/** The owner, unless they have turned email off. */
async function ownerReader(
  db: ReturnType<typeof getDb>,
  companyId: string,
): Promise<Reader | null> {
  const { data: members, error } = await db
    .from("company_members")
    .select("company_id,user_id")
    .eq("company_id", companyId)
    .eq("role", "owner")
    .is("deactivated_at", null)
    .limit(1);
  if (error || !members?.length) return null;
  const [owner] = members;

  const { data: prefs } = await db
    .from("notification_prefs")
    .select("email_enabled")
    .eq("company_id", companyId)
    .eq("user_id", owner.user_id)
    .limit(1);
  // Absent prefs mean the default, which is on — the column defaults true and
  // a row is only written when somebody changes something.
  if (prefs?.length && (prefs[0]).email_enabled === false) {
    return null;
  }

  return readerOf(db, owner.user_id);
}
