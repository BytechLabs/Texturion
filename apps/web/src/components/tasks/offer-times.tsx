"use client";

import { ChevronDown, Plus, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { FEWEST_OFFERED_TIMES, MOST_OFFERED_TIMES } from "@loonext/shared";

import { Button } from "@/components/ui/button";
import { DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ListSkeleton } from "@/components/ui/list-skeleton";
import { LoadError } from "@/components/ui/load-error";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useOfferPreview, useSendOffer } from "@/lib/api/visit-offers";
import type { OfferedTime } from "@/lib/api/visit-offers";
import { formatScheduleDay, formatWallTimes } from "@/lib/format/time";
import { cn } from "@/lib/utils";

import { shiftDay } from "./day-keys";
import { AddButton } from "./field-row";
import { addMinutes, minutesBetween, nextWorkingDay, pastDue, warningText } from "./planner-data";
import type { PlannerTask, PlannerWeek } from "./planner-data";
import { useTaskClock, useZoneElsewhere } from "./task-clock";
import { NotFree, TimeWarning } from "./task-offer";

type Row = OfferedTime & { key: string };

const keyed = (time: OfferedTime): Row => ({ date: time.date, start: time.start, end: time.end, key: crypto.randomUUID() });
const isFilledIn = ({ date, start, end }: OfferedTime) => date !== "" && start !== "" && end !== "" && start !== end;
const bySoonest = (a: OfferedTime, b: OfferedTime) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start);

/**
 * The text that lets a customer pick when to come (D277). It is shown as they
 * will read it, and pressing a time in it changes that time.
 */
