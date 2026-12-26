"use client";

import { roleHasCapability, USAGE_EXPORT_CAPABILITY } from "@loonext/shared";
import { Gauge, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { AiUsage } from "@/components/settings/ai-usage";
import { AttentionNotice } from "@/components/settings/attention-notice";
import { CapDialog } from "@/components/settings/cap-control";
import { ExportUsage } from "@/components/settings/export-usage";
import { SettingsCard, SettingsPage } from "@/components/settings/section";
import { onSettingsAnchor } from "@/components/settings/settings-search";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ItemRow } from "@/components/ui/item-row";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import type { MessageKey, Translate } from "@/i18n/provider";
import { useCompany } from "@/lib/api/companies";
import type { Usage, UsageMonth } from "@/lib/api/types";
import { useUsage } from "@/lib/api/usage";
import { useActiveCompany } from "@/lib/company/provider";
import { capSegments, MAX_CAP_MULTIPLIER, normalizeMultiplier } from "@/lib/settings/cap-control";
import { ownMoney } from "@/lib/settings/own-money";
import { cn } from "@/lib/utils";

function periodRange(t: Translate, usage: Usage): string | null {
  if (!usage.period_start || !usage.period_end) return null;
  const options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };
  const start = new Date(usage.period_start).toLocaleDateString(t.locale,
    options,
  );
  const end = new Date(usage.period_end).toLocaleDateString(t.locale, options);
  return t("appShell.usagePeriodRange", { start, end });
}

/**
 * #178: where this period stands, in words. The amounts of texts and minutes are behind
 * "Show the numbers" (D34).
 *
 * The server's status is about how the whole period is going, so it can be quiet while the
 * plan is already used up. Being past the plan is read from the numbers themselves.
 */
function FairUseRow({ usage }: { usage: Usage }) {
  const t = useT();
  const { voice } = usage;
  const money = (cents: number) => ownMoney(cents, usage.currency, t.locale);
  const isPast =
    usage.used_segments > usage.included_segments ||
    (voice.included_minutes > 0 && voice.used_minutes > voice.included_minutes);
  const soFar = usage.projected_overage_cents + (voice.projected_overage_cents ?? 0);
  // The prices are null for a role that can't see billing.
  const byEnd =
    usage.status === "quiet" ? 0 : (usage.overage_projection?.projected_overage_cents ?? 0);

  if (!isPast && byEnd === 0) {
    return <ItemRow title={t("settingsMore.usageWithinFairUse")} href="/legal/fair-use" />;
  }
  const detail = [
    isPast && soFar > 0 && t("settingsMore.usageExtraSoFar", { amount: money(soFar) }),
    byEnd > soFar && t("settingsMore.usageExtraByEnd", { amount: money(byEnd) }),
  ].filter(Boolean);
  return (
    <ItemRow
      // The notice above a paused period already has the triangle.
      leading={
        usage.status !== "capped" && (
          <TriangleAlert className="size-4 shrink-0 text-warning" strokeWidth={1.75} aria-hidden />
        )
      }
      title={t(isPast ? "settingsMore.usagePastPlan" : "settingsMore.usageOnPacePast")}
      detail={detail.join(" ")}
      href="/legal/fair-use"
    />
  );
}

/** The caps this period has. A null message cap is old data and means the ceiling (#42). */
function capsOf(usage: Usage) {
  const { voice } = usage;
  const cap = usage.cap_segments ?? capSegments(usage.included_segments, null);
  // The server counts calls in seconds, so its word on a reached cap wins.
  return {
    messages: {
      used: usage.used_segments,
      cap,
      isReached: usage.sending_capped ?? usage.used_segments >= cap,
    },
    minutes: voice.cap_minutes
      ? {
          used: voice.used_minutes,
          cap: voice.cap_minutes,
          isReached: usage.calling_capped ?? voice.used_minutes >= voice.cap_minutes,
        }
      : null,
  };
}

