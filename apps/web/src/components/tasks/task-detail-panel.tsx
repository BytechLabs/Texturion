"use client";

import { useQueryClient } from "@tanstack/react-query";
import { roleHasCapability, taskNumberLabel } from "@loonext/shared";
import { Bell, BellOff, BellPlus, ChevronRight, History, Loader2, MoreHorizontal, Repeat } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { TaskAttachments } from "@/components/attachments/task-attachments";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DropdownMenuLabel } from "@/components/ui/dropdown-menu";
import { undoableToast } from "@/components/ui/optimistic-undo";
import { LoadError } from "@/components/ui/load-error";
import { RecordHeader } from "@/components/ui/record-header";
import { RecordOverflowMenu } from "@/components/ui/record-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n/provider";
import type { MessageKey, Translate } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useMe } from "@/lib/api/me";
import { useRecordActivity } from "@/lib/api/record-activity";
import { sendEach } from "@/lib/api/send-each";
import { useTaskActivity } from "@/lib/api/task-activity";
import { useTaskLinks } from "@/lib/api/task-links";
import {
  findCachedTaskRow,
  useAddTaskLabel,
  useDeleteTask,
  useLabelJobPhotos,
  useRemoveTaskLabel,
  useTask,
  useTaskConfirmation,
  useUpdateTask,
} from "@/lib/api/tasks";
import type { UpdateTaskInput } from "@/lib/api/tasks";
import { useMembers } from "@/lib/api/team";
import type { Contact, Task, TaskDetail, TaskRelation } from "@/lib/api/types";
import { useVisitOffers } from "@/lib/api/visit-offers";
import { useActiveCompany, useCompanyId } from "@/lib/company/provider";
import { useDocumentTitle } from "@/lib/push/document-title";
import { formatTimestamp } from "@/lib/format/time";
import { useCanDeleteRecords } from "@/lib/hooks/use-records-delete";
import { threadHref } from "@/lib/inbox/thread-href";
import { cn } from "@/lib/utils";

import { BookTaskDialog, visitStart } from "./book-task-dialog";
import type { VisitStart } from "./book-task-dialog";
import { dayInZone } from "./day-keys";
import { FieldLink, FieldRow, FieldText } from "./field-row";
import { findConversation } from "./find-conversation";
import { ReferenceChips } from "./reference-text";
import { ShareJobPhotos } from "./share-job-photos";
import { buildTaskActions } from "./task-actions";
import { ADDRESS_SOURCES, readAddress, taskAddressLine } from "./task-address";
import { alertSign, taskAssigneeIds } from "./task-assignees";
import { TaskCalendarHold, TaskConfirmation, TaskDoneCheckbox, TaskSign } from "./task-atoms";
import { TaskChecklist } from "./task-checklist";
import { useTaskClock } from "./task-clock";
import { TaskCommentComposer, TaskNoteComposer } from "./task-composer";
import { showBookingCorrection } from "./task-correction-toast";
import { taskDeleteContent, taskDeleteSummary } from "./task-delete";
import { dueRequest, dueText, taskDue } from "./task-due";
import { TaskFields } from "./task-fields";
import { isOverdue, taskCallerName, taskThreadId } from "./task-format";
import { TaskBlockers, TaskLinkPicker, TaskLinksSection } from "./task-links-section";
import { TaskLog } from "./task-log";
import { TaskNotes } from "./task-notes";
import { OnMyWayButton, OnMyWayLine, whoIsComing } from "./task-on-my-way";
import { againRequest, draftFromRepeat, draftToRequest, needsScopeChoice } from "./task-planning";
import type { TaskScope } from "./task-planning";
import { ScopeDialog } from "./task-planning-ui";
import { TaskSource } from "./task-source";
import { TaskOffer } from "./task-offer";
import { TaskVisits } from "./task-visits";
import { formatWhen, taskGroup, taskWhen } from "./task-when";
import { useSetTaskReminders, useTaskFollow } from "./use-task-mutations";
import { useVisitCrews } from "./use-visit-crews";
import { visitsAhead } from "./visits-ahead";

