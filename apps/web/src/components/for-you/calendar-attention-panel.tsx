"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import type { TaskClock } from "@/components/tasks/task-clock";
import { formatTaskClock, formatWhen, upperFirst, visitWhen, zoneSign } from "@/components/tasks/task-when";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { undoableToast } from "@/components/ui/optimistic-undo";
import { useT } from "@/i18n/provider";
import type { MessageKey, Translate } from "@/i18n/provider";
import { useResolveCalendarAttention } from "@/lib/api/calendar";
import type {
  CalendarAttentionItem,
  CalendarAttentionResolution,
  CalendarAttentionSnapshot,
  CalendarProvider,
} from "@/lib/api/calendar";
import { useCompleteForYouTask } from "@/lib/api/for-you";
import { instantFromZonedWallClock, timezoneName, zonedWallClock } from "@/lib/format/time";
import { reducedMotionScrollBehavior } from "@/lib/motion";
import { cn } from "@/lib/utils";

export function calendarProviderName(t: Translate, provider: CalendarProvider): string {
  return provider === "google"
    ? t("calendarFeed.googleProvider")
    : t("calendarFeed.microsoftProvider");
}

/** #722: the server names what is on offer; a response without the list keeps the old behaviour. */
export function offersCalendarAction(
  allowedActions: readonly string[] | undefined,
  action: string,
): boolean {
  return allowedActions?.includes(action) ?? true;
}

/** What is wrong with the event, and what puts it right in the calendar it is in. */
const REFUSALS: Record<string, MessageKey> = {
  all_day: "calendarFeed.refusedAllDay",
  invalid_time: "calendarFeed.refusedTime",
  invalid_title: "calendarFeed.refusedTitle",
  unknown_time_zone: "calendarFeed.refusedZone",
  description_too_long: "calendarFeed.refusedNotes",
  outside_sync_window: "calendarFeed.refusedDate",
  unsafe_meeting: "calendarFeed.refusedMeeting",
  recurrence: "calendarFeed.refusedRepeats",
};

const CONFLICTS: Partial<Record<string, MessageKey>> = {
  event_removed: "calendarFeed.conflictGone",
  refused: "calendarFeed.conflictUnusable",
};

function sentence({ state, provider_condition, refusal, ours }: CalendarAttentionItem): MessageKey {
  if (state === "conflict") return CONFLICTS[provider_condition] ?? "calendarFeed.conflictAsk";
  if (state === "event_removed") return ours ? "calendarFeed.removedFrom" : "calendarFeed.removed";
  return REFUSALS[refusal?.code ?? ""] ?? "calendarFeed.refusedUnknown";
}

/** "Fri 9 AM to 11 AM", on the clock that calendar keeps. */
function timeRange({ start, end, time_zone: timeZone }: CalendarAttentionSnapshot, now: Date, t: Translate): string {
  const clock = { now, timeZone };
  const from = visitWhen(start, clock);
  const to = visitWhen(end, clock);
  return t("calendarFeed.timeRange", {
    start: formatWhen(from, clock, t, { signed: false }),
    end: from.day === to.day ? formatTaskClock(new Date(end), clock, t) : formatWhen(to, clock, t),
  });
}

/** One of the two times a task has now. Pressing it keeps that one. */
function TimeChoice({ when, title, where, disabled, onPick }: {
  when: string;
  title: string | null;
  where: string;
  disabled: boolean;
  onPick: () => void;
}) {
  return (
    <Button
      variant="outline"
      disabled={disabled}
      onClick={onPick}
      className="h-auto w-full min-w-0 bg-app-paper flex-col items-start gap-0.5 py-2 text-left whitespace-normal"
    >
      <span>{upperFirst(when)}</span>
      {title && <span className="break-words">{title}</span>}
      <span className="text-[12.5px] font-normal text-app-muted">{where}</span>
    </Button>
  );
}

/** A time as a date and time field holds it. */
function fieldValue(iso: string | undefined, zone: string): string {
  const wall = iso ? zonedWallClock(iso, zone) : null;
  if (!wall) return "";
  const two = (part: number) => String(part).padStart(2, "0");
  return `${wall.date}T${two(wall.hour)}:${two(wall.minute)}`;
}

