import Link from "next/link";

import type { MarketingLocale } from "@/i18n/marketing/footer";
import { priceCopy } from "@/i18n/marketing/price-copy";
import { LIVE_ROUTES } from "@/lib/marketing/site";
import { localizedPath } from "@/lib/marketing/translated-pages";

/** A sentence whose "fair use policy" links to it, since the amounts are only there (D34, D36). */
export function FairUseText({
  text,
  locale,
}: {
  text: string;
  locale: MarketingLocale;
}) {
  const policy = priceCopy[locale].fairUsePolicy;
  const at = text.indexOf(policy);
  if (at === -1) return text;
  return (
    <>
      {text.slice(0, at)}
      <Link
        href={localizedPath(LIVE_ROUTES.fairUse, locale)}
        className="font-semibold text-[color:var(--fr-olive)] underline underline-offset-4 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--fr-olive)]"
      >
        {policy}
      </Link>
      {text.slice(at + policy.length)}
    </>
  );
}
