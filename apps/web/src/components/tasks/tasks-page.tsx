"use client";

import { CalendarClock, ListChecks } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { HeaderMoreMenu } from "@/components/ui/header-more-menu";
import { PageFrame } from "@/components/ui/page-frame";
import { PageHeader } from "@/components/ui/page-header";
import { focusSelectionBar } from "@/components/ui/selection-bar";
import { useT } from "@/i18n/provider";
import { useCanWrite } from "@/lib/hooks/use-may";
import { replaceSearch } from "@/lib/url/search-state";

import { ExportTasksMenuItem, useCanExportTasks } from "./export-tasks";
import { NewTaskButton } from "./new-task";
import { TaskFilterBar } from "./task-filter-bar";
import { TaskList } from "./task-list";
import { parseTaskSearchParams, serializeTaskState, toTaskFilters } from "./task-view-url";
import type { TaskPageState } from "./task-view-url";

export function TasksPage() {
  const t = useT();
  const searchParams = useSearchParams();
  const state = useMemo(
    () => parseTaskSearchParams(new URLSearchParams(searchParams.toString())),
    [searchParams],
  );
  /** Null until "Select tasks" is chosen. */
  const [selection, setSelection] = useState<ReadonlySet<string> | null>(null);
  const [picking, setPicking] = useState(false);
  const canWrite = useCanWrite();
  const canExport = useCanExportTasks();
  const changeState = (next: TaskPageState) => replaceSearch(serializeTaskState(next));

  return (
    <PageFrame className="space-y-5">
      <header className="space-y-4">
        <PageHeader
          title={t("tasks.pageTitle")}
          picking={picking}
          secondary={
            <>
              {/* From `lg` up the sidebar has the planner. */}
              <Button asChild variant="outline" size="sm" className="lg:hidden">
                <Link href="/tasks/planner">
                  {/* Beside the French word it would push the plus onto a line of its own. */}
                  <CalendarClock className="max-[339px]:hidden" strokeWidth={1.75} aria-hidden />
                  {t("tasks.planner")}
                </Link>
              </Button>
              {(canWrite || canExport) && <HeaderMoreMenu onCloseAutoFocus={focusSelectionBar}>
                {canWrite && (
                  <DropdownMenuItem onSelect={() => setSelection(new Set())}>
                    <ListChecks strokeWidth={1.75} aria-hidden />
                    {t("tasks.selectTasks")}
                  </DropdownMenuItem>
                )}
                <ExportTasksMenuItem filters={{ ...toTaskFilters(state), status: state.done ? undefined : "open" }} />
              </HeaderMoreMenu>}
            </>
          }
          primary={<NewTaskButton variant="default" isPlusOnPhone />}
        />
        <TaskFilterBar state={state} onChange={changeState} />
      </header>
      <TaskList
        state={state}
        onChange={changeState}
        selection={selection}
        onSelectionChange={setSelection}
        onPickingChange={setPicking}
      />
    </PageFrame>
  );
}
