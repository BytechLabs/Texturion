import Link from "next/link";
import type { ReactNode } from "react";

import { CountryText } from "@/components/marketing/country";
import { FairUseText } from "@/components/marketing/fair-use-text";
import { CtaButton, FrSection, PanelFrame } from "@/components/marketing/fr";
import { SIGNUP_HREF } from "@/components/marketing/nav-links";
import { pageName } from "@/components/marketing/page-links";
import { PlanPrice, RegistrationFee } from "@/components/marketing/pricing/plan-price";
import { JsonLd } from "@/components/marketing/ui/json-ld";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { navCopy } from "@/i18n/marketing/nav";
import { keepMarks, publicPageCopy } from "@/i18n/marketing/public-page";
import type { CountryWords, PageWords } from "@/i18n/marketing/public-page";
import { breadcrumbJsonLd } from "@/lib/marketing/seo";
import { appLink } from "@/lib/marketing/site";
import { localizedPath } from "@/lib/marketing/translated-pages";

const LINK =
  "font-semibold text-[color:var(--fr-olive)] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--fr-olive)]";

function Picture({ shows, children }: { shows: string; children: ReactNode }) {
  return (
    <PanelFrame ariaLabel={shows} className="mx-auto w-full max-w-[36rem]">
      {children}
    </PanelFrame>
  );
}

function Answer({ words, locale }: { words: CountryWords; locale: MarketingLocale }) {
  if (typeof words === "string") return <FairUseText text={words} locale={locale} />;
  return (
    <CountryText
      us={<FairUseText text={words.us} locale={locale} />}
      ca={<FairUseText text={words.ca} locale={locale} />}
    />
  );
}

function Question({ q, children }: { q: string; children: ReactNode }) {
  return (
    <details className="group rounded-xl bg-[color:var(--fr-card)] px-5">
      <summary className="font-body-mkt flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 py-3.5 text-left text-base font-semibold text-[color:var(--fr-ink)] [&::-webkit-details-marker]:hidden">
        {q}
        <span
          className="shrink-0 text-[color:var(--fr-ink-55)] transition-transform duration-200 ease-out group-open:rotate-45 motion-reduce:transition-none"
          aria-hidden
        >
          +
        </span>
      </summary>
      <p className="font-body-mkt pb-5 pr-8 text-[15px] leading-relaxed text-[color:var(--fr-ink-70)]">
        {children}
      </p>
    </details>
  );
}

/**
 * D258: the one shape of a feature, trade or country page. It has no place for
 * a label over a heading, a second button, a price card or a box of small
 * print, so a page can't grow them.
 */
