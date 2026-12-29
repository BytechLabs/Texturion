import { CountryOnly } from "@/components/marketing/country";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { homeCopy } from "@/i18n/marketing/home";

export function FirstWeekTimeline({
  locale = "en",
  className,
}: {
  locale?: MarketingLocale;
  className?: string;
}) {
  const copy = homeCopy(locale);
  const stages = [
    [copy.timelineDay0, copy.timelineDay0Title, copy.timelineDay0Body],
    [copy.timelineReviewLabel, copy.timelineReviewTitle, copy.timelineReviewBody],
    [copy.timelineApprovedLabel, copy.timelineApprovedTitle, copy.timelineApprovedBody],
  ];
  return (
    <CountryOnly country="us">
      <ol className={className}>
        {stages.map(([label, title, body]) => (
          <li key={label} className="mb-5 last:mb-0">
            <p className="text-[0.9375rem] text-[color:var(--fr-ink-55)]">{label}</p>
            <p className="mt-1 text-lg font-semibold">{title}</p>
            <p className="mt-1 text-[color:var(--fr-ink-70)]">{body}</p>
          </li>
        ))}
      </ol>
    </CountryOnly>
  );
}
