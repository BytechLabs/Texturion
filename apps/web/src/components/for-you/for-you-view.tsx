"use client";

import {
  DEFAULT_DASHBOARD_LAYOUT,
  movePanelTo,
  normaliseHiddenPanels,
  removePanel,
  showPanel,
} from "@loonext/shared";
import type { DashboardLayout, LayoutEntry, LayoutPanelId } from "@loonext/shared";
import { Search } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Fragment, useState } from "react";

import { ArrangePage } from "@/components/for-you/arrange-page";
import type { Arranging } from "@/components/for-you/arrange-page";
import { BentoLayout } from "@/components/for-you/bento-layout";
import type { BentoCell } from "@/components/for-you/bento-layout";
import { CalendarAttentionPanel } from "@/components/for-you/calendar-attention-panel";
import { LeadSourcesCard } from "@/components/for-you/lead-sources-card";
import { MoneyOwedSection } from "@/components/for-you/money-owed-section";
import { NeedsYouList } from "@/components/for-you/needs-you-list";
import { OutstandingQuotesSection } from "@/components/for-you/outstanding-quotes-section";
import { isHideablePanel, OnlyThisLine, PageOptions } from "@/components/for-you/page-layout";
import { PANEL_LABEL_KEYS, PANEL_SIZE_KEYS } from "@/components/for-you/panel-catalogue";
import { PipelineCard } from "@/components/for-you/pipeline-card";
import { RecentCallsSection } from "@/components/for-you/recent-calls-section";
import { EmergencyReplyOff } from "@/components/for-you/emergency-reply-off";
import { ReferralAsk } from "@/components/for-you/referral-ask";
import { ResponseTimeCard } from "@/components/for-you/response-time-card";
import { SatisfactionCard } from "@/components/for-you/satisfaction-card";
import { PanelLines, Section } from "@/components/for-you/section";
import { SpamReviewSection } from "@/components/for-you/spam-review-section";
import { OtherTasksSection, UnassignedTasksSection } from "@/components/for-you/task-rows";
import { WhileYouWait } from "@/components/for-you/while-you-wait";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { usePhoneLine } from "@/components/shell/phone-line";
import { useTaskClock } from "@/components/tasks/task-clock";
import type { TaskClock } from "@/components/tasks/task-clock";
import { ListSkeleton } from "@/components/ui/list-skeleton";
import { LoadError } from "@/components/ui/load-error";
import { PageFrame } from "@/components/ui/page-frame";
import { PageHeader } from "@/components/ui/page-header";
import { useT } from "@/i18n/provider";
import { useCalendarAttention } from "@/lib/api/calendar";
import { useForYou } from "@/lib/api/for-you";
import {
  useDashboardLayout,
  useHiddenPanels,
  useSetDashboardLayout,
  useSetHiddenPanels,
} from "@/lib/api/me-company";
import type { ForYou } from "@/lib/api/types";
import { useCompanyId } from "@/lib/company/provider";
import { isForToday, needsYou, waitingNotSent } from "@/lib/for-you/needs-you";
import { useNow } from "@/lib/use-now";

/** Where a calendar notification points. */
const DECISIONS_ID = "schedule-decisions";

/** Open the shared command-K palette (the search glyph in the header). */
function openCommand() {
  window.dispatchEvent(new Event("loonext:open-command"));
}

/**
 * /for-you, the page everybody lands on (D262): one list of what needs this
 * member today, then a line for each thing worth a look, which opens where it
 * stands. Somebody who wants a panel open for good arranges the page (#736).
 */
