"use client";

import {
  AlarmClock,
  AlarmClockOff,
  Ban,
  Bell,
  BellOff,
  BellPlus,
  CircleCheck,
  CircleSlash,
  ExternalLink,
  Mail,
  MailOpen,
  MessageCircle,
  MessageCircleOff,
  OctagonAlert,
  Pin,
  RotateCcw,
  SquareArrowOutUpRight,
  Trash2,
  TriangleAlert,
  Undo2,
  UserRound,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { isFlaggedUrgent, laterKind, laterPresets, roleHasCapability } from '@loonext/shared';
import type { DeferralKind } from '@loonext/shared';

import {
  BlockNumberDialog,
  useBlockedNumber,
} from "@/components/blocked/block-number";
import { useMemberNames } from "@/components/inbox/member-avatar";
import { DeleteConversationsDialog } from "@/components/thread/delete-conversations-dialog";
import { AiOrb } from "@/components/ui/ai-orb";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { undoableToast } from "@/components/ui/optimistic-undo";
import { useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import {
  useChangeConversationOptOut,
  useFollowConversation,
  useMarkConversationRead,
  useMarkConversationUnread,
  useMuteConversation,
  useSnoozeConversation,
  useUnmuteConversation,
  useUnsnoozeConversation,
  useUpdateConversation,
} from "@/lib/api/conversations";
import { ApiError } from "@/lib/api/error";
import { useMembers } from "@/lib/api/team";
import { isCarrierEnforcedOptOut } from '@/lib/api/types';
import type { ConversationStatus, MuteDuration, OptOutSource } from '@/lib/api/types';
import { sendEach } from "@/lib/api/send-each";
import { useActiveCompany } from "@/lib/company/provider";
import { useCanDeleteRecords } from "@/lib/hooks/use-records-delete";
import { contactDisplayName } from "@/lib/format/phone";
import type { RecordAction } from "@/lib/record-actions/types";
import { useNavigate } from "@/lib/use-navigate";

import { MUTE_DURATIONS } from "./mute-menu";
import {
  formatPresetHint,
  SnoozeDialog,
  toastSnoozed,
} from "./snooze-menu";

/**
 * #712 — the conversation's ONE action list.
 *
 * The thread header's ⋯ and the inbox row's right-click / long-press menu both
 * render what `buildConversationActions` returns, so they cannot offer
 * different things for the same conversation.
 *
 * What a surface cannot offer is simply not allowed: an inbox row has no
 * catch-up to run and does not carry the contact's opt-out state. Those are
 * `allowed: false` there rather than a second list.
 */
export interface ConversationActionsInput {
  t: Translate;
  state: {
    status: ConversationStatus;
    isSpam: boolean;
    pinned: boolean;
    unread: boolean;
    muted: boolean;
    followed: boolean;
    snoozedUntil: string | null;
    urgent: boolean;
    assignedUserId: string | null;
    /** New texts reach this person anyway: theirs, nobody's, or one they follow. */
    hears: boolean;
    /** Whose turn it is decides when "later" is. */
    laterKind: DeferralKind;
    /** #722: the server's status, spam and trash actions for this member; absent where the surface holds none. */
    allowedActions?: readonly string[];
  };
  members: { id: string; name: string; isYou: boolean }[];
  viewer: {
    /** `conversations.note`: status, assignment, pin, spam and block. */
    canWrite: boolean;
    /** `records.delete`. */
    canDelete: boolean;
  };
  blocked: boolean;
  unblocking: boolean;
  /** Absent where the surface does not know the contact's opt-out state. */
  /** `canOptIn` is false for a member who may not text from this conversation's number. */
  optOut?: { optedOut: boolean; carrierEnforced: boolean; canOptIn?: boolean };
  /** What this surface can offer at all. */
  surface: {
    openHref?: string;
    hasCatchUp: boolean;
  };
  run: {
    open: () => void;
    openInNewTab: () => void;
    markRead: () => void;
    markUnread: () => void;
    catchUp: () => void;
    togglePin: () => void;
    snooze: (until: string, kind: DeferralKind) => void;
    unsnooze: () => void;
    pickCustom: (kind: DeferralKind) => void;
    mute: (duration: MuteDuration) => void;
    unmute: () => void;
    toggleFollow: () => void;
    setStatus: (status: ConversationStatus) => void;
    notUrgent: () => void;
    assign: (userId: string | null) => void;
    toggleSpam: () => void;
    askBlock: () => void;
    unblock: () => void;
    askDelete: () => void;
    askOptOut: () => void;
    optIn: () => void;
  };
}

function CatchUpIcon() {
  return <AiOrb size={16} />;
}

/**
 * #722: whether this member may make a status move. The server's list decides
 * where it was sent; a surface without one (a list row) falls back to the role.
 */
export function statusMoveAllowed(
  allowed: readonly string[] | undefined,
  action: string,
  canWrite: boolean,
): boolean {
  return allowed ? allowed.includes(action) : canWrite;
}

export function buildConversationActions(
  input: ConversationActionsInput,
): RecordAction[] {
  const { t, state, viewer, run, surface } = input;
  const deferred = state.snoozedUntil !== null;
  const canWait = state.status !== "waiting" && state.status !== "closed"
    && statusMoveAllowed(state.allowedActions, "mark_waiting", viewer.canWrite);
  const canMarkSpam = statusMoveAllowed(state.allowedActions, state.isSpam ? "unmark_spam" : "mark_spam", viewer.canWrite);

  return [
    // ---- primary: where the record lives ---------------------------------
    {
      id: "open",
      label: t("recordMenu.open"),
      icon: ExternalLink,
      group: "primary",
      allowed: surface.openHref !== undefined,
      onSelect: run.open,
    },
    {
      id: "open-new-tab",
      label: t("recordMenu.openInNewTab"),
      icon: SquareArrowOutUpRight,
      group: "primary",
      allowed: surface.openHref !== undefined,
      onSelect: run.openInNewTab,
    },

    // ---- state ------------------------------------------------------------
    state.unread
      ? {
          id: "mark-read",
          label: t("recordMenu.markRead"),
          icon: Mail,
          group: "state",
          allowed: true,
          onSelect: run.markRead,
        }
      : {
          id: "mark-unread",
          label: t("thread.markUnread"),
          icon: MailOpen,
          group: "state",
          allowed: true,
          onSelect: run.markUnread,
        },
    {
      id: "catch-up",
      label: t("thread.catchMeUp"),
      icon: CatchUpIcon,
      group: "state",
      allowed: surface.hasCatchUp,
      onSelect: run.catchUp,
    },
    {
      id: "assign",
      label: t("thread.assignTo"),
      icon: UserRound,
      group: "state",
      allowed: viewer.canWrite && input.members.length > 0,
      submenu: [
        {
          id: "unassigned",
          label: t("thread.unassigned"),
          trailing:
            state.assignedUserId === null ? t("recordMenu.currentMark") : undefined,
          onSelect: () => run.assign(null),
        },
        ...input.members.map((member) => ({
          id: member.id,
          label: `${member.name}${member.isYou ? t("thread.youSuffix") : ""}`,
          trailing:
            state.assignedUserId === member.id
              ? t("recordMenu.currentMark")
              : undefined,
          onSelect: () => run.assign(member.id),
        })),
      ],
    },
    state.status === "closed"
      ? {
          id: "reopen",
          label: t("recordMenu.reopenConversation"),
          icon: RotateCcw,
          group: "state",
          allowed: statusMoveAllowed(state.allowedActions, "reopen", viewer.canWrite),
          onSelect: () => run.setStatus("open"),
        }
      : {
          id: "close",
          label: t("recordMenu.closeConversation"),
          icon: CircleCheck,
          group: "state",
          allowed: statusMoveAllowed(state.allowedActions, "close", viewer.canWrite),
          onSelect: () => run.setStatus("closed"),
        },
    {
      id: "stop-waiting",
      label: t("recordMenu.stopWaiting"),
      icon: MessageCircle,
      group: "state",
      allowed: state.status === "waiting" && statusMoveAllowed(state.allowedActions, "mark_open", viewer.canWrite),
      onSelect: () => run.setStatus("open"),
    },
    {
      id: "not-urgent",
      label: t("recordMenu.notUrgent"),
      icon: TriangleAlert,
      group: "state",
      allowed: state.urgent && viewer.canWrite,
      onSelect: () => run.notUrgent(),
    },
    {
      id: "pin",
      label: t("thread.pinnedInInbox"),
      icon: Pin,
      group: "state",
      allowed: viewer.canWrite,
      checked: state.pinned,
      keepOpen: true,
      onSelect: run.togglePin,
    },
    deferred
      ? {
          id: "unsnooze",
          label: t("thread.cancelTheReminder"),
          icon: AlarmClockOff,
          group: "state",
          allowed: true,
          onSelect: run.unsnooze,
        }
      : {
          id: "later",
          label: t("recordMenu.later"),
          icon: AlarmClock,
          group: "state",
          allowed: true,
          // Built when the submenu opens, so its times are worked out then.
          submenu: () => [
            ...(canWait
              ? [{ id: "reply", label: t("recordMenu.whenTheyReply"), onSelect: () => run.setStatus("waiting") }]
              : []),
            ...laterPresets(state.laterKind).map((preset) => ({
              id: preset.id,
              label: preset.label,
              trailing: formatPresetHint(preset.at, t),
              onSelect: () => run.snooze(new Date(preset.at).toISOString(), state.laterKind),
            })),
            {
              id: "custom",
              label: t("thread.pickADate"),
              onSelect: () => run.pickCustom(state.laterKind),
            },
          ],
        },

    // ---- alerts: one line, by what this person hears now ------------------
    state.muted
      ? {
          id: "unmute",
          label: t("thread.unmute"),
          icon: Bell,
          group: "state",
          allowed: true,
          onSelect: run.unmute,
        }
      : (state.hears
        ? {
            id: "mute",
            label: t("thread.muteMenu"),
            icon: BellOff,
            group: "state",
            allowed: true,
            submenu: [
              ...MUTE_DURATIONS.map((duration) => ({
                id: duration.id,
                label: t(duration.label),
                onSelect: () => run.mute(duration.id),
              })),
              ...(state.followed ? [{ id: "unfollow", label: t("thread.unfollow"), onSelect: run.toggleFollow }] : []),
            ],
          }
        : {
            id: "follow",
            label: t("thread.follow"),
            icon: BellPlus,
            group: "state",
            allowed: true,
            onSelect: run.toggleFollow,
          }),

    // ---- danger, always last. Taking one back is one press; the rest is behind one line.
    {
      id: "spam",
      label: t("thread.spam"),
      icon: OctagonAlert,
      group: "danger",
      allowed: state.isSpam && canMarkSpam,
      checked: true,
      keepOpen: true,
      onSelect: run.toggleSpam,
    },
    {
      id: "unblock",
      label: t("blockedNumbers.unblockAction"),
      icon: Undo2,
      group: "danger",
      allowed: input.blocked && viewer.canWrite,
      disabled: input.unblocking,
      onSelect: run.unblock,
    },
    {
      id: "opt-in",
      label: t("thread.markOptedInAgain"),
      icon: Undo2,
      group: "danger",
      allowed: Boolean(
        viewer.canWrite &&
          input.optOut?.optedOut && !input.optOut.carrierEnforced && input.optOut.canOptIn !== false,
      ),
      onSelect: run.optIn,
    },
    {
      // A STOP the customer sent is a carrier block, and only they can lift it.
      id: "carrier-stop",
      label: t("thread.carrierStopNote"),
      group: "danger",
      allowed: Boolean(input.optOut?.optedOut && input.optOut.carrierEnforced),
      note: true,
    },
    {
      id: "stop-block-delete",
      label: t("recordMenu.stopBlockDelete"),
      icon: CircleSlash,
      group: "danger",
      allowed: true,
      inside: [
        {
          id: "spam",
          label: t("recordMenu.markSpam"),
          icon: OctagonAlert,
          group: "danger",
          allowed: !state.isSpam && canMarkSpam,
          onSelect: run.toggleSpam,
        },
        {
          id: "block",
          label: t("blockedNumbers.blockAction"),
          icon: Ban,
          group: "danger",
          allowed: !input.blocked && viewer.canWrite,
          onSelect: run.askBlock,
        },
        {
          id: "opt-out",
          label: t("thread.optOutContact"),
          icon: MessageCircleOff,
          group: "danger",
          allowed: viewer.canWrite && input.optOut !== undefined && !input.optOut.optedOut,
          onSelect: run.askOptOut,
        },
        {
          id: "delete",
          label: t("trash.deleteConversation"),
          icon: Trash2,
          group: "danger",
          allowed: statusMoveAllowed(state.allowedActions, "trash", viewer.canDelete),
          destructive: true,
          onSelect: run.askDelete,
        },
      ],
    },
  ];
}

function onApiError(error: unknown, fallback: string) {
  toast.error(error instanceof ApiError ? error.message : fallback);
}

/** What the hook needs of a conversation: both the list row and the detail fit. */
export interface ConversationLike {
  id: string;
  contact_id: string;
  status: ConversationStatus;
  is_spam: boolean;
  pinned_at: string | null;
  assigned_user_id: string | null;
  muted?: boolean;
  followed?: boolean;
  snoozed_until?: string | null;
  snooze_kind?: DeferralKind | null;
  unread?: boolean;
  allowed_actions?: readonly string[];
  emergency_at: string | null;
  closed_at: string | null;
  contact: { name: string | null; phone_e164: string };
  /** The newest texts of an open conversation, and the newest one of a row. */
  messages?: { data: readonly { direction: string }[] };
  last_message?: { direction: string } | null;
}

/**
 * Wires a conversation's action list to the API. Returns the list, the dialogs
 * some actions open (render them OUTSIDE any menu: a Radix Dialog mounted
 * inside menu content unmounts the moment the menu closes, #293).
 */
export function useConversationActions({
  conversation,
  optOut,
  openHref,
  onCatchUp,
  onDeleted,
}: {
  conversation: ConversationLike;
  /** Absent on surfaces that do not know the contact's opt-out state. */
  optOut?: { optedOut: boolean; source: OptOutSource | null; canOptIn?: boolean };
  openHref?: string;
  onCatchUp?: () => void;
  onDeleted?: () => void;
}) {
  const t = useT();
  const navigate = useNavigate();
  const update = useUpdateConversation(conversation.id);
  const markUnread = useMarkConversationUnread();
  const markRead = useMarkConversationRead();
  const snooze = useSnoozeConversation();
  const unsnooze = useUnsnoozeConversation();
  const mute = useMuteConversation();
  const unmute = useUnmuteConversation();
  const follow = useFollowConversation();
  const changeOptOut = useChangeConversationOptOut();
  const members = useMembers();
  const memberNames = useMemberNames();
  const { userId, role } = useActiveCompany();
  const canDelete = useCanDeleteRecords();
  const canWrite = roleHasCapability(role, "conversations.note");
  const blockedNumber = useBlockedNumber(conversation.contact.phone_e164);
  const [confirmOptOut, setConfirmOptOut] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [snoozePicker, setSnoozePicker] = useState<DeferralKind | null>(null);

  const name = contactDisplayName(conversation.contact);
  const pinned = conversation.pinned_at !== null;
  const snoozedUntil = conversation.snoozed_until ?? null;
  const followed = conversation.followed === true;
  const lastText = conversation.messages?.data.find((message) => message.direction !== "note") ?? conversation.last_message;
  const assignee = conversation.assigned_user_id;

  const setStatus = (status: ConversationStatus) => {
    if (status === conversation.status) return;
    // #295: closing removes the thread from the open inbox, the one status
    // change with no obvious way back, so it carries an Undo.
    const previous = conversation.status;
    const closing = status === "closed";
    sendEach(update,
      { status },
      {
        onError: (e) => onApiError(e, t("thread.statusUpdateFailed")),
        onSuccess: closing
          ? () =>
              undoableToast({
                undoLabel: t("thread.undo"),
                message: t("thread.conversationClosed"),
                onUndo: () =>
                  sendEach(update,
                    { status: previous },
                    { onError: (e) => onApiError(e, t("thread.undoFailed")) },
                  ),
              })
          : undefined,
      },
    );
  };

  const notUrgent = () => {
    const since = conversation.emergency_at;
    sendEach(update, { emergency_at: null }, {
      onError: (e) => onApiError(e, t("thread.statusUpdateFailed")),
      onSuccess: () =>
        undoableToast({
          undoLabel: t("thread.undo"),
          message: t("thread.notUrgentToast"),
          onUndo: () => sendEach(update, { emergency_at: since }, { onError: (e) => onApiError(e, t("thread.undoFailed")) }),
        }),
    });
  };

  const toggleSpam = () => {
    const wasSpam = conversation.is_spam;
    sendEach(update,
      { is_spam: !wasSpam },
      {
        onError: (e) => onApiError(e, t("thread.spamUpdateFailed")),
        onSuccess: () =>
          undoableToast({
            undoLabel: t("thread.undo"),
            message: wasSpam
              ? t("thread.markedAsNotSpam")
              : t("thread.markedAsSpam"),
            onUndo: () =>
              sendEach(update,
                { is_spam: wasSpam },
                { onError: (e) => onApiError(e, t("thread.undoFailed")) },
              ),
          }),
      },
    );
  };

  const togglePin = () => {
    sendEach(update,
      { pinned: !pinned },
      {
        onError: (e) => onApiError(e, t("thread.pinUpdateFailed")),
        onSuccess: () =>
          toast.success(
            pinned
              ? t("thread.conversationUnpinned")
              : t("thread.conversationPinned"),
          ),
      },
    );
  };

  const snoozeUntil = (
    until: string,
    kind: DeferralKind = "snooze",
    note?: string,
  ) => {
    sendEach(snooze,
      { conversationId: conversation.id, until, kind, note },
      {
        onError: (e) => onApiError(e, t("thread.reminderSetFailed")),
        onSuccess: () => toastSnoozed(until, t),
      },
    );
  };

  const bringBack = () => {
    sendEach(unsnooze, conversation.id, {
      onError: (e) => onApiError(e, t("thread.reminderCancelFailed")),
      onSuccess: () => toast.success(t("thread.reminderCancelled")),
    });
  };

  const assignTo = (assignId: string | null) => {
    const prev = conversation.assigned_user_id;
    if (assignId === prev) return;
    const label =
      assignId === null
        ? t("thread.unassigned")
        : t("thread.assignedTo", {
            name: memberNames.get(assignId) ?? t("thread.teammateLower"),
          });
    sendEach(update,
      { assigned_user_id: assignId },
      {
        onError: (e) => onApiError(e, t("thread.assignFailed")),
        onSuccess: () =>
          undoableToast({
            undoLabel: t("thread.undo"),
            message: label,
            onUndo: () =>
              sendEach(update,
                { assigned_user_id: prev },
                { onError: (e) => onApiError(e, t("thread.undoFailed")) },
              ),
          }),
      },
    );
  };

  const actions = buildConversationActions({
    t,
    state: {
      status: conversation.status,
      isSpam: conversation.is_spam,
      pinned,
      unread: conversation.unread === true,
      muted: conversation.muted === true,
      followed,
      snoozedUntil,
      urgent: isFlaggedUrgent(conversation),
      assignedUserId: assignee,
      hears: followed || assignee === null || assignee === userId,
      laterKind: laterKind(lastText?.direction),
      allowedActions: conversation.allowed_actions,
    },
    members: (members.data?.data ?? [])
      .filter((member) => member.deactivated_at === null)
      .map((member) => ({
        id: member.user_id,
        name: member.display_name || t("thread.teammate"),
        isYou: member.user_id === userId,
      })),
    viewer: { canWrite, canDelete },
    blocked: blockedNumber.blocked !== undefined,
    unblocking: blockedNumber.unblocking,
    // A STOP the customer sent is lifted only by them: the menu offers a note, not the undo.
    optOut: optOut && {
      optedOut: optOut.optedOut,
      carrierEnforced: isCarrierEnforcedOptOut(optOut.source),
      canOptIn: optOut.canOptIn,
    },
    surface: {
      openHref,
      hasCatchUp: onCatchUp !== undefined,
    },
    run: {
      open: () => openHref && navigate(openHref),
      openInNewTab: () =>
        openHref && window.open(openHref, "_blank", "noopener"),
      markRead: () =>
        sendEach(markRead, conversation.id, {
          onError: (e) => onApiError(e, t("thread.markUnreadFailed")),
        }),
      markUnread: () =>
        sendEach(markUnread, conversation.id, {
          onError: (e) => onApiError(e, t("thread.markUnreadFailed")),
          onSuccess: () => toast.success(t("thread.markedUnread")),
        }),
      catchUp: () => onCatchUp?.(),
      togglePin,
      snooze: snoozeUntil,
      unsnooze: bringBack,
      pickCustom: setSnoozePicker,
      mute: (duration) =>
        sendEach(mute,
          { conversationId: conversation.id, duration },
          {
            onSuccess: () => toast.success(t("thread.mutedToast")),
            onError: (e) => onApiError(e, t("thread.muteFailed")),
          },
        ),
      unmute: () =>
        sendEach(unmute,
          { conversationId: conversation.id },
          {
            onSuccess: () => toast.success(t("thread.unmutedToast")),
            onError: (e) => onApiError(e, t("thread.unmuteFailed")),
          },
        ),
      toggleFollow: () =>
        sendEach(follow,
          { conversationId: conversation.id, follow: !followed },
          {
            onSuccess: () =>
              toast.success(
                t(followed ? "thread.unfollowedToast" : "thread.followedToast"),
              ),
            onError: (e) => onApiError(e, t("thread.followFailed")),
          },
        ),
      setStatus,
      notUrgent,
      assign: assignTo,
      toggleSpam,
      askBlock: () => setConfirmBlock(true),
      unblock: blockedNumber.unblock,
      askDelete: () => setConfirmDelete(true),
      askOptOut: () => setConfirmOptOut(true),
      optIn: () =>
        sendEach(changeOptOut, { conversationId: conversation.id, contactId: conversation.contact_id, enabled: false }, {
          onSuccess: () => toast.success(t("thread.markedOptedInAgain")),
          onError: (e) => onApiError(e, t("thread.optOutUpdateFailed")),
        }),
    },
  });

  const dialogs = (
    <>
      <SnoozeDialog
        open={snoozePicker !== null}
        kind={snoozePicker ?? "snooze"}
        onOpenChange={(next) => setSnoozePicker(next ? "snooze" : null)}
        onConfirm={(until, note) =>
          snoozeUntil(until, snoozePicker ?? "snooze", note)
        }
      />
      {confirmBlock && (
        <BlockNumberDialog
          phone={conversation.contact.phone_e164}
          open
          onOpenChange={setConfirmBlock}
        />
      )}
      {canDelete && confirmDelete && (
        <DeleteConversationsDialog
          ids={[conversation.id]}
          open
          onOpenChange={(open) => {
            if (!open) setConfirmDelete(false);
          }}
          onDeleted={() => onDeleted?.()}
        />
      )}
      {confirmOptOut && (
        <ConfirmDialog
          open
          onOpenChange={setConfirmOptOut}
          title={t("thread.optOutTitle", { name })}
          description={t("thread.optOutDescription")}
          confirmLabel={t("thread.optOut")}
          pendingLabel={t("thread.optingOut")}
          pending={changeOptOut.isPending}
          onConfirm={() =>
            sendEach(changeOptOut, { conversationId: conversation.id, contactId: conversation.contact_id, enabled: true }, {
              onSuccess: () => {
                setConfirmOptOut(false);
                toast.success(t("thread.contactOptedOut"));
              },
              onError: (e) => onApiError(e, t("thread.optOutFailed")),
            })
          }
        />
      )}
    </>
  );

  return {
    actions,
    dialogs,
  };
}
