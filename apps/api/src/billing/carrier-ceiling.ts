/**
 * #457 — warn before the carrier ceiling, not after.
 *
 * D59 shipped the ceilings and `approachingCarrierCeiling(sentToday, useCase)`
 * with the same 80% fraction every other alert arm uses. Nothing called it,
 * because nothing counted a tenant's sends for a calendar day — every metric
 * we had was per-billing-period or point-in-time.
 *
 * ---------------------------------------------------------------------------
 * WHY THIS ONE CANNOT BE FIXED BY PAYING US MORE.
 *
 * Every other cap in this product is ours: an overage cap, a storage figure, a
 * plan limit. A customer near one of those can act, and usually the action is
 * a click. This ceiling is the carrier's — 2,000 messages a day to T-Mobile on
 * LOW_VOLUME, 1,000 for a sole proprietor — and **neither can be raised by
 * vetting**. The only way up is a fresh registration taking days.
 *
 * So the warning is not a prompt to upgrade. It is the only chance to *spread
 * the batch over two days* instead of discovering the ceiling when sends start
 * failing, with no remedy for the rest of the week.
 *
 * Per D59 this is reachable only by a large single-day batch, so the
 * population is small. It is also, precisely, the growing crews with the most
 * traffic and the most to lose.
 */
import { approachingCarrierCeiling, dailyCeiling, zonedToInstant } from "@loonext/shared";
import type { TenDlcUseCase } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

import { getDb } from "../db";
import { emailReaders, teamReaders } from "../email/readers";
import type { WriteEmail } from "../email/readers";
import { wallClock } from "../tasks/planner";
import type { Env } from "../env";
import { captureException, reportHandledFailure } from "../observability/capture";
import { sendLedgered, usageAlertLedger } from "./send-ledgered";

interface DailyRow {
  company_id: string;
  use_case: string;
  sent_today: number;
}

/**
 * The day the carriers count, from midnight to midnight Pacific time, wherever the crew is.
 * T-Mobile sets this limit (Twilio's error 30027 and Bandwidth's article 12823101, read on
 * 2 January 2027). Counted from midnight UTC, every afternoon in Vancouver began at zero again.
 */
function carrierDayStart(now: Date): Date {
  const { date } = wallClock(now.getTime(), CARRIER_ZONE);
  const [y, m, d] = date.split("-").map(Number);
  return new Date(zonedToInstant({ y, m, d }, { h: 0, mi: 0 }, CARRIER_ZONE));
}

const CARRIER_ZONE = "America/Los_Angeles";

export const nearCeilingWords = (sent: number, ceiling: number): WriteEmail => (locale) => {
  const [sentToday, aDay] = [sent, ceiling].map((count) =>
    count.toLocaleString(locale === "fr-CA" ? "fr-CA" : "en-CA"),
  );
  return locale === "fr-CA"
    ? {
        subject: "Vous approchez de la limite de textos par jour des fournisseurs",
        text: [
          `Vous avez envoyé environ ${sentToday} textos aujourd’hui. Les fournisseurs en acceptent ${aDay} ` +
            "par jour de votre entreprise.",
          "Gardez le reste pour demain, et tous vos textos arriveront. Au-delà de la limite, " +
            "les textos échouent jusqu’à minuit, heure du Pacifique.",
          "Cette limite vient des fournisseurs, et nous ne pouvons pas l’augmenter.",
        ].join("\n\n"),
      }
    : {
        subject: "You're close to the daily texting limit the carriers set",
        text: [
          `You have sent about ${sentToday} texts today. The carriers accept ${aDay} a day from your business.`,
          "Send the rest tomorrow and every text gets through. Past the limit, texts fail until midnight Pacific time.",
          "The limit is the carriers' own, and we can't raise it.",
        ].join("\n\n"),
      };
};

export async function runCarrierCeilingJob(
  env: Env,
  now: Date = new Date(),
  db: SupabaseClient = getDb(env),
): Promise<number> {
  const { data, error } = await db.rpc("api_daily_outbound", {
    p_since: carrierDayStart(now).toISOString(),
  });
  if (error) throw new Error(`daily outbound scan failed: ${error.message}`);

  const dayStart = carrierDayStart(now).toISOString();
  let warned = 0;
  for (const row of (data ?? []) as DailyRow[]) {
    const useCase = row.use_case as TenDlcUseCase;
    if (!approachingCarrierCeiling(row.sent_today, useCase)) continue;

    const ceiling = dailyCeiling(useCase);
    try {
      const delivered = await sendLedgered({
        ...usageAlertLedger(db, {
          company_id: row.company_id,
          period_start: dayStart,
          metric: "carrier_daily",
          threshold: 80,
        }),
        send: async () => {
          const readers = await teamReaders(db, row.company_id, "billing.manage");
          if (readers.size === 0) {
            void captureException(env, "No billing contacts for carrier ceiling", {
              source: "cron",
              company_id: row.company_id,
            });
            return false;
          }
          return emailReaders(env, readers, nearCeilingWords(row.sent_today, ceiling), {
            idempotencyKey: `carrier-ceiling:${row.company_id}:${dayStart}`,
          });
        },
      });
      if (delivered) warned += 1;
    } catch (error_) {
      // One tenant's bad address must not stop the rest being warned, and the
      // window this alert is useful in is measured in hours.
      void reportHandledFailure(env, "carrier-ceiling-send", error_, {
        ids: { companyId: row.company_id },
      });
    }
  }

  return warned;
}
