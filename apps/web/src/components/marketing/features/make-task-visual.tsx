import { CircleCheck, Copy, ListChecks } from "lucide-react";

import type { MarketingLocale } from "@/i18n/marketing/footer";
import { tasksCopy } from "@/i18n/marketing/tasks";
import { cn } from "@/lib/utils";

const CUSTOMER = { name: "Marcus T", phone: "(647) 555-0121" };

/** A customer's text with its menu open, the way it opens when somebody holds it. */
export function MakeTaskVisual({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = tasksCopy(locale);
  const items = [
    { icon: Copy, name: copy.menuCopy },
    { icon: CircleCheck, name: copy.menuDone },
    { icon: ListChecks, name: copy.menuMakeTask, isPressed: true },
  ];
  return (
    <div>
      <div className="border-b border-app-line bg-app-paper px-4 py-3">
        <p className="text-sm font-semibold leading-tight text-app-ink">{CUSTOMER.name}</p>
        <p className="text-xs tabular-nums text-app-muted">{CUSTOMER.phone}</p>
      </div>
      <div className="px-4 py-5">
        <p className="max-w-[85%] rounded-app-bub border border-app-line bg-app-paper px-3.5 py-2.5 text-sm leading-normal text-app-ink [border-top-left-radius:5px]">
          {copy.textBody}
        </p>
        <ul className="mt-2 w-52 rounded-md border border-app-line bg-popover p-1 shadow-md">
          {items.map(({ icon: Icon, name, isPressed }) => (
            <li
              key={name}
              className={cn(
                "flex items-center gap-2 rounded-sm px-2 py-2 text-sm text-app-ink",
                isPressed && "bg-app-tint font-medium",
              )}
            >
              <Icon className="size-4 shrink-0 text-app-muted" strokeWidth={1.75} aria-hidden />
              {name}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
