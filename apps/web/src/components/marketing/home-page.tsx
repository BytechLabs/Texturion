import { Hero } from "@/components/marketing/hero/hero";
import { HomeJsonLd } from "@/components/marketing/home-json-ld";
import { Faq } from "@/components/marketing/home/faq";
import { FinalCta } from "@/components/marketing/home/final-cta";
import { SharedInbox } from "@/components/marketing/home/inbox";
import { TheDeal } from "@/components/marketing/home/the-deal";
import type { MarketingLocale } from "@/i18n/marketing/footer";

export function HomePageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  return (
    <>
      <HomeJsonLd />
      <Hero locale={locale} />
      <SharedInbox locale={locale} />
      <TheDeal locale={locale} />
      <Faq locale={locale} />
      <FinalCta locale={locale} />
    </>
  );
}
