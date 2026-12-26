"use client";

import { Download, ShieldCheck } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { SettingsCard, SettingsPage } from "@/components/settings/section";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterButton } from "@/components/ui/filter-button";
import { HeaderMoreMenu } from "@/components/ui/header-more-menu";
import { Label } from "@/components/ui/label";
import { LoadError } from "@/components/ui/load-error";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SimpleSelect } from "@/components/ui/simple-select";
import { Skeleton } from "@/components/ui/skeleton";
import { Timestamp } from "@/components/ui/timestamp";
import { useLocale } from "@/i18n/provider";
import type { MessageKey } from "@/i18n/translate";
import { AUDIT_KINDS, fetchAuditLogCsv, useAuditLog } from "@/lib/api/audit-log";
import type { AuditKind, AuditLogFilters } from "@/lib/api/audit-log";
import { triggerBlobDownload } from "@/lib/api/contacts-export";
import { useMembers } from "@/lib/api/team";
import { useCompanyId } from "@/lib/company/provider";
import { formatWallPeriod } from "@/lib/format/time";
import { auditMonths, auditWindow, LAST_WEEK } from "@/lib/settings/audit-window";
import { updateSearch } from "@/lib/url/search-state";

/** A select cannot hold an empty value. */
const ANY = "any";
const UUID = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

const KIND_LABELS: Record<AuditKind, MessageKey> = {
  team: "appShell.historyKindTeam",
  customers: "appShell.historyKindCustomers",
  deletions: "appShell.historyKindDeletions",
  numbers: "appShell.historyKindNumbers",
  settings: "appShell.historyKindSettings",
  billing: "appShell.historyKindBilling",
};

type FilterName = "actor" | "kind" | "when";

function setFilter(name: FilterName, value: string) {
  updateSearch((params) => {
    if (value === ANY) params.delete(name);
    else params.set(name, value);
  });
}

function clearFilters() {
  updateSearch((params) => {
    for (const name of ["actor", "kind", "when"] satisfies FilterName[]) params.delete(name);
  });
}

/**
 * /settings/audit-log (#231): who changed what in this workspace. The server
 * writes each line, so this page only filters and lists them (D190).
 *
 * Owners and admins only. The API enforces it: a member's request 403s.
 */