const TITLE_MAX_LENGTH = 500;

/** What is happening with reminders, when there is something to say. */
function reminderNews(task: TaskDetail, t: Translate): string | null {
  if (task.reminders_off) return null;
  switch (task.reminders?.state) {
    case "sent": {
      return t("tasks.remindersSent");
    }
    case "held": {
      return t("tasks.remindersHeld");
    }
    case "none_queued": {
      return t("tasks.remindersNoneQueued");
    }
    case "queued": {
      const at = task.reminders.next_send_at;
      return at ? t("tasks.remindersQueued", { when: formatTimestamp(at, { style: "long", t }) }) : null;
    }
    default: {
      return null;
    }
  }
}

export function TaskDetailPanel({
  taskId,
  onClose,
  standalone = false,
}: {
  taskId: string;
  onClose?: () => void;
  standalone?: boolean;
}) {
  return (
    <>
      <TaskDetailContent taskId={taskId} onClose={onClose} standalone={standalone} />
      <TaskSectionReads taskId={taskId} />
    </>
  );
}

/**
 * The sections below read these under the same keys; asking here starts them
 * beside the detail instead of after it. A sibling, so their updates do not
 * re-render the panel.
 */
function TaskSectionReads({ taskId }: { taskId: string }) {
  useTaskLinks(taskId);
  useTaskActivity(taskId);
  useRecordActivity("task", taskId, null);
  return null;
}

function TaskDetailContent({
  taskId,
  onClose,
  standalone,
}: {
  taskId: string;
  onClose?: () => void;
  standalone: boolean;
}) {
  const t = useT();
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  const query = useTask(taskId);
  const notFound =
    query.error instanceof ApiError && query.error.code === "not_found";
  const pendingRow = query.isPending ? findCachedTaskRow(queryClient, companyId, taskId) : undefined;
  useDocumentTitle(standalone && !notFound ? (query.data?.title ?? pendingRow?.title ?? null) : null);

  if (query.isPending) {
    return pendingRow ? <TaskDetailPlaceholder row={pendingRow} /> : <TaskDetailSkeleton />;
  }

  // A failed refetch keeps the loaded task on screen; a task that is gone does not.
  if (query.isLoadingError || notFound) {
    return (
      <LoadError
        variant="fill"
        message={notFound ? t("tasks.detailNotFound") : t("tasks.detailLoadFailed")}
        onRetry={notFound ? undefined : () => void query.refetch()}
      />
    );
  }

  return <TaskDetailLoaded task={query.data} standalone={standalone} onClose={onClose} />;
}

