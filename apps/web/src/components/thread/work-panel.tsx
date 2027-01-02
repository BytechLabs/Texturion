"use client";

import { CalendarClock, ChevronDown, ChevronRight, CirclePause, Pin, Plus, TriangleAlert, X } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import { TagChip } from "@/components/inbox/conversation-row";
import { useMemberNames } from "@/components/inbox/member-avatar";
import { openNewTask } from "@/components/tasks/new-task";
import { useTaskClock } from "@/components/tasks/task-clock";
import { NotFree } from "@/components/tasks/task-offer";
import { PriorityMark } from "@/components/tasks/task-planning-ui";
import { taskGroup, taskLine, taskWhen } from "@/components/tasks/task-when";
import { useTaskDrawer } from "@/components/tasks/use-task-drawer";
import { LEAD_TONES } from "@/components/thread/lead-tone";
import type { LeadTone } from "@/components/thread/lead-tone";
import { pinnedSnippet } from "@/components/thread/pinned-banner";
import { NextStep } from "@/components/thread/next-step";
import { MoneyLines } from "@/components/thread/use-money";
import type { Money, MoneyAction, NextAction } from "@/components/thread/use-money";
import { crewLine, offerLine } from "@/components/thread/use-work";
import type { Work } from "@/components/thread/use-work";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CountPill } from "@/components/ui/count-pill";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useActionsAfterClose } from "@/components/ui/record-menu";
import { LoadError } from "@/components/ui/load-error";
import { Timestamp } from "@/components/ui/timestamp";
import { useT } from "@/i18n/provider";
import type { ChecklistTask, Message, Tag } from "@/lib/api/types";
import type { VisitOffer } from "@/lib/api/visit-offers";
import { useActiveCompany } from "@/lib/company/provider";
import { cn } from "@/lib/utils";

const ROW = "flex w-full items-center gap-3 px-4 text-left transition-colors hover:bg-app-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/**
 * Everything about a customer that isn't a text (D245): the money and the
 * tasks, under who they are, then the ways to the rest, their notes first. On a computer
 * it sits beside the conversation, in place of the line under the name; on a phone the
 * line and the name both open it. What the line leads with keeps its colour and its
 * button here, so it is the same thing in both places.
 */
export function WorkPanel({
  who,
  tags,
  memo,
  conversationId,
  work,
  money,
  canAddTasks,
  hasFiles,
  onOpenGallery,
  onOpenHistory,
  onOpenDetails,
}: {
  /** Their number and address: what there is of it. */
  who: readonly string[];
  tags: readonly Tag[];
  /** What is written down about them for good, listed with the notes so there is one place to look. */
  memo: string | null;
  conversationId: string;
  work: Work;
  money: Money;
  canAddTasks: boolean;
  hasFiles: boolean;
  onOpenGallery: () => void;
  onOpenHistory: () => void;
  onOpenDetails: () => void;
}) {
  const t = useT();
  const { tasks } = work;
  // What can wait is an ordinary row here.
  const lead = work.lead?.quiet ? null : work.lead;
  const [showsDone, setShowsDone] = useState(false);
  /** Open by themselves when the line is about one of them. */
  const [notesFold, setNotesFold] = useState<boolean | null>(null);
  const showsNotes = notesFold ?? work.notes.some((note) => note.id === lead?.id);
  const open = tasks.filter((task) => !task.done && !work.sold.has(task.id));
  const done = tasks.filter((task) => task.done);
  const noteCount = work.notes.length + (memo ? 1 : 0);
  const hasMoney = money.lines.length > 0 || money.actions.length > 0 || money.failed;

  return (
    <div className="divide-y divide-app-line pb-4">
      <Who lines={who} tags={tags} onOpen={onOpenDetails} />

      {hasMoney && (
        <Section title={t("thread.workMoney")} add={money.actions} onClose={money.handleClose}>
          {money.failed && <LoadError variant="inline" className="px-4 py-1.5" onRetry={() => money.retry()} />}
          <div className="px-4 pb-3 empty:hidden">{money.panel}</div>
          {/* Beside a form, the amount of another job gets typed into it. */}
          {!money.handleClose && <MoneyLines lines={money.lines} pressing={lead} />}
        </Section>
      )}

      <Section
        title={t("thread.workTasks")}
        add={canAddTasks ? [{ id: "task", label: t("tasks.newTask"), onSelect: () => openNewTask({ conversationId }) }] : []}
      >
        {work.tasksFailed && <LoadError variant="inline" className="px-4 py-1.5" onRetry={() => work.retryTasks()} />}
        <ul>
          {open.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              offer={work.offers.get(task.id)}
              tone={lead?.id === task.id ? lead.tone : undefined}
              said={lead?.id === task.id && lead.told ? { words: lead.title, isOutdated: lead.told === "outdated" } : undefined}
              // Ticking it is already here, so only a different step is worth a button.
              step={lead?.id === task.id && lead.action?.actions[0]?.id !== "done" ? lead.action : undefined}
              onDone={(next) => work.setDone(task, next)}
            />
          ))}
        </ul>
        {done.length > 0 && (
          <Button type="button" variant="ghost" size="sm" className="ml-1" aria-expanded={showsDone} onClick={() => setShowsDone(!showsDone)}>
            {showsDone ? t("thread.hideDone") : t("thread.showDone", { count: done.length })}
            <ChevronDown className={cn("transition-transform duration-150", showsDone && "rotate-180")} strokeWidth={1.75} aria-hidden />
          </Button>
        )}
        {showsDone && (
          <ul>
            {done.map((task) => <TaskRow key={task.id} task={task} onDone={(next) => work.setDone(task, next)} />)}
          </ul>
        )}
      </Section>

      <div className="pt-1">
        {noteCount > 0 && (
          <>
            <button type="button" aria-expanded={showsNotes} onClick={() => setNotesFold(!showsNotes)} className={cn(ROW, "min-h-11 text-[14px] text-app-ink")}>
              <span className="min-w-0 flex-1">{t("thread.workNotes")}</span>
              <CountPill>{noteCount}</CountPill>
              <ChevronDown className={cn("size-4 shrink-0 text-app-muted-2 transition-transform duration-150", showsNotes && "rotate-180")} strokeWidth={1.75} aria-hidden />
            </button>
            {showsNotes && (
              <ul className="pb-2">
                {memo && (
                  <li>
                    <button type="button" onClick={onOpenDetails} className={cn(ROW, "flex-col items-stretch gap-0 py-2")}>
                      <span className="whitespace-pre-line break-words text-[14px]">{memo}</span>
                      <span className="text-[13px] text-app-muted">{t("thread.inTheirDetails")}</span>
                    </button>
                  </li>
                )}
                {work.notes.map((note) => (
                  <NoteRow key={note.id} note={note} tone={lead?.id === note.id ? lead.tone : undefined} onOpen={() => work.openNote(note.id)} />
                ))}
              </ul>
            )}
          </>
        )}
        {hasFiles && <More label={t("thread.photosAndFiles")} onOpen={onOpenGallery} />}
        <More label={t("thread.whatHappened")} onOpen={onOpenHistory} />
      </div>
    </div>
  );
}

