/** The push beside each email about a number, to the people who can do something about it. */
import type { SupabaseClient } from "@supabase/supabase-js";

import { pushConsequentialNotice } from "../billing/consequential-push";
import type { Env } from "../env";
import { numberNoticeWords } from "./number-notice-copy";
import type { NumberNoticeKind } from "./number-notice-copy";

/** Never throws: the change has already happened, and the email has gone. */
export async function pushNumberNotice(
  env: Env,
  db: SupabaseClient,
  notice: { companyId: string; kind: NumberNoticeKind; number?: string; day?: string | null },
): Promise<void> {
  const { companyId, kind, number, day } = notice;
  await pushConsequentialNotice(env, db, {
    companyId,
    capability: "numbers.manage",
    title: (locale) => numberNoticeWords(locale, kind, number, day).title,
    body: (locale) => numberNoticeWords(locale, kind, number, day).body,
    path: kind === "registrationReinstatedPaused" ? "/settings/billing" : "/settings/numbers",
    collapseKey: `number-notice:${kind}:${number ?? companyId}`,
  });
}