function TaskDetailLoaded({
  task,
  standalone = false,
  onClose,
}: {
  task: TaskDetail;
  standalone?: boolean;
  onClose?: () => void;
}) {
  const t = useT();
  const me = useMe();
  const members = useMembers();
  const companyId = useCompanyId();
  const { role } = useActiveCompany();
  const conversationId = taskThreadId(task);

  // #107: the task came from a number this viewer can't see. The server leaves
  // out the message, files and discussion, and refuses a note.
  const noAccess = task.viewer_level === "none";
  const theirTexts = task.conversation_id ?? task.customer_conversation_id;
  const fromSource = task.message_id !== null || Boolean(task.source_call_id) || Boolean(task.source);

  const update = useUpdateTask();
  const confirmation = useTaskConfirmation();
  const del = useDeleteTask(conversationId);
  const follow = useTaskFollow(task.id);
  const addLabel = useAddTaskLabel();
  const labelPhotos = useLabelJobPhotos(task.id);
  const removeLabel = useRemoveTaskLabel();

  // #693: an edit to a repeating task asks which ones it reaches before anything is sent.
  const [scopeAsk, setScopeAsk] = useState<((scope: TaskScope) => void) | null>(null);
  /** Counts the edits given up on, so the fields go back to what is saved. */
  const [undone, setUndone] = useState(0);
  const [postedId, setPostedId] = useState<string | null>(null);
  const scoped = (run: (scope?: TaskScope) => void) => {
    if (needsScopeChoice(task.repeat)) setScopeAsk(() => run);
    else run();
  };
  const failed = (message: MessageKey) => () => toast.error(t(message));

  const save = (changes: UpdateTaskInput, failure: MessageKey = "tasks.updateFailed") =>
    scoped((scope) =>
      sendEach(
        update,
        { taskId: task.id, ...changes, ...(scope ? { scope } : {}) },
        { onError: failed(failure), onSuccess: (row) => showBookingCorrection(row.correction) },
      ),
    );

  const saveCustomer = async (contact: Contact) => {
    try {
      const threadId = await findConversation(companyId, contact);
      await update.mutateAsync({ taskId: task.id, contact_id: contact.id, conversation_id: threadId ?? null });
    } catch {
      toast.error(t("tasks.updateFailed"));
    }
  };
  const canRemoveCustomer = !noAccess && !fromSource && task.contact !== null;
  const removeCustomer = () => {
    const was = { contact_id: task.contact?.id, conversation_id: task.conversation_id };
    const onError = failed("tasks.updateFailed");
    sendEach(update, { taskId: task.id, contact_id: null, conversation_id: null }, {
      onError,
      onSuccess: () => undoableToast({
        message: t("tasks.customerRemoved"),
        undoLabel: t("thread.undo"),
        onUndo: () => sendEach(update, { taskId: task.id, ...was }, { onError }),
      }),
    });
  };

  const doAgain = (months: number) => {
    const onError = failed("tasks.againFailed");
    sendEach(update, { taskId: task.id, repeat: againRequest(months) }, {
      onError,
      onSuccess: () => undoableToast({
        message: t("tasks.againSet"),
        undoLabel: t("thread.undo"),
        onUndo: () => sendEach(update, { taskId: task.id, repeat: null }, { onError }),
      }),
    });
  };

  const names = useMemo(
    () =>
      new Map(
        (members.data?.data ?? [])
          .filter((member) => member.user_id !== null)
          .map((member) => [member.user_id, member.display_name]),
      ),
    [members.data],
  );

  // #89: a task with notes or files asks before it is deleted; a plain one goes at once.
  const canDelete = useCanDeleteRecords();
  const comments = useTaskActivity(task.id).items.filter((item) => item.kind === "comment").length;
  const deleteContent = taskDeleteContent(task, comments);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteScope, setDeleteScope] = useState<TaskScope | undefined>();
  const [askDeleteScope, setAskDeleteScope] = useState(false);

  const runDelete = (scope?: TaskScope) => {
    del.mutate({ taskId: task.id, scope }, {
      onSuccess: (result) => {
        if (result?.correction) showBookingCorrection(result.correction);
        else toast.success(t("tasks.deleted"));
        onClose?.();
      },
      onError: () => {
        setConfirmDelete(false);
        toast.error(t("tasks.deleteFailed"));
      },
    });
  };
  const confirmThenDelete = (scope?: TaskScope) => {
    setDeleteScope(scope);
    if (deleteContent.hasContent) setConfirmDelete(true);
    else runDelete(scope);
  };

  /** The first line is being written. */
  const [startsChecklist, setStartsChecklist] = useState(false);
  const hasChecklist = startsChecklist || (task.checklist ?? []).length > 0;

  const [linking, setLinking] = useState<TaskRelation | null>(null);
  /** Chosen in the ⋯ menu, which has to close before the picker can have the focus. */
  const nextLink = useRef<TaskRelation | null>(null);

  const alerts = noAccess ? null : alertSign(task, me.data?.user_id);

  const taskFileIds = useMemo(() => task.attachments.map((file) => file.id), [task.attachments]);
  const clock = useTaskClock();
  const due = taskDue(task, clock);
  const booked = task.scheduled_at ? taskWhen({ ...task, due_at: null, due_on: null }, clock) : null;
  const canBook = !noAccess && roleHasCapability(role, "conversations.note");
  const next = task.done && task.next_task ? taskWhen(task.next_task, clock) : null;
  const last = !task.done && task.last_task ? taskWhen({ due_on: dayInZone(new Date(task.last_task.done_at), clock.timeZone) }, clock) : null;
  const visits = visitsAhead(task, clock);
  const lastVisit = visits.at(-1);
  const crews = useVisitCrews(task, visits);
  const [offer] = useVisitOffers({ taskId: task.id }, !noAccess && !task.done && visits.length === 0);
  /** Set while its visit is being booked, or changed. */
  const [booking, setBooking] = useState<{ visit?: VisitStart; after?: VisitStart } | null>(null);
  const marks = (
    <span className="flex items-center gap-1.5">
      <TaskCalendarHold task={task} />
      <TaskConfirmation task={task} inWords />
    </span>
  );
  const canConfirm = !noAccess && (task.confirmed_at !== null || (!task.done && (due !== null || booked !== null)));

  const actions = buildTaskActions({
    t,
    task,
    hasAccess: !noAccess,
    canDelete,
    deleting: del.isPending,
    canCopyLink: false,
    clock,
    run: {
      open: () => {},
      copyLink: () => {},
      requestDelete: () => {
        if (needsScopeChoice(task.repeat)) setAskDeleteScope(true);
        else confirmThenDelete();
      },
    },
    confirmed: canConfirm
      ? {
          on: Boolean(task.confirmed_at),
          disabled: confirmation.isPending,
          toggle: () =>
            sendEach(confirmation, { taskId: task.id, confirmed: !task.confirmed_at }, { onError: failed("tasks.updateFailed") }),
        }
      : undefined,
    following: noAccess
      ? undefined
      : { on: task.subscribed, disabled: follow.isPending, toggle: () => follow.mutate(!task.subscribed) },
    onRemoveCustomer: canRemoveCustomer ? removeCustomer : undefined,
    onLink: noAccess
      ? undefined
      : (relation) => {
          nextLink.current = relation;
        },
  });

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* The right padding keeps the menu clear of the drawer's close button (#81), which its own page hasn't. */}
      <RecordHeader
        className={cn("pb-2 pl-5 pt-2", standalone ? "pr-5" : "pr-12")}
        leading={
          noAccess ? (
            <span
              aria-hidden
              className="mt-1.5 size-5 shrink-0 rounded-full border border-dashed border-app-line"
              title={t("tasks.doneNeedsAccessTitle")}
            />
          ) : (
            <TaskDoneCheckbox task={task} className="mt-1.5" />
          )
        }
        title={
          <>
            {standalone && <h1 className="sr-only">{task.title}</h1>}
            <FieldText
              key={undone}
              value={task.title}
              onCommit={(text) => {
                const title = text.trim();
                if (title === "") setUndone((count) => count + 1);
                else save({ title }, "tasks.renameFailed");
              }}
              maxLength={TITLE_MAX_LENGTH}
              aria-label={t("tasks.titleAria")}
              className={cn(
                "min-h-8 py-0.5 text-lg font-semibold leading-snug md:text-lg",
                task.done && "text-app-muted line-through",
              )}
            />
            {alerts !== null && (
              <p className="ml-2">
                <TaskSign icon={alerts === "following" ? BellPlus : BellOff}>
                  {t(alerts === "following" ? "tasks.following" : "thread.mutedBadge")}
                </TaskSign>
              </p>
            )}
          </>
        }
        trailing={
          <RecordOverflowMenu
            actions={actions}
            label={t("tasks.actionsAria")}
            before={task.number !== undefined && <DropdownMenuLabel>{taskNumberLabel(task.number)}</DropdownMenuLabel>}
            onCloseAutoFocus={(event) => {
              if (!nextLink.current) return;
              event.preventDefault();
              setLinking(nextLink.current);
              nextLink.current = null;
            }}
            trigger={
              <button
                type="button"
                aria-label={t("tasks.actionsAria")}
                className="tap-target mt-1 shrink-0 rounded-full p-1 text-app-muted-2 transition-colors hover:text-app-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <MoreHorizontal className="size-4" strokeWidth={1.75} aria-hidden />
              </button>
            }
          />
        }
      />

      <TaskLinkPicker taskId={task.id} relation={linking} onClose={() => setLinking(null)} />
      {booking && <BookTaskDialog taskId={task.id} title={task.title} {...booking} isOnItsPage onClose={() => setBooking(null)} />}

      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 pb-5">
        <div className="space-y-2">
          {noAccess && <p className="text-sm text-app-muted">{t("tasks.noAccessNotice")}</p>}
          <TaskFields
            key={undone}
            blockers={!noAccess && <TaskBlockers taskId={task.id} />}
            onBook={canBook && !task.done && (!booked || lastVisit) ? () => setBooking({ after: lastVisit && visitStart(lastVisit, clock) }) : undefined}
            booking={!noAccess && (
              <>
                {booked && <TaskVisits task={task} visits={visits} crewText={crews.text} clock={clock} marks={marks} onBook={canBook ? (visit) => setBooking({ visit }) : undefined} />}
                {offer && visits.length === 0 && <TaskOffer offer={offer} clock={clock} canBook={canBook} />}
              </>
            )}
            bookedDay={booked?.day}
            dueMarks={!booked && marks}
            due={due}
            overdue={isOverdue(task, clock)}
            onDue={(day) => save(dueRequest(day, clock), "tasks.dueChangeFailed")}
            assigneeIds={taskAssigneeIds(task)}
            peopleAreOnVisits={crews.coverAll}
            onAssignees={(ids) => save({ assignee_ids: ids }, "tasks.reassignFailed")}
            customer={taskCustomer(task, t)}
            onCustomer={noAccess || fromSource || task.contact ? undefined : (contact) => { if (contact) void saveCustomer(contact); }}
            onMyWay={task.on_my_way && <OnMyWayButton taskId={task.id} offer={task.on_my_way} />}
            told={task.on_my_way && <OnMyWayLine said={task.on_my_way} clock={clock} />}
            threadLink={theirTexts && !noAccess ? threadHref(theirTexts, { taskId: task.id }) : undefined}
            // They have just heard that somebody is coming.
            reminder={!whoIsComing(task.on_my_way, clock) && <CustomerReminder task={task} conversationId={conversationId} />}
            address={taskAddressLine(task)}
            onAddress={(line) => {
              const address = readAddress(line);
              save({ address: address && { ...address, provenance: "manual" } }, "tasks.addressSaveFailed");
            }}
            addressSource={sourceOfAddress(task, t)}
            notes={task.description}
            onNotes={(description) => save({ description }, "tasks.descriptionSaveFailed")}
            onAddChecklist={noAccess || hasChecklist ? undefined : () => setStartsChecklist(true)}
            priority={task.priority}
            onPriority={(priority) => save({ priority })}
            labels={(task.labels ?? []).map((label) => ({ key: label.id, name: label.name }))}
            onAddLabel={(tag) => scoped((scope) => sendEach(addLabel, { taskId: task.id, tag_id: tag.id, scope }, { onError: failed("tasks.labelAddFailed") }))}
            onNewLabel={(name) => scoped((scope) => sendEach(addLabel, { taskId: task.id, name, scope }, { onError: failed("tasks.labelAddFailed") }))}
            onRemoveLabel={(tagId) => scoped((scope) => sendEach(removeLabel, { taskId: task.id, tagId, scope }, { onError: failed("tasks.labelRemoveFailed") }))}
            repeat={task.repeat && !task.repeat.stopped ? draftFromRepeat(task.repeat) : null}
            repeatSaved
            // A repeat always reaches this task and the ones after it, so it never asks which.
            onRepeat={(repeat, firstDue) => {
              const from = firstDue ?? due;
              sendEach(
                update,
                {
                  taskId: task.id,
                  ...(firstDue && dueRequest(firstDue, clock)),
                  repeat: repeat && draftToRequest(repeat, from && dueText(from)),
                },
                { onError: failed("tasks.repeatSaveFailed") },
              );
            }}
            textingCustomer={task.conversation_id ? { name: task.contact?.name } : undefined}
            done={task.done}
            onAgain={canBook ? doAgain : undefined}
            nextOne={next && <OtherOne icon={Repeat} task={task.next_task}>{t("tasks.nextOne", { when: formatWhen(next, clock, t) })}</OtherOne>}
            lastOne={last && <OtherOne icon={History} task={task.last_task}>{t("tasks.lastDone", { when: formatWhen(last, clock, t) })}</OtherOne>}
          />
          {!noAccess && <ReferenceChips text={task.description} className="pl-10" />}
        </div>

        {!noAccess && <TaskLinksSection taskId={task.id} />}

        {hasChecklist && <TaskChecklist task={task} readOnly={noAccess} />}

        {!noAccess && (
          <>
            <TaskNotes
              taskId={task.id}
              userId={me.data?.user_id}
              canModerate={role === "owner" || role === "admin"}
              postedId={postedId}
              taskFileIds={taskFileIds}
            />
            <TaskSource task={task} />
            {task.attachments.length > 0 && (
              <section className="space-y-2">
                <h2 className="text-sm font-semibold text-app-ink">{t("tasks.attachments")}</h2>
                <TaskAttachments
                  items={task.attachments}
                  names={names}
                  onLabel={roleHasCapability(role, "conversations.note")
                    ? (noteId, phase, was) => sendEach(labelPhotos, { noteId, phase, was }, { onError: failed("tasks.photosLabelFailed") })
                    : undefined}
                />
                {task.allowed_actions?.includes("share_photos") && (
                  <ShareJobPhotos task={task} />
                )}
              </section>
            )}
            <TaskLog taskId={task.id} />
          </>
        )}
      </div>

      {!noAccess && (task.message_id !== null && task.conversation_id !== null
        ? <TaskNoteComposer taskId={task.id} conversationId={conversationId} onPosted={setPostedId} />
        : <TaskCommentComposer taskId={task.id} onPosted={setPostedId} />)}

      <ScopeDialog
        open={scopeAsk !== null}
        mode="edit"
        onChoose={(scope) => {
          scopeAsk?.(scope);
          setScopeAsk(null);
        }}
        onCancel={() => {
          setScopeAsk(null);
          setUndone((count) => count + 1);
        }}
      />
      <ScopeDialog
        open={askDeleteScope}
        mode="delete"
        onChoose={(scope) => {
          setAskDeleteScope(false);
          confirmThenDelete(scope);
        }}
        onCancel={() => setAskDeleteScope(false)}
      />
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t("tasks.deleteConfirmTitle")}
        description={t("tasks.deleteConfirmBody", {
          summary: taskDeleteSummary(deleteContent.notes, deleteContent.attachments, t),
        })}
        confirmLabel={t("tasks.deleteTask")}
        pendingLabel={<Loader2 className="size-4 animate-spin" aria-hidden />}
        pending={del.isPending}
        onConfirm={() => runDelete(deleteScope)}
      />
    </div>
  );
}

