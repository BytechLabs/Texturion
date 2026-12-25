"use client";

import {
  Ban,
  Info,
  ListPlus,
  MessageSquareText,
  MoreHorizontal,
  Phone,
  Trash2,
  User,
  UserPlus,
  Voicemail,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { BlockNumberDialog, useBlockedNumber } from "@/components/blocked/block-number";
import { usePlaceCall } from "@/components/calls/call-button";
import { NewContactDialog } from "@/components/contacts/new-contact-dialog";
import { TrashSourceDialog } from "@/components/settings/trash-source-dialog";
import { openNewTask } from "@/components/tasks/new-task";
import { RecordOverflowMenu } from "@/components/ui/record-menu";
import { useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import { ApiError } from "@/lib/api/error";
import { useDeleteCall, useDeleteVoicemail } from "@/lib/api/trash";
import {
  useCanDeleteRecords,
  useDeletedToast,
} from "@/lib/hooks/use-records-delete";
import { callerName } from "@/lib/format/call";
import type { Call } from "@/lib/api/types";
import type { RecordAction } from "@/lib/record-actions/types";
import { useNavigate } from "@/lib/use-navigate";
import { cn } from "@/lib/utils";

/**
 * #712 — the call's ONE action list. The row's ⋯ and the row's right-click /
 * long-press menu both render it.
 *
 * Call back and Text need somewhere to reach the caller: a thread, a contact or
 * a number. A call from a withheld number offers neither, and a member without
 * `records.delete` is left with only what they can do, or no menu at all.
 */
/**
 * #734: the ONE action a call row draws inline. A missed inbound call or a
 * voicemail wants a call back; an answered or outbound one wants a message.
 * Every other action lives in the row's menu. When the preferred action cannot
 * be done (no thread or contact to ring), the other one stands in, and a
 * caller we cannot reach at all gets none.
 */
export type CallPrimaryAction = "call-back" | "message";

/** Where Message goes: the thread, a new text to the contact, or to the number. */
export function callMessageHref(call: {
  conversation_id: string | null;
  contact_id: string | null;
  caller_e164: string | null;
}): string | null {
  if (call.conversation_id) return `/inbox/${call.conversation_id}`;
  if (call.contact_id) return `/inbox/new?contact=${call.contact_id}`;
  if (call.caller_e164) return `/inbox/new?to=${encodeURIComponent(call.caller_e164)}`;
  return null;
}

/** Who Call back rings: the thread, the contact, or a number nobody has saved. */
export function callBackTarget(call: {
  conversation_id: string | null;
  contact_id: string | null;
  caller_e164: string | null;
}): { conversationId?: string; contactId?: string; to?: string } | null {
  if (call.conversation_id) return { conversationId: call.conversation_id };
  if (call.contact_id) return { contactId: call.contact_id };
  if (call.caller_e164) return { to: call.caller_e164 };
  return null;
}

export function callPrimaryAction(call: {
  direction: string;
  outcome: string | null;
  conversation_id: string | null;
  contact_id: string | null;
  caller_e164: string | null;
  allowed_actions?: readonly string[];
}): CallPrimaryAction | null {
  const canCallBack =
    callBackTarget(call) !== null &&
    // #722: the server's list, when the row carries one.
    (call.allowed_actions?.includes("call_back") ?? true);
  const canMessage = callMessageHref(call) !== null;
  const wantsCallBack =
    call.direction !== "outbound" &&
    (call.outcome === "missed" || call.outcome === "voicemail");
  if (wantsCallBack) return canCallBack ? "call-back" : (canMessage ? "message" : null);
  return canMessage ? "message" : (canCallBack ? "call-back" : null);
}

export interface CallActionsInput {
  t: Translate;
  /** The call's own page; absent on that page itself, so Details is not offered. */
  detailsHref?: string | null;
  messageHref?: string | null;
  contactHref?: string | null;
  canMakeTask?: boolean;
  hasVoicemail: boolean;
  canCallBack: boolean;
  contactId: string | null;
  callerE164: string | null;
  /** #722: the server's actions for this call; absent where the surface holds none. */
  allowedActions?: readonly string[];
  canDelete: boolean;
  canBlock: boolean;
  blocked: boolean;
  calling: boolean;
  unblocking: boolean;
  deletingCall: boolean;
  deletingVoicemail: boolean;
  run: {
    callBack: () => void;
    text: () => void;
    openContact?: () => void;
    addContact?: () => void;
    makeTask?: () => void;
    openDetails?: () => void;
    block: () => void;
    unblock: () => void;
    deleteVoicemail: () => void;
    deleteCall: () => void;
  };
}

export function buildCallActions(input: CallActionsInput): RecordAction[] {
  const { t, run } = input;
  return [
    {
      id: "call-back",
      label: t("recordMenu.callBack"),
      icon: Phone,
      group: "primary",
      allowed: input.canCallBack && (input.allowedActions?.includes("call_back") ?? true),
      disabled: input.calling,
      onSelect: run.callBack,
    },
    {
      id: "text",
      label: t("recordMenu.text"),
      icon: MessageSquareText,
      group: "primary",
      allowed: (input.messageHref ?? null) !== null,
      onSelect: run.text,
    },
    {
      id: "contact",
      label: t("shell.callActionContact"),
      icon: User,
      group: "primary",
      allowed: (input.contactHref ?? null) !== null,
      onSelect: run.openContact,
    },
    {
      id: "add-contact",
      label: t("shell.callActionAddContact"),
      icon: UserPlus,
      group: "primary",
      allowed:
        input.contactId === null &&
        input.callerE164 !== null &&
        run.addContact !== undefined,
      onSelect: run.addContact,
    },
    {
      id: "task",
      label: t("shell.callActionTask"),
      icon: ListPlus,
      group: "primary",
      allowed: input.canMakeTask === true && run.makeTask !== undefined,
      onSelect: run.makeTask,
    },
    {
      id: "details",
      label: t("shell.callActionDetails"),
      icon: Info,
      group: "primary",
      allowed: (input.detailsHref ?? null) !== null,
      onSelect: run.openDetails,
    },
    input.blocked ? {
      id: "unblock",
      label: t("blockedNumbers.unblockAction"),
      icon: Ban,
      group: "danger",
      allowed: input.canBlock && input.callerE164 !== null,
      disabled: input.unblocking,
      onSelect: run.unblock,
    } : {
      id: "block",
      label: t("blockedNumbers.blockAction"),
      icon: Ban,
      group: "danger",
      allowed: input.canBlock && input.callerE164 !== null,
      onSelect: run.block,
    },
    {
      id: "delete-voicemail",
      label: t("trash.deleteVoicemail"),
      icon: Voicemail,
      group: "danger",
      allowed: input.canDelete && input.hasVoicemail,
      destructive: true,
      disabled: input.deletingVoicemail,
      onSelect: run.deleteVoicemail,
    },
    {
      id: "delete-call",
      label: t("trash.deleteCall"),
      icon: Trash2,
      group: "danger",
      allowed: input.canDelete,
      destructive: true,
      disabled: input.deletingCall,
      onSelect: run.deleteCall,
    },
  ];
}

/** What can be done about a call, and the dialogs those actions open. */
export function useCallActions(call: Call, { isOwnPage = false, onDeleted }: {
  /** The call's own page offers no way to itself. */
  isOwnPage?: boolean;
  /** After a whole-call delete, e.g. leaving the call's own page. */
  onDeleted?: () => void;
} = {}) {
  const t = useT();
  const navigate = useNavigate();
  const canDelete = useCanDeleteRecords();
  const deleteCall = useDeleteCall();
  const deleteVoicemail = useDeleteVoicemail();
  const announceDeleted = useDeletedToast();
  const blockedNumber = useBlockedNumber(call.caller_e164);
  const { place, busy } = usePlaceCall();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const failure = (error: unknown, fallback: string) =>
    toast.error(error instanceof ApiError ? error.message : fallback);

  const name = callerName(call, t);
  const target = callBackTarget(call);
  const messageHref = callMessageHref(call);
  const detailsHref = isOwnPage ? null : `/calls/${call.call_session_id}`;
  const contactHref = call.contact_id ? `/contacts/${call.contact_id}` : null;
  // Radix closes the menu and gives focus back first; opening in the same tick loses it.
  const afterMenu = (open: () => void) => () => setTimeout(open, 0);

  const actions = buildCallActions({
    t,
    detailsHref,
    messageHref,
    contactHref,
    // D64: only an answered call in a conversation can become a task.
    canMakeTask: call.outcome === "answered" && call.conversation_id !== null,
    hasVoicemail: (call.voicemail_seconds ?? 0) > 0,
    canCallBack: target !== null,
    contactId: call.contact_id,
    callerE164: call.caller_e164,
    allowedActions: call.allowed_actions,
    canDelete,
    canBlock: blockedNumber.canManage,
    blocked: blockedNumber.blocked !== undefined,
    calling: busy,
    unblocking: blockedNumber.unblocking,
    deletingCall: deleteCall.isPending,
    deletingVoicemail: deleteVoicemail.isPending,
    run: {
      callBack: () => target && place({ ...target, contactName: name }),
      text: () => messageHref && navigate(messageHref),
      openContact: () => contactHref && navigate(contactHref),
      addContact: afterMenu(() => setAdding(true)),
      makeTask: afterMenu(() => openNewTask({
        conversationId: call.conversation_id ?? undefined,
        contactId: call.contact_id ?? undefined,
        contactName: name,
        title: t("thread.callTaskTitle", { name }),
        call: { id: call.id },
      })),
      openDetails: () => detailsHref && navigate(detailsHref),
      block: afterMenu(() => setConfirmBlock(true)),
      unblock: blockedNumber.unblock,
      deleteVoicemail: () =>
        deleteVoicemail.mutate(call.id, {
          onSuccess: () => announceDeleted(t("trash.voicemailDeleted"), [{ kind: "voicemail", id: call.id }]),
          onError: (error) => failure(error, t("trash.voicemailDeleteFailed")),
        }),
      deleteCall: afterMenu(() => setDeleteOpen(true)),
    },
  });
  const dialogs = (
    <>
      {adding && <NewContactDialog open onOpenChange={setAdding} prefillPhone={call.caller_e164 ?? ""} />}
      {confirmBlock && call.caller_e164 && (
        <BlockNumberDialog phone={call.caller_e164} open onOpenChange={setConfirmBlock} />
      )}
      {deleteOpen && (
        <TrashSourceDialog
          id={call.id}
          source="call"
          pending={deleteCall.isPending}
          onClose={() => setDeleteOpen(false)}
          onConfirm={(includeTasks) => deleteCall.mutate({ id: call.id, includeTasks }, {
            onSuccess: () => {
              setDeleteOpen(false);
              announceDeleted(t("trash.callDeleted"), [{ kind: "call", id: call.id }]);
              onDeleted?.();
            },
            onError: (error) => failure(error, t("trash.callDeleteFailed")),
          })}
        />
      )}
    </>
  );
  return { actions, dialogs };
}

/** The ⋯ button for a call's action list; absent when nothing is allowed. */
export function CallActionsMenu({
  actions,
  callerName: who,
  className,
}: {
  actions: readonly RecordAction[];
  callerName: string;
  className?: string;
}) {
  const t = useT();
  return (
    <RecordOverflowMenu
      actions={actions}
      label={t("trash.callActionsAria", { name: who })}
      trigger={
        <button
          type="button"
          aria-label={t("trash.callActionsAria", { name: who })}
          className={cn(
            "tap-target relative z-[1] grid size-8 shrink-0 place-items-center rounded-full text-app-muted-2 transition-colors duration-150",
            "hover:bg-app-hover hover:text-app-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            className,
          )}
        >
          <MoreHorizontal aria-hidden className="size-4" strokeWidth={1.75} />
        </button>
      }
    />
  );
}
