import { MessageSquareText, ShieldCheck } from "lucide-react";

import { consentVisualCopy } from "@/i18n/marketing/consent-visual";
import type { MarketingLocale } from "@/i18n/marketing/footer";

/** How two customers agreed to be texted, as the app keeps it on their pages. */
export function ConsentVisual({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = consentVisualCopy(locale);
  const records = [
    { name: "Karen M", phone: "(416) 555-0187", line: copy.firstRecordLine, icon: MessageSquareText },
    { name: copy.secondName, phone: "(647) 555-0143", line: copy.secondRecordLine, icon: ShieldCheck },
  ];
  return (
    <ul className="divide-y divide-app-line px-4 sm:px-5">
      {records.map(({ name, phone, line, icon: Icon }) => (
        <li key={name} className="py-4">
          <p className="text-sm font-semibold text-app-ink">{name}</p>
          <p className="text-xs tabular-nums text-app-muted">{phone}</p>
          <p className="mt-2 flex items-center gap-2 text-sm text-app-ink">
            <Icon className="size-4 shrink-0 text-app-olive-deep" strokeWidth={1.75} aria-hidden />
            {line}
          </p>
        </li>
      ))}
    </ul>
  );
}
