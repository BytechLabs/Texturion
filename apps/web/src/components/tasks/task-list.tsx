"use client";

import { Navigation } from "lucide-react";
import { memo, useCallback, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ListSkeleton } from "@/components/ui/list-skeleton";
import { LoadError } from "@/components/ui/load-error";
import { RecordContextMenu } from "@/components/ui/record-menu";
import { ResultsStatus } from "@/components/ui/results-status";
import { PICKED_ROW_CLASS, useReportPicking } from "@/components/ui/selection-bar";
import { useT } from "@/i18n/provider";
import { flattenPages } from "@/lib/api/pagination";
import { TASK_PAGE_LIMIT, useAllTasks, usePrefetchTask, useTasks } from "@/lib/api/tasks";
import type { TaskListFilters } from "@/lib/api/tasks";
import { useHasTeammates } from "@/lib/api/team";
import type { Task } from "@/lib/api/types";
import { useCanWrite } from "@/lib/hooks/use-may";
import { cn } from "@/lib/utils";

import { AssigneeStack } from "./assignee-field";
import { useTaskRowActions } from "./task-actions";
import { TaskCalendarHold, TaskChecklistProgress, TaskDoneCheckbox } from "./task-atoms";
import { taskAssigneeIds } from "./task-assignees";
import { TaskBulkBar } from "./task-bulk-bar";
import { useTaskClock } from "./task-clock";
import type { TaskClock } from "./task-clock";
import { EmptyTasks } from "./task-empty";
import { taskCustomerName } from "./task-format";
import { InlineAssignee, InlineWhen } from "./task-inline-edit";
import { LabelChips, PriorityMark, RepeatMark } from "./task-planning-ui";
import { MAX_ROUTE_STOPS, routeHref, routeStops } from "./task-route";
import { isNarrowed, toTaskFilters } from "./task-view-url";
import type { TaskPageState } from "./task-view-url";
import { doneWhen, formatWhen, groupTasks, TASK_GROUP_LABELS, upperFirst } from "./task-when";
import type { GroupedTasks } from "./task-when";
import { useCrewNames } from "./use-crew-names";
import { useTaskDrawer } from "./use-task-drawer";

/** How long the pointer rests on a row before its detail is fetched ahead. */
const PREFETCH_HOVER_MS = 100;
const GROUP_PREVIEW = 20;

type Selection = ReadonlySet<string> | null;

/** What every row needs, kept stable so a memoized row stays put. */
interface RowContext {
  /** Off in a one-person workspace, where every task is theirs. */
  showPeople: boolean;
  onToggleSelected: (taskId: string) => void;
}

export function TaskList({
  state,
  onChange,
  selection,
  onSelectionChange,
  onPickingChange,
}: {
  state: TaskPageState;
  onChange: (next: TaskPageState) => void;
  selection: Selection;
  onSelectionChange: (next: Selection | ((current: Selection) => Selection)) => void;
  /** Whether the bar for the picked rows is showing. */
  onPickingChange?: (picking: boolean) => void;
}) {
  const t = useT();
  const clock = useTaskClock();
  const filters = toTaskFilters(state);
  const open = useAllTasks({ ...filters, status: "open" });
  const showPeople = useHasTeammates();
  const onToggleSelected = useCallback((taskId: string) => onSelectionChange((current) => {
    const next = new Set(current);
    if (!next.delete(taskId)) next.add(taskId);
    return next;
  }), [onSelectionChange]);
  useReportPicking(selection !== null && !open.isPending && !open.isError, onPickingChange);

  if (open.isPending) return <ListSkeleton rows={6} checkbox lines={2} className="space-y-4 px-2 pt-2" />;
  if (open.isError) {
    return <LoadError message={t("tasks.tasksLoadFailed")} onRetry={() => void open.refetch()} />;
  }

  const tasks = flattenPages(open.data);
  const row: RowContext = { showPeople, onToggleSelected };
  const busy = open.isPlaceholderData;
  /** Directions only make sense for one person's day. */
  const onePerson = !showPeople || state.assignee !== undefined;

  return (
    <div aria-busy={busy} className={cn("-mx-2 flex flex-col gap-6 transition-opacity duration-150", busy && "opacity-60")}>
      <ResultsStatus query={state.q} count={busy ? null : tasks.length} />
      {selection && (
        <TaskBulkBar tasks={tasks} selection={selection} onSelectionChange={onSelectionChange} />
      )}
      {tasks.length === 0 && (
        <EmptyTasks
          onShowAll={isNarrowed(state) ? () => onChange({ done: state.done }) : undefined}
          isOnlyWhose={!isNarrowed({ ...state, assignee: undefined, unassigned: undefined })}
        />
      )}
      {groupTasks(tasks, clock).map((group) => (
        <TaskSection
          key={group.group}
          group={group}
          clock={clock}
          selection={selection}
          route={onePerson && (group.group === "today" || group.group === "tomorrow")}
          row={row}
        />
      ))}
      {state.done && <DoneTasks filters={filters} clock={clock} selection={selection} row={row} />}
      <Button
        variant="ghost"
        size="sm"
        className="self-start px-2 text-app-muted"
        aria-expanded={state.done === true}
        onClick={() => onChange({ ...state, done: !state.done })}
      >
        {t(state.done ? "tasks.hideDone" : "tasks.showDone")}
      </Button>
    </div>
  );
}

