import { ArrowUpRight } from "lucide-react";
import Link from "next/link";

import { SIGNUP_HREF } from "@/components/marketing/nav-links";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { homeCopy } from "@/i18n/marketing/home";
import { navCopy } from "@/i18n/marketing/nav";
import { appLink } from "@/lib/marketing/site";

import styles from "./home.module.css";

export function FinalCta({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = homeCopy(locale);
  return (
    <section id="start" className={styles.close}>
      <div className={styles.row}>
        <div>
          <h2>{copy.ctaTitle}</h2>
          <p>{copy.ctaSub}</p>
        </div>
        <Link href={appLink(SIGNUP_HREF, locale)} className={styles.action}>
          {navCopy(locale).ctaPrimary}
          <ArrowUpRight size={22} strokeWidth={1.7} aria-hidden />
        </Link>
      </div>
    </section>
  );
}
