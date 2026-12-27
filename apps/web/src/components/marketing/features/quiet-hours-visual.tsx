import { complianceCopy } from "@/i18n/marketing/compliance";
import type { MarketingLocale } from "@/i18n/marketing/footer";

/** What the app asks before the first text to somebody at night (inbox/new-conversation.tsx). */
export function QuietHoursVisual({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = complianceCopy(locale);
  return (
    <div className="p-4 sm:p-6">
      <div className="mx-auto max-w-sm rounded-app-card border border-app-line bg-popover p-5 shadow-[var(--app-sh-float)]">
        <p className="text-[15px] font-semibold text-app-ink">{copy.quietPrompt}</p>
        <p className="mt-1 text-[13.5px] text-app-muted">{copy.quietAsk}</p>
        <div className="mt-5 flex justify-end gap-2">
          <span className="rounded-app-ctrl border border-app-line bg-app-paper px-4 py-2 text-[13.5px] font-medium text-app-ink">
            {copy.quietWait}
          </span>
          <span className="rounded-app-ctrl bg-primary px-4 py-2 text-[13.5px] font-medium text-primary-foreground">
            {copy.quietSend}
          </span>
        </div>
      </div>
    </div>
  );
}
