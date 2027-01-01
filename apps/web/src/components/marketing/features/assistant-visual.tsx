import { ChevronDown } from "lucide-react";

import { AppSurface } from "@/components/marketing/thread-demo/app-surface";
import { LouIcon } from "@/components/ui/lou-icon";
import { assistantCopy } from "@/i18n/marketing/assistant";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { domainEn, domainFr } from "@/i18n/sections/domain";

/** Use the exact group titles and attribution from the product. Each
 * disclosure keeps the source text within reach, even with JS disabled. */
export function AssistantVisual({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = assistantCopy(locale);
  const domain = locale === "fr-CA" ? domainFr : domainEn;
  const lines = [
    [domain.catchUpSectionAsked, copy.asked, "Karen", copy.originalAsk],
    [domain.catchUpSectionWeSaid, copy.promised, "Sam", copy.originalPromise],
    [domain.catchUpSectionOpen, copy.open, "Karen", copy.originalOpen],
  ];
  return (
    <AppSurface className="bg-app-paper px-5 py-6 sm:px-8 sm:py-7">
      <p className="flex items-center gap-2 text-lg font-semibold tracking-tight">
        <LouIcon size={23} aria-hidden />
        {copy.summary}
      </p>
      <p className="mt-3 mb-4 text-sm leading-relaxed text-app-muted">{domain.catchUpAttribution}</p>
      {lines.map(([label, summary, name, message], index) => (
        <details key={label} name="source" open={index === 0} className="group border-t border-app-line">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 focus-visible:outline-2 focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden">
            <span>
              <span className="mb-1 block text-sm text-app-muted">{label}</span>
              <span className="block text-[0.9375rem] leading-snug font-medium">{summary}</span>
            </span>
            <ChevronDown className="shrink-0 group-open:rotate-180" size={18} aria-hidden />
          </summary>
          <blockquote className="mb-4 rounded-xl bg-app-inset p-4 text-sm">
            <strong className="mb-1 block font-semibold">{name}</strong>
            {message}
          </blockquote>
        </details>
      ))}
    </AppSurface>
  );
}

export function AskLouVisual({ locale }: { locale: MarketingLocale }) {
  return (
    <div className="font-body-mkt relative bg-[color:var(--fr-on-brand)]">
      <LouIcon className="absolute top-[12%] left-[9%] h-1/4 w-auto text-[color:var(--fr-brand)]" aria-hidden />
      <picture className="relative block aspect-[3/2] min-h-64">
        <source
          type="image/avif"
          srcSet="/site/ask-lou-640.avif 640w, /site/ask-lou-1100.avif 1100w"
          sizes="(max-width: 900px) 100vw, 45vw"
        />
        <img
          src="/site/ask-lou-1100.webp"
          srcSet="/site/ask-lou-640.webp 640w, /site/ask-lou-1100.webp 1100w"
          sizes="(max-width: 900px) 100vw, 45vw"
          loading="lazy"
          width={1100}
          height={733}
          alt=""
          className="mx-auto aspect-auto h-full w-auto object-cover"
        />
      </picture>
      <p className="absolute right-[7%] bottom-[10%] max-w-[86%] rounded-3xl rounded-br-sm bg-[color:var(--fr-on-inverse)] px-5 py-3 text-lg font-medium tracking-tight text-[color:var(--fr-on-brand)] sm:text-xl">
        {assistantCopy(locale).askExample}
      </p>
    </div>
  );
}