export default function AuditLogPage() {
  const { locale, t } = useLocale();
  const companyId = useCompanyId();
  const search = useSearchParams();
  const [exporting, setExporting] = useState(false);

  const now = new Date();
  const actor = search.get("actor") ?? "";
  const filters: AuditLogFilters = {
    actor: UUID.test(actor) ? actor : undefined,
    kind: AUDIT_KINDS.find((kind) => kind === search.get("kind")),
    ...auditWindow(search.get("when"), now),
    lang: locale,
  };
  const when = filters.since ? (search.get("when") ?? ANY) : ANY;
  const isFiltered = Boolean(filters.actor ?? filters.kind ?? filters.since);

  const log = useAuditLog(filters);
  const entries = log.data?.pages.flatMap((page) => page.data) ?? [];
  // Rows of the filter before stay until the new ones are here. An empty answer doesn't.
  const isLoading = log.isPending || (log.isPlaceholderData && entries.length === 0);
  const hasFilter = isFiltered || log.isPlaceholderData || entries.length > 0;

  async function exportCsv() {
    setExporting(true);
    try {
      triggerBlobDownload(await fetchAuditLogCsv(companyId, filters), "audit-log.csv");
    } catch {
      toast.error(t("appShell.historyExportFailed"));
    } finally {
      setExporting(false);
    }
  }

  let list;
  if (log.isError) {
    list = <LoadError onRetry={() => void log.refetch()} />;
  } else if (isLoading) {
    list = (
      <SettingsCard>
        <div className="space-y-6">
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="h-5 w-3/5" />
        </div>
      </SettingsCard>
    );
  } else if (entries.length === 0) {
    list = (
      <SettingsCard>
        <EmptyState
          size="panel"
          icon={<ShieldCheck strokeWidth={1.75} />}
          title={t(isFiltered ? "appShell.historyNoMatch" : "appShell.historyEmptyTitle")}
          description={isFiltered ? undefined : t("appShell.historyEmptyBody")}
          action={
            isFiltered && (
              <Button variant="outline" size="sm" onClick={clearFilters}>
                {t("tasks.clearFilters")}
              </Button>
            )
          }
        />
      </SettingsCard>
    );
  } else {
    list = (
      <SettingsCard>
        <ul className="divide-y">
          {entries.map((entry) => (
            <li
              key={entry.id}
              className="flex flex-col gap-0.5 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-baseline sm:gap-6"
            >
              <p className="min-w-0 flex-1 break-words text-sm">{entry.summary}</p>
              <Timestamp
                at={entry.occurred_at}
                style="long"
                className="shrink-0 text-xs text-muted-foreground"
              />
            </li>
          ))}
        </ul>
        {log.hasNextPage && (
          <div className="mt-3 border-t pt-3 text-center">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void log.fetchNextPage()}
              disabled={log.isFetchingNextPage}
            >
              {log.isFetchingNextPage
                ? t("appShell.historyLoadingMore")
                : t("appShell.historyShowOlder")}
            </Button>
          </div>
        )}
      </SettingsCard>
    );
  }

  return (
    <SettingsPage
      id="audit-log"
      title={t("appShell.historyTitle")}
      description={t("appShell.historyDescription")}
      actions={
        hasFilter && (
          <>
            <AuditFilter filters={filters} when={when} now={now} />
            {entries.length > 0 && (
              <HeaderMoreMenu>
                <DropdownMenuItem disabled={exporting} onSelect={() => void exportCsv()}>
                  <Download strokeWidth={1.75} aria-hidden />
                  {t("appShell.historyExportCsv")}
                </DropdownMenuItem>
              </HeaderMoreMenu>
            )}
          </>
        )
      }
    >
      {list}
    </SettingsPage>
  );
}

/** The three filters, behind the button that says how many are on. */
function AuditFilter({
  filters,
  when,
  now,
}: {
  filters: AuditLogFilters;
  when: string;
  now: Date;
}) {
  const { locale, t } = useLocale();
  const members = useMembers();
  const count = [filters.actor, filters.kind, filters.since].filter(Boolean).length;

  const choices = [
    {
      name: "actor",
      label: t("appShell.historyFilterPerson"),
      value: filters.actor ?? ANY,
      options: [
        { value: ANY, label: t("appShell.historyFilterEveryone") },
        ...(members.data?.data ?? []).map((member) => ({
          value: member.user_id,
          label: member.display_name,
        })),
      ],
    },
    {
      name: "kind",
      label: t("appShell.historyFilterChange"),
      value: filters.kind ?? ANY,
      options: [
        { value: ANY, label: t("appShell.historyFilterEverything") },
        ...AUDIT_KINDS.map((kind) => ({ value: kind, label: t(KIND_LABELS[kind]) })),
      ],
    },
    {
      name: "when",
      label: t("appShell.historyFilterWhen"),
      value: when,
      options: [
        { value: ANY, label: t("appShell.historyFilterAnyTime") },
        { value: LAST_WEEK, label: t("appShell.historyFilterLastWeek") },
        ...auditMonths(now).map((month) => ({
          value: month,
          label: formatWallPeriod(`${month}-01`, "month", locale),
        })),
      ],
    },
  ] as const;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <FilterButton count={count} />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={16}
        className="w-64 space-y-4"
        aria-label={t("inbox.filterAction")}
      >
        {choices.map(({ name, label, value, options }) => (
          <div key={name} className="space-y-1.5">
            <Label htmlFor={`audit-${name}`}>{label}</Label>
            <SimpleSelect
              id={`audit-${name}`}
              value={value}
              onValueChange={(next) => setFilter(name, next)}
              options={options}
            />
          </div>
        ))}
        {count > 0 && (
          <Button variant="outline" size="sm" className="w-full" onClick={clearFilters}>
            {t("tasks.clearFilters")}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
