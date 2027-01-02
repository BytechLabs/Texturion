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
 * So: the figure, the arc beside it, and plain rows under them (D284). With
 * nothing to compare to there is no arc, and no sentence about that either.
 *
 * *Applying: Loss Aversion — the unanswered count is framed as leads nobody
 * answered, not as a neutral "response rate", and it names them, so something
 * can be done about it (D380). A metric that only congratulates is a metric
 * nobody acts on.*
 *
 * HONESTY IS A DESIGN CONSTRAINT HERE. A window with no answered lead shows an em
 * dash instead of "0 sec", and a workspace that got SLOWER is told so. A number
 * that only ever improves is the fastest way to end the metric's usefulness.
 */
import { firstMenuRows } from "@/components/for-you/menu-row";
import { Avatar, Row, SeeAll, ShowAll } from "@/components/for-you/row";
import { Section, useLeftAs } from "@/components/for-you/section";
import { LoadError } from "@/components/ui/load-error";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Skeleton } from "@/components/ui/skeleton";
import { Timestamp } from "@/components/ui/timestamp";
import { useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import { useResponseTime } from '@/lib/api/reports';
import type { ResponseTimeReport, ResponseTimeWindow } from '@/lib/api/reports';
import { contactDisplayName, formatPhone } from "@/lib/format/phone";
import { formatResponseTime, responseArcDirection } from "@loonext/shared";
import { cn } from "@/lib/utils";

const WINDOWS: readonly ResponseTimeWindow[] = [7, 30, 90];
const DEFAULT_WINDOW: ResponseTimeWindow = 30;

/** How long an answer took, in the reader's language and the words a call's length uses. */
function inWords(t: Translate, seconds: number | null): string {
  return formatResponseTime(seconds, (unit, count) => {
    switch (unit) {
      case "day": {
        return count === 1 ? t("inbox.responseDaysOne") : t("inbox.responseDaysMany", { count });
      }
      case "hour": {
        return t("misc.callDurationHours", { count });
      }
      case "minute": {
        return t("misc.callDurationMinutes", { count });
      }
      case "second": {
        return t("misc.callDurationSeconds", { count });
      }
    }
  });
}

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
  const previous = inWords(t, report.baseline.median_seconds);
  return direction === "faster"
    ? t("inbox.responseArcDown", { previous })
    : t("inbox.responseArcUp", { previous });
}

/**
 * "2 new customers nobody answered" — singular when it is one, because it often is.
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

/** The arc, or that nothing much changed. Null while there is nothing to compare to. */
export function comparison(report: ResponseTimeReport, t: Translate): string | null {
  const compared = report.baseline?.median_seconds != null && report.median_seconds !== null;
  return arcSentence(report, t) ?? (compared ? t("inbox.responseNoArcSame") : null);
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <span className="text-[13px] text-app-muted-2">{label}</span>
      <span className="text-[13px] tabular-nums text-app-ink">{value}</span>
    </div>
  );
}

/** Who they are, so somebody can still write or call (D380). Answering one takes them off. */
function Unanswered({ report, t }: { report: ResponseTimeReport; t: Translate }) {
  const [showAll, setShowAll] = useLeftAs("unanswered", false);
  const { unanswered, unanswered_customers: named = [] } = report;
  if (unanswered === 0) return null;
  const rows = showAll ? named : firstMenuRows(named);
  // The server names the newest hundred.
  const rest = unanswered - named.length;
  return (
    <div>
      <p className="px-4 pb-1 pt-3 text-[13px] font-medium text-app-ink">{unansweredLine(unanswered, t)}</p>
      <div className="divide-y divide-app-line">
        {rows.map((row) => (
          <Row
            key={row.conversation_id}
            href={`/inbox/${row.conversation_id}`}
            lead={<Avatar name={contactDisplayName(row.contact, t)} />}
            title={contactDisplayName(row.contact, t)}
            figure={<Timestamp at={row.opened_at} style="short" />}
          />
        ))}
        {rows.length < named.length && <ShowAll count={named.length} onShow={() => setShowAll(true)} />}
        {rows.length === named.length && rest > 0 && (
          <SeeAll label={t("inbox.forYouMoreInInbox", { count: String(rest) })} href="/inbox?awaiting=true" />
        )}
      </div>
    </div>
  );
}

