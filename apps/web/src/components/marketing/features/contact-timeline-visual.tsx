import type { LucideIcon } from "lucide-react";
import { CheckCircle2, MessageSquare, Phone, Voicemail } from "lucide-react";

import { contactsCopy } from "@/i18n/marketing/contacts";
import type { MarketingLocale } from "@/i18n/marketing/footer";

const CUSTOMER = { name: "Karen Mullins", phone: "(416) 555-0187" };

/** A customer's page in the app: the details, then what happened, newest first. */
export function ContactTimelineVisual({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = contactsCopy(locale);
  const rows: { icon: LucideIcon; line: string; by: string }[] = [
    { icon: MessageSquare, line: copy.textLine, by: copy.textBy },
    { icon: CheckCircle2, line: copy.serviceLine, by: copy.serviceBy },
    { icon: Voicemail, line: copy.voicemailLine, by: copy.voicemailBy },
    { icon: Phone, line: copy.callLine, by: copy.callBy },
  ];
  return (
    <div className="p-4 sm:p-5">
      <p className="text-lg font-medium text-app-ink">{CUSTOMER.name}</p>
      <p className="text-sm tabular-nums text-app-muted">{CUSTOMER.phone}</p>
      <dl className="mt-4 space-y-3">
        <div>
          <dt className="text-xs text-app-muted">{copy.address}</dt>
          <dd className="text-sm text-app-ink">{copy.addressValue}</dd>
        </div>
        <div>
          <dt className="text-xs text-app-muted">{copy.notes}</dt>
          <dd className="text-sm text-app-ink">{copy.notesValue}</dd>
        </div>
      </dl>
      <p className="mt-5 text-sm font-semibold text-app-ink">{copy.activity}</p>
      <ol className="mt-1">
        {rows.map(({ icon: Icon, line, by }) => (
          <li key={line} className="flex items-start gap-4 py-1.5">
            <Icon className="mt-0.5 size-4 shrink-0 text-app-muted-2" strokeWidth={1.75} aria-hidden />
            <div className="min-w-0">
              <p className="text-sm text-app-ink">{line}</p>
              <p className="text-xs text-app-muted">{by}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