/** What stopped at the spending cap, or is about to, and the one thing to do. */
function CapNotice({ usage, onRaise }: { usage: Usage; onRaise?: () => void }) {
  const t = useT();
  const { messages, minutes } = capsOf(usage);
  const areTextsPaused = messages.isReached;
  const areCallsPaused = minutes?.isReached ?? false;
  const isPaused = areTextsPaused || areCallsPaused;

  let text;
  if (isPaused) {
    let key: MessageKey = "settingsMore.usagePausedBoth";
    if (!areCallsPaused) key = "settingsMore.usagePausedTexts";
    else if (!areTextsPaused) key = "settingsMore.usagePausedCalls";
    text = t(key, {
      date: new Date(usage.period_end ?? Date.now()).toLocaleDateString(t.locale, {
        month: "long",
        day: "numeric",
      }),
    });
  } else {
    const isCalling = minutes !== null && minutes.used / minutes.cap > messages.used / messages.cap;
    const near = isCalling ? minutes : messages;
    text = t(isCalling ? "settingsMore.usageNearCapMinutes" : "settingsMore.usageNearCapMessages", {
      used: near.used.toLocaleString(t.locale),
      cap: near.cap.toLocaleString(t.locale),
    });
  }

  return (
    <AttentionNotice
      action={
        onRaise && (
          <Button variant={isPaused ? "default" : "outline"} onClick={onRaise}>
            {t("settingsMore.usageRaiseCap")}
          </Button>
        )
      }
    >
      {text}
    </AttentionNotice>
  );
}

function monthLabel(month: string, locale: string, long = false): string {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(year, (monthNumber ?? 1) - 1, 1).toLocaleDateString(
    locale,
    long ? { month: "long", year: "numeric" } : { month: "short" },
  );
}

