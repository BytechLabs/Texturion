import { homeCopy } from '@/i18n/marketing/home';
import type { HomeCopy } from '@/i18n/marketing/home';
import type { MarketingLocale } from "@/i18n/marketing/footer";
import Link from "next/link";
import { localizedPath } from "@/lib/marketing/translated-pages";

import { CountryOnly } from "@/components/marketing/country";
import { Eyebrow, FrSection } from "@/components/marketing/fr";
import { LIVE_ROUTES } from "@/lib/marketing/site";

/**
 * S10 · RULES, HANDLED, country-aware (owner ruling v1): the two countries
 * never share this band. Four proof points each, then the page with the rest.
 * How long US approval takes is told by the timeline and the FAQ, not here.
 */

interface ProofPoint {
  title: string;
  body: string;
}

const usProofPoints = (copy: HomeCopy): readonly ProofPoint[] => [
  { title: copy.rulesRegTitle, body: copy.rulesRegBody },
  { title: copy.rulesStopTitle, body: copy.rulesStopBody },
  { title: copy.rulesConsentTitle, body: copy.rulesConsentBodyUs },
  { title: copy.rulesOptOutTitle, body: copy.rulesOptOutBody },
];

const caProofPoints = (copy: HomeCopy): readonly ProofPoint[] => [
  { title: copy.rulesNoRegTitle, body: copy.rulesNoRegBody },
  { title: copy.rulesStopTitle, body: copy.rulesStopBody },
  { title: copy.rulesConsentTitle, body: copy.rulesConsentBodyCa },
  { title: copy.rulesOptOutTitle, body: copy.rulesOptOutBody },
];

function ProofPoints({
  eyebrow,
  points,
  copy,
  linkHref,
  linkLabel,
}: {
  eyebrow: string;
  points: readonly ProofPoint[];
  copy: HomeCopy;
  linkHref: string;
  linkLabel: string;
}) {
  return (
    <div>
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2 className="fr-h2 mt-4 max-w-2xl">
        {copy.rulesCardHeading}
      </h2>
      <dl className="mt-10 grid gap-x-16 gap-y-8 md:grid-cols-2">
        {points.map((point) => (
          <div key={point.title}>
            <dt className="fr-h3 text-[color:var(--fr-ink)]">{point.title}</dt>
            <dd className="font-body-mkt mt-1.5 text-[15px] leading-[1.65] text-[color:var(--fr-ink-70)]">
              {point.body}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-8">
        <Link
          href={linkHref}
          className="font-body-mkt text-[0.9375rem] font-semibold text-[color:var(--fr-olive)] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--fr-olive)]"
        >
          {linkLabel}
        </Link>
      </p>
    </div>
  );
}

export function RulesCanada({
  locale = "en",
}: {
  locale?: MarketingLocale;
} = {}) {
  const copy = homeCopy(locale);
  return (
    <FrSection ground="white" id="rules">
      <CountryOnly country="us">
        <ProofPoints
          eyebrow={copy.rulesEyebrowUs}
          points={usProofPoints(copy)}
          copy={copy}
          linkHref={localizedPath(LIVE_ROUTES.featuresCompliance, locale)}
          linkLabel={copy.rulesLinkUs}
        />
      </CountryOnly>
      <CountryOnly country="ca">
        <ProofPoints
          eyebrow={copy.rulesEyebrowCa}
          points={caProofPoints(copy)}
          copy={copy}
          linkHref={localizedPath(LIVE_ROUTES.canada, locale)}
          linkLabel={copy.rulesLinkCa}
        />
      </CountryOnly>
    </FrSection>
  );
}
