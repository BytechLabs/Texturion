import { VOICE_OVERAGE_CENTS_PER_MINUTE } from "@loonext/shared";

import {
  LegalLink,
  LegalPage,
  LegalSectionBlock,
} from "@/components/marketing/legal/legal-page";
import { LegalRichText } from "@/components/marketing/legal/legal-rich-text";
import { ExtraNumberPrice, PlanPrice } from "@/components/marketing/pricing/plan-price";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { legalFairUseCopy } from "@/i18n/marketing/legal-fair-use";
import { PLAN_PRICING } from "@/lib/api/types";
import { SUPPORT_EMAIL } from "@/lib/marketing/business";
import { localizedPath } from "@/lib/marketing/translated-pages";

import styles from "./allowances.module.css";

const EN_PATH = "/legal/fair-use";
const FR_PATH = "/fr/utilisation-equitable";

/** Keep the comparison with the policy. Only this page publishes allowances
 * (D34). Minutes match PLAN_VOICE_MINUTES in apps/api/src/billing/plans.ts. */
function Allowances({ locale }: { locale: MarketingLocale }) {
  const copy = legalFairUseCopy(locale);
  const format = new Intl.NumberFormat(locale);
  const cents = (value: number) => format.format(value) + (locale === "fr-CA" ? "\u00A0¢" : "¢");
  const minute = cents(VOICE_OVERAGE_CENTS_PER_MINUTE.usd);
  const { starter, pro } = PLAN_PRICING;
  const rows = [
    [copy.callMinutes, format.format(2500), format.format(6000)],
    [copy.sentTexts, format.format(starter.includedTexts), format.format(pro.includedTexts)],
    [copy.extraMinute, minute, minute],
    [copy.extraText, cents(starter.overageCentsPerText), cents(pro.overageCentsPerText)],
  ];

  return (
    <div id="allowances" className={styles.summary}>
      <table aria-label={copy.sectionIncluded}>
        <thead>
          <tr>
            <th scope="col">{copy.perMonth}</th>
            <th scope="col">Starter</th>
            <th scope="col">Pro</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, base, plus]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td>{base}</td>
              <td>{plus}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>{copy.summary}</p>
    </div>
  );
}

export function FairUsePageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = legalFairUseCopy(locale);
  const french = locale === "fr-CA";
  const sections = [
    { id: "why", number: "1", heading: copy.sectionWhy },
    { id: "included", number: "2", heading: copy.sectionIncluded },
    { id: "overage", number: "3", heading: copy.sectionOverage },
    { id: "carrier-limits", number: "4", heading: copy.sectionCarrierLimits },
    { id: "what-for", number: "5", heading: copy.sectionWhatFor },
    { id: "reasonable", number: "6", heading: copy.sectionReasonable },
    { id: "numbers", number: "7", heading: copy.sectionNumbers },
    { id: "add-ons", number: "8", heading: copy.sectionAddOns },
    { id: "storage", number: "9", heading: copy.sectionStorage },
    { id: "enforcement", number: "10", heading: copy.sectionEnforcement },
    { id: "contact", number: "11", heading: copy.sectionContact },
  ];
  const terms = <LegalLink href={localizedPath("/legal/terms", locale)}>{copy.termsLink}</LegalLink>;
  const aup = <LegalLink href={localizedPath("/legal/aup", locale)}>{copy.aupLink}</LegalLink>;

  return (
    <LegalPage
      title={copy.title}
      summary={<Allowances locale={locale} />}
      lastUpdated={copy.lastUpdated}
      lastUpdatedIso="2026-12-28"
      breadcrumbLabel={copy.breadcrumbLabel}
      path={french ? FR_PATH : EN_PATH}
      sections={sections}
      locale={locale}
    >
      <LegalSectionBlock id="why" number="1" heading={copy.sectionWhy}>
        <p><LegalRichText text={copy.why} slots={{ terms, aup }} /></p>
      </LegalSectionBlock>
      <LegalSectionBlock id="included" number="2" heading={copy.sectionIncluded}>
        <p><LegalRichText text={copy.included} slots={{
          starterPrice: <PlanPrice plan="starter" />,
          proPrice: <PlanPrice plan="pro" />,
          pricing: (
            <LegalLink href={french ? "/fr/tarifs" : "/pricing"}>{copy.pricingLink}</LegalLink>
          ),
        }} /></p>
      </LegalSectionBlock>
      <LegalSectionBlock id="overage" number="3" heading={copy.sectionOverage}>
        <p><LegalRichText text={copy.overage} /></p>
      </LegalSectionBlock>
      <LegalSectionBlock id="carrier-limits" number="4" heading={copy.sectionCarrierLimits}>
        <p><LegalRichText text={copy.carrierOne} /></p>
        <p><LegalRichText text={copy.carrierTwo} /></p>
        <p><LegalRichText text={copy.carrierThree} /></p>
      </LegalSectionBlock>
      <LegalSectionBlock id="what-for" number="5" heading={copy.sectionWhatFor}>
        <p><LegalRichText text={copy.whatFor} slots={{ aup }} /></p>
      </LegalSectionBlock>
      <LegalSectionBlock id="reasonable" number="6" heading={copy.sectionReasonable}>
        <p><LegalRichText text={copy.reasonable} /></p>
      </LegalSectionBlock>
      <LegalSectionBlock id="numbers" number="7" heading={copy.sectionNumbers}>
        <p><LegalRichText text={copy.numbers} slots={{ aup }} /></p>
        <p><LegalRichText text={copy.extraNumbers} slots={{
          starter: <ExtraNumberPrice plan="starter" />,
          pro: <ExtraNumberPrice plan="pro" />,
        }} /></p>
      </LegalSectionBlock>
      <LegalSectionBlock id="add-ons" number="8" heading={copy.sectionAddOns}>
        <p><LegalRichText text={copy.addOns} /></p>
      </LegalSectionBlock>
      <LegalSectionBlock id="storage" number="9" heading={copy.sectionStorage}>
        <p><LegalRichText text={copy.storage} /></p>
      </LegalSectionBlock>
      <LegalSectionBlock id="enforcement" number="10" heading={copy.sectionEnforcement}>
        <p><LegalRichText text={copy.enforcement} slots={{
          terms,
          aup,
        }} /></p>
      </LegalSectionBlock>
      <LegalSectionBlock id="contact" number="11" heading={copy.sectionContact}>
        <p><LegalRichText text={copy.contact} slots={{
          supportEmail: (
            <LegalLink href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</LegalLink>
          ),
        }} /></p>
      </LegalSectionBlock>
    </LegalPage>
  );
}
