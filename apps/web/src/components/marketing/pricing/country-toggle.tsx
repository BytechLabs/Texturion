import { CountrySelector } from "@/components/marketing/country";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { navCopy } from "@/i18n/marketing/nav";

export function CountryToggle({ locale = "en", className }: { locale?: MarketingLocale; className?: string }) {
  return (
    <div className={className}>
      <p className="mb-2 font-medium text-[color:var(--fr-ink-70)]">{navCopy(locale).countryLabel}</p>
      <CountrySelector locale={locale} fullLabels className="p-1!" />
    </div>
  );
}
