"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { parseQuickAdd, textSaysMore } from "@loonext/shared";

import { Button } from "@/components/ui/button";
import { createdToast } from "@/components/ui/created-toast";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/provider";
import { useCall } from "@/lib/api/calls";
import { ApiError } from "@/lib/api/error";
import { useMe } from "@/lib/api/me";
import { useTags } from "@/lib/api/tags";
import { useAddTaskLabel, useCreateTask, useSourceTasks } from "@/lib/api/tasks";
import { useWorkers } from "@/lib/api/team";
import type { Contact, Message, TaskPriority } from "@/lib/api/types";
import { browserTimezone } from "@/lib/format/time";
import { useCompanyId } from "@/lib/company/provider";
import { formatPhone } from "@/lib/format/phone";
import { useCanWrite } from "@/lib/hooks/use-may";
import { cn } from "@/lib/utils";

import { findConversation } from "./find-conversation";
import { ADDRESS_SOURCES, readAddress } from "./task-address";
import { useTaskClock } from "./task-clock";
import { dueFromInstant, dueRequest, dueText } from "./task-due";
import type { TaskDue } from "./task-due";
import { TaskFields } from "./task-fields";
import { NO_CONVERSATION } from "./task-format";
import { draftToRequest } from "./task-planning";
import type { RepeatDraft } from "./task-planning";
import { useTaskSuggestions } from "./use-task-suggestions";
import type { TaskSuggestion } from "./use-task-suggestions";

const NEW_TASK_EVENT = "loonext:new-task";
const TITLE_MAX_LENGTH = 500;

/** What a New task control already knows, so the form can start from it. */
export interface NewTaskContext {
  contactId?: string;
  conversationId?: string;
  contactName?: string;
  address?: string | null;
  title?: string;
  /** The text or note it is made from. */
  message?: Pick<Message, "id" | "body">;
  /** The call it is made from, by its id or by the session id a conversation holds. */
  call?: { id: string } | { sessionId: string };
  /** What a voicemail said, once it has been read. */
  voicemailNotes?: string | null;
}

/** Ask the one New task dialog (mounted in the app shell) to open. */
export function openNewTask(context: NewTaskContext = {}) {
  window.dispatchEvent(new CustomEvent(NEW_TASK_EVENT, { detail: context }));
}

/** The New task control: the Tasks page, a contact and a conversation render this. */
export function NewTaskButton({
  context,
  variant = "outline",
  isPlusOnPhone = false,
}: {
  context?: NewTaskContext;
  variant?: "outline" | "default";
  /** A page header has no room for the words on a phone. They are still spoken. */
  isPlusOnPhone?: boolean;
}) {
  const t = useT();
  const canWrite = useCanWrite();
  if (!canWrite) return null;
  return (
    <Button
      type="button"
      variant={variant}
      size="sm"
      className={cn(isPlusOnPhone && "max-md:size-8 max-md:p-0")}
      onClick={() => openNewTask(context)}
    >
      <Plus strokeWidth={1.75} aria-hidden />
      <span className={cn(isPlusOnPhone && "max-md:sr-only")}>{t("tasks.newTask")}</span>
    </Button>
  );
}

/** Mounted once. Opens on `openNewTask`, from any control or the palette. */
export function NewTaskDialog() {
  const t = useT();
  const [context, setContext] = useState<NewTaskContext | null>(null);

  useEffect(() => {
    const onOpen = (event: Event) => {
      setContext((event as CustomEvent<NewTaskContext>).detail ?? {});
    };
    window.addEventListener(NEW_TASK_EVENT, onOpen);
    return () => window.removeEventListener(NEW_TASK_EVENT, onOpen);
  }, []);

  return (
    <Dialog
      open={context !== null}
      onOpenChange={(open) => {
        if (!open) setContext(null);
      }}
    >
      <DialogContent aria-describedby={undefined} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("tasks.newTask")}</DialogTitle>
        </DialogHeader>
        {context && <NewTaskForm context={context} onDone={() => setContext(null)} />}
      </DialogContent>
    </Dialog>
  );
}

interface Customer {
  id?: string;
  name?: string;
  conversationId?: string;
  address?: string | null;
}

