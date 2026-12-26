"use client";

/**
 * #239 — the response-time panel on the home surface.
 *
 * WHAT THIS HAS TO ACHIEVE, before any of the layout matters. The number itself
 * is not the point; the ARC is. "You answer in 4 minutes — down from 3 hours when
 * you started" is the sentence a contractor repeats to another contractor, and it
 * is the reason they do not churn. A panel that leads with a bare median leads
 * with the least persuasive thing it knows.
 *
 * *Applying: Meaningful Highlights & Context — "never just show a chart", and
 * package raw stats into a summary highlight so the user feels accomplishment.*
 *
 * So: the arc is the headline, the median is the number under it, the leak is
 * named next to it, and everything else is behind disclosure.
 *
 * *Applying: Chunking — the panel holds four things at most (arc, median, leak,
 * a way in), and the hours split, p90 and per-number breakdown live behind
 * "Details" rather than making the primary view dense.*
 *
 * *Applying: Loss Aversion — the unanswered count is framed as leads nobody
 * answered, not as a neutral "response rate", and it links into the inbox where
 * something can be done about it. A metric that only congratulates is a metric
 * nobody acts on.*
 *
 * HONESTY IS A DESIGN CONSTRAINT HERE. Every state where we do not know something
 * says so: a workspace too young for a baseline is told that rather than shown an
 * arc drawn against itself, a window with no answered lead shows an em dash
 * instead of "0 sec", and a workspace that got SLOWER is told that too. The issue
 * is explicit that the first disagreement with the crew's gut is what ends the
 * metric's usefulness, and a number that only ever improves is the fastest way
 * there.
 */
import { ArrowRight, Clock, TrendingDown, TrendingUp } from "lucide-react";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import { formatPhone } from "@/lib/format/phone";
import Link from "next/link";
import { useState } from "react";

