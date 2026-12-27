import { complianceCopy } from "@/i18n/marketing/compliance";
import type { MarketingLocale } from "@/i18n/marketing/footer";

const CUSTOMER = "Jordan P";
const NUMBER = "(416) 555-0173";
/** The customer sends the word itself, whatever language the page is in. */
const WORD = "STOP";

/** A customer texts STOP, and a notice takes the place of the message box (thread/composer-banners.tsx). */
export function OptOutVisual({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = complianceCopy(locale);
  return (
    <div>
      <div className="border-b border-app-line bg-app-paper px-4 py-3">
        <p className="text-[14px] font-semibold text-app-ink">{CUSTOMER}</p>
        <p className="text-[12px] tabular-nums text-app-muted">{NUMBER}</p>
      </div>
      <div className="flex flex-col gap-3 px-4 py-4">
        <p className="app-bubble-out max-w-[85%] self-end rounded-app-bub px-3.5 py-2.5 text-[14px] leading-[1.5] [border-top-right-radius:5px]">
          {copy.optOutSent}
        </p>
        <p className="self-start rounded-app-bub border border-app-line bg-app-paper px-3.5 py-2.5 text-[14px] leading-[1.5] text-app-ink [border-top-left-radius:5px]">
          {WORD}
        </p>
        <p className="text-center text-[12px] text-app-muted">{copy.optOutEvent}</p>
      </div>
      <p className="border-t border-destructive/30 bg-destructive/10 px-4 py-3 text-[14px] leading-snug text-foreground">
        {copy.optOutBlocked}
      </p>
    </div>
  );
}