/** The same work at another time, which is a task of its own. */
function OtherOne({ icon, task, children }: { icon: LucideIcon; task: { id: string } | null | undefined; children: string }) {
  if (!task) return null;
  return (
    <FieldRow icon={icon}>
      <FieldLink href={`/tasks?task=${task.id}`}>
        <span className="min-w-0 flex-1 truncate">{children}</span>
        <ChevronRight className="size-4 shrink-0 text-app-muted-2" strokeWidth={1.75} aria-hidden />
      </FieldLink>
    </FieldRow>
  );
}

function taskCustomer(task: TaskDetail, t: Translate): { name: string; href?: string } | null {
  if (task.contact) {
    return { name: task.contact.name?.trim() || t("shell.unknownCaller"), href: `/contacts/${task.contact.id}` };
  }
  const caller = taskCallerName({ call: task.source_call ?? task.call }, t);
  return caller === null ? null : { name: caller };
}

function sourceOfAddress(task: TaskDetail, t: Translate): string | null {
  const key = task.addr_street && task.addr_provenance && ADDRESS_SOURCES[task.addr_provenance];
  return key ? t(key) : null;
}

/** Only where a text can go out: a customer to text, a date to come, and reminders turned on for the workspace. */
function CustomerReminder({ task, conversationId }: { task: TaskDetail; conversationId: string }) {
  const t = useT();
  const setReminders = useSetTaskReminders();
  const state = task.reminders?.state;
  const clock = useTaskClock();
  const group = taskGroup(task, taskWhen(task, clock), clock);
  const canRemind = task.viewer_level !== "none" && !task.done && !task.calendar_hold && task.conversation_id !== null &&
    group !== "noDate" && group !== "overdue" && state !== "no_customer_thread" && state !== "none_configured";
  if (!canRemind) return null;
  const news = reminderNews(task, t);
  return (
    <FieldRow
      icon={Bell}
      action={
        <Switch
          checked={!task.reminders_off}
          disabled={setReminders.isPending}
          aria-label={t("tasks.remindCustomer")}
          onCheckedChange={(on) => setReminders.mutate({ taskId: task.id, conversationId, off: !on })}
        />
      }
    >
      <div className="px-2 py-2 text-base md:text-sm">
        <p>{t("tasks.remindCustomer")}</p>
        {news && <p className="text-[13px] text-app-muted">{news}</p>}
      </div>
    </FieldRow>
  );
}