function TaskSection({
  group: { group, rows },
  clock,
  selection,
  route,
  row,
}: {
  group: GroupedTasks;
  clock: TaskClock;
  selection: Selection;
  route: boolean;
  row: RowContext;
}) {
  const t = useT();
  const headingId = useId();
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, GROUP_PREVIEW);
  const stops = route ? routeStops(rows.map(({ task }) => task)) : [];
  return (
    <section aria-labelledby={headingId}>
      <div className="flex min-h-8 items-center justify-between gap-3 px-2">
        <h2 id={headingId} className="text-sm font-semibold text-app-ink">{t(TASK_GROUP_LABELS[group])}</h2>
        {stops.length > 0 && (
          <Button asChild variant="ghost" size="sm" className="-mr-2 px-2 text-app-muted">
            <a href={routeHref(stops)} target="_blank" rel="noopener noreferrer">
              <Navigation strokeWidth={1.75} aria-hidden />
              {stops.length > MAX_ROUTE_STOPS
                ? t("tasks.directionsFirst", { count: MAX_ROUTE_STOPS })
                : t("tasks.directions")}
            </a>
          </Button>
        )}
      </div>
      <ul>
        {shown.map(({ task }) => (
          <TaskRow
            key={task.id}
            task={task}
            clock={clock}
            underHeading={group === "overdue" || group === "today" || group === "tomorrow"}
            selected={selection && selection.has(task.id)}
            {...row}
          />
        ))}
      </ul>
      {shown.length < rows.length && (
        <Button variant="ghost" size="sm" className="mt-1 px-2 text-app-muted" onClick={() => setAll(true)}>
          {t("tasks.showMore", { count: rows.length - shown.length })}
        </Button>
      )}
    </section>
  );
}

function DoneTasks({
  filters,
  clock,
  selection,
  row,
}: {
  filters: TaskListFilters;
  clock: TaskClock;
  selection: Selection;
  row: RowContext;
}) {
  const t = useT();
  const headingId = useId();
  const done = useTasks({ ...filters, status: "done", limit: TASK_PAGE_LIMIT }, { keepPrevious: true });
  const tasks = flattenPages(done.data);
  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} className="flex min-h-8 items-center px-2 text-sm font-semibold text-app-ink">
        {t("tasks.statusDone")}
      </h2>
      {done.isPending && <ListSkeleton rows={3} />}
      {done.isError && (
        <LoadError message={t("tasks.tasksLoadFailed")} onRetry={() => void done.refetch()} />
      )}
      {done.isSuccess && tasks.length === 0 && (
        <p className="px-2 py-3 text-sm text-app-muted">{t("tasks.nothingDone")}</p>
      )}
      <ul>
        {tasks.map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            clock={clock}
            underHeading={false}
            selected={selection && selection.has(task.id)}
            {...row}
          />
        ))}
      </ul>
      {done.hasNextPage && (
        <Button
          variant="ghost"
          size="sm"
          className="mt-1 px-2 text-app-muted"
          disabled={done.isFetchingNextPage}
          onClick={() => void done.fetchNextPage()}
        >
          {t(done.isFetchingNextPage ? "tasks.loadingMore" : "tasks.loadMore")}
        </Button>
      )}
    </section>
  );
}

const TaskRow = memo(TaskRowView);

/** Somebody else goes that day, so the row steps back behind the reader's own visits. Grey is too near to white in the dark. */
const TEAMMATES_ROW_CLASS = "dark:[--app-muted:var(--app-muted-2)]";

