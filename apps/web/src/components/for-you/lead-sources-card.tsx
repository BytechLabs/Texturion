"use client";

/**
 * #301: where this month's new customers came from. How many are unknown is a row in
 * the same list and on the same scale as the sources, never a footnote: a ranking built on a
 * third of the customers can be reordered by the other two thirds. While most
 * are unknown no source is named as the answer, and one line leads to the fix.
 */
import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { Section } from "@/components/for-you/section";
import { useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import { useLeadSourceReport } from '@/lib/api/reports';
import type { LeadSourceReport } from '@/lib/api/reports';

/** How many sources get their own row before the rest are folded together. */
const TOP_N = 4;

/** Zero from an API that is older than this page (#232). */
function widgetCount(report: LeadSourceReport): number {
  return report.widget ?? 0;
}

/**
 * Every channel this window can name, biggest first. The website is one of
 * them (#232), ranked with the rest. Same tie-break as the server's, so equal
 * counts do not shuffle between a phone and a laptop.
 */
function rankedChannels(report: LeadSourceReport, t: Translate): { name: string; total: number }[] {
  const channels = report.sources.map(({ name, total }) => ({ name, total }));
  if (widgetCount(report) > 0) channels.push({ name: t("inbox.leadSourcesWebsite"), total: widgetCount(report) });
  return channels.toSorted((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

/** The rows to render: the top few, then everything else as one. */
export function visibleRows(report: LeadSourceReport, t: Translate): { name: string; total: number }[] {
  const ranked = rankedChannels(report, t);
  const rest = ranked.slice(TOP_N);
  if (rest.length === 0) return ranked;
  return [
    ...ranked.slice(0, TOP_N),
    {
      name: t("inbox.leadSourcesMore", { count: rest.length }),
      total: rest.reduce((sum, source) => sum + source.total, 0),
    },
  ];
}

function SetUpLink({ children }: { children: React.ReactNode }) {
  return (
    <Link
      href="/settings/numbers#lead-sources"
      className="mt-2 inline-flex items-center gap-1 py-1 text-sm text-primary hover:underline"
    >
      {children}
      <ArrowRight className="size-3.5" strokeWidth={1.75} aria-hidden />
    </Link>
  );
}

export function LeadSourcesCard() {
  const t = useT();
  const { data } = useLeadSourceReport(30);
  if (!data || data.total === 0) return null;

  // Nothing set up and no customers from the website: one sentence about how to
  // start says more than a table whose only row is a reproach.
  if (data.sources.length === 0 && widgetCount(data) === 0) {
    return (
      <Section label={t("inbox.leadSourcesTitle")} padded>
        <p className="text-sm text-app-muted">{t("inbox.leadSourcesNoneSetUp")}</p>
        <SetUpLink>{t("inbox.leadSourcesSetOneUp")}</SetUpLink>
      </Section>
    );
  }

  const rows = visibleRows(data, t);
  const max = Math.max(...rows.map((row) => row.total), data.unknown, 1);
  // The server decides when too few are known to say which source leads.
  const mostlyUnknown = Boolean(data.note);

  return (
    <Section
      label={t("inbox.leadSourcesTitle")}
      glance={mostlyUnknown ? undefined : rows[0]?.name}
      action={<span className="text-[11px] font-normal">{t("inbox.pipelineWindow")}</span>}
      padded
    >
      <ul className="space-y-1.5">
        {rows.map((row) => (
          <Row key={row.name} name={row.name} total={row.total} max={max} />
        ))}
        {data.unknown > 0 && <Row name={t("inbox.leadSourcesUnknown")} total={data.unknown} max={max} muted />}
      </ul>
      {mostlyUnknown && <SetUpLink>{t("inbox.leadSourcesCover")}</SetUpLink>}
    </Section>
  );
}

function Row({
  name,
  total,
  max,
  muted = false,
}: {
  name: string;
  total: number;
  max: number;
  muted?: boolean;
}) {
  return (
    <li className="flex items-center gap-3">
      <span
        className={
          `min-w-[7rem] truncate text-sm ${  muted ? "text-muted-foreground" : ""}`
        }
      >
        {name}
      </span>
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-accent/60">
        <span
          className={`block h-full rounded-full ${  muted ? "bg-muted-foreground/40" : "bg-primary/70"}`}
          style={{ width: `${Math.round((total / max) * 100)}%` }}
        />
      </span>
      {/* #238: a MINIMUM width, not a fixed one. `w-8` holds three digits and
          clips a fourth, so a workspace with a thousand conversations in a
          month would read a different number than it had — the same shape as
          the phones' fixed 28dp/28pt count columns, which folded "14" onto two
          lines at 200% text. The label beside it already uses `min-w-`, which
          is why web has no Dynamic Type defect and this one is scale-agnostic:
          it is about the count, not the setting. */}
      <span className="min-w-8 text-right text-sm tabular-nums">{total}</span>
    </li>
  );
}