export function TaskDetailSkeleton() {
  return (
    <div className="space-y-4 p-5" aria-hidden>
      <div className="flex items-start gap-5">
        <Skeleton className="size-5 rounded-full" />
        <Skeleton className="h-6 flex-1" />
      </div>
      <TaskFieldsSkeleton />
    </div>
  );
}

function TaskFieldsSkeleton() {
  return (
    <div className="space-y-0.5">
      {["w-40", "w-28", "w-36", "w-44", "w-52", "w-24"].map((width) => (
        <div key={width} className="flex h-9 items-center gap-5">
          <Skeleton className="size-5" />
          <Skeleton className={cn("h-4", width)} />
        </div>
      ))}
    </div>
  );
}

/**
 * The header from the list row the task was opened from, while its detail
 * loads. Read-only, and nothing from the conversation: whether this viewer may
 * see that is the detail's viewer_level (#107).
 */
function TaskDetailPlaceholder({ row }: { row: Task }) {
  return (
    <div className="flex h-full min-h-0 flex-col" aria-busy>
      <RecordHeader
        className="pb-2 pl-5 pr-12 pt-2"
        leading={<Skeleton className="mt-1.5 size-5 shrink-0 rounded-full" />}
        title={
          <p
            className={cn(
              "min-h-8 w-full break-words px-2 py-0.5 text-lg font-semibold leading-snug text-app-ink",
              row.done && "text-app-muted line-through",
            )}
          >
            {row.title}
          </p>
        }
      />
      <div className="px-5" aria-hidden>
        <TaskFieldsSkeleton />
      </div>
    </div>
  );
}