/** G8: the months we have, up to six. This month is dark, the ones before it are pale. */
function HistoryBars({ history }: { history: UsageMonth[] }) {
  const t = useT();
  const max = Math.max(1, ...history.map((entry) => entry.segments));
  return (
    <div
      role="img"
      aria-label={t("appShell.usageHistoryAria", {
        months: history
          .map((entry) => `${monthLabel(entry.month, t.locale, true)}: ${entry.segments}`)
          .join(". "),
      })}
    >
      <div aria-hidden className="flex items-end gap-2 sm:gap-3">
        {history.map((entry, index) => (
          <div
            key={entry.month}
            className="flex min-w-0 flex-1 flex-col items-center gap-1.5"
          >
            <span className="text-xs tabular-nums text-muted-foreground">
              {entry.segments.toLocaleString(t.locale)}
            </span>
            <div className="flex h-24 w-full max-w-14 items-end">
              <div
                className={cn(
                  "w-full rounded-t-sm transition-all duration-200 ease-out",
                  entry.segments > 0 && (index === history.length - 1 ? "bg-chart-1" : "bg-chart-1/45"),
                  entry.segments === 0 && "h-0.5 bg-border",
                )}
                style={
                  entry.segments === 0
                    ? undefined
                    : {
                        height: `${Math.max(4, Math.round((entry.segments / max) * 100))}%`,
                      }
                }
              />
            </div>
            <span className="text-xs text-muted-foreground">
              {monthLabel(entry.month, t.locale)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** The settings the search finds in here, so arriving at one unfolds them. */
const NUMBER_ANCHORS = new Set([
  "usage-this-period",
  "usage-lou",
  "usage-history",
  "usage-counting",
]);

/** #178: every raw number lives here, for the owner, folded away on arrival. */
function UsageNumbers({ usage }: { usage: Usage }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { voice } = usage;
  const number = (value: number) => value.toLocaleString(t.locale);

  useEffect(
    () =>
      onSettingsAnchor((anchor) => {
        if (NUMBER_ANCHORS.has(anchor)) setOpen(true);
      }),
    [],
  );

  return (
    <div>
      <ItemRow
        title={t("appShell.usageShowNumbers")}
        isExpanded={open}
        onOpen={() => setOpen(!open)}
      />
      {open && (
        <div className="space-y-8 pt-4 pb-3">
          <NumbersSection id="usage-this-period" title={periodRange(t, usage) ?? t("appShell.usageThisPeriod")}>
            <div className="divide-y divide-border-subtle">
              <ItemRow
                title={t("settingsMore.usageSent")}
                value={t("settingsMore.usageOfIncluded", {
                  used: number(usage.used_segments),
                  included: number(usage.included_segments),
                })}
              />
              {usage.overage_segments > 0 && (
                <ItemRow
                  title={t("settingsMore.usageExtraMessages")}
                  detail={number(usage.overage_segments)}
                  value={ownMoney(usage.projected_overage_cents, usage.currency, t.locale)}
                />
              )}
              {usage.inbound_segments > 0 && (
                <ItemRow
                  title={t("settingsMore.usageReceived")}
                  detail={t("settingsMore.usageAlwaysFree")}
                  value={number(usage.inbound_segments)}
                />
              )}
              {voice.included_minutes > 0 && (
                <ItemRow
                  title={t("settingsMore.usageCallingMinutes")}
                  value={t("settingsMore.usageOfIncluded", {
                    used: number(voice.used_minutes),
                    included: number(voice.included_minutes),
                  })}
                />
              )}
              {voice.overage_billed && voice.overage_minutes > 0 && (
                <ItemRow
                  title={t("settingsMore.usageExtraMinutes")}
                  detail={number(voice.overage_minutes)}
                  value={ownMoney(voice.projected_overage_cents ?? 0, usage.currency, t.locale)}
                />
              )}
            </div>
          </NumbersSection>

          {(usage.ai?.length ?? 0) > 0 && (
            <NumbersSection id="usage-lou" title={t("appShell.usageLouTitle")}>
              <AiUsage features={usage.ai ?? []} />
            </NumbersSection>
          )}

          {usage.history.length > 0 && (
            <NumbersSection id="usage-history" title={t("appShell.usageByMonth")}>
              <HistoryBars history={usage.history} />
            </NumbersSection>
          )}

          <NumbersSection id="usage-counting" title={t("appShell.usageCountingTitle")}>
            <p className="text-sm text-muted-foreground">{t("settingsMore.usageCounting")}</p>
          </NumbersSection>
        </div>
      )}
    </div>
  );
}

function NumbersSection({
  id,
  title,
  children,
}: Readonly<{ id: string; title: string; children: React.ReactNode }>) {
  return (
    <section id={id}>
      <h2 className="mb-2 text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** Human name for a destination bucket. */
function countryLabel(t: Translate, code: string): string {
  if (code === "US") return t("appShell.usageCountryUs");
  if (code === "CA") return t("appShell.usageCountryCa");
  return t("appShell.usageCountryElsewhere");
}

/**
 * #426: whether texts are landing. Counts, not a rate: a few texts a week make
 * one disconnected number look like a problem. Unfolds per country only when
 * there is more than one.
 */
function DeliveryRow({ usage }: { usage: Usage }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { delivery } = usage;
  if (!delivery || delivery.delivered + delivery.failed + delivery.pending === 0) return null;

  const number = (value: number) => value.toLocaleString(t.locale);
  const detail = [
    delivery.failed > 0 && t("settingsMore.usageNotDelivered", { count: number(delivery.failed) }),
    delivery.pending > 0 && t("settingsMore.usageOnTheWay", { count: number(delivery.pending) }),
  ].filter(Boolean);
  const countries = delivery.by_country.filter(
    (row) => row.delivered + row.failed + row.pending > 0,
  );
  const unfolds = countries.length > 1;

  return (
    <div id="usage-delivery">
      <ItemRow
        title={t("settingsMore.usageDelivered")}
        detail={detail.join(", ")}
        value={number(delivery.delivered)}
        isExpanded={unfolds ? open : undefined}
        onOpen={unfolds ? () => setOpen(!open) : undefined}
      />
      {open && (
        <ul className="space-y-1.5 pb-3 text-sm text-muted-foreground">
          {countries.map((row) => (
            <li key={row.country} className="flex justify-between gap-4">
              <span>{countryLabel(t, row.country)}</span>
              <span className="tabular-nums">
                {row.rate === null
                  ? t("appShell.usageDeliveryOfTotal", {
                      delivered: number(row.delivered),
                      total: number(row.delivered + row.failed),
                    })
                  : `${Math.round(row.rate * 100)}%`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PeriodUsage({ usage, capMultiplier }: { usage: Usage; capMultiplier: number }) {
  const t = useT();
  const { role } = useActiveCompany();
  const [isCapOpen, setIsCapOpen] = useState(false);
  const isOwner = role === "owner";
  const openCap = isOwner ? () => setIsCapOpen(true) : undefined;
  const onRaise = capMultiplier < MAX_CAP_MULTIPLIER ? openCap : undefined;
  const { messages, minutes } = capsOf(usage);
  // While paused, the notice's "Raise the cap" opens the same window as the row.
  const isRowLeftOut =
    onRaise !== undefined &&
    usage.status === "capped" &&
    (messages.isReached || (minutes?.isReached ?? false));

  return (
    <div className="space-y-6">
      {usage.status === "capped" && (
        <div id={isRowLeftOut ? "spending-cap" : undefined}>
          <CapNotice usage={usage} onRaise={onRaise} />
        </div>
      )}

      <SettingsCard>
        <div className="-my-2 divide-y divide-border-subtle">
          <FairUseRow usage={usage} />
          <DeliveryRow usage={usage} />
          {!isRowLeftOut && (
            <div id="spending-cap">
              <ItemRow
                title={t("appShell.usageSpendingCapTitle")}
                detail={isOwner ? undefined : t("settingsMore.usageOnlyOwnerCap")}
                value={t("settingsMore.usageMessagesCount", {
                  count: messages.cap.toLocaleString(t.locale),
                })}
                onOpen={openCap}
              />
            </div>
          )}
        </div>
      </SettingsCard>

      {roleHasCapability(role, USAGE_EXPORT_CAPABILITY) && (
        <SettingsCard>
          <div className="-my-2 divide-y divide-border-subtle">
            <ExportUsage />
            {isOwner && <UsageNumbers usage={usage} />}
          </div>
        </SettingsCard>
      )}

      <CapDialog
        open={isCapOpen}
        onOpenChange={setIsCapOpen}
        current={capMultiplier}
        includedMessages={usage.included_segments}
        includedMinutes={usage.voice.cap_minutes === null ? null : usage.voice.included_minutes}
        allowanceCost={usage.allowance_overage_cents ?? null}
        currency={usage.currency}
      />
    </div>
  );
}

export default function UsageSettingsPage() {
  const t = useT();
  const usage = useUsage();
  const company = useCompany();

  const pending = usage.isPending || company.isPending;
  const error = usage.isError || company.isError;

  let billingPeriod;
  if (pending) {
    billingPeriod = (
      <div className="space-y-4" aria-label={t("appShell.usageLoading")}>
        <Skeleton className="h-36 w-full rounded-lg" />
        <Skeleton className="h-24 w-full rounded-lg" />
      </div>
    );
  } else if (error) {
    billingPeriod = (
      <LoadError
        onRetry={() => {
          void usage.refetch();
          void company.refetch();
        }}
      />
    );
  } else if (usage.data.period_start === null) {
    billingPeriod = (
      <SettingsCard>
        <EmptyState
          icon={<Gauge strokeWidth={1.5} aria-hidden />}
          title={t("appShell.usageNoPlanTitle")}
          description={t("appShell.usageNoPlanDescription")}
          action={
            <Button asChild variant="outline" size="sm">
              <Link href="/settings/billing">
                {t("appShell.usageSeeBilling")}
              </Link>
            </Button>
          }
        />
      </SettingsCard>
    );
  } else {
    billingPeriod = (
      <PeriodUsage
        usage={usage.data}
        capMultiplier={normalizeMultiplier(company.data.overage_cap_multiplier)}
      />
    );
  }

  return <SettingsPage title={t("appShell.usageTitle")}>{billingPeriod}</SettingsPage>;
}