export function ForYouView() {
  const t = useT();
  const companyId = useCompanyId();
  const { lines } = usePhoneLine();
  const [chosen, setChosen] = useState<{ companyId: string; id: string | null }>({ companyId, id: null });
  const [arranging, setArranging] = useState(false);
  const { entries, arrange, announcement } = usePageLayout();
  const lineOptions =
    lines.length > 1
      ? [
          { id: null, label: t("inbox.forYouAllNumbers") },
          ...lines.map(({ id, name, number }) => ({ id, label: name === number ? number : `${name}, ${number}` })),
        ]
      : [];
  const line = lineOptions.find(({ id }) => id !== null && id === chosen.id && companyId === chosen.companyId);
  const forYou = useForYou(line?.id ?? undefined);
  const chooseLine = (id: string | null) => setChosen({ companyId, id });

  return (
    <PageFrame>
      <PageHeader
        className="mb-6"
        title={t("inbox.forYouTitle")}
        secondary={
          <>
            {/* A computer has these two in its top bar. */}
            <button
              type="button"
              onClick={openCommand}
              aria-label={t("inbox.forYouSearchAria")}
              aria-keyshortcuts="Meta+K Control+K"
              className="grid size-9 place-items-center rounded-app-ctrl text-app-ink transition-colors hover:bg-app-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
            >
              <Search className="size-4" strokeWidth={1.75} aria-hidden />
            </button>
            <span className="lg:hidden">
              <NotificationBell />
            </span>
            <PageOptions
              lines={lineOptions}
              line={line}
              onLine={chooseLine}
              onArrange={forYou.data ? () => setArranging(true) : undefined}
            />
          </>
        }
      />

      {line && (
        <div className="-mt-3 mb-4">
          <OnlyThisLine label={line.label} onClear={() => chooseLine(null)} />
        </div>
      )}

      {/* #310: only while the carriers have the number, when nothing else can happen. */}
      <div className="mb-6 empty:hidden">
        <WhileYouWait />
      </div>
      <div className="mb-6 empty:hidden">
        <EmergencyReplyOff />
      </div>

      {forYou.isPending && <LoadingList />}
      {forYou.isError && (
        <LoadError message={t("inbox.forYouLoadFailed")} onRetry={() => void forYou.refetch()} />
      )}
      {forYou.data && !forYou.isError && (
        <ForYouPage data={forYou.data} entries={entries} oneLine={line !== undefined} />
      )}
      <ArrangePage open={arranging} onClose={() => setArranging(false)} entries={entries} {...arrange} />
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </PageFrame>
  );
}

function LoadingList() {
  return (
    <div className="overflow-hidden rounded-app-card border border-app-line bg-app-paper">
      <ListSkeleton rows={5} avatar lines={2} className="p-3" />
    </div>
  );
}

/** Visits whose event a calendar changed, for somebody to decide on. Open when the notification brought them here. */
function CalendarDecisions({ clock }: { clock: TaskClock }) {
  const t = useT();
  const items = useCalendarAttention().data?.attention ?? [];
  if (items.length === 0) return null;
  return (
    <Section
      id={DECISIONS_ID}
      label={t("calendarFeed.attentionTitle")}
      figure={items.length}
      alert={t("calendarFeed.remindersStopped")}
      startsOpen={window.location.hash === `#${DECISIONS_ID}`}
    >
      <CalendarAttentionPanel items={items} clock={clock} />
    </Section>
  );
}

function ForYouPage({ data, entries, oneLine }: { data: ForYou; entries: readonly LayoutEntry[]; oneLine: boolean }) {
  const t = useT();
  const clock = useTaskClock(new Date(useNow()));
  const attention = useCalendarAttention();
  const asked = useSearchParams().get("panel");

  const { totals, triage } = data;
  const later = data.my_tasks.filter((task) => !isForToday(task, clock));
  const missed = new Map(
    [...data.waiting_on_you, ...(data.covering ?? []), ...(triage?.conversations ?? [])].flatMap(({ conversation_id: id, missed_call: call }) =>
      call ? [[id, call.at]] : [],
    ),
  );
  const panels: Record<LayoutPanelId, React.ReactNode> = {
    unassigned: (
      <UnassignedTasksSection tasks={triage?.tasks ?? []} total={totals?.triage_tasks ?? triage?.tasks.length ?? 0} />
    ),
    tasks: (
      <OtherTasksSection
        tasks={later}
        total={later.length + Math.max(0, (totals?.my_tasks ?? 0) - data.my_tasks.length)}
      />
    ),
    money_owed: <MoneyOwedSection />,
    outstanding_quotes: <OutstandingQuotesSection />,
    recent_calls: <RecentCallsSection missed={missed} />,
    response_time: <ResponseTimeCard startsOpen={asked === "response_time"} />,
    pipeline: <PipelineCard />,
    satisfaction: <SatisfactionCard />,
    lead_sources: <LeadSourcesCard />,
  };

  const cells: BentoCell[] = [
    {
      id: "needs",
      size: "needs",
      node: (
        <NeedsYouList
          needs={needsYou(data, clock)}
          notSent={waitingNotSent(data)}
          emptyTitle={t(oneLine ? "inbox.forYouLineEmpty" : "inbox.forYouAllCaughtUp")}
        />
      ),
    },
    ...inOrder(withAsked(entries, asked)).map((group, index): BentoCell =>
      Array.isArray(group)
        ? {
            id: `lines ${group[0] ?? ""}`,
            size: "line",
            node: (
              <PanelLines>
                {index === 0 && <CalendarDecisions clock={clock} />}
                {index === 0 && <SpamReviewSection />}
                {group.map((id) => <Fragment key={id}>{panels[id]}</Fragment>)}
              </PanelLines>
            ),
          }
        : { ...group, node: panels[group.id] },
    ),
  ];

  return (
    <div className="space-y-6">
      {attention.isError && (
        <LoadError
          variant="inline"
          message={t("calendarFeed.attentionLoadFailed")}
          onRetry={() => void attention.refetch()}
        />
      )}
      <BentoLayout cells={cells} />
      {/* #288: after the work, so the ask lands as earned. */}
      <ReferralAsk />
    </div>
  );
}

