import { Repeat } from "lucide-react";

import type { MarketingLocale } from "@/i18n/marketing/footer";
import { tasksCopy } from "@/i18n/marketing/tasks";
import { cn } from "@/lib/utils";

/** One day in the app's Planner: each person, and the visits they are booked for. */
export function PlannerDayVisual({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = tasksCopy(locale);
  const people = [
    {
      name: "Dale K",
      initials: "DK",
      tone: "app-assignee-slate",
      visits: [
        { time: copy.heaterTime, job: copy.heaterTitle, repeats: false },
        { time: copy.drainTime, job: copy.drainTitle, repeats: false },
      ],
    },
    {
      name: "Priya R",
      initials: "PR",
      tone: "app-assignee-plum",
      visits: [{ time: copy.boilerTime, job: copy.boilerTitle, repeats: true }],
    },
    { name: "Marcus O", initials: "MO", tone: "app-assignee-ochre", visits: [] },
  ];
  return (
    <div className="p-4 sm:p-5">
      <p className="text-base font-semibold text-app-ink">{copy.day}</p>
      <ul className="mt-1 divide-y divide-app-line-soft">
        {people.map(({ name, initials, tone, visits }) => (
          <li key={name} className="py-3 last:pb-0">
            <div className="flex items-center gap-3 text-sm font-medium text-app-ink">
              <span
                aria-hidden
                className={cn("grid size-[18px] shrink-0 place-items-center rounded-full text-[9px]", tone)}
              >
                {initials}
              </span>
              <p>
                {name}
                {visits.length === 0 && (
                  <span className="block text-[13px] font-normal text-app-muted">{copy.nothing}</span>
                )}
              </p>
            </div>
            {visits.map(({ time, job, repeats }) => (
              <div key={job} className="mt-2 rounded-md bg-app-tint px-3 py-2 text-app-ink">
                <p className="flex items-center gap-1 text-[13px] tabular-nums text-app-muted">
                  {time}
                  {repeats && <Repeat className="size-3" strokeWidth={2} aria-hidden />}
                </p>
                <p className="text-sm font-medium">{job}</p>
              </div>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}
