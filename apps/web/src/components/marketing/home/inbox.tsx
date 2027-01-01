import { ArrowUpRight } from "lucide-react";
import Link from "next/link";

import type { MarketingLocale } from "@/i18n/marketing/footer";
import { inboxExample } from "@/i18n/marketing/inbox-example";
import { appLink, LIVE_ROUTES } from "@/lib/marketing/site";
import { localizedPath } from "@/lib/marketing/translated-pages";
import { TRY_ORIGIN } from "@/lib/try/host";

import { ProductScreen } from "../product-screen";
import { InboxExample } from "./inbox-example";
import styles from "./inbox.module.css";

export function SharedInbox({ locale }: { locale: MarketingLocale }) {
  const words = inboxExample[locale];
  return (
    <section id="inbox" tabIndex={-1} className={styles.stage}>
      <InboxExample words={words} louHref={localizedPath(LIVE_ROUTES.featuresAssistant, locale)}>
        <ProductScreen
          name={locale === "fr-CA" ? "inbox-desktop-fr" : "inbox-desktop"}
          className={styles.computer}
          alt={words.desktop}
          locale={locale}
        />
        <ProductScreen
          name={locale === "fr-CA" ? "inbox-phone-fr" : "inbox-phone"}
          className={styles.phone}
          alt={words.phone}
          locale={locale}
        />
      </InboxExample>
      <div className={styles.links}>
        {TRY_ORIGIN ? (
          <a href={appLink(`${TRY_ORIGIN}/`, locale)}>
            {words.tryIt}
            <ArrowUpRight size={23} aria-hidden />
          </a>
        ) : (
          <Link href={localizedPath(LIVE_ROUTES.featuresSharedInbox, locale)}>
            {words.more}
            <ArrowUpRight size={23} aria-hidden />
          </Link>
        )}
        <Link href={localizedPath(LIVE_ROUTES.featuresCalls, locale)}>
          {words.calling}
          <ArrowUpRight size={23} aria-hidden />
        </Link>
      </div>
    </section>
  );
}