export function OfferTimes({ week, task, people, times, minutes, onBack, onSent }: {
  week: PlannerWeek;
  task: PlannerTask;
  /** Who goes, whichever time it is. Empty for nobody yet. */
  people: string[];
  /** The ones already chosen. Without any, the first with room are suggested. */
  times?: OfferedTime[];
  /** How long a suggested visit is. */
  minutes: number;
  onBack: () => void;
  onSent: () => void;
}) {
  const t = useT();
  const clock = useTaskClock();
  const zone = useZoneElsewhere();
  /** Null until one is changed, when the suggestions aren't the server's any more. */
  const [own, setOwn] = useState<Row[] | null>(() => times?.map(keyed) ?? null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const asked = own?.toSorted(bySoonest);
  const complete = asked === undefined || asked.every(isFilledIn);
  const preview = useOfferPreview({
    task_id: task.id, assignee_ids: people, minutes,
    times: asked?.map(({ date, start, end }) => ({ date, start, end })),
  }, complete);
  const suggested = useMemo(() => preview.data?.times.map(keyed), [preview.data]);
  const rows = own ?? suggested ?? [];
  const sorted = rows.toSorted(bySoonest);
  const send = useSendOffer();
  /** Pressing twice sends one text, and another text is another offer. */
  const offer = useRef({ id: "", text: "" });

  const customer = task.customer_text?.customer;
  const crew = people.map((id) => week.people.find((person) => person.id === id)?.name ?? t("tasks.teammate"));
  const shown = preview.data;
  const [question, ...lines] = shown?.text.split("\n") ?? [];
  const isReady = complete && shown !== undefined && !preview.isFetching && shown.times.length >= FEWEST_OFFERED_TIMES;

  function change(key: string, next: Partial<OfferedTime>) {
    setOwn(rows.map((row) => (row.key === key ? { ...row, ...next } : row)));
  }

  /** The order they are read in. While one is being changed it stays where it is. */
  function toggle(key: string) {
    if (own) setOwn(sorted);
    setOpenKey(openKey === key ? null : key);
  }

  function add() {
    const last = sorted.at(-1);
    const start = last?.start ?? "08:00";
    const row = keyed({
      date: nextWorkingDay(week, people[0], last && shiftDay(last.date, 1)), start, end: last?.end ?? addMinutes(start, minutes),
    });
    setOwn([...rows, row]);
    setOpenKey(row.key);
  }

  function submit() {
    if (!isReady) return;
    if (offer.current.text !== shown.text) offer.current = { id: crypto.randomUUID(), text: shown.text };
    send.mutate({ ...shown, id: offer.current.id, task_id: task.id }, {
      onSuccess: () => {
        toast(customer ? t("tasks.offerSent", { name: customer }) : t("tasks.offerSentCustomer"));
        onSent();
      },
      onError: (error) => {
        toast.error(error instanceof Error ? error.message : t("tasks.updateFailed"));
        // Refused, so what is shown may be out of date. After anything else the text may have gone out.
        if (error instanceof ApiError && error.status < 500) {
          offer.current = { id: "", text: "" };
          void preview.refetch();
        }
      },
    });
  }

  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
      <DialogHeader isPinned>
        <DialogTitle className="px-4 leading-tight sm:pr-6 sm:pl-0">
          {customer ? t("tasks.offerTitle", { name: customer }) : t("tasks.offerTitleCustomer")}
        </DialogTitle>
        <p className="text-sm text-app-muted">{[task.title, ...crew].join(", ")}</p>
        <DialogDescription className="sr-only">{t("tasks.offerAria")}</DialogDescription>
      </DialogHeader>
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        {rows.length === 0 && preview.isPending && <ListSkeleton rows={3} />}
        {preview.isError && (preview.error instanceof ApiError && preview.error.status < 500
          ? <p role="alert" className="text-sm text-destructive">{preview.error.message}</p>
          : <LoadError variant="inline" onRetry={() => void preview.refetch()} />)}
        {rows.length > 0 && (
          <div aria-busy={preview.isFetching} className="rounded-md bg-app-tint py-2 text-sm text-app-ink">
            {question && <p className="px-3 py-1 break-words">{question}</p>}
            <ul>
              {rows.map((row) => {
                const at = sorted.indexOf(row);
                const isOpen = row.key === openKey;
                const late = pastDue(week, { task_id: task.id, date: row.date });
                const words = isFilledIn(row)
                  ? lines[at] ?? `${at + 1}: ${formatScheduleDay(row.date, t.locale)}, ${formatWallTimes(row.start, row.end, t.locale)}`
                  : `${at + 1}:`;
                return (
                  <li key={row.key}>
                    <button type="button" aria-expanded={isOpen} onClick={() => toggle(row.key)}
                      className="flex min-h-10 w-full items-center gap-2 px-3 py-1.5 text-left transition-colors hover:bg-app-ink/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset">
                      <span className="min-w-0 flex-1 tabular-nums">
                        {words}
                        {shown?.times[at]?.busy ? <NotFree /> : late && <TimeWarning>{warningText(late, clock, t)}</TimeWarning>}
                      </span>
                      <ChevronDown className={cn("size-4 shrink-0 text-app-muted transition-transform duration-150", isOpen && "rotate-180")} strokeWidth={1.75} aria-hidden />
                    </button>
                    {isOpen && (
                      <div className="grid grid-cols-2 gap-3 px-3 pt-1 pb-3">
                        <div className="col-span-2 space-y-1.5">
                          <Label htmlFor="offer-day">{t("tasks.offerDay")}</Label>
                          <Input id="offer-day" type="date" required min={week.today} value={row.date} onChange={(event) => change(row.key, { date: event.target.value })} />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="offer-start">{t("tasks.planFrom")}</Label>
                          <Input id="offer-start" type="time" required value={row.start} onChange={(event) => {
                            const start = event.target.value;
                            // The length stays the same when the start moves.
                            change(row.key, { start, ...(start && row.start && row.end && { end: addMinutes(start, minutesBetween(row.start, row.end)) }) });
                          }} />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="offer-end">{t("tasks.planTo")}</Label>
                          <Input id="offer-end" type="time" required value={row.end} onChange={(event) => change(row.key, { end: event.target.value })} />
                        </div>
                        {zone && <p className="col-span-2 -mt-1 text-app-muted">{zone}</p>}
                        {rows.length > FEWEST_OFFERED_TIMES && (
                          <Button type="button" variant="ghost" size="sm" className="col-span-2 -ml-2 justify-self-start px-2" onClick={() => {
                            setOwn(rows.filter((other) => other.key !== row.key));
                            setOpenKey(null);
                          }}>
                            <X strokeWidth={1.75} aria-hidden />
                            {t("tasks.offerRemove")}
                          </Button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {!preview.isPending && rows.length < MOST_OFFERED_TIMES && <AddButton icon={Plus} onClick={add}>{t("tasks.offerAdd")}</AddButton>}
        <DialogFooter isPinned className="flex-row flex-wrap items-center gap-2 sm:justify-between">
          <p className="w-full text-sm">{t("tasks.offerBooks")}</p>
          <Button type="button" variant="ghost" size="sm" onClick={onBack}>{t("common.back")}</Button>
          <Button type="submit" size="sm" className="min-w-0 flex-1 sm:flex-none" disabled={!isReady || send.isPending}>
            <span className="truncate">{customer ? t("tasks.offerSend", { name: customer }) : t("tasks.offerSendCustomer")}</span>
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
