import { ArrowRight, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { CountryText } from "@/components/marketing/country";
import { FairUseText } from "@/components/marketing/fair-use-text";
import { CtaButton, FrSection, PanelFrame } from "@/components/marketing/fr";
import { Question } from "@/components/marketing/fr/question";
import { SIGNUP_HREF } from "@/components/marketing/nav-links";
import { pageName } from "@/components/marketing/page-links";
import { PhoneArt } from "@/components/marketing/phone-art";
import { PlanPrice, RegistrationFee } from "@/components/marketing/pricing/plan-price";
import { JsonLd } from "@/components/marketing/ui/json-ld";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { navCopy } from "@/i18n/marketing/nav";
import { keepMarks, publicPageCopy } from "@/i18n/marketing/public-page";
import type { CountryWords, PageWords } from "@/i18n/marketing/public-page";
import { breadcrumbJsonLd } from "@/lib/marketing/seo";
import { appLink } from "@/lib/marketing/site";
import { localizedPath } from "@/lib/marketing/translated-pages";

import styles from "./public-page.module.css";

const LINK =
  "frn-focus inline-flex min-h-11 items-center gap-2 font-semibold text-[color:var(--fr-ink)] underline-offset-4 hover:underline";

function Picture({ shows, children }: { shows: string; children: ReactNode }) {
  return (
    <PanelFrame ariaLabel={shows} className={`mx-auto w-full max-w-[36rem] ${styles.frame}`}>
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

/** Shared layout for the feature, trade and country pages (D258). */
export function PublicPage({
  path,
  words: given,
  pictures: [picture, ...partPictures],
  example,
  art = "loop",
  story,
  seeAlso,
  locale = "en",
}: {
  path: string;
  words: PageWords;
  pictures: readonly ReactNode[];
  art?: "loop" | "turn" | "numbers" | "calls" | "lou";
  story?: ReactNode;
  example?: { label: string; href: string };
  seeAlso: readonly string[];
  locale?: MarketingLocale;
}) {
  const copy = keepMarks(publicPageCopy(locale));
  const words = keepMarks(given);
  let type = styles.medium;
  if (words.title.length <= 19) type = styles.short;
  else if (words.title.length > 33) type = styles.long;
  const parts = words.parts.map((part, index) => (
    <FrSection
      key={part.title}
      id={index === 0 && example?.href === "#example" ? "example" : undefined}
      className={story ? "py-10 md:py-16" : undefined}
      ground={index % 2 === 0 ? "ink" : "frost"}
      containerClassName="grid grid-cols-1 items-center gap-8 lg:grid-cols-2 lg:gap-[9%]"
    >
      <div className={index % 2 === 0 ? "lg:order-2" : undefined}>
        <h2 className="fr-h2">{part.title}</h2>
        <p className="fr-body mt-5 max-w-[27em] opacity-90">{part.body}</p>
      </div>
      <Picture shows={part.shows}>{partPictures[index]}</Picture>
    </FrSection>
  ));
  const signup = (
    <CtaButton href={appLink(SIGNUP_HREF, locale)} size="lg" className="gap-4 px-6 text-lg">
      {navCopy(locale).ctaPrimary}
      <ArrowUpRight size={22} strokeWidth={1.7} aria-hidden />
    </CtaButton>
  );

  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: copy.home, path: localizedPath("/", locale) },
          { name: pageName(path, locale), path: localizedPath(path, locale) },
        ])}
      />
      <section className={styles.lead} data-product={art}>
        <div className={styles.intro}>
          <h1 className={type}>{words.title}</h1>
          <p>{words.line}</p>
          <div className={styles.actions}>
            {signup}
            {example && (
              <Link href={example.href} className={LINK}>
                {example.label}
                <ArrowRight size={18} aria-hidden />
              </Link>
            )}
          </div>
          <p className={styles.terms}>
            <PlanPrice plan="starter" />{" "}
            <CountryText
              us={
                <>
                  {copy.priceAfterUs} <RegistrationFee /> {copy.priceFeeUs}
                </>
              }
              ca={copy.priceAfterCa}
            />{" "}
            <Link
              href={localizedPath("/pricing", locale)}
              className="frn-focus whitespace-nowrap font-semibold underline underline-offset-4"
            >
              {copy.seePricing}
            </Link>
          </p>
        </div>
        {art === "calls" ? (
          picture
        ) : (
          <div className={styles.mount} data-art={art}>
            {art === "numbers" ? (
              <CountryText
                us={<PhoneArt name="area-us" className={styles.keys} />}
                ca={<PhoneArt name="area-ca" className={`${styles.keys} ${styles.canadian}`} />}
              />
            ) : (
              <PhoneArt
                name={art === "lou" ? "key-lou" : art}
                className={art === "lou" ? styles.louKey : styles.cord}
              />
            )}
            <Picture shows={words.shows}>{picture}</Picture>
          </div>
        )}
      </section>

      {story ?? parts}

      {words.points.length > 0 && (
        <ul className={styles.points}>
          {words.points.map((point) => (
            <li key={point.title}>
              <h2>{point.title}</h2>
              <p>{point.body}</p>
            </li>
          ))}
        </ul>
      )}

      {story && parts}

      <FrSection
        ground="frost"
        containerClassName="grid grid-cols-1 items-start gap-7 md:grid-cols-[4fr_7fr] md:grid-rows-[auto_1fr] md:gap-x-[6%] md:gap-y-8"
      >
        <h2 className="fr-h2">{copy.questions}</h2>
        <div className="min-w-0 border-t border-[color:var(--fr-rule)] md:col-start-2 md:row-span-2 md:row-start-1">
          <Question title={copy.startQuestion}>
            <CountryText us={copy.startUs} ca={copy.startCa} />
          </Question>
          {words.questions.map((item) => (
            <Question key={item.q} title={item.q}>
              <Answer words={item.a} locale={locale} />
            </Question>
          ))}
        </div>
        <nav aria-label={copy.seeAlso} className="flex flex-col items-start">
          <p className="mb-2 text-[color:var(--fr-ink-70)]">{copy.seeAlso}</p>
          {seeAlso.map((href) => (
            <Link key={href} href={localizedPath(href, locale)} className={LINK}>
              {pageName(href, locale)}
              <ArrowRight size={18} strokeWidth={1.7} aria-hidden />
            </Link>
          ))}
        </nav>
      </FrSection>

      <FrSection
        ground="ink"
        className={styles.close}
        containerClassName="flex flex-wrap items-center justify-between gap-8"
      >
        <div>
          <h2 className="fr-h2">{copy.closing}</h2>
          <p className="fr-body mt-4 max-w-xl text-[color:var(--fr-on-inverse-70)]">
            {copy.closingLine}
          </p>
        </div>
        <div>{signup}</div>
      </FrSection>
    </>
  );
}
