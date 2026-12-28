"use client";

import {
  Circle,
  CircleCheck,
  Copy,
  ListChecks,
  ListPlus,
  Paperclip,
  Pencil,
  Pin,
  RotateCw,
  Trash2,
  Undo2,
} from "lucide-react";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { HTMLAttributes, ReactElement } from "react";
import { toast } from "sonner";

import { failureReasonOf, isRetryableFailure, roleHasCapability, taskNameFromText } from "@loonext/shared";

import { NoteFilesDialog } from "@/components/attachments/note-files-dialog";
import { TrashSourceDialog } from "@/components/settings/trash-source-dialog";
import { RecordHoverMenu, RecordPressMenu } from "@/components/ui/record-menu";
import { openNewTask } from "@/components/tasks/new-task";
import { useTaskDrawer } from "@/components/tasks/use-task-drawer";
import { useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import {
  useRetryMessage,
  useSetMessageDone,
  useSetMessagePinned,
} from "@/lib/api/messages";
import { ApiError } from "@/lib/api/error";
import { useMe } from "@/lib/api/me";
import { useDeleteMessage } from "@/lib/api/trash";
import type { Message, MessageTaskLink } from "@/lib/api/types";
import { sendEach } from "@/lib/api/send-each";
import { useActiveCompany } from "@/lib/company/provider";
import {
  useCanDeleteRecords,
  useDeletedToast,
} from "@/lib/hooks/use-records-delete";
import { useCanWrite } from "@/lib/hooks/use-may";
import { prefersReducedMotion } from "@/lib/motion";
import type { RecordAction } from "@/lib/record-actions/types";
import { cn } from "@/lib/utils";

import { deletedMessageKey } from "./delete-message";
import { EditNoteDialog } from "./edit-note-dialog";
import {
  doneToggleLabel,
  isDone,
  isUnsentOutbound,
  shouldPopDone,
} from "./done";

/** The task made from this message, or the one a note was written on. */
export function taskOf(message: Pick<Message, "promoted_task" | "promoted_tasks" | "task">): MessageTaskLink | null {
  return message.promoted_task ?? message.promoted_tasks?.[0] ?? message.task ?? null;
}

/** On a computer, shown while the pointer or the focus is on the message. A phone presses the message instead. */
export const ON_POINTER_CLASS =
  "[@media(hover:none)]:hidden opacity-0 group-hover/message:opacity-100 group-focus-within/message:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100";

/** A failed outbound with no carrier id assigned can be retried (SPEC §7). */
function isRetryable(message: Message): boolean {
  return (
    // #722: the server's list decides where it was sent (a pinned-list row has none).
    (message.allowed_actions?.includes("retry") ?? true) &&
    message.direction === "outbound" &&
    message.status === "failed" &&
    message.telnyx_message_id === null &&
    // #241: OUR reason, not the vendor's code. This file used to compare
    // against a Telnyx constant, which meant a second carrier would have
    // needed an edit here and in two mobile apps.
    isRetryableFailure(failureReasonOf(message.error_reason, message.error_code))
  );
}

/**
 * What a text marked done carries: a check, which also takes the mark back.
 * Before that a computer shows an empty circle under the pointer, and a phone
 * nothing: there "Mark done" is in the menu a press opens (D245).
 *
 * Completing a message earns the house signature motion (the app-check-cascade
 * pop: scale 0.8 → 1.12 → 1), fired only on the user's done TRANSITION and
 * skipped under reduced motion through the WAAPI guard.
 */
function DoneToggle({
  message,
  conversationId,
  describedBy,
}: {
  message: Message;
  conversationId: string;
  describedBy: string;
}) {
  const t = useT();
  const setDone = useSetMessageDone(conversationId);
  const canWrite = useCanWrite();
  const done = isDone(message);
  const iconRef = useRef<SVGSVGElement>(null);
  const wasDone = useRef(done);

  useEffect(() => {
    // The signature check pop, fired ONLY when this message flips
    // not-done → done during the session — never on initial mount (wasDone
    // seeds to the current state), so scrolling through a thread of already-
    // done messages stays still. Mirrors the app-check-cascade keyframe.
    if (
      shouldPopDone(wasDone.current, done) &&
      iconRef.current &&
      typeof iconRef.current.animate === "function" &&
      !prefersReducedMotion()
    ) {
      iconRef.current.animate(
        [
          { transform: "scale(0.8)" },
          { transform: "scale(1.12)", offset: 0.6 },
          { transform: "scale(1)" },
        ],
        { duration: 200, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
      );
    }
    wasDone.current = done;
  }, [done]);

  const Icon = done ? CircleCheck : Circle;
  if (!canWrite) {
    return done ? <CircleCheck className="mx-1 size-4 text-app-muted" strokeWidth={1.75} role="img" aria-label={t("tasks.statusDone")} /> : null;
  }

  return (
    <button
      type="button"
      aria-pressed={done}
      aria-label={doneToggleLabel(done, t)}
      aria-describedby={describedBy}
      onClick={() => setDone.mutate({ messageId: message.id, done: !done })}
      className={cn(
        "tap-target shrink-0 rounded-full p-1 transition-[color,opacity] duration-150 ease-out",
        "hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        done ? "text-app-muted" : ["text-foreground-tertiary", ON_POINTER_CLASS],
      )}
    >
      <Icon ref={iconRef} aria-hidden className="size-4" strokeWidth={1.75} />
    </button>
  );
}

/**
 * #712 — the message's ONE action list. The bubble's ⋯ menu and the bubble's
 * right-click / long-press menu both render it.
 */
export interface MessageActionsInput {
  t: Translate;
  message: Pick<Message, "body" | "direction"> & { pinned: boolean; done: boolean };
  /** A never-sent outbound has no delivered work to complete. */
  completable: boolean;
  canDelete: boolean;
  /** A note is changed only by whoever wrote it. */
  canEdit: boolean;
  canWrite: boolean;
  /** The task it already is, or belongs to. A second one is never offered (server 409). */
  hasTask: boolean;
  retryable: boolean;
  retrying: boolean;
  deleting: boolean;
  /** Who, when and whether it arrived, which the message itself doesn't say. */
  details: string;
  run: {
    copyText: () => void | Promise<void>;
    edit: () => void;
    retry: () => void;
    makeTask: () => void;
    openTask: () => void;
    toggleDone: (next: boolean) => void;
    togglePin: (next: boolean) => void;
    changeFiles: () => void;
    remove: () => void;
  };
}

export function buildMessageActions(input: MessageActionsInput): RecordAction[] {
  const { t, message, run } = input;
  return [
    {
      id: "retry",
      label: t("thread.sendAgain"),
      icon: RotateCw,
      group: "primary",
      allowed: input.retryable && input.canWrite,
      disabled: input.retrying,
      onSelect: run.retry,
    },
    {
      id: "open-task",
      label: t("thread.openTask"),
      icon: ListChecks,
      group: "primary",
      allowed: input.hasTask,
      onSelect: run.openTask,
    },
    {
      id: "make-task",
      // One text can ask for two things, and each is a task of its own (D173).
      label: t(input.hasTask ? "thread.makeAnotherTask" : "thread.makeATask"),
      icon: ListPlus,
      group: "primary",
      // Nothing was delivered, so there is nothing to track either.
      allowed: input.completable && input.canWrite,
      onSelect: run.makeTask,
    },
    {
      id: "done",
      label: doneToggleLabel(message.done, t),
      icon: message.done ? Undo2 : CircleCheck,
      group: "primary",
      allowed: input.completable && input.canWrite,
      onSelect: () => run.toggleDone(!message.done),
    },
    {
      id: "copy-text",
      label: t("thread.copyText"),
      icon: Copy,
      group: "primary",
      allowed: message.body.trim() !== "",
      onSelect: run.copyText,
    },
    {
      // #465: pinned is a STATE, named as one and drawn as a toggle.
      id: "pin",
      label: t("thread.pinnedOnTop"),
      icon: Pin,
      group: "state",
      allowed: input.canWrite,
      checked: message.pinned,
      onSelect: () => run.togglePin(!message.pinned),
    },
    {
      id: "edit",
      label: t("thread.editNote"),
      icon: Pencil,
      group: "attachments",
      allowed: input.canEdit,
      onSelect: run.edit,
    },
    {
      id: "note-files",
      label: t("thread.changeNoteFiles"),
      icon: Paperclip,
      group: "attachments",
      allowed: message.direction === "note" && input.canWrite,
      onSelect: run.changeFiles,
    },
    {
      id: "delete",
      label: t(
        message.direction === "note" ? "trash.deleteNote" : "trash.deleteMessage",
      ),
      icon: Trash2,
      group: "danger",
      allowed: input.canDelete,
      destructive: true,
      disabled: input.deleting,
      onSelect: run.remove,
    },
    {
      id: "details",
      label: input.details,
      group: "danger",
      allowed: input.details !== "",
      note: true,
    },
  ];
}

/** Outside a MessageMenuScope there is no list, so the ⋯ simply is not offered. */
const MessageMenuContext = createContext<RecordAction[]>([]);

/**
 * Owns one message's action list and the inline task form it can open, so the
 * ⋯ button and the right-click menu share ONE set of mutations and ONE form.
 * The form is anchored to the message row (`children`), whichever menu opened it.
 */
export function MessageMenuScope({
  message,
  conversationId,
  details = "",
  children,
}: {
  message: Message;
  conversationId: string;
  details?: string;
  /** The message row: one element that takes a ref and props. */
  children: ReactElement<HTMLAttributes<HTMLElement>>;
}) {
  const t = useT();
  const { openTask } = useTaskDrawer();
  const task = taskOf(message);
  const retry = useRetryMessage();
  const setDone = useSetMessageDone(conversationId);
  const setPinned = useSetMessagePinned(conversationId);
  const me = useMe();
  const canDeleteRecords = useCanDeleteRecords();
  const canWrite = roleHasCapability(useActiveCompany().role, "conversations.note");
  const ownNote = canWrite && message.direction === "note" && message.sent_by_user_id === me.data?.user_id;
  const deleteMessage = useDeleteMessage();
  const announceDeleted = useDeletedToast();
  const [editOpen, setEditOpen] = useState(false);
  const [filesOpen, setFilesOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const deleteSource = (includeTasks: boolean) => {
    sendEach(deleteMessage, { id: message.id, includeTasks }, {
      onSuccess: () => {
        setDeleteOpen(false);
        announceDeleted(t(deletedMessageKey(message)), [{ kind: "message", id: message.id }]);
      },
      onError: (error) => toast.error(error instanceof ApiError ? error.message : t("trash.messageDeleteFailed")),
    });
  };

  const actions = buildMessageActions({
    t,
    message: {
      body: message.body,
      direction: message.direction,
      pinned: message.pinned_at !== null,
      done: isDone(message),
    },
    completable: !isUnsentOutbound(message),
    canDelete: canDeleteRecords || ownNote,
    canEdit: ownNote,
    canWrite,
    hasTask: task !== null,
    retryable: isRetryable(message),
    retrying: retry.isPending,
    deleting: deleteMessage.isPending,
    details,
    run: {
      copyText: async () => {
        try {
          await navigator.clipboard.writeText(message.body);
          toast.success(t("thread.copied"));
        } catch {
          toast.error(t("thread.copyFailed"));
        }
      },
      edit: () => setTimeout(() => setEditOpen(true), 0),
      retry: () => retry.mutate({ conversationId, messageId: message.id }),
      // Let the menu finish restoring focus before opening the dialog.
      makeTask: () => {
        const title = taskNameFromText(message.body) || t("thread.taskTitleFallback");
        setTimeout(() => openNewTask({ message, conversationId, title }), 0);
      },
      openTask: () => { if (task) openTask(task.id); },
      toggleDone: (next) => setDone.mutate({ messageId: message.id, done: next }),
      togglePin: (next) =>
        setPinned.mutate({ messageId: message.id, pinned: next }),
      changeFiles: () => setTimeout(() => setFilesOpen(true), 0),
      // Your own note goes at once, with Undo.
      remove: () => { if (ownNote) deleteSource(false); else setTimeout(() => setDeleteOpen(true), 0); },
    },
  });

  return (
    <MessageMenuContext.Provider value={actions}>
      <RecordPressMenu actions={actions}>{children}</RecordPressMenu>
      {editOpen && (
        <EditNoteDialog
          note={{ id: message.id, body: message.body, hasFiles: (message.attachments ?? []).length > 0 }}
          onClose={() => setEditOpen(false)}
        />
      )}
      {filesOpen && (
        <NoteFilesDialog noteId={message.id} onClose={() => setFilesOpen(false)} />
      )}
      {deleteOpen && (
        <TrashSourceDialog
          id={message.id}
          source={message.direction === "note" ? "note" : "message"}
          pending={deleteMessage.isPending}
          onClose={() => setDeleteOpen(false)}
          onConfirm={deleteSource}
        />
      )}
    </MessageMenuContext.Provider>
  );
}

/** What sits beside a message: its done mark, and on a computer the way to its menu. */
export function MessageActions({
  message,
  conversationId,
  describedBy,
}: {
  message: Message;
  conversationId: string;
  describedBy: string;
}) {
  const t = useT();
  const actions = useContext(MessageMenuContext);
  return (
    <div className="flex shrink-0 items-center gap-0.5 self-center">
      {/* A never-sent text has no delivered work to complete. */}
      {!isUnsentOutbound(message) && (
        <DoneToggle message={message} conversationId={conversationId} describedBy={describedBy} />
      )}
      <RecordHoverMenu actions={actions} label={t("thread.moreActions")} describedBy={describedBy} />
    </div>
  );
}