import { Section } from "@/components/for-you/section";
import { LoadError } from "@/components/ui/load-error";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Skeleton } from "@/components/ui/skeleton";
import { ProportionRing } from "@/components/ui/proportion-ring";
import { useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import { useResponseTime } from '@/lib/api/reports';
import type { ResponseTimeReport, ResponseTimeWindow } from '@/lib/api/reports';
import { formatResponseTime, responseArcDirection } from "@loonext/shared";
import { cn } from "@/lib/utils";

const WINDOWS: readonly ResponseTimeWindow[] = [7, 30, 90];
const DEFAULT_WINDOW: ResponseTimeWindow = 30;

/**
 * The arc, in the words the customer would use.
 *
 * Returns null when there is no arc to draw, so the caller renders the honest
 * fallback rather than a hedged sentence about nothing.
 */
export function arcSentence(
  report: ResponseTimeReport,
  t: Translate,
): string | null {
  const direction = responseArcDirection(report.improved_by_seconds);
  if (!direction || report.baseline?.median_seconds == null) return null;
  const previous = formatResponseTime(report.baseline.median_seconds);
  return direction === "faster"
    ? t("inbox.responseArcDown", { previous })
    : t("inbox.responseArcUp", { previous });
}

/**
 * "2 leads nobody answered" — singular when it is one, because it often is.
 *
 * One string rather than JSX fragments: assembling it inline is how a missing
 * space ships, and it also put the copy out of reach of the parity guard that
 * keeps this sentence identical on Android and iOS.
 */
export function unansweredLine(count: number, t: Translate): string {
  return count === 1
    ? t("inbox.responseUnansweredOne")
    : t("inbox.responseUnansweredMany", { count });
}

/** Why there is no arc yet, said plainly rather than left blank. */
export function noArcReason(report: ResponseTimeReport, t: Translate): string {
  if (report.baseline_unavailable === "collecting" && report.baseline_progress) {
    return t("inbox.responseBaselineCollecting", { ...report.baseline_progress });
  }
  if (report.baseline_unavailable === "too_new") {
    return t("inbox.responseNoArcTooNew");
  }
  if (report.baseline_unavailable === "no_answered_leads") {
    return t("inbox.responseNoArcNoLeads");
  }
  // A baseline exists and the change is under a minute: the same performance
  // measured twice, which is not a story.
  return t("inbox.responseNoArcSame");
}

function Row({
  label,
  value,
  phoneNumber,
}: {
  label: string;
  value: string;
  phoneNumber?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <span className="text-[13px] text-app-muted-2">
        {label}
        {phoneNumber && <CopyablePhoneNumber number={phoneNumber} iconOnly className="ms-2 align-middle" />}
      </span>
      <span className="text-[13px] tabular-nums text-app-ink">{value}</span>
    </div>
  );
}

function NoLeadHeadline({ report, t }: { report: ResponseTimeReport; t: Translate }) {
  return (
    <div className="px-4 py-4 text-[13px] text-app-muted-2">
      <p>{t("inbox.responseNoLeads", { days: report.window.days })}</p>
      {report.baseline_progress && <p className="mt-1">{noArcReason(report, t)}</p>}
    </div>
  );
}

export function ResponseTimeCard() {
  const t = useT();
  const [chosenDays, setChosenDays] = useState<ResponseTimeWindow | null>(null);
  const days = chosenDays ?? DEFAULT_WINDOW;
  const [open, setOpen] = useState(false);
  const report = useResponseTime(days);

  // Nothing to measure takes no place on the page. Once somebody picks a range
  // the card stays, or an empty week would take the control away with it.
  const nothingYet =
    report.isPending || (report.data?.leads === 0 && !report.data.missed_callers?.total);
  if (chosenDays === null && nothingYet) return null;

  let reportBody;
  if (report.isPending) {
    reportBody = (
      <div className="space-y-2 px-4 py-4">
        <Skeleton className="h-8 w-24" />
        <Skeleton className="h-4 w-48" />
      </div>
    );
  } else if (report.isError || !report.data) {
    reportBody = (
      <LoadError
        variant="inline"
        message={t("inbox.responseLoadFailed")}
        onRetry={() => void report.refetch()}
        className="px-4 py-4"
      />
    );
  } else if (report.data.leads === 0 && !report.data.missed_callers?.total) {
    reportBody = <NoLeadHeadline report={report.data} t={t} />;
  } else {
    reportBody = (
      <>
        {report.data.leads === 0 ? (
          <NoLeadHeadline report={report.data} t={t} />
        ) : (
          <div className="px-4 pb-3 pt-4">
            <div className="flex items-baseline gap-2">
              {/* #540: how many of the leads got answered, as a shape.
                  "34 of 41" is arithmetic a reader has to do before it means
                  anything; the ring is read at a glance and remembered.
                  Absent when there were no leads in the window — an empty ring
                  beside a dash is a picture of nothing.
                  *Applying: Gamify & Coin Metrics — a ring somebody wants to
                  close beats a percentage they have to interpret.* */}
              {report.data.leads > 0 && (
                <ProportionRing
                  value={report.data.answered}
                  total={report.data.leads}
                  centre={`${report.data.answered}`}
                  label={t("inbox.responseRingAria", {
                    answered: report.data.answered,
                    leads: report.data.leads,
                  })}
                  className="shrink-0 self-center text-app-olive-deep"
                  size={40}
                />
              )}
              <Clock
                className="size-4 shrink-0 translate-y-[-1px] text-app-muted-2"
                strokeWidth={1.75}
                aria-hidden
              />
              {/* The median, large and tabular. Optically nudged rather than
                  mathematically centred against the icon.
                  *Applying: Optical Corrections.* */}
              <span className="shrink-0 whitespace-nowrap text-2xl font-semibold tabular-nums tracking-tight text-app-ink">
                {formatResponseTime(report.data.median_seconds)}
              </span>
              <span className="text-[13px] text-app-muted-2">
                {t("inbox.responseToAnswer")}
              </span>
            </div>

            {/* The arc: the accomplishment, and the sentence that gets
                repeated. Direction-coloured, never hidden when it is the
                wrong direction. */}
            {(() => {
              const sentence = arcSentence(report.data, t);
              const direction = responseArcDirection(
                report.data.improved_by_seconds,
              );
              if (!sentence) {
                return (
                  <p className="pt-1 text-[13px] text-app-muted-2">
                    {noArcReason(report.data, t)}
                  </p>
                );
              }
              const Icon =
                direction === "faster" ? TrendingDown : TrendingUp;
              return (
                <p
                  className={cn(
                    "flex items-center gap-1.5 pt-1 text-[13px] font-medium",
                    direction === "faster"
                      ? "text-app-olive-deep"
                      : "text-app-amber-ink",
                  )}
                >
                  <Icon className="size-3.5 shrink-0" strokeWidth={2} aria-hidden />
                  {sentence}
                </p>
              );
            })()}
          </div>

        )}

        {/* The leak, named, and a way to act on it. */}
        {report.data.unanswered > 0 && (
          <Link
            href="/inbox?awaiting=true"
            className="flex items-center gap-2 border-t border-app-line-soft px-4 py-2.5 text-[13px] transition-colors duration-150 ease-out hover:bg-app-hover"
          >
            <span className="flex-1 text-app-ink">
              {unansweredLine(report.data.unanswered, t)}
            </span>
            <ArrowRight
              className="size-4 shrink-0 text-app-muted-2"
              strokeWidth={1.75}
              aria-hidden
            />
          </Link>
        )}

        <div className="border-t border-app-line-soft">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="w-full px-4 py-2 text-left text-[12px] font-medium text-app-muted-2 transition-colors duration-150 ease-out hover:bg-app-hover"
          >
            {open
              ? t("inbox.responseHideDetails")
              : t("inbox.responseDetails")}
          </button>
          {open && (
            <div className="border-t border-app-line-soft px-4 py-2">
              {report.data.missed_callers && report.data.missed_callers.total > 0 && (
                <Link
                  href="/inbox?awaiting=only"
                  className="flex items-center gap-2 rounded-app-ctrl py-2 text-[13px] font-medium text-app-ink hover:underline"
                >
                  <span className="flex-1">
                    {t("inbox.responseMissedCallers", { ...report.data.missed_callers })}
                  </span>
                  <ArrowRight className="size-4 shrink-0 text-app-muted-2" strokeWidth={1.75} aria-hidden />
                </Link>
              )}
              <Row
                label={t("inbox.responseSlowest")}
                value={formatResponseTime(report.data.p90_seconds)}
              />
              <Row
                label={t("inbox.responseDuringHours", {
                  count: report.data.business_hours.leads,
                })}
                value={formatResponseTime(
                  report.data.business_hours.median_seconds,
                )}
              />
              <Row
                label={t("inbox.responseAfterHours", {
                  count: report.data.after_hours.leads,
                })}
                value={formatResponseTime(
                  report.data.after_hours.median_seconds,
                )}
              />
              {/* #482: only present when the leads arrived on more than
                  one number — the server decides that, so there is no
                  condition here to get wrong. Slowest first, because the
                  question is "which line is letting people down". */}
              {report.data.by_number.map((number) => (
                <Row
                  key={number.phone_number_id}
                  label={t("inbox.responseByNumber", {
                    number: formatPhone(number.number_e164),
                    count: number.leads - number.answered,
                  })}
                  phoneNumber={number.number_e164}
                  value={formatResponseTime(number.median_seconds)}
                />
              ))}
              {report.data.by_member?.map((member) => (
                <Row
                  key={member.user_id}
                  label={t("inbox.responseByMember", {
                    name: member.name ?? t("inbox.responseMemberFallback"),
                    count: member.answered,
                  })}
                  value={formatResponseTime(member.median_seconds)}
                />
              ))}
              {report.data.split_truncated && (
                // Said out loud. A cap that reports nothing reads as "we
                // looked at everything".
                <p className="pt-1.5 text-[11px] text-app-muted-2">
                  {t("inbox.responseSplitTruncated", {
                    limit: report.data.split_row_limit,
                    total: report.data.leads,
                  })}
                </p>
              )}
            </div>
          )}
        </div>
      </>
    );
  }

  return (
    <Section
      label={t("inbox.responseTimeTitle")}
      glance={report.data?.median_seconds == null ? undefined : formatResponseTime(report.data.median_seconds)}
      action={
        /* Segmented, not a dropdown: three choices are faster to hit than a
           menu, and the current window stays readable at a glance.
           *Applying: the Safety Principle — a familiar control in a
           conventional place.* */
        <SegmentedControl
          size="sm"
          ariaLabel={t("inbox.responseWindowAria")}
          value={String(days)}
          onChange={(value) => setChosenDays(Number(value) as ResponseTimeWindow)}
          options={WINDOWS.map((option) => ({
            value: String(option),
            label: t("inbox.analyticsWindowDays", { days: option }),
          }))}
        />
      }
    >
      {reportBody}
    </Section>
  );
}
