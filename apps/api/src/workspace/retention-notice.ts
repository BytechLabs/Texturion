/**
 * #284 — tell somebody before anything is destroyed.
 *
 * The issue's last scope line is the one that decides this feature's
 * reputation: *"users must never discover retention by losing something."*
 *
 * So the warning ships before the deletion, and reads the SAME function the
 * enforcement job will read. If the notice and the deletion computed the
 * at-risk set separately they would drift, and the drift would be somebody
 * warned about one thing and losing another.
 *
 * ---------------------------------------------------------------------------
 * IT GOES TO THE CUSTOMER, NOT TO OPS.
 *
 * Almost every other alert in this codebase mails the founder, because almost
 * every other alert is about our infrastructure. This one is about the
 * customer's data, on a schedule the customer chose or accepted, and it is
 * useless in an ops mailbox — the only person who can act on it is the one who
 * might want to export first.
 *
 * ONE NOTICE PER WINDOW. Claimed through an insert so a redelivery or a second
 * run cannot mail the same workspace twice; and a workspace that SHORTENS its
 * retention is warned again, because the data now at risk is different data.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { getDb } from "../db";
import { emailReaders, teamReaders } from "../email/readers";
import type { WriteEmail } from "../email/readers";
import type { Env } from "../env";
import { reportHandledFailure } from "../observability/capture";

/** How long before the axe somebody is told. */
const WARN_DAYS = 30;

interface DueRow {
  company_id: string;
  company_name: string | null;
  window_days: number;
  message_count: number;
  oldest_at: string;
}

export function retentionWords(row: DueRow, env: Env): WriteEmail {
  const page = `${env.APP_ORIGIN}/settings/workspace`;
  return (locale) => {
    const french = locale === "fr-CA";
    const language = french ? locale : "en-CA";
    const count = row.message_count.toLocaleString(language);
    const days = row.window_days.toLocaleString(language);
    const years = (row.window_days / 365).toLocaleString(language, { maximumFractionDigits: 1 });
    const oldest = new Date(row.oldest_at).toLocaleDateString(language, { dateStyle: "long", timeZone: "UTC" });
    return french
      ? {
          subject: "Certains de vos plus vieux messages seront effacés le mois prochain",
          text: [
            `Votre espace de travail garde les messages pendant ${days} jours (environ ${years} ans). ` +
              `Dans environ ${WARN_DAYS} jours, les plus vieux commenceront à être effacés : environ ` +
              `${count}, dont le premier date du ${oldest}.`,
            "Si cela vous convient, vous n’avez rien à faire. Pour en garder une copie, exportez vos " +
              "données.",
            `Exporter vos données : ${page}`,
          ].join("\n\n"),
        }
      : {
          subject: "Some of your oldest messages are deleted next month",
          text: [
            `Your workspace keeps messages for ${days} days (about ${years} years). In ` +
              `about ${WARN_DAYS} days the oldest start to be deleted: about ${count}, the first ` +
              `from ${oldest}.`,
            `If that suits you, there is nothing to do. To keep a copy, export your data.`,
            `Export your data: ${page}`,
          ].join("\n\n"),
        };
  };
}

export async function runRetentionNoticeJob(
  env: Env,
  _now: Date = new Date(),
  db: SupabaseClient = getDb(env),
): Promise<number> {
  const { data, error } = await db.rpc("api_retention_due", { p_warn_days: WARN_DAYS });
  if (error) throw new Error(`retention due scan failed: ${error.message}`);

  let sent = 0;
  for (const row of (data ?? []) as DueRow[]) {
    // Claim first. If the insert loses, somebody has already been told about
    // this window and a second email would be worse than none — it reads as a
    // system that has lost track of what it is deleting.
    const { data: claimed, error: claimError } = await db.rpc(
      "api_record_retention_notice",
      {
        p_company_id: row.company_id,
        p_window: row.window_days,
        p_count: Math.min(row.message_count, 2_147_483_647),
      },
    );
    if (claimError) {
      console.error(`retention notice claim failed for ${row.company_id}: ${claimError.message}`);
      continue;
    }
    if (claimed !== true) continue;

    try {
      const readers = await teamReaders(db, row.company_id, "settings.manage");
      if (readers.size === 0) continue;
      await emailReaders(env, readers, retentionWords(row, env));
      sent += 1;
    } catch (error_) {
      // Keep the claim so a retry cannot send a duplicate retention notice.
      void reportHandledFailure(env, "retention-notice", error_, {
        ids: { companyId: row.company_id },
      });
    }
  }

  return sent;
}