function TaskRowView({
  task,
  clock,
  underHeading,
  selected,
  showPeople,
  onToggleSelected,
}: {
  task: Task;
  /** A number, so a row only redraws when the list does. */
  clock: TaskClock;
  underHeading: boolean;
  /** Null outside of selecting. */
  selected: boolean | null;
} & RowContext) {
  const t = useT();
  const canWrite = useCanWrite();
  const selecting = selected !== null;
  const { openTask } = useTaskDrawer();
  const prefetch = usePrefetchTask();
  const { actions, dialogs } = useTaskRowActions(task);
  const hoverTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const customer = taskCustomerName(task, t);
  const place = [customer, task.addr_street].filter(Boolean).join(", ");
  const finished = doneWhen(task, clock);
  const teammates = Boolean(task.teammate_visit);

  return (
    <RecordContextMenu actions={actions}>
      <li
        className={cn(
          "group/task relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 rounded-app-ctrl px-2 py-2 transition-colors duration-150 ease-out hover:bg-app-hover data-[state=open]:bg-app-hover md:grid-cols-[auto_minmax(0,1fr)_auto_auto]",
          selected && PICKED_ROW_CLASS,
          teammates && TEAMMATES_ROW_CLASS,
          // No circle to start with, so the title stands under its heading.
          !canWrite && !task.done && "-ml-1 pl-0",
        )}
      >
        {selected === null ? (
          <TaskDoneCheckbox task={task} className="z-10 self-start" />
        ) : (
          <Checkbox
            checked={selected}
            onCheckedChange={() => onToggleSelected(task.id)}
            aria-label={t("tasks.selectRowAria", { title: task.title })}
            className="z-10 m-0.5 self-start"
          />
        )}
        {/* The button covers the row, so a click anywhere on it opens the task. The padding
            is for the title alone, which has to be 24px tall to tap. */}
        <button
          type="button"
          onClick={() => (selecting ? onToggleSelected(task.id) : openTask(task.id))}
          onFocus={() => prefetch(task.id)}
          onPointerEnter={() => {
            hoverTimer.current = setTimeout(() => prefetch(task.id), PREFETCH_HOVER_MS);
          }}
          onPointerLeave={() => clearTimeout(hoverTimer.current)}
          className={cn(
            "-my-0.5 line-clamp-2 break-words py-0.5 text-left text-sm font-medium text-app-ink outline-none after:absolute after:inset-0 after:rounded-app-ctrl focus-visible:after:ring-2 focus-visible:after:ring-ring",
            (task.done || teammates) && "text-app-muted",
            task.done && "line-through",
          )}
        >
          {task.title}
        </button>
        {/* Under the title on a phone. On a wider screen the date has its own column. */}
        <div className="col-start-2 row-start-2 flex min-w-0 flex-wrap items-center gap-x-2.5 text-[13px] text-app-muted md:contents">
          <div
            inert={selecting}
            className="z-10 -ml-1.5 md:col-start-3 md:row-span-2 md:row-start-1 md:ml-0 [@media(hover:none)]:has-data-without-date:hidden"
          >
            {task.done
              ? finished && <span className="px-1.5 text-[13px] tabular-nums">{upperFirst(formatWhen({ ...finished, at: null }, clock, t))}</span>
              : <InlineWhen task={task} clock={clock} underHeading={underHeading} />}
          </div>
          {/* One box, so a sign that doesn't fit takes the name along instead of standing alone. */}
          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 empty:hidden md:col-start-2 md:row-start-2 md:gap-y-1">
            {place && <span className="truncate">{place}</span>}
            <TaskChecklistProgress task={task} />
            <PriorityMark priority={task.priority} />
            <RepeatMark repeat={task.repeat} />
            <LabelChips labels={task.labels} />
            <TaskCalendarHold task={task} />
          </div>
        </div>
        {showPeople && (
          <div
            inert={selecting}
            className={cn(
              "z-10 col-start-3 row-span-2 row-start-1 flex justify-end md:col-start-4 md:w-20",
              // While picking, the bar assigns. The space stays, so nothing moves.
              selecting && taskAssigneeIds(task).length === 0 && "invisible",
            )}
          >
            {task.done ? <Finisher task={task} /> : <InlineAssignee task={task} />}
          </div>
        )}
        {dialogs}
      </li>
    </RecordContextMenu>
  );
}

/** Beside the day it was finished stands who did, and no longer who it was given to. */
function Finisher({ task }: { task: Task }) {
  const t = useT();
  const names = useCrewNames();
  if (!task.done_by_user_id) return null;
  const ids = [task.done_by_user_id];
  const [name] = names(ids);
  return (
    <span className="px-1.5" title={name}>
      <AssigneeStack names={[name]} memberIds={ids} label={t("tasks.doneBy", { name })} />
    </span>
  );
}
