import { homeCopy } from '@/i18n/marketing/home';
import type { HomeCopy } from '@/i18n/marketing/home';
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { Check } from "lucide-react";

import { CountryOnly } from "@/components/marketing/country";
import { FrCard } from "@/components/marketing/fr";
import { cn } from "@/lib/utils";

/**
 * FIRST-WEEK TIMELINE, on the home page and /pricing: live on day 0, the phone
 * companies' review, then US texting. Only US readers have a wait, so a Canadian
 * doesn't get the card.
 */

const stages = (
  copy: HomeCopy,
): readonly {
  label: string;
  title: string;
  body: string;
  node: "green" | "track";
}[] => [
  {
    label: copy.timelineDay0,
    title: copy.timelineDay0Title,
    body: copy.timelineDay0Body,
    node: "green",
  },
  {
    label: copy.timelineReviewLabel,
    title: copy.timelineReviewTitle,
    body: copy.timelineReviewBody,
    node: "track",
  },
  {
    label: copy.timelineApprovedLabel,
    title: copy.timelineApprovedTitle,
    body: copy.timelineApprovedBody,
    node: "green",
  },
];

function Node({ kind }: { kind: "green" | "track" }) {
  if (kind === "green") {
    return (
      <span
        className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[color:var(--fr-green)]"
        aria-hidden
      >
        <Check
          className="size-3.5 text-[color:var(--fr-on-green)]"
          strokeWidth={3}
        />
      </span>
    );
  }
  return (
    <span
      className="flex size-6 shrink-0 items-center justify-center rounded-full border-2 border-[color:var(--fr-olive)] bg-[color:var(--fr-card)]"
      aria-hidden
    >
      <span className="size-2 rounded-full bg-[color:var(--fr-olive)]" />
    </span>
  );
}

export function FirstWeekTimeline({
  className,
  locale = "en",
}: {
  className?: string;
  locale?: MarketingLocale;
}) {
  return (
    <CountryOnly country="us">
      <FrCard className={cn("p-6 sm:p-10", className)}>
        {/* The drawn track: live (green) -> bounded review (cobalt) -> live
            (green). Decorative; the stages below carry the meaning. */}
        <div className="mb-8 hidden items-center gap-1.5 md:flex" aria-hidden>
          <span className="h-1.5 flex-1 rounded-full bg-[color:var(--fr-green)]" />
          <span className="h-1.5 flex-[3] rounded-full bg-[color:var(--fr-olive)]" />
          <span className="h-1.5 flex-1 rounded-full bg-[color:var(--fr-green)]" />
        </div>

        <ol className="grid gap-8 md:grid-cols-3 md:gap-6">
          {stages(homeCopy(locale)).map((stage) => (
            <li key={stage.label} className="flex gap-4 md:flex-col md:gap-3">
              <Node kind={stage.node} />
              <div>
                <p className="fr-eyebrow text-[color:var(--fr-ink-55)]">
                  {stage.label}
                </p>
                <h3 className="font-body-mkt mt-2 text-[15px] font-bold leading-snug text-[color:var(--fr-ink)]">
                  {stage.title}
                </h3>
                <p className="font-body-mkt mt-1.5 text-[15px] leading-[1.65] text-[color:var(--fr-ink-70)]">
                  {stage.body}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </FrCard>
    </CountryOnly>
  );
}
