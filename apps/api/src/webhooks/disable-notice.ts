import { resolveLocale, webhookUrlRejectionKey } from "@loonext/shared";
import type { Locale } from "@loonext/shared";

import type { SupabaseClient } from "@supabase/supabase-js";

import { getDb } from "../db";
import { renderEmailHtml } from "../email/html";
import { sendEmail } from "../email/resend";
import type { Env } from "../env";

type PendingDisableNotice = { audit_id: string; company_id: string };

const DISABLE_EMAIL_COPY = {
  en: {
    subject: "Loonext stopped sending to one of your apps",
    refusedAddress: (host: string) => `We can't send to the address of one of your connections, so we stopped: ${host}`,
    otherPort: "The address can't include a port number, like :8443. Change it to a standard https address and we'll start sending again.",
    changeAddress: "Change the address and we'll start sending again.",
    body: "One of your connections kept refusing what we sent, and nothing got through for six hours, so we stopped. Everything since then has been missed. Change its address, or turn it back on once the other app works again.",
  },
  "fr-CA": {
    subject: "Loonext a arrêté d’envoyer à l’une de vos applications",
    refusedAddress: (host: string) => `Nous ne pouvons pas envoyer à l’adresse de l’une de vos connexions, alors nous avons arrêté : ${host}`,
    otherPort: "L’adresse ne peut pas contenir de numéro de port, comme :8443. Remplacez-la par une adresse https standard et nous recommencerons à envoyer.",
    changeAddress: "Changez l’adresse et nous recommencerons à envoyer.",
    body: "L’une de vos connexions refusait nos envois et rien n’est passé pendant six heures, alors nous avons arrêté. Tout ce qui a suivi a été manqué. Changez son adresse, ou réactivez-la quand l’autre application fonctionnera de nouveau.",
  },
} as const;

/** What the email says: the address was refused by a rule, or it stopped answering. */
async function noticeBody(db: SupabaseClient, notice: PendingDisableNotice, locale: Locale): Promise<string> {
  const { data, error } = await db.from("audit_log").select("after")
    .eq("company_id", notice.company_id).eq("id", notice.audit_id).maybeSingle();
  if (error) throw new Error(`webhook notice reason lookup failed: ${error.code}`);
  const { reason, url } = (data?.after ?? {}) as { reason?: string; url?: string };
  const copy = DISABLE_EMAIL_COPY[locale];
  if (!reason || !url) return copy.body;
  const fix = reason === webhookUrlRejectionKey("other-port") ? copy.otherPort : copy.changeAddress;
  return `${copy.refusedAddress(new URL(url).host)}\n\n${fix}`;
}

async function sendDisableNotice(
  db: SupabaseClient,
  env: Env,
  notice: PendingDisableNotice,
): Promise<void> {
  const { data: company, error: companyError } = await db
    .from("companies")
    .select("owner_user_id,locale")
    .eq("id", notice.company_id)
    .is("deleted_at", null)
    .maybeSingle();
  if (companyError) throw new Error(`webhook notice workspace lookup failed: ${companyError.code}`);
  if (company) {
    const { data, error } = await db.auth.admin.getUserById(company.owner_user_id);
    if (error) throw new Error(`webhook notice owner lookup failed: ${error.code}`);
    const to = data.user?.email;
    if (to) {
      const locale = resolveLocale(null, company.locale);
      const { subject } = DISABLE_EMAIL_COPY[locale];
      const body = await noticeBody(db, notice, locale);
      const text = `${body}\n\n${env.APP_ORIGIN}/settings/webhooks`;
      try {
        await sendEmail(env, {
          to,
          subject,
          text,
          html: renderEmailHtml(text, locale),
          locale,
          idempotencyKey: `webhook-disabled:${notice.audit_id}`,
        });
      } catch {
        throw new Error(`could not send webhook disable email for audit ${notice.audit_id}`);
      }
    }
  }

  const { error } = await db.from("webhook_disable_emails").delete()
    .eq("company_id", notice.company_id).eq("audit_id", notice.audit_id);
  if (error) throw new Error(`webhook notice completion failed: ${error.code}`);
}

export async function runWebhookDisableEmails(
  env: Env,
  now: Date = new Date(),
  db: SupabaseClient = getDb(env),
): Promise<number> {
  const { data, error } = await db.rpc("api_claim_webhook_disable_emails");
  if (error) throw new Error(`webhook notice claim failed: ${error.code}`);

  const failures: unknown[] = [];
  const notices = (data ?? []) as PendingDisableNotice[];
  for (const notice of notices) {
    try {
      await sendDisableNotice(db, env, notice);
    } catch (error_) {
      failures.push(error_);
    }
  }

  // Retrying outside Resend's idempotency window could send a second email.
  const cutoff = new Date(now.getTime() - 23 * 60 * 60 * 1000).toISOString();
  const expired = await db.from("webhook_disable_emails").delete({ count: "exact" }).lte("created_at", cutoff);
  if (expired.error) failures.push(new Error(`webhook notice expiration failed: ${expired.error.code}`));
  if (expired.count) failures.push(new Error(`${expired.count} webhook disable email(s) expired`));
  if (failures.length > 0) throw new AggregateError(failures, "webhook disable email job failed");
  return notices.length;
}
