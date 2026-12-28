import { LegalLink, LegalPage, LegalSectionBlock } from "@/components/marketing/legal/legal-page";
import { LegalRichText } from "@/components/marketing/legal/legal-rich-text";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { legalRefundsCopy } from "@/i18n/marketing/legal-refunds";
import { SUPPORT_EMAIL } from "@/lib/marketing/business";

const PATH = "/legal/refunds";
const LAST_UPDATED_ISO = "2026-12-28";

/** When a payment is refunded (D310), composed once for both languages. */
export function RefundsPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = legalRefundsCopy(locale);
  const french = locale === "fr-CA";

  return (
    <LegalPage
      title={copy.title}
      summary={copy.summary}
      lastUpdated={french ? "28 décembre 2026" : "December 28, 2026"}
      lastUpdatedIso={LAST_UPDATED_ISO}
      breadcrumbLabel={copy.breadcrumbLabel}
      path={french ? "/fr/remboursements" : PATH}
      sections={[
        { id: "exceptions", number: "1", heading: copy.sectionExceptions },
        { id: "guarantee", number: "2", heading: copy.sectionBefore },
        { id: "request", number: "3", heading: copy.sectionRequest },
      ]}
      locale={locale}
    >
      <LegalSectionBlock id="exceptions" number="1" heading={copy.sectionExceptions}>
        <ul>
          <li>{copy.mistake}</li>
          <li>{copy.year}</li>
          <li>{copy.law}</li>
        </ul>
      </LegalSectionBlock>

      <LegalSectionBlock id="guarantee" number="2" heading={copy.sectionBefore}>
        <p>{copy.beforeOne}</p>
        <p>{copy.beforeTwo}</p>
      </LegalSectionBlock>

      <LegalSectionBlock id="request" number="3" heading={copy.sectionRequest}>
        <p>
          <LegalRichText
            text={copy.request}
            slots={{ supportEmail: <LegalLink href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</LegalLink> }}
          />
        </p>
      </LegalSectionBlock>
    </LegalPage>
  );
}