function MovedForm({ from, zone, disabled, onSave, onCancel }: {
  /** When it was, to change from. */
  from: string | undefined;
  zone: string;
  disabled: boolean;
  onSave: (dueAt: string) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [picked, setPicked] = useState(() => fieldValue(from, zone));
  const elsewhere = zoneSign(new Date(), t.locale, zone) !== null;

  function save() {
    const instant = picked ? instantFromZonedWallClock(picked, zone) : null;
    if (instant?.ok) {
      onSave(instant.iso);
      return;
    }
    if (instant?.reason === "ambiguous") toast.error(t("calendarFeed.movedDateAmbiguous"));
    else if (instant?.reason === "nonexistent") toast.error(t("calendarFeed.movedDateNonexistent"));
    else toast.error(t("calendarFeed.movedDateRequired"));
  }

  return (
    <div className="space-y-2">
      <label className="block max-w-xs space-y-1 text-sm font-medium">
        <span>{t("calendarFeed.newDateLabel")}</span>
        <Input type="datetime-local" value={picked} onChange={(event) => setPicked(event.target.value)} />
      </label>
      {elsewhere && (
        <p className="text-[12.5px] text-app-muted">
          {t("calendarFeed.newDateTimeZone", { zone: timezoneName(zone, t.locale) })}
        </p>
      )}
      <div className="flex gap-2">
        <Button size="sm" disabled={disabled} onClick={save}>{t("calendarFeed.saveMovedDate")}</Button>
        <Button variant="outline" size="sm" className="bg-app-paper" disabled={disabled} onClick={onCancel}>{t("common.back")}</Button>
      </div>
    </div>
  );
}

/** Whether there is anything to answer here. An event we can't follow is put right in the calendar. */
function takesAnswer({ state, allowed_actions: allowed }: CalendarAttentionItem): boolean {
  if (state === "conflict") return offersCalendarAction(allowed, "resolve_conflict");
  return state === "event_removed" && offersCalendarAction(allowed, "resolve_event_removed");
}

const ROW =
  "flex w-full items-center gap-3 px-4 py-3 text-left text-sm transition-colors hover:bg-app-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

function Answers({ item, now }: { item: CalendarAttentionItem; now: Date }) {
  const t = useT();
  const resolve = useResolveCalendarAttention();
  const complete = useCompleteForYouTask();
  const [moving, setMoving] = useState(false);
  const { ours, theirs, task } = item;
  const provider = calendarProviderName(t, item.connection.provider);
  const busy = resolve.isPending;

  const answer = (resolution: CalendarAttentionResolution, onSuccess?: () => void) =>
    resolve.mutate(
      { id: item.id, resolution },
      { onSuccess, onError: () => toast.error(t("calendarFeed.resolutionFailed")) },
    );

  /** A cancelled job is marked done, as if it were ticked off. */
  const cancelJob = () =>
    answer({ action: "cancelled" }, () =>
      undoableToast({
        message: t("calendarFeed.jobCancelled"),
        undoLabel: t("thread.undo"),
        onUndo: () =>
          complete.mutate(
            { task: { task_id: task.id, message_id: null }, done: false },
            { onError: () => toast.error(t("inbox.forYouUndoFailed")) },
          ),
      }),
    );

  if (moving) {
    return (
      <MovedForm
        from={ours?.start}
        zone={ours?.time_zone ?? theirs?.time_zone ?? item.connection.time_zone}
        disabled={busy}
        onSave={(dueAt) => answer({ action: "moved", new_due_at: dueAt })}
        onCancel={() => setMoving(false)}
      />
    );
  }

  const twoTimes = item.state === "conflict" && item.provider_condition === "conflict" && ours && theirs;
  const openTask = (
    // Under the two times its words start where theirs do.
    <Button asChild variant="ghost" size="sm" className={cn(twoTimes && "px-4")}>
      <Link href={`/tasks?task=${task.id}`}>{t("thread.openTask")}</Link>
    </Button>
  );

  if (twoTimes) {
    const retitled = ours.title !== theirs.title;
    return (
      <div className="grid justify-items-start gap-2">
        {item.differences.description && (
          <p className="text-sm text-app-muted">{t("calendarFeed.conflictNotes")}</p>
        )}
        <TimeChoice
          when={timeRange(ours, now, t)}
          title={retitled ? ours.title : null}
          where={t("calendarFeed.inLoonext")}
          disabled={busy}
          onPick={() => answer({ action: "use_app" })}
        />
        <TimeChoice
          when={timeRange(theirs, now, t)}
          title={retitled ? theirs.title : null}
          where={t("calendarFeed.inProvider", { provider })}
          disabled={busy}
          onPick={() => answer({ action: "use_calendar" })}
        />
        {openTask}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      {item.state === "conflict" ? (
        <Button variant="outline" size="sm" className="bg-app-paper" disabled={busy} onClick={() => answer({ action: "use_app" })}>
          {t("calendarFeed.putBack", { provider })}
        </Button>
      ) : (
        <>
          <Button variant="outline" size="sm" className="bg-app-paper" disabled={busy} onClick={() => setMoving(true)}>
            {t("calendarFeed.movedJob")}
          </Button>
          <Button variant="outline" size="sm" className="bg-app-paper" disabled={busy} onClick={cancelJob}>
            {t("calendarFeed.cancelJob")}
          </Button>
        </>
      )}
      {openTask}
    </div>
  );
}

/** A task and what its calendar did. Pressed, it opens the answers, or the task when there are none. */
function ChangedTask({ item, now, open, onToggle }: {
  item: CalendarAttentionItem;
  now: Date;
  open: boolean;
  onToggle: () => void;
}) {
  const t = useT();
  const row = useRef<HTMLLIElement>(null);
  const pressed = useRef(false);
  const { ours } = item;
  const provider = calendarProviderName(t, item.connection.provider);

  // Low on a phone the answers open behind the bar.
  useEffect(() => {
    if (open && pressed.current) {
      row.current?.scrollIntoView({ behavior: reducedMotionScrollBehavior(), block: "nearest" });
    }
  }, [open]);

  const said = (
    <span className="min-w-0 flex-1">
      <span className="block break-words font-semibold text-app-ink">{item.task.title}</span>
      <span className="mt-0.5 block text-app-muted">
        {t(sentence(item), { provider, time: ours ? timeRange(ours, now, t) : "" })}
      </span>
    </span>
  );

  if (!takesAnswer(item)) {
    return (
      <li>
        <Link href={`/tasks?task=${item.task.id}`} className={ROW}>
          {said}
          <ChevronRight className="size-4 shrink-0 text-app-muted-2" aria-hidden />
        </Link>
      </li>
    );
  }

  return (
    <li ref={row} className="scroll-mb-24 lg:scroll-mb-4">
      <button
        type="button"
        aria-expanded={open}
        className={ROW}
        onClick={() => {
          pressed.current = true;
          onToggle();
        }}
      >
        {said}
        <ChevronDown
          className={cn("size-4 shrink-0 text-app-muted-2 transition-transform duration-150", open && "rotate-180")}
          aria-hidden
        />
      </button>
      {open && (
        <div className="px-4 pb-3.5">
          <Answers item={item} now={now} />
        </div>
      )}
    </li>
  );
}

/** Tasks whose calendar event somebody changed, answered one at a time. */
export function CalendarAttentionPanel({ items, clock }: { items: readonly CalendarAttentionItem[]; clock: TaskClock }) {
  const t = useT();
  // The next one stays shut after an answer, so a second press can't answer that too.
  const [openId, setOpenId] = useState(items.length === 1 ? items[0]?.id : undefined);
  return (
    <>
      <p className="px-4 py-2.5 text-[12.5px] text-app-muted">{t("calendarFeed.remindersWait")}</p>
      <ul className="divide-y divide-app-line">
        {items.map((item) => (
          <ChangedTask
            key={item.id}
            item={item}
            now={clock.now}
            open={openId === item.id}
            onToggle={() => setOpenId(openId === item.id ? undefined : item.id)}
          />
        ))}
      </ul>
    </>
  );
}