function NoLeadHeadline({ report, t }: { report: ResponseTimeReport; t: Translate }) {
  return (
    <p className="px-4 py-4 text-[13px] text-app-muted-2">
      {t("inbox.responseNoLeads", { days: report.window.days })}
    </p>
  );
}

/** Where the time goes. */
function Figures({ report, t }: { report: ResponseTimeReport; t: Translate }) {
  const { business_hours: open, after_hours: closed, by_number: numbers, by_member: members } = report;
  // Half of a split says what the figure above already does.
  const hasBothHalves = open.leads > 0 && closed.leads > 0;
  if (!hasBothHalves && numbers.length === 0 && !members?.length) return null;
  return (
    <div className="px-4 py-2">
      {hasBothHalves && (
        <>
          <Figure label={t("inbox.responseDuringHours")} value={inWords(t, open.median_seconds)} />
          <Figure label={t("inbox.responseAfterHours")} value={inWords(t, closed.median_seconds)} />
        </>
      )}
      {/* #482: only when leads arrived on more than one number, slowest first. The server decides. */}
      <div className={cn(hasBothHalves && numbers.length > 0 && "pt-2")}>
        {numbers.map((number) => (
          <Figure key={number.phone_number_id} label={number.label ?? formatPhone(number.number_e164)} value={inWords(t, number.median_seconds)} />
        ))}
      </div>
      <div className={cn((hasBothHalves || numbers.length > 0) && members?.length && "pt-2")}>
        {members?.map((member) => (
          <Figure
            key={member.user_id}
            label={member.name ?? t("inbox.responseMemberFallback")}
            value={inWords(t, member.median_seconds)}
          />
        ))}
      </div>
      {hasBothHalves && report.split_truncated && (
        <p className="pt-1.5 text-[11px] text-app-muted-2">
          {t("inbox.responseSplitTruncated", { limit: report.split_row_limit })}
        </p>
      )}
    </div>
  );
}

export function ResponseTimeCard() {
  const t = useT();
  const [chosenDays, setChosenDays] = useLeftAs<ResponseTimeWindow | null>("response days", null);
  const days = chosenDays ?? DEFAULT_WINDOW;
  const report = useResponseTime(days);

  // Nothing to measure takes no place on the page. Once somebody picks a range
  // the card stays, or an empty week would take the control away with it.
  const nothingYet = report.isPending || report.data?.leads === 0;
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
  } else if (report.data.leads === 0) {
    reportBody = <NoLeadHeadline report={report.data} t={t} />;
  } else {
    reportBody = (
      <>
          <div className="px-4 pb-3 pt-4">
            <div className="flex items-baseline gap-2">
              <span className="shrink-0 whitespace-nowrap text-2xl font-semibold tabular-nums tracking-tight text-app-ink">
                {inWords(t, report.data.median_seconds)}
              </span>
              <span className="text-[13px] text-app-muted-2">
                {t("inbox.responseToAnswer")}
              </span>
            </div>

            {/* Coloured by direction, and never hidden when it is the wrong one. */}
            {(() => {
              const sentence = comparison(report.data, t);
              if (!sentence) return null;
              const direction = responseArcDirection(report.data.improved_by_seconds);
              return (
                <p
                  className={cn(
                    "pt-1 text-[13px]",
                    direction ? "font-medium" : "text-app-muted-2",
                    direction === "faster" && "text-app-olive-deep",
                    direction === "slower" && "text-app-amber-ink",
                  )}
                >
                  {sentence}
                </p>
              );
            })()}
          </div>
        <Figures report={report.data} t={t} />
        <Unanswered report={report.data} t={t} />
      </>
    );
  }

  return (
    <Section
      id="response-time"
      startsOpen={window.location.hash === "#response-time"}
      label={t("inbox.responseTimeTitle")}
      glance={report.data?.median_seconds == null ? undefined : inWords(t, report.data.median_seconds)}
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
