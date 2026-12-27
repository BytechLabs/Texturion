import type { ReactNode } from "react";

import { CountryText } from "@/components/marketing/country";
import { SelectDot } from "@/components/ui/select-dot";
import { businessNumberCopy } from "@/i18n/marketing/business-number";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { cn } from "@/lib/utils";

const US_NUMBERS = ["(512) 555-0119", "(512) 555-0134", "(512) 555-0162", "(512) 555-0188"];

function Picker({
  label,
  code,
  place,
  children,
}: {
  label: string;
  code: string;
  place: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-3 bg-app-paper p-5">
      <p className="text-[14px] font-medium text-app-ink">{label}</p>
      <p className="rounded-app-ctrl border border-app-line px-3 py-2.5 text-[15px] tabular-nums text-app-ink">
        {code}
      </p>
      <p className="text-[13px] text-app-muted">{place}</p>
      {children}
    </div>
  );
}

/**
 * Picking a number while signing up (numbers/number-picker.tsx). Canadian phone
 * companies show the exact number only once it is yours, so Canada picks an area.
 */
export function BusinessNumberVisual({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = businessNumberCopy(locale);
  return (
    <CountryText
      us={
        <Picker label={copy.pickerLabel} code="512" place="(512) Texas">
          <ul className="divide-y divide-app-line overflow-hidden rounded-app-card border border-app-line">
            {US_NUMBERS.map((number, index) => (
              <li
                key={number}
                className={cn(
                  "flex items-center gap-3 px-3 py-3 text-[15px] tabular-nums",
                  index === 0
                    ? "bg-accent/40 font-semibold text-primary"
                    : "font-medium text-app-ink",
                )}
              >
                <SelectDot on={index === 0} />
                {number}
              </li>
            ))}
          </ul>
        </Picker>
      }
      ca={
        <Picker label={copy.pickerLabel} code="437" place="(437) Ontario">
          <div className="flex items-center gap-3 rounded-app-card border border-primary bg-accent/40 px-3 py-3">
            <SelectDot on />
            <p className="text-[14px] font-medium text-app-ink">{copy.pickerMasked}</p>
          </div>
        </Picker>
      }
    />
  );
}