/** The monthly email names the response time, so its link shows that panel to somebody who took it off too. */
function withAsked(entries: readonly LayoutEntry[], asked: string | null): readonly LayoutEntry[] {
  const there = asked !== "response_time" || entries.some(({ id }) => id === asked);
  return there ? entries : [{ id: "response_time", size: "line" }, ...entries];
}

/**
 * What follows the list of needs, in its order: the lines that follow each
 * other share a card, and a panel that stays open keeps its place between them.
 * The first card is always there, for what can't be arranged.
 */
function inOrder(entries: readonly LayoutEntry[]): (LayoutPanelId[] | LayoutEntry)[] {
  const groups: (LayoutPanelId[] | LayoutEntry)[] = [[]];
  for (const entry of entries) {
    const last = groups.at(-1);
    if (entry.size !== "line") groups.push(entry);
    else if (Array.isArray(last)) last.push(entry.id);
    else groups.push([entry.id]);
  }
  return groups;
}

/** #736: the panels this member has on the page, and every way to change that. */
function usePageLayout() {
  const t = useT();
  // Read off the /v1/me payload the shell already holds, so the page is laid
  // out before it paints rather than rearranged after.
  const hidden = useHiddenPanels();
  const layout = useDashboardLayout() ?? DEFAULT_DASHBOARD_LAYOUT;
  const saveLayout = useSetDashboardLayout();
  const saveHidden = useSetHiddenPanels();
  const [announcement, setAnnouncement] = useState("");

  const name = (id: LayoutPanelId) => t(PANEL_LABEL_KEYS[id]);
  const commit = (next: DashboardLayout, message: string) => {
    saveLayout.mutate(next);
    setAnnouncement(message);
  };
  const arrange: Arranging = {
    onMoveTo: (id, target) => {
      const next = movePanelTo(layout, id, target);
      commit(
        next,
        t("inbox.forYouPanelMoved", {
          panel: name(id),
          position: next.panels.findIndex((entry) => entry.id === id) + 1,
          count: next.panels.length,
        }),
      );
    },
    onShow: (id, shows) => {
      if (shows === "hidden") {
        commit(removePanel(layout, id), t("inbox.forYouPanelRemoved", { panel: name(id) }));
        // The phones still read the hidden set, so they put it away too.
        if (isHideablePanel(id) && !hidden.includes(id)) {
          saveHidden.mutate(normaliseHiddenPanels([...hidden, id]));
        }
        return;
      }
      commit(showPanel(layout, id, shows), t("inbox.forYouPanelShows", { panel: name(id), size: t(PANEL_SIZE_KEYS[shows]) }));
      if (isHideablePanel(id) && hidden.includes(id)) {
        saveHidden.mutate(hidden.filter((panel) => panel !== id));
      }
    },
    onReset: () => {
      saveLayout.mutate(null);
      if (hidden.length > 0) saveHidden.mutate([]);
    },
  };

  return {
    entries: layout.panels.filter((entry) => !(isHideablePanel(entry.id) && hidden.includes(entry.id))),
    arrange,
    announcement,
  };
}
