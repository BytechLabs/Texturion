import { CalendarDays, MapPin, User } from "lucide-react";

import { AiOrb } from "@/components/ui/ai-orb";
import { assistantCopy } from "@/i18n/marketing/assistant";
import type { MarketingLocale } from "@/i18n/marketing/footer";

const CUSTOMER = "Karen Mullins";

/** A customer's text, and the replies Lou offers above the message box (thread/reply-suggestion-chips.tsx). */
export function AssistantVisual({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = assistantCopy(locale);
  return (
    <div>
      <div className="px-4 py-5">
        <p className="max-w-[85%] rounded-app-bub border border-app-line bg-app-paper px-3.5 py-2.5 text-[14px] leading-[1.5] text-app-ink [border-top-left-radius:5px]">
          {copy.visualIncoming}
        </p>
      </div>
      <div className="border-t border-app-line bg-app-paper p-3">
        <p className="flex items-center gap-1.5 px-1 text-[12px] text-muted-foreground">
          <AiOrb size={14} />
          {copy.visualDrafts}
        </p>
        <ul className="mt-2 flex flex-col gap-1.5">
          {[copy.visualDraftToday, copy.visualDraftPhoto, copy.visualDraftLater].map((draft) => (
            <li
              key={draft}
              className="rounded-app-card border border-app-line bg-app-paper px-3 py-2 text-[13.5px] leading-[1.45] text-app-ink"
            >
              {draft}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** The New task form with the day and address Lou read in that text (tasks/new-task.tsx). */
export function AssistantTaskVisual({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = assistantCopy(locale);
  const fields = [
    { icon: CalendarDays, value: copy.taskDue },
    { icon: User, value: CUSTOMER },
    { icon: MapPin, value: copy.taskAddress },
  ];
  return (
    <div className="bg-app-paper p-5">
      <p className="text-[16px] font-semibold text-app-ink">{copy.taskHeading}</p>
      <p className="mt-3 rounded-app-ctrl border border-app-line px-3 py-2.5 text-[14px] text-app-ink">
        {copy.taskTitle}
      </p>
      <ul className="mt-3 space-y-3">
        {fields.map(({ icon: Icon, value }) => (
          <li key={value} className="flex items-center gap-3 text-[14px] text-app-ink">
            <Icon className="size-4 shrink-0 text-app-muted" strokeWidth={1.75} aria-hidden />
            {value}
          </li>
        ))}
      </ul>
      <div className="mt-5 flex justify-end">
        <span className="rounded-app-ctrl bg-primary px-4 py-2 text-[13.5px] font-medium text-primary-foreground">
          {copy.taskCreate}
        </span>
      </div>
    </div>
  );
}