export function PublicPage({
  path,
  words: given,
  pictures: [picture, ...partPictures],
  seeAlso,
  locale = "en",
}: {
  /** The page's English path. */
  path: string;
  words: PageWords;
  /** The one beside the headline, then one for each part. */
  pictures: readonly ReactNode[];
  /** English paths of the pages to read next. */
  seeAlso: readonly string[];
  locale?: MarketingLocale;
}) {
  const copy = keepMarks(publicPageCopy(locale));
  const words = keepMarks(given);
  // The bands take turns, so two never run into each other.
  const ground = (band: number) => (band % 2 === 0 ? "white" : "frost");
  const questionsBand = words.parts.length + (words.points.length > 0 ? 2 : 1);
  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: copy.home, path: localizedPath("/", locale) },
          { name: pageName(path, locale), path: localizedPath(path, locale) },
        ])}
      />

      <FrSection
        className="pt-8 md:pt-16"
        containerClassName="grid grid-cols-1 items-center gap-10 lg:grid-cols-[6fr_5fr] lg:gap-16"
      >
        <div>
          <h1 className="fr-h1 text-[color:var(--fr-ink)]">{words.title}</h1>
          <p className="fr-body mt-5 max-w-xl text-[color:var(--fr-ink-70)]">{words.line}</p>
          <div className="mt-7 flex flex-col sm:items-start">
            <CtaButton href={appLink(SIGNUP_HREF, locale)} size="lg">
              {navCopy(locale).ctaPrimary}
            </CtaButton>
          </div>
          <p className="font-body-mkt mt-4 text-[15px] text-[color:var(--fr-ink-70)]">
            <PlanPrice plan="starter" />{" "}
            <CountryText
              us={
                <>
                  {copy.priceAfterUs} <RegistrationFee /> {copy.priceFeeUs}
                </>
              }
              ca={copy.priceAfterCa}
            />{" "}
            <Link href={localizedPath("/pricing", locale)} className={`${LINK} whitespace-nowrap`}>
              {copy.seePricing}
            </Link>
          </p>
        </div>
        <Picture shows={words.shows}>{picture}</Picture>
      </FrSection>

      {words.parts.map((part, index) => (
        <FrSection
          key={part.title}
          ground={ground(index + 1)}
          containerClassName="grid grid-cols-1 items-center gap-8 lg:grid-cols-2 lg:gap-16"
        >
          <div className={index % 2 === 0 ? "lg:order-2" : undefined}>
            <h2 className="fr-h2 text-[color:var(--fr-ink)]">{part.title}</h2>
            <p className="fr-body mt-4 text-[color:var(--fr-ink-70)]">{part.body}</p>
          </div>
          <Picture shows={part.shows}>{partPictures[index]}</Picture>
        </FrSection>
      ))}

      {words.points.length > 0 && (
        <FrSection ground={ground(words.parts.length + 1)}>
          <ul className="grid gap-x-16 gap-y-8 sm:grid-cols-2">
            {words.points.map((point) => (
              <li key={point.title}>
                <h2 className="fr-h3 text-[color:var(--fr-ink)]">{point.title}</h2>
                <p className="font-body-mkt mt-2 text-base leading-relaxed text-[color:var(--fr-ink-70)]">
                  {point.body}
                </p>
              </li>
            ))}
          </ul>
        </FrSection>
      )}

      <FrSection ground={ground(questionsBand)}>
        <div className="mx-auto max-w-3xl">
          <h2 className="fr-h2 text-[color:var(--fr-ink)]">{copy.questions}</h2>
          <div className="mt-6 space-y-2">
            <Question q={copy.startQuestion}>
              <CountryText us={copy.startUs} ca={copy.startCa} />
            </Question>
            {words.questions.map((item) => (
              <Question key={item.q} q={item.q}>
                <Answer words={item.a} locale={locale} />
              </Question>
            ))}
          </div>
        </div>
      </FrSection>

      <FrSection ground={ground(questionsBand + 1)}>
        <div className="mx-auto max-w-3xl text-center">
          <h2 className="fr-h2 text-[color:var(--fr-ink)]">{copy.closing}</h2>
          <p className="fr-body mx-auto mt-4 max-w-xl text-balance text-[color:var(--fr-ink-70)]">
            <CountryText us={copy.closingUs} ca={copy.closingCa} />
          </p>
          <div className="mt-7 flex flex-col sm:items-center">
            <CtaButton href={appLink(SIGNUP_HREF, locale)} size="lg">
              {navCopy(locale).ctaPrimary}
            </CtaButton>
          </div>
          <nav
            aria-label={copy.seeAlso}
            className="font-body-mkt mt-8 flex flex-wrap items-center justify-center gap-x-6 text-[15px] text-[color:var(--fr-ink-70)]"
          >
            <span className="w-full sm:w-auto">{copy.seeAlso}</span>
            {seeAlso.map((href) => (
              <Link
                key={href}
                href={localizedPath(href, locale)}
                className={`${LINK} inline-flex min-h-11 items-center`}
              >
                {pageName(href, locale)}
              </Link>
            ))}
          </nav>
        </div>
      </FrSection>
    </>
  );
}