/** Who they are, opening everything that is written down about them. */
function Who({ lines, tags, onOpen }: { lines: readonly string[]; tags: readonly Tag[]; onOpen: () => void }) {
  const t = useT();
  const [first, ...rest] = lines;
  return (
    <button type="button" onClick={onOpen} className={cn(ROW, "min-h-12 py-2 text-[14px] text-app-ink")}>
      <span className="min-w-0 flex-1">
        {first && <span className="sr-only">{t("thread.customerDetails")}: </span>}
        <span className="block break-words font-medium">{first ?? t("thread.customerDetails")}</span>
        {rest.map((line) => (
          <span key={line} className="line-clamp-2 break-words text-[13px] text-app-muted">{line}</span>
        ))}
        {tags.length > 0 && (
          <span className="flex flex-wrap gap-1 pt-1">
            {tags.map((tag) => <TagChip key={tag.id} tag={tag} />)}
          </span>
        )}
      </span>
      <ChevronRight className="size-4 shrink-0 text-app-muted-2" strokeWidth={1.75} aria-hidden />
    </button>
  );
}

function Section({
  title,
  add,
  onClose,
  children,
}: {
  title: string;
  add?: readonly AddAction[];
  /** While a form is open here, the way out stands where the way in was. */
  onClose?: (() => void) | null;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <section className="py-2">
      <div className="flex min-h-9 items-center justify-between pl-4 pr-2">
        <h2 className="text-[14px] font-semibold text-app-ink">{title}</h2>
        {onClose && (
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t("common.cancel")} onClick={onClose} className="tap-target rounded-full text-app-muted">
            <X strokeWidth={1.75} aria-hidden />
          </Button>
        )}
        {add && !onClose && <AddButton actions={add} />}
      </div>
      {children}
    </section>
  );
}

type AddAction = Pick<MoneyAction, "label" | "onSelect"> & { id: string; afterClose?: boolean };