function NewTaskForm({ context, onDone }: { context: NewTaskContext; onDone: () => void }) {
  const t = useT();
  const me = useMe();
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  const router = useRouter();
  const people = useWorkers();
  const tags = useTags().data?.data;

  const { message, call } = context;
  const session = useCall(call && "sessionId" in call ? call.sessionId : null);
  const quote = message?.body.trim();
  const callId = call && "id" in call ? call.id : session.data?.id;
  const fromSource = message !== undefined || call !== undefined;
  // Words a customer wrote, or that we put there, are left alone.
  const isTyped = !fromSource || context.title === undefined;
  const madeAlready = useSourceTasks(context.conversationId ?? "", message?.id, callId).data?.data ?? [];

  const [customer, setCustomer] = useState<Customer | null>(
    context.contactId || context.conversationId
      ? { id: context.contactId, name: context.contactName, conversationId: context.conversationId, address: context.address }
      : null,
  );
  const [findingThread, setFindingThread] = useState(false);
  const create = useCreateTask(customer?.conversationId ?? NO_CONVERSATION);
  const addLabel = useAddTaskLabel();

  const [title, setTitle] = useState(context.title ?? "");
  const clock = useTaskClock();
  // #689: a date, a person or a tag in the title fills in its field.
  const parsed = useMemo(
    () =>
      parseQuickAdd(isTyped ? title : "", {
        now: new Date(),
        timeZone: clock.timeZone ?? browserTimezone() ?? "UTC",
        selfUserId: me.data?.user_id ?? "",
        members: people.map((person) => ({ userId: person.user_id, name: person.display_name })),
        labels: (tags ?? []).map((tag) => ({ id: tag.id, name: tag.name })),
      }),
    [clock.timeZone, isTyped, title, me.data?.user_id, people, tags],
  );

  // Undefined until it's picked, so the title can still fill it in.
  const [pickedDue, setPickedDue] = useState<TaskDue | null>();
  const [pickedPeople, setPickedPeople] = useState<string[]>();
  const [pickedPriority, setPickedPriority] = useState<TaskPriority>();
  const [address, setAddress] = useState(context.address ?? "");
  const [suggested, setSuggested] = useState<TaskSuggestion | null>(null);
  const [notes, setNotes] = useState(context.voicemailNotes ?? "");
  const [labels, setLabels] = useState<{ id?: string; name: string }[]>([]);
  const [removedLabels, setRemovedLabels] = useState<string[]>([]);
  const [repeat, setRepeat] = useState<RepeatDraft | null>(null);

  const parsedDue = parsed.dueOn ? { day: parsed.dueOn, time: null } : (parsed.dueAt ? dueFromInstant(parsed.dueAt, clock.timeZone) : null);
  const due = pickedDue === undefined ? (parsedDue ?? suggested?.due ?? null) : pickedDue;
  const mine = me.data ? [me.data.user_id] : [];
  const parsedPeople = parsed.assignees.map((person) => person.userId);
  const assigneeIds = pickedPeople ?? (parsedPeople.length > 0 ? parsedPeople : mine);
  const priority = pickedPriority ?? parsed.priority ?? "normal";
  const parsedLabels = parsed.labels.filter(
    (label) => !removedLabels.includes(label.name) && !labels.some((other) => other.id === label.id),
  );
  const allLabels = [...parsedLabels, ...labels];
  const addressSource = address !== "" && address === suggested?.address?.line ? suggested.address.from : null;
  const addressSourceKey = addressSource && ADDRESS_SOURCES[addressSource];

  const suggestions = useTaskSuggestions(
    { conversationId: context.conversationId, message, voicemailCallId: context.voicemailNotes === undefined ? undefined : callId },
    (suggestion) => {
      setSuggested(suggestion);
      if (suggestion.address) setAddress((current) => current || (suggestion.address?.line ?? ""));
    },
  );

  const pickCustomer = async (contact: Contact | null) => {
    // An address that came with the last customer goes with them. One typed here stays.
    if (address === "" || address === customer?.address) setAddress(contact?.address ?? "");
    if (!contact) {
      setCustomer(null);
      return;
    }
    const picked: Customer = { id: contact.id, name: contact.name ?? formatPhone(contact.phone_e164), address: contact.address };
    setCustomer(picked);
    setFindingThread(true);
    try {
      const conversationId = await findConversation(companyId, contact);
      setCustomer((current) => (current === picked ? { ...picked, conversationId } : current));
    } catch {
      // The contact on its own still links the task to the customer.
    } finally {
      setFindingThread(false);
    }
  };

  const waiting = create.isPending || findingThread || (session.isPending && session.isFetching);

  const submit = async () => {
    if (waiting) return;
    const name = (isTyped ? parsed.title : title).trim();
    if (name === "") {
      toast.error(t("tasks.newTaskTitleRequired"));
      return;
    }
    const parts = addressSource ? suggested?.address?.parts : readAddress(address);
    const labelIds = allLabels.flatMap((label) => label.id ?? []);
    let link = {};
    if (message) link = { message_id: message.id };
    else if (callId) link = { source_call_id: callId };
    // The conversation already says who the customer is.
    else if (customer?.conversationId) link = { conversation_id: customer.conversationId };
    else if (customer?.id) link = { contact_id: customer.id };

    try {
      const created = await create.mutateAsync({
        ...link,
        title: name,
        // Left out until we know who this is, so the API assigns whoever made it.
        ...((pickedPeople !== undefined || assigneeIds.length > 0) && { assignee_ids: assigneeIds }),
        ...(due && dueRequest(due, clock)),
        ...(notes.trim() !== "" && { description: notes.trim() }),
        ...(parts && { address: { ...parts, provenance: addressSource ?? "manual" } }),
        ...(priority !== "normal" && { priority }),
        ...(labelIds.length > 0 && { label_ids: labelIds }),
        ...(repeat && { repeat: draftToRequest(repeat, due && dueText(due)) }),
      });
      suggestions.report({ due, address });
      // The task exists now, so a tag that fails only says so.
      const added = await Promise.allSettled(
        labels.filter((label) => !label.id).map((label) => addLabel.mutateAsync({ taskId: created.id, name: label.name })),
      );
      if (added.some((result) => result.status === "rejected")) toast.error(t("tasks.labelAddFailed"));
      if (customer?.id) {
        void queryClient.invalidateQueries({ queryKey: [companyId, "record-activity", "contact", customer.id] });
      }
      createdToast({
        message: t("tasks.newTaskCreated"),
        openLabel: t("common.open"),
        onOpen: () => router.push(`/tasks?task=${created.id}`),
      });
      onDone();
    } catch (error) {
      const refusal = fromSource && error instanceof ApiError ? error : null;
      if (refusal?.code === "conflict") toast.error(t("tasks.alreadyATask"));
      // The server says why a call can't become a task.
      else if (call && refusal?.code === "validation_failed") toast.error(refusal.message);
      else toast.error(t("tasks.newTaskFailed"));
    }
  };

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {madeAlready.length > 0 && (
        <div className="text-sm">
          <p className="text-app-muted">{t("tasks.alreadyMade")}</p>
          <ul>
            {madeAlready.map((task) => (
              <li key={task.id}>
                <Link href={`/tasks?task=${task.id}`} className="underline underline-offset-2" onClick={onDone}>{task.title}</Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Textarea
        value={title}
        onChange={(event) => setTitle(event.target.value.replaceAll(/\s*\n\s*/g, " "))}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }}
        rows={1}
        className="min-h-9 resize-none"
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- The New task control opens this form.
        autoFocus
        maxLength={TITLE_MAX_LENGTH}
        aria-label={t("tasks.newTaskTitleLabel")}
        placeholder={t("tasks.newTaskTitlePlaceholder")}
      />
      {quote && textSaysMore(quote, context.title ?? "") && (
        <blockquote className="line-clamp-4 px-3 text-sm text-app-muted">{quote}</blockquote>
      )}
      <TaskFields
        due={due}
        onDue={(next) => {
          setPickedDue(next);
          // A repeat counts from a date.
          if (!next) setRepeat(null);
        }}
        assigneeIds={assigneeIds}
        onAssignees={setPickedPeople}
        customer={customer && (customer.name || !fromSource) ? { name: customer.name ?? t("tasks.newTaskInThisConversation") } : null}
        onCustomer={fromSource ? undefined : (contact) => void pickCustomer(contact)}
        address={address}
        onAddress={setAddress}
        addressSource={addressSourceKey && t(addressSourceKey)}
        notes={notes}
        onNotes={setNotes}
        priority={priority}
        onPriority={setPickedPriority}
        labels={allLabels.map((label) => ({ key: label.name, name: label.name }))}
        onAddLabel={(tag) => setLabels((current) => [...current, { id: tag.id, name: tag.name }])}
        onNewLabel={(name) => setLabels((current) => [...current, { name }])}
        onRemoveLabel={(name) => {
          setLabels((current) => current.filter((label) => label.name !== name));
          setRemovedLabels((current) => [...current, name]);
        }}
        repeat={repeat}
        onRepeat={(next, firstDue) => {
          setRepeat(next);
          const countsFrom = firstDue ?? due;
          if (next && countsFrom) setPickedDue(countsFrom);
        }}
        textingCustomer={customer?.conversationId ? { name: customer.name } : undefined}
      />
      <div className="flex justify-end">
        <Button type="submit" disabled={waiting}>{t(create.isPending ? "tasks.newTaskCreating" : "tasks.newTaskCreate")}</Button>
      </div>
    </form>
  );
}
