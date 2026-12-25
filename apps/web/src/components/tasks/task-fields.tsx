"use client";

import { AlignLeft, CalendarDays, Flag, ListChecks, MapPin, MessageSquare, Navigation, Plus, Repeat, Tag as TagIcon, User, Users, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { ReactElement, ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT } from "@/i18n/provider";
import { useContacts } from "@/lib/api/contacts";
import { flattenPages } from "@/lib/api/pagination";
import { useHasTeammates } from "@/lib/api/team";
import type { Contact, Tag, TaskPriority } from "@/lib/api/types";
import { formatPhone } from "@/lib/format/phone";
import { cn } from "@/lib/utils";

import { AssigneeField } from "./assignee-field";
import { dayKey } from "./day-keys";
import { DueField } from "./due-field";
import { AddButton, FieldButton, FieldLink, FieldRow, FieldText } from "./field-row";
import { dueText, dueWhen } from "./task-due";
import type { TaskDue } from "./task-due";
import { draftSummary, firstRepeatDay, isFlaggedPriority, PRIORITY_CHOICES, priorityLabelKey } from "./task-planning";
import type { RepeatDraft } from "./task-planning";
import { EditableLabelChips, LabelPicker, RepeatField } from "./task-planning-ui";
import { routeHref } from "./task-route";
import { formatWhen } from "./task-when";

const CUSTOMER_CHOICES = 8;
const ADDRESS_MAX_LENGTH = 200;
const NOTES_MAX_LENGTH = 5000;

export interface TaskFieldsProps {
  due: TaskDue | null;
  onDue: (due: TaskDue | null) => void;
  /** Late, and still open. */
  overdue?: boolean;
  /** What else is known about the date: that the customer confirmed, say. */
  dueMarks?: ReactNode;
  /** When somebody is going, or the way to book it. */
  booking?: ReactNode;
  /** The booking already says when, so a missing due date isn't asked for. */
  bookedDay?: string;
  assigneeIds: readonly string[];
  onAssignees: (ids: string[]) => void;
  customer: { name: string; href?: string } | null;
  /** Left out when the text or call a task came from decides its customer. */
  onCustomer?: (contact: Contact | null) => void;
  /** The conversation to open from the customer. */
  threadLink?: string;
  /** Whether the customer is reminded, under their name. */
  reminder?: ReactNode;
  address: string;
  onAddress: (line: string) => void;
  /** Where an address that nobody typed came from. */
  addressSource?: string | null;
  notes: string;
  onNotes: (notes: string) => void;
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
}

/**
 * What a task says about itself. The five things every task is asked for are
 * always here; the rest is a small button until it's used. The New task form and
 * the task panel both draw this, so a task looks the same before and after it exists.
 */
export function TaskFields({
  due, onDue, overdue, dueMarks, booking, bookedDay, assigneeIds, onAssignees, customer, onCustomer, threadLink, reminder, address,
  onAddress,  addressSource, notes, onNotes, onAddChecklist, priority, onPriority, labels, onAddLabel, onNewLabel, onRemoveLabel, repeat, onRepeat,
  repeatSaved = false, textingCustomer,
}: TaskFieldsProps) {
  const t = useT();
  const hasTeammates = useHasTeammates();
  const now = new Date();
  const flagged = isFlaggedPriority(priority);

  const today = dayKey(now);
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
  const labelPicker = { taken: labels.map((label) => label.name), onPick: onAddLabel, onCreate: onNewLabel };

  return (
    <div className="space-y-0.5">
      {booking}
      {(due !== null || !bookedDay) && (
        <FieldRow icon={CalendarDays} action={dueMarks}>
          <DueField value={due} onCommit={onDue}>
            <FieldButton empty={!due} className={cn(overdue && "text-warning")}>
              {due ? t("tasks.dueWhen", { when: formatWhen(dueWhen(due), now, t) }) : t("tasks.addDueDate")}
            </FieldButton>
          </DueField>
        </FieldRow>
      )}
      {(hasTeammates || assigneeIds.length > 1) && (
        <FieldRow icon={Users}>
          <AssigneeField ariaLabel={t("tasks.assignee")} value={assigneeIds} onCommit={onAssignees} />
        </FieldRow>
      )}
      {(customer ?? onCustomer) && (
        <FieldRow
          icon={User}
          action={
            <>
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
          <CustomerName customer={customer} onCustomer={onCustomer} />
        </FieldRow>
      )}
      {reminder}
      <FieldRow
        icon={MapPin}
        action={address && (
          <Button asChild variant="ghost" size="sm" className="px-2 text-app-muted">
            <a href={routeHref([address])} target="_blank" rel="noopener noreferrer">
              <Navigation strokeWidth={1.75} aria-hidden />
              {t("tasks.directions")}
            </a>
          </Button>
        )}
      >
        <FieldText
          value={address}
          onCommit={onAddress}
          maxLength={ADDRESS_MAX_LENGTH}
          aria-label={t("tasks.address")}
          placeholder={t("tasks.addAddress")}
          autoComplete="off"
        />
        {addressSource && <p className="px-2 pb-1 text-xs text-app-muted">{addressSource}</p>}
      </FieldRow>
      <FieldRow icon={AlignLeft}>
        <FieldText
          multiline
          references
          value={notes}
          onCommit={onNotes}
          maxLength={NOTES_MAX_LENGTH}
          aria-label={t("tasks.notes")}
          placeholder={t("tasks.addNotes")}
        />
      </FieldRow>
      {flagged && (
        <FieldRow icon={Flag}>
          <PriorityMenu priority={priority} onPriority={onPriority}>
            <FieldButton className={priority === "urgent" ? "text-destructive" : "text-warning"}>{t(priorityLabelKey(priority))}</FieldButton>
          </PriorityMenu>
        </FieldRow>
      )}
      {repeat && (
        <FieldRow icon={Repeat}>
          <RepeatField {...repeatField}><FieldButton>{draftSummary(repeat, countsFrom, t)}</FieldButton></RepeatField>
        </FieldRow>
      )}
      {labels.length > 0 && (
        <FieldRow icon={TagIcon}>
          <div className="flex min-h-9 flex-wrap items-center gap-1.5 px-2 py-1">
            <EditableLabelChips labels={labels} onRemove={onRemoveLabel} />
            <LabelPicker {...labelPicker}><AddButton icon={Plus}>{t("tasks.addLabel")}</AddButton></LabelPicker>
          </div>
        </FieldRow>
      )}
      <div className="flex flex-wrap items-center pt-1 pl-8">
        {onAddChecklist && <AddButton icon={ListChecks} onClick={onAddChecklist}>{t("tasks.checklist")}</AddButton>}
        {!due && bookedDay && (
          <DueField value={due} onCommit={onDue}><AddButton icon={CalendarDays}>{t("tasks.dueDate")}</AddButton></DueField>
        )}
        {!flagged && (
          <PriorityMenu priority={priority} onPriority={onPriority}><AddButton icon={Flag}>{t("tasks.priority")}</AddButton></PriorityMenu>
        )}
        {!repeat && <RepeatField {...repeatField}><AddButton icon={Repeat}>{t("tasks.repeat")}</AddButton></RepeatField>}
        {labels.length === 0 && <LabelPicker {...labelPicker}><AddButton icon={TagIcon}>{t("tasks.label")}</AddButton></LabelPicker>}
      </div>
    </div>
  );
}

function PriorityMenu({
  priority,
  onPriority,
  children,
}: Pick<TaskFieldsProps, "priority" | "onPriority"> & { children: ReactElement }) {
  const t = useT();
  return (
    <DropdownMenu>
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

function CustomerName({ customer, onCustomer }: Pick<TaskFieldsProps, "customer" | "onCustomer">) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const contacts = useContacts(search, { enabled: open });
  const found = flattenPages(contacts.data).slice(0, CUSTOMER_CHOICES);
  const choiceLabel = ({ name, phone_e164 }: Contact) => {
    if (!name) return formatPhone(phone_e164);
    const isShared = found.filter((other) => other.name === name).length > 1;
    return isShared ? `${name}, ${formatPhone(phone_e164)}` : name;
  };
  if (customer?.href) return <FieldLink href={customer.href}><span className="truncate">{customer.name}</span></FieldLink>;
  if (!onCustomer) return <p className="px-2 py-2 text-base md:text-sm">{customer?.name}</p>;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FieldButton empty={!customer}><span className="truncate">{customer?.name ?? t("tasks.addCustomer")}</span></FieldButton>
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