function AddButton({ actions }: { actions: readonly AddAction[] }) {
  const t = useT();
  const menu = useActionsAfterClose(actions);
  if (actions.length === 0) return null;
  const only = actions.length === 1 ? actions[0] : null;
  const button = (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={only?.label ?? t("thread.addMoneyAria")}
      onClick={only ? () => only.onSelect() : undefined}
      className="tap-target rounded-full text-app-muted"
    >
      <Plus strokeWidth={1.75} aria-hidden />
    </Button>
  );
  if (only) return button;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{button}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" onCloseAutoFocus={(event) => { menu.closed(event); }}>
        {menu.actions.map((action) => (
          <DropdownMenuItem key={action.id} onSelect={() => action.onSelect()}>
            {action.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function TaskRow({
  task,
  offer,
  tone: leadTone,
  said,
  step,
  onDone,
}: {
  task: ChecklistTask;
  offer?: VisitOffer;
  tone?: LeadTone;
  /** What the customer was told about today, as the line under their name says it. */
  said?: { words: string; isOutdated: boolean };
  step?: NextAction;
  onDone: (done: boolean) => void;
}) {
  const t = useT();
  const { openTask } = useTaskDrawer();
  const names = useMemberNames();
  const clock = useTaskClock();
  const when = taskWhen(task, clock);
  const { userId } = useActiveCompany();
  const tone = leadTone ?? (!task.done && taskGroup(task, when, clock) === "overdue" ? "late" : undefined);
  const line = offer ? offerLine(offer, clock, t) : taskLine(task, said?.isOutdated ? "" : crewLine(task, names, userId, t), clock, t);
  // It can't start yet, however urgent it is.
  const blocker = task.done ? null : task.blocked_by;
  return (
    <li className={cn("relative flex min-h-12 flex-wrap items-start gap-x-3 gap-y-1.5 px-4 py-2", tone ? LEAD_TONES[tone] : "hover:bg-app-hover")}>
      <button
        type="button"
        aria-label={t("thread.openTaskAria", { title: task.title })}
        onClick={() => openTask(task.id)}
        className="absolute inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      />
      <Checkbox
        checked={task.done}
        onCheckedChange={(value) => onDone(value === true)}
        aria-label={t(task.done ? "contacts.markNotDone" : "contacts.markDone")}
        className={cn("tap-target relative mt-0.5", tone && "border-current bg-transparent dark:bg-transparent")}
      />
      <span className="pointer-events-none min-w-0 flex-1 basis-36">
        <span className={cn("line-clamp-2 break-words text-[14px] font-medium", task.done && "font-normal line-through opacity-65")}>
          {task.title}
          {/* With a button at the end of the row, the arrow is beside the words, as on the line. The joiner keeps it with the last one. */}
          {step && (
            <span className="whitespace-nowrap" aria-hidden>
              &#8288;
              <ChevronRight className="ml-0.5 inline size-4 align-[-3px] opacity-70" strokeWidth={1.75} />
            </span>
          )}
        </span>
        {blocker && (
          <span className="block truncate text-[13px]">
            <CirclePause className="mr-1 inline size-3.5 align-[-2px]" strokeWidth={2} aria-hidden />
            <span className="font-medium">{t("tasks.relBlockedBy")}</span> {blocker}
          </span>
        )}
        {(!task.done || line) && (
          <span className={cn("flex gap-1 text-[13px]", tone ? "opacity-80" : "text-app-muted")}>
            {!task.done && !blocker && <PriorityMark priority={task.priority} className={cn("mr-0.5 shrink-0 self-start text-[13px]", tone && "text-current")} />}
            {!task.done && when?.booked && <CalendarClock className="mt-[3px] size-3.5 shrink-0" strokeWidth={2} aria-hidden />}
            <span className="min-w-0 break-words">{said && !said.isOutdated ? said.words : line}</span>
          </span>
        )}
        {said?.isOutdated && (
          <span className="flex gap-1 text-[13px] font-medium">
            <TriangleAlert className="mt-[3px] size-3.5 shrink-0" strokeWidth={2} aria-hidden />
            <span className="min-w-0">{said.words}</span>
          </span>
        )}
        {offer?.clash && <NotFree />}
      </span>
      {step ? (
        <span className="relative ml-auto shrink-0 self-center">
          <NextStep {...step} tone={tone} />
        </span>
      ) : (
        <ChevronRight className={cn("pointer-events-none size-4 shrink-0 self-center", tone ? "opacity-70" : "text-app-muted-2")} strokeWidth={1.75} aria-hidden />
      )}
    </li>
  );
}

/** Pressing it goes to the note, where it was written. */
function NoteRow({ note, tone, onOpen }: { note: Message; tone?: LeadTone; onOpen: () => void }) {
  const t = useT();
  const names = useMemberNames();
  const author = (note.sent_by_user_id && names.get(note.sent_by_user_id)) ?? t("tasks.aTeammate");
  return (
    <li>
      <button type="button" onClick={onOpen} className={cn(ROW, "flex-col items-stretch gap-0 py-2", tone && LEAD_TONES[tone])}>
        <span className={cn("line-clamp-3 break-words text-[14px]", note.done_at && "line-through opacity-65")}>
          {note.pinned_at && <Pin className="mr-1.5 inline size-3.5 align-[-2px] opacity-70" strokeWidth={1.75} aria-label={t("thread.pinnedOnTop")} />}
          {pinnedSnippet(note)}
        </span>
        <span className={cn("truncate text-[13px]", tone ? "opacity-80" : "text-app-muted")}>
          {author}, <Timestamp at={note.created_at} style="short" />
        </span>
      </button>
    </li>
  );
}

/** The way to a list of its own. */
function More({ label, onOpen }: { label: string; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className={cn(ROW, "min-h-11 text-[14px] text-app-ink")}>
      <span className="min-w-0 flex-1">{label}</span>
      <ChevronRight className="size-4 shrink-0 text-app-muted-2" strokeWidth={1.75} aria-hidden />
    </button>
  );
}
