import { Check, Circle } from "lucide-react";

import { CountryText } from "@/components/marketing/country";
import { businessNumberCopy } from "@/i18n/marketing/business-number";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { cn } from "@/lib/utils";

/** A number on its way from another phone company, opened from Settings (settings/port-row.tsx). */
export function NumberTransferVisual({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = businessNumberCopy(locale);
  const steps = [
    { label: copy.transferRequested, done: true },
    { label: copy.transferDate, done: true },
    { label: copy.transferSwitched, done: false },
    { label: copy.transferTexting, done: false },
  ];
  return (
    <div className="space-y-5 bg-app-paper p-5">
      <p className="text-[17px] font-semibold tabular-nums text-app-ink">
        <CountryText us="(512) 555-0147" ca="(416) 555-0147" />
      </p>
      <ol className="space-y-3">
        {steps.map(({ label, done }) => {
          const Icon = done ? Check : Circle;
          return (
            <li
              key={label}
              className={cn(
                "flex items-center gap-2.5 text-[14px]",
                done ? "text-app-ink" : "text-app-muted",
              )}
            >
              <Icon
                className={cn("size-4 shrink-0", done && "text-success")}
                strokeWidth={1.75}
                aria-hidden
              />
              {label}
            </li>
          );
        })}
      </ol>
      <p className="text-[14px] text-app-ink">{copy.transferState}</p>
    </div>
  );
}
