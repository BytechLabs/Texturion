import { PLAN_SEATS } from "@loonext/shared";
import { ArrowDown, ArrowUpRight } from "lucide-react";
import Link from "next/link";

import { CountryOnly } from "@/components/marketing/country";
import { SIGNUP_HREF } from "@/components/marketing/nav-links";
import { PlanPrice, RegistrationFee } from "@/components/marketing/pricing/plan-price";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { fill, homeCopy } from "@/i18n/marketing/home";
import { navCopy } from "@/i18n/marketing/nav";
import { appLink } from "@/lib/marketing/site";

import { Exchange } from "./exchange";
import { Handsets } from "./handsets";
import styles from "./hero.module.css";
import { Lettering } from "./lettering";

// These match .mount. Supply the browser with one size list for each
// camera so the preload scanner can select the right file before layout.
const tall = "(max-aspect-ratio: 1/1)";
const night = "(prefers-color-scheme: dark)";

function sources(portrait: boolean, dark: boolean) {
  const camera = portrait ? "/site/line-portrait" : "/site/line";
  const asset = dark ? `${camera}-dark` : camera;
  return {
    type: "image/avif",
    "data-webp": `${camera}.webp`,
    sizes: portrait
      ? "(max-width: 42rem) min(104.92vw, 50svh), 97vw"
      : "(max-height: 34rem) min(43vw, 61.25svh), min(46.489vw, 73.846svh)",
    srcSet: [
      `${asset}-small.avif 496w`,
      `${asset}-medium.avif ${portrait ? 960 : 880}w`,
      `${asset}.avif ${portrait ? 1080 : 1040}w`,
    ].join(", "),
  };
}

function Receiver() {
  return (
    <div className={styles.mount} data-mount="" aria-hidden="true">
      <picture>
        <source media={`${tall} and ${night}`} {...sources(true, true)} />
        <source media={tall} {...sources(true, false)} />
        <source media={night} {...sources(false, true)} />
        <source {...sources(false, false)} />
        <source media={tall} srcSet="/site/line-portrait.webp" />
        <img src="/site/line.webp" alt="" fetchPriority="high" width="1040" height="1950" />
      </picture>
    </div>
  );
}

export function Hero({ locale = "en" }: { locale?: MarketingLocale } = {}) {
  const copy = homeCopy(locale);
  return (
    <Exchange>
      <section className={styles.opening} data-opening="">
        <h1 className="sr-only">
          {copy.titleStart} {copy.titleEnd}
        </h1>
        <div className={styles.bill} data-bill="">
          <p>{copy.intro}</p>
          <div className={styles.order}>
            <Link className={`frn-focus ${styles.start}`} href={appLink(SIGNUP_HREF, locale)}>
              {navCopy(locale).ctaPrimary}
              <ArrowUpRight size={24} strokeWidth={1.8} aria-hidden />
            </Link>
            <a className={`frn-focus ${styles.price}`} href="#deal">
              <span>
                {copy.from} <PlanPrice plan="starter" />
                {fill(copy.monthly, { seats: String(PLAN_SEATS.starter) })}
              </span>
              <CountryOnly country="us">
                <span>
                  {" "}
                  + <RegistrationFee /> {copy.fee}
                </span>
              </CountryOnly>
            </a>
          </div>
          <a href="#see-it-work" className={`frn-focus ${styles.next}`}>
            {copy.explore}
            <ArrowDown size={21} strokeWidth={1.75} aria-hidden />
          </a>
        </div>
        <div className={styles.art} aria-hidden="true">
          <Receiver />
          <div className={styles.title}>
            <Lettering locale={locale} />
          </div>
        </div>
      </section>
      <div id="see-it-work" className={styles.anchor} />
      <section className={styles.calls} tabIndex={-1} data-calls="">
        <div className={styles.story}>
          <h2>
            {copy.callStart} <br />
            {copy.callEnd}
          </h2>
          <p>{copy.callIntro}</p>
          <a href="#inbox" className={styles.handoff} data-handoff="">
            <span className={styles.learn}>
              {copy.inside}
              <ArrowDown size={23} strokeWidth={1.75} aria-hidden />
            </span>
            <Handsets locale={locale} />
          </a>
        </div>
      </section>
    </Exchange>
  );
}
