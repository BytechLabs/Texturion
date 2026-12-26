import type { Locale } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

import { billingRecipientsByLocale } from "../billing/recipients";
import { renderEmailHtml } from "../email/html";
import { sendEmail } from "../email/resend";
import type { Env } from "../env";
import { reportHandledFailure } from "../observability/capture";

export function widgetBudgetCopy(
  companyName: string,
  codes: number,
  appOrigin: string,
  locale: Locale,
): { subject: string; text: string } {
  const settings = `${appOrigin}/settings/numbers`;
  if (locale === "fr-CA") {
    return {
      subject: `${companyName} : le bouton de votre site est en pause pour aujourd'hui`,
      text:
        `Bonjour,\n\nLe bouton « Écrivez-nous » de votre site a envoyé ses ${codes} codes de la journée, ` +
        `et personne n'a terminé son message. Cela ressemble davantage à des demandes automatisées qu'à des clients.\n\n` +
        `Le bouton recommence à fonctionner demain. D'ici là, vos clients peuvent vous appeler ou vous texter directement, ` +
        `et vos autres textos ne sont pas touchés.\n\n` +
        `Si cela se reproduit, ouvrez les réglages des numéros, choisissez « Remplacer la clé » et collez le nouveau code sur votre site : ${settings}\n\nLoonext`,
    };
  }
  return {
    subject: `${companyName}: your website button is paused for today`,
    text:
      `Hi,\n\nThe Text us button on your website sent all ${codes} of today's codes, ` +
      `and nobody finished their message. That looks more like automated requests than customers.\n\n` +
      `The button works again tomorrow. Until then customers can still call or text you directly, ` +
      `and your other texts are not affected.\n\n` +
      `If it happens again, open your number settings, choose "Replace the key" and paste the new code on your site: ${settings}\n\nLoonext`,
  };
}

/** Never throws: it runs after the visitor has their answer. */
export async function sendWidgetBudgetNotice(
  env: Env,
  db: SupabaseClient,
  companyId: string,
  codes: number,
): Promise<void> {
  try {
    const { data: company, error } = await db
      .from("companies")
      .select("name,locale")
      .eq("id", companyId)
      .single();
    if (error) throw new Error(`widget notice company lookup failed: ${error.message}`);
    const day = new Date().toISOString().slice(0, 10);
    const groups = await billingRecipientsByLocale(db, companyId, company.locale);
    for (const [locale, to] of groups) {
      const { subject, text } = widgetBudgetCopy(company.name, codes, env.APP_ORIGIN, locale);
      await sendEmail(env, {
        to,
        subject,
        text,
        html: renderEmailHtml(text, locale),
        locale,
        idempotencyKey: `widget-budget:${companyId}:${day}:${locale}`,
      });
    }
  } catch (error) {
    await reportHandledFailure(env, "widget-budget-notice", error, { ids: { companyId } });
  }
}
