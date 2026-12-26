/**
 * /features/calls, on the v4 "FIRST RESPONSE" FEATURE template
 * (DESIGN-DIRECTION v4 §6, COPY-DECK v2).
 *
 * WHY THIS PAGE EXISTS (#491). Calling has shipped on every plan since
 * D36–D43 and the marketing site never had a page for it, so the product read
 * as a texting tool with a dialer bolted on. The founder's words: "instead of
 * making it look like our platform is for texts only."
 *
 * THE OBJECTION IT HAS TO ANSWER is not "can it make calls". It is "so it is a
 * texting app that also dials out". The answer is the pair the visual shows:
 * an incoming call ringing the WHOLE CREW, and the voicemail it becomes,
 * written down, when they were all on a roof.
 *
 * Dateline `WHOEVER IS FREE PICKS UP` → H1 → the ringing card + the voicemail
 * it becomes → the core idea → use cases → what it is NOT → Truth Strip →
 * pricing snippet → related → Frost CTA band. No questions: the page answers
 * them all on the way down.
 *
 * Every claim here is checked against `lib/marketing/llms-txt.ts` and
 * docs/CALLS-V2.md. The deletions matter as much as the features: D43 removed
 * cell forwarding, so no sentence on this page may imply a call reaches a
 * personal phone. buildMetadata + BreadcrumbList JSON-LD; no FAQPage.
 */

import { callsCopy } from "@/i18n/marketing/calls";
import type { MarketingLocale } from "@/i18n/marketing/footer";

import { JsonLd } from "@/components/marketing/ui/json-ld";
import { PanelFrame } from "@/components/marketing/fr";
import { CallVisual } from "@/components/marketing/features/call-visual";
import { PlanPrice } from "@/components/marketing/pricing/plan-price";
import {
  FeatureCta,
  FeatureHero,
  FeatureSection,
  PricingSnippet,
  RelatedLinks,
  TruthStripSection,
  UseCaseSteps,
} from "@/components/marketing/features/feature-page";
import { breadcrumbJsonLd } from "@/lib/marketing/seo";
import { ActivationText } from "@/components/marketing/activation-text";

const PATH = "/features/calls";

export function CallsPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = callsCopy(locale);
  const french = locale === "fr-CA";
  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: copy.breadcrumbHome, path: french ? "/fr" : "/" },
          { name: copy.breadcrumbSelf, path: french ? "/fr/appels" : PATH },
        ])}
      />

      <FeatureHero locale={locale}
        dateline={copy.dateline}
        title={copy.h1}
        sub={copy.heroSub}
        panel={
          <PanelFrame
            caption={copy.visualCaption}
            ariaLabel={copy.visualAria}
          >
            <CallVisual locale={locale} />
          </PanelFrame>
        }
      />

      <FeatureSection
        ground="frost"
        eyebrow={copy.coreEyebrow}
        heading={copy.coreTitle}
      >
        <p>
          {copy.coreBodyOne}
        </p>
        <p>
          {copy.coreBodyTwo}
        </p>
        <p>
          {copy.coreBodyThree}
        </p>
      </FeatureSection>

      <UseCaseSteps
        ground="white"
        eyebrow={copy.useEyebrow}
        heading={copy.useTitle}
        steps={[
          {
            title: copy.useMissedTitle,
            body: copy.useMissedBody,
          },
          {
            title: copy.useOfficeTitle,
            body: copy.useOfficeBody,
          },
          {
            title: copy.useTaskTitle,
            body: copy.useTaskBody,
          },
        ]}
      />

      <FeatureSection
        eyebrow={copy.notEyebrow}
        heading={copy.notTitle}
      >
        <p>
          {copy.notBodyOne}
        </p>
        <p>
          {copy.notBodyTwo}
        </p>
        <p>
          {copy.notBodyThree}
        </p>
      </FeatureSection>

      <TruthStripSection
        locale={locale}
        heading={copy.factsEyebrow}
        items={[
          {
            text: copy.factsMinutes,
          },
          {
            text: copy.factsTranscripts,
          },
        ]}
      />

      <PricingSnippet locale={locale}>
        <p>
          {copy.pricingBefore}{" "}
          <PlanPrice plan="pro" />
          {copy.pricingProAfter}
        </p>
      </PricingSnippet>

      <RelatedLinks locale={locale}
        heading={copy.relatedEyebrow}
        intro={copy.relatedTitle}
        links={[
          {
            label: copy.relatedInboxTitle,
            href: "/features/shared-inbox",
            hint: copy.relatedInboxBody,
          },
          {
            label: copy.relatedNumberTitle,
            href: "/features/business-number",
            hint: copy.relatedNumberBody,
          },
          {
            label: copy.relatedMissedTitle,
            href: "/blog/missed-calls-lost-jobs-text-back-playbook",
            hint: copy.relatedMissedBody,
          },
          {
            label: copy.relatedCompareTitle,
            href: "/compare/quo",
            hint: copy.relatedCompareBody,
          },
        ]}
      />

      <FeatureCta locale={locale}
        heading={copy.ctaTitle}
        sub={<ActivationText text={`${copy.ctaSubBefore} {claim}.`} locale={locale} />}
      />
    </>
  );
}
