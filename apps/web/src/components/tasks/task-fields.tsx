"use client";

import { AlignLeft, CalendarClock, CalendarDays, Flag, ListChecks, MapPin, MessageSquare, Navigation, Plus, Repeat, Tag as TagIcon, TriangleAlert, User, Users, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import type { ReactElement, ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT } from "@/i18n/provider";
import type { MessageKey } from "@/i18n/provider";
import { useContacts } from "@/lib/api/contacts";
import { flattenPages } from "@/lib/api/pagination";
import { useHasTeammates } from "@/lib/api/team";
import type { Contact, Tag, TaskPriority } from "@/lib/api/types";
import { formatPhone } from "@/lib/format/phone";
import { formatScheduleDay } from "@/lib/format/time";
import { cn } from "@/lib/utils";

import { AssigneeField } from "./assignee-field";
import { dayInZone } from "./day-keys";
import { DueField } from "./due-field";
import { AddButton, FieldButton, FieldLink, FieldRow, FieldText, FieldValue, PromptButton } from "./field-row";
import { ReferenceText } from "./reference-text";
import { useTaskClock } from "./task-clock";
import { dueText, dueWhen } from "./task-due";
import type { TaskDue } from "./task-due";
import { AGAIN_AFTER, draftSummary, firstRepeatDay, isFlaggedPriority, PRIORITY_CHOICES, priorityLabelKey } from "./task-planning";
import type { RepeatDraft } from "./task-planning";
import { EditableLabelChips, LabelChips, LabelPicker, PRIORITY_SIGNS, RepeatField } from "./task-planning-ui";
import { routeHref } from "./task-route";
import { formatWhen } from "./task-when";
import { useCrewNames } from "./use-crew-names";

const CUSTOMER_CHOICES = 8;
const ADDRESS_MAX_LENGTH = 200;
const NOTES_MAX_LENGTH = 5000;

export interface TaskFieldsProps {
  /** Nothing to press but what opens something: what it says is text, and nothing is offered. */
  readOnly?: boolean;
  due: TaskDue | null;
  onDue: (due: TaskDue | null) => void;
  /** Late, and still open. */
  overdue?: boolean;
  /** Somebody goes after the day it is due, and that day can still be met. */
  missesDue?: boolean;
  /** What else is known about the date: that the customer confirmed, say. */
  dueMarks?: ReactNode;
  /** The tasks that have to be done first. */
  blockers?: ReactNode;
  /** When somebody is going, or the way to book it. */
  booking?: ReactNode;
  /** The day somebody is going, which a repeat counts from. */
  bookedDay?: string;
  assigneeIds: readonly string[];
  /** The visits, or who finished it, name everybody already. */
  peopleAreNamed?: boolean;
  onAssignees: (ids: string[]) => void;
  customer: { name: string; href?: string } | null;
  /** Left out when the text or call a task came from decides its customer, and once a saved task has one. */
  onCustomer?: (contact: Contact | null) => void;
  /** Tells them somebody is driving there. */
  onMyWay?: ReactNode;
  /** What they were told about today. */
  told?: ReactNode;
  /** The conversation to open from the customer. */
  threadLink?: string;
  /** Whether the customer is reminded, under their name. */
  reminder?: ReactNode;
  address: string;
  onAddress: (line: string) => void;
  /** Where an address that nobody typed came from. */
  addressSource?: string | null;
  notes: string;
  /** `was` is what it was written over, so a colleague's words stay. */
  onNotes: (notes: string, was: string) => void;
  /** Left out once there is a checklist, and before the task exists. */
  onAddChecklist?: () => void;
  priority: TaskPriority | undefined;
  onPriority: (priority: TaskPriority) => void;
  labels: { key: string; name: string }[];
  onAddLabel: (tag: Tag) => void;
  onNewLabel: (name: string) => void;
  onRemoveLabel: (key: string) => void;
  repeat: RepeatDraft | null;
  /** `due` is set when the repeat needs a first date and the task has none. */
  onRepeat: (repeat: RepeatDraft | null, due: TaskDue | null) => void;
  /** The repeat is saved, so it can be paused. */
  repeatSaved?: boolean;
  textingCustomer?: { name?: string | null };
  /** Books the first visit. */
  onBook?: () => void;
  /** When it was finished, and by whom. There is nothing left to plan about it then, so its due date goes. */
  finished?: ReactNode;
  /** Asks for the money of finished work, when nobody did. */
  billing?: ReactNode;
  /** Has the finished work done again, that many months from now. */
  onAgain?: (months: number) => void;
  /** When the next one is, once this one is finished. */
  nextOne?: ReactNode;
  /** When it was done last, on the one that came after. */
  lastOne?: ReactNode;
}

/** What a task can still say, chosen from "More". */
type Detail = "checklist" | "due" | "customer" | "address" | "notes" | "priority" | "label" | "again";

/**
 * What a task says about itself, starting with what is out of the ordinary: that it
 * is urgent, or waits on another task. Only what it says is a row. What it doesn't say
 * yet is a few buttons for the next thing to do, with the rest behind "More". The
 * New task form and the task panel both draw this, so a task looks the same before
 * and after it exists.
 */
export function TaskFields({
  readOnly = false,
  due, onDue, overdue, missesDue = false, dueMarks, blockers, booking, bookedDay, assigneeIds, peopleAreNamed = false, onAssignees, customer, onCustomer, onMyWay, told, threadLink, reminder, address,
  onAddress,  addressSource, notes, onNotes, onAddChecklist, priority, onPriority, labels, onAddLabel, onNewLabel, onRemoveLabel, repeat, onRepeat,
  repeatSaved = false, textingCustomer, onBook, finished, billing, onAgain, nextOne, lastOne,
}: TaskFieldsProps) {
  const done = Boolean(finished);
  const t = useT();
  const hasTeammates = useHasTeammates();
  const clock = useTaskClock();
  const crewNames = useCrewNames();
  const flagged = isFlaggedPriority(priority);
  /** The empty detail being filled in, which has its row until another one is. */
  const [adding, setAdding] = useState<Detail | null>(null);
  /** Until it is saved there is no visit to book, so the day it's due is the first thing to say. */
  const offersDue = due === null && !repeatSaved && !done;
  const isShown = (detail: Detail, filled: boolean) => filled || adding === detail;
  const empty = [
    !done && onAddChecklist && "checklist",
    !done && due === null && !offersDue && "due",
    customer === null && onCustomer && "customer",
    address === "" && "address",
    notes === "" && "notes",
    !done && !flagged && "priority",
    labels.length === 0 && "label",
  ].filter((detail): detail is Detail => Boolean(detail));
  const offersAgain = done && !repeat;
  /** Money comes first, so with something else to hold it waits behind "More". */
  const againWaits = offersAgain && Boolean(billing) && empty.length > 0;

  const today = dayInZone(clock.now, clock.timeZone);
  const bookedOrToday = bookedDay && bookedDay > today ? bookedDay : today;
  const countsFrom = due ? dueText(due) : bookedOrToday;
  const repeatField = {
    draft: repeat,
    due: countsFrom,
    linked: customer !== null,
    textingCustomer,
    existing: repeatSaved,
    onChange: (next: RepeatDraft | null) => {
      const day = next && !due ? firstRepeatDay(next, countsFrom) : null;
      onRepeat(next, day === null ? null : { day, time: null });
    },
  };
  const dueWords = due
    ? t(overdue ? "thread.leadWasDue" : "tasks.dueWhen", { when: formatWhen(dueWhen(due, clock), clock, t) })
    : t("tasks.addDueDate");
  const labelPicker = { taken: labels.map((label) => label.name), onPick: onAddLabel, onCreate: onNewLabel };

  return (
    <div className="space-y-0.5">
      {finished}
      {isShown("priority", flagged) && (
        <FieldRow icon={flagged ? PRIORITY_SIGNS[priority].icon : Flag} iconClass={flagged ? PRIORITY_SIGNS[priority].ink : undefined}>
          {readOnly && flagged ? (
            <FieldValue className={cn(PRIORITY_SIGNS[priority].ink, "font-semibold")}>{t(priorityLabelKey(priority))}</FieldValue>
          ) : (
            <PriorityMenu priority={priority} onPriority={onPriority} defaultOpen={adding === "priority"}>
              <FieldButton empty={!flagged} className={cn(flagged && PRIORITY_SIGNS[priority].ink, flagged && "font-semibold")}>
                {t(flagged ? priorityLabelKey(priority) : "tasks.priority")}
              </FieldButton>
            </PriorityMenu>
          )}
        </FieldRow>
      )}
      {blockers}
      {booking}
      {isShown("due", due !== null && !done) && (
        // Once somebody is going, its visit is the date to go by, as in the list.
        <FieldRow
          icon={missesDue ? TriangleAlert : CalendarDays}
          iconClass={missesDue ? "text-warning" : undefined}
          action={dueMarks}
          late={overdue && !(bookedDay && bookedDay >= today)}
        >
          {readOnly ? <FieldValue>{dueWords}</FieldValue> : (
            <DueField value={due} onCommit={onDue} defaultOpen={adding === "due"}>
              <FieldButton empty={!due} title={missesDue ? t("tasks.planWarnDue", { day: formatScheduleDay(due?.day ?? "", t.locale) }) : undefined}>{dueWords}</FieldButton>
            </DueField>
          )}
        </FieldRow>
      )}
      {!peopleAreNamed && assigneeIds.length > (hasTeammates ? 0 : 1) && (
        <FieldRow icon={Users}>
          {readOnly
            ? <FieldValue>{crewNames(assigneeIds).join(", ")}</FieldValue>
            : <AssigneeField ariaLabel={t("tasks.assignee")} value={assigneeIds} onCommit={onAssignees} />}
        </FieldRow>
      )}
      {(customer ?? onCustomer) && isShown("customer", customer !== null) && <div>
        <FieldRow
          icon={User}
          wraps={Boolean(onMyWay) && !told}
          action={
            <>
              {!told && onMyWay}
              {threadLink && (
                <Button asChild variant="ghost" size="icon-sm" className="text-app-muted">
                  <Link href={threadLink} aria-label={t("tasks.linkedConversation")} title={t("tasks.linkedConversation")}>
                    <MessageSquare strokeWidth={1.75} aria-hidden />
                  </Link>
                </Button>
              )}
              {customer && onCustomer && (
                <Button type="button" variant="ghost" size="icon-sm" className="text-app-muted" aria-label={t("tasks.removeCustomer")} title={t("tasks.removeCustomer")} onClick={() => onCustomer(null)}>
                  <X strokeWidth={1.75} aria-hidden />
                </Button>
              )}
            </>
          }
        >
          <CustomerName customer={customer} onCustomer={onCustomer} defaultOpen={adding === "customer"} />
        </FieldRow>
        {/* What they were told right under their name, with the button it needs. Too narrow for both, the button goes below. */}
        {told && <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-2 pl-8">
          <div className="min-w-0 flex-[1_1_9rem]">{told}</div>
          {onMyWay && <div className="ml-auto shrink-0">{onMyWay}</div>}
        </div>}
      </div>}
      {reminder}
      {isShown("address", address !== "") && <FieldRow
        icon={MapPin}
        action={repeatSaved && address && (
          <Button asChild variant="ghost" size="sm" className="px-2 text-app-muted">
            <a href={routeHref([address])} target="_blank" rel="noopener noreferrer">
              <Navigation strokeWidth={1.75} aria-hidden />
              {t("tasks.directions")}
            </a>
          </Button>
        )}
      >
        {readOnly ? <FieldValue>{address}</FieldValue> : (
          <FieldText
            value={address}
            onCommit={onAddress}
            maxLength={ADDRESS_MAX_LENGTH}
            aria-label={t("tasks.address")}
            placeholder={t("tasks.addAddress")}
            autoComplete="off"
            ref={adding === "address" ? focusField : undefined}
          />
        )}
        {addressSource && <p className="px-2 pb-1 text-xs text-app-muted">{addressSource}</p>}
      </FieldRow>}
      {isShown("notes", notes !== "") && <FieldRow icon={AlignLeft}>
        {readOnly ? <FieldValue><ReferenceText text={notes} /></FieldValue> : (
          <FieldText
            multiline
            references
            value={notes}
            onCommit={onNotes}
            maxLength={NOTES_MAX_LENGTH}
            aria-label={t("tasks.details")}
            placeholder={t("tasks.addDetails")}
            ref={adding === "notes" ? focusField : undefined}
          />
        )}
      </FieldRow>}
      {lastOne}
      {nextOne}
      {repeat && !nextOne && (
        <FieldRow icon={Repeat}>
          {readOnly
            ? <FieldValue>{draftSummary(repeat, countsFrom, t)}</FieldValue>
            : <RepeatField {...repeatField}><FieldButton>{draftSummary(repeat, countsFrom, t)}</FieldButton></RepeatField>}
        </FieldRow>
      )}
      {(labels.length > 0 || adding === "label") && (
        <FieldRow icon={TagIcon}>
          <div className="flex min-h-9 flex-wrap items-center gap-1.5 px-2 py-1">
            {readOnly ? <LabelChips labels={labels.map(({ key, name }) => ({ id: key, name }))} max={labels.length} /> : (
              <>
                <EditableLabelChips labels={labels} onRemove={onRemoveLabel} />
                <LabelPicker {...labelPicker} defaultOpen={adding === "label"}><AddButton icon={Plus}>{t("tasks.addLabel")}</AddButton></LabelPicker>
              </>
            )}
          </div>
        </FieldRow>
      )}
        {!readOnly && <Offers
          details={(againWaits ? ["again" as const, ...empty] : empty).filter((detail) => detail !== adding)}
          onAdd={(detail) => {
            if (detail === "checklist") onAddChecklist?.();
            else setAdding(detail);
          }}
        >
          {onBook && <PromptButton icon={CalendarClock} aria-haspopup="dialog" onClick={onBook}>{t(bookedDay ? "tasks.planAddDay" : "tasks.bookTime")}</PromptButton>}
          {offersDue && (
            <DueField value={due} onCommit={onDue}><PromptButton icon={CalendarDays}>{t("tasks.addDueDate")}</PromptButton></DueField>
          )}
          {hasTeammates && !done && !peopleAreNamed && assigneeIds.length === 0 && (
            <AssigneeField ariaLabel={t("tasks.assignee")} value={assigneeIds} onCommit={onAssignees}>
              <PromptButton icon={Users}>{t("tasks.assignSomeone")}</PromptButton>
            </AssigneeField>
          )}
          {!repeat && !done && <RepeatField {...repeatField}><PromptButton icon={Repeat}>{t("tasks.repeat")}</PromptButton></RepeatField>}
          {billing}
          {offersAgain && onAgain && (!againWaits || adding === "again") && <AgainMenu onAgain={onAgain} defaultOpen={adding === "again"} />}
        </Offers>}
    </div>
  );
}

const DETAILS: Record<Detail, { icon: LucideIcon; label: MessageKey }> = {
  checklist: { icon: ListChecks, label: "tasks.checklist" },
  due: { icon: CalendarDays, label: "tasks.addDueDate" },
  customer: { icon: User, label: "tasks.addCustomer" },
  address: { icon: MapPin, label: "tasks.addAddress" },
  notes: { icon: AlignLeft, label: "tasks.addDetails" },
  priority: { icon: Flag, label: "tasks.priority" },
  label: { icon: TagIcon, label: "tasks.label" },
  again: { icon: Repeat, label: "tasks.doAgain" },
};

/** What to do about a task next, with the details few tasks need behind "More". */
function Offers({ details, onAdd, children }: { details: Detail[]; onAdd: (detail: Detail) => void; children: ReactNode }) {
  const t = useT();
  /** The menu has to close before what it opens can have the focus. */
  const chosen = useRef<Detail | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2 pt-2">
      {children}
      {details.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild><PromptButton icon={Plus}>{t("tasks.addMore")}</PromptButton></DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            onCloseAutoFocus={(event) => {
              if (!chosen.current) return;
              event.preventDefault();
              onAdd(chosen.current);
              chosen.current = null;
            }}
          >
            {details.map((detail) => {
              const { icon: Icon, label } = DETAILS[detail];
              return (
                <DropdownMenuItem key={detail} onSelect={() => { chosen.current = detail; }}>
                  <Icon className="size-4" strokeWidth={1.75} aria-hidden />
                  {t(label)}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

/** Finished work that is worth doing again later: a yearly service, a check after the winter. */
function AgainMenu({ onAgain, defaultOpen }: { onAgain: (months: number) => void; defaultOpen: boolean }) {
  const t = useT();
  return (
    <DropdownMenu defaultOpen={defaultOpen}>
      <DropdownMenuTrigger asChild><PromptButton icon={Repeat}>{t("tasks.doAgain")}</PromptButton></DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {AGAIN_AFTER.map((months) => (
          <DropdownMenuItem key={months} onSelect={() => onAgain(months)}>
            {months === 12 ? t("tasks.everyYear") : t("tasks.againMonths", { count: months })}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function focusField(field: HTMLElement | null) {
  field?.focus();
}

function PriorityMenu({
  priority,
  onPriority,
  defaultOpen,
  children,
}: Pick<TaskFieldsProps, "priority" | "onPriority"> & { defaultOpen?: boolean; children: ReactElement }) {
  const t = useT();
  return (
    <DropdownMenu defaultOpen={defaultOpen}>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup
          value={isFlaggedPriority(priority) ? priority : "normal"}
          onValueChange={(next) => onPriority(next as TaskPriority)}
        >
          {PRIORITY_CHOICES.map((choice) => (
            <DropdownMenuRadioItem key={choice} value={choice}>{t(priorityLabelKey(choice))}</DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function CustomerName({ customer, onCustomer, defaultOpen = false }: Pick<TaskFieldsProps, "customer" | "onCustomer"> & { defaultOpen?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(defaultOpen);
  const [search, setSearch] = useState("");
  const contacts = useContacts(search, { enabled: open });
  const found = flattenPages(contacts.data).slice(0, CUSTOMER_CHOICES);
  const choiceLabel = ({ name, phone_e164 }: Contact) => {
    if (!name) return formatPhone(phone_e164);
    const isShared = found.filter((other) => other.name === name).length > 1;
    return isShared ? `${name}, ${formatPhone(phone_e164)}` : name;
  };
  if (customer?.href) return <FieldLink href={customer.href}><span className="min-w-0 break-words">{customer.name}</span></FieldLink>;
  if (!onCustomer) return <p className="px-2 py-2 text-base md:text-sm">{customer?.name}</p>;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FieldButton empty={!customer}><span className="min-w-0 break-words">{customer?.name ?? t("tasks.addCustomer")}</span></FieldButton>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0">
        <Command shouldFilter={false}>
          <CommandInput value={search} onValueChange={setSearch} placeholder={t("tasks.searchCustomers")} />
          <CommandList>
            {contacts.isSuccess && <CommandEmpty>{t("tasks.noCustomerFound")}</CommandEmpty>}
            <CommandGroup>
              {found.map((contact) => (
                <CommandItem
                  key={contact.id}
                  value={contact.id}
                  onSelect={() => {
                    setOpen(false);
                    setSearch("");
                    onCustomer(contact);
                  }}
                >
                  <span className="truncate">{choiceLabel(contact)}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
