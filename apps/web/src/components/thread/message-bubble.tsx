"use client";

import { memo, useId } from "react";
import type { ReactNode } from "react";

import {
  failureReasonOf,
  mmsMediaKind,
  sendFailureAction,
  sendFailureMessageKey,
} from "@loonext/shared";

import { CallButton } from "@/components/calls/call-button";
import { ReferenceText } from "@/components/tasks/reference-text";
import { isOverdue } from "@/components/tasks/task-format";
import { formatWhen, taskWhen } from "@/components/tasks/task-when";
import { useTaskDrawer } from "@/components/tasks/use-task-drawer";
import { otherClock } from "@/components/ui/timestamp";
import type { Elsewhere } from "@/components/ui/timestamp";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { useRetryMessage } from "@/lib/api/messages";
import type { AttachmentSummary, ChecklistTask, Message, MessageTaskLink } from "@/lib/api/types";
import { formatAbsoluteDateTime, formatTimestamp } from "@/lib/format/time";
import { requestSendAgain } from "@/lib/messaging/composer-drafts";
import { cn } from "@/lib/utils";

import { AttachmentAudio } from "./attachment-audio";
import { AttachmentFileChip } from "./attachment-file";
import { AttachmentImage } from "./attachment-image";
import { isDone } from "./done";
import { MessageActions, MessageMenuScope, taskOf } from "./message-actions";
import { MessagePhoneText } from "./message-phone-actions";

const ARRIVAL = {
  queued: "thread.deliverySending",
  sent: "thread.deliverySent",
  delivered: "thread.deliveryDelivered",
} as const;

/**
 * Whether a text arrived, or why it did not and what to do about it. Retry only
 * while the Telnyx API call never assigned an id (SPEC §7). The reason comes
 * from the provider's error code through the shared sendFailureMessageKey, so
 * "Not delivered" is only what an unexplainable failure says (#228).
 */
export function DeliveryState({
  message,
  conversationId,
  contactName,
  allowFailureActions = false,
}: {
  message: Message;
  conversationId: string;
  contactName?: string;
  allowFailureActions?: boolean;
}) {
  const t = useT();
  const retry = useRetryMessage(conversationId);

  if (message.status === "failed") {
    // #241: the reason, not the vendor code it was derived from.
    const optedOut = failureReasonOf(message.error_reason, message.error_code) === "opt_out";
    const nextAction = allowFailureActions && !message.automated
      ? sendFailureAction(message.error_reason, message.error_code)
      : null;
    const call = nextAction === "call" && contactName;
    const sendAgain = nextAction === "send_again" && message.error_code !== "send_interrupted"
      && message.body.trim() !== "";
    const retryable =
      (message.allowed_actions?.includes("retry") ?? true) &&
      message.telnyx_message_id === null &&
      !optedOut && !call && !sendAgain;
    return (
      <span
        className="px-1 text-[13px] text-destructive dark:text-red-400"
        role="status"
      >
        {t(sendFailureMessageKey(message.error_code))}
        {call && (
          <CallButton
            conversationId={conversationId}
            contactName={call}
            label={t("thread.callThemInstead")}
            variant="outline"
            className="ml-1.5"
          />
        )}
        {sendAgain && (
          <button
            type="button"
            className="tap-target ml-1.5 rounded-sm font-medium underline-offset-2 hover:underline"
            onClick={() => requestSendAgain(conversationId, message.body)}
          >
            {t("thread.sendAgain")}
          </button>
        )}
        {retryable && (
          <>
            {". "}
            <button
              type="button"
              onClick={() => retry.mutate(message.id)}
              disabled={retry.isPending}
              // tap-target: ≥44px hit area on mobile (G11) without visual bloat.
              className="tap-target rounded-sm font-medium underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              {retry.isPending ? t("thread.retrying") : t("thread.retry")}
            </button>
          </>
        )}
      </span>
    );
  }

  if (message.status !== "queued" && message.status !== "sent" && message.status !== "delivered") return null;
  return (
    <span role="status" className="px-1 text-[13px] text-app-muted">
      {t(ARRIVAL[message.status])}
    </span>
  );
}

/** The one line under a text that is a task: when it is, and the way to open it. Gone once it is done. */
function TaskLine({ task, planned }: { task: MessageTaskLink; planned: ChecklistTask | undefined }) {
  const t = useT();
  const { openTask } = useTaskDrawer();
  const now = new Date();
  const when = planned ? taskWhen(planned, now) : null;
  return (
    <button
      type="button"
      onClick={() => openTask(task.id)}
      aria-label={t("thread.openTaskAria", { title: task.title })}
      className={cn(
        "tap-target rounded-sm px-1 text-[13px] text-app-muted hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        planned && isOverdue(planned, now) && "text-warning",
      )}
    >
      {when ? t("thread.taskWhen", { when: formatWhen(when, now, t) }) : t("thread.task")}
    </button>
  );
}

/**
 * What came with a message: photos as thumbnails, then clips that play in
 * place, then every other file as a chip (#189).
 */
function MessageMedia({
  message,
  author,
  contactName,
}: {
  message: Message;
  author: string;
  contactName: string;
}) {
  const t = useT();
  const outbound = message.direction === "outbound";
  const photos: AttachmentSummary[] = [];
  const clips: AttachmentSummary[] = [];
  const files: AttachmentSummary[] = [];
  for (const attachment of message.attachments ?? []) {
    const kind = mmsMediaKind(attachment.content_type);
    (kind === "image" ? photos : (kind === "audio" ? clips : files)).push(attachment);
  }
  const photoName = (photo: AttachmentSummary) => {
    if (message.direction === "note") return photo.file_name ?? t("thread.photo");
    return t(outbound ? "thread.photoSentTo" : "thread.photoFrom", { name: contactName });
  };

  return (
    <div
      className={cn(
        "flex max-w-full flex-col gap-1.5 transition-opacity duration-150 ease-out",
        outbound ? "items-end" : "items-start",
        isDone(message) && "opacity-55",
      )}
    >
      {photos.length > 0 && (
        <div className={cn("flex max-w-full flex-wrap gap-1.5", outbound && "justify-end")}>
          {photos.map((photo) => (
            <AttachmentImage key={photo.id} attachment={photo} alt={photoName(photo)} />
          ))}
        </div>
      )}
      {clips.map((clip) => (
        <AttachmentAudio
          key={clip.id}
          attachment={clip}
          fromLabel={
            outbound
              ? t("thread.audioSentToLabel", { name: contactName })
              : t("thread.audioFromLabel", { name: author })
          }
        />
      ))}
      {files.map((file) => (
        <AttachmentFileChip key={file.id} attachment={file} />
      ))}
    </div>
  );
}

/** Who, when and whether it arrived: what a text leaves out, said in its menu. */
function messageDetails(message: Message, author: string, t: Translate, elsewhere?: Elsewhere): string {
  const parts = [author, formatTimestamp(message.created_at, { style: "clock", t })];
  if (elsewhere && otherClock(message.created_at, elsewhere, t)) {
    parts.push(t("thread.sentTheirTime", { time: formatTimestamp(message.created_at, { style: "timeOnly", timeZone: elsewhere.timeZone, t }) }));
  }
  if (message.direction === "outbound" && message.status === "delivered") parts.push(t("thread.srDelivered"));
  if (message.edited_at) parts.push(t("tasks.commentEdited"));
  return parts.join(", ");
}

const FILL = {
  inbound: "bg-app-bubble-in text-app-ink [border-bottom-left-radius:5px]",
  // The utility carries its own theme-paired text color (#26).
  outbound: "app-bubble-out [border-bottom-right-radius:5px]",
  note: "w-full bg-app-note text-app-note-ink",
  /** They never got it, so it isn't one of ours in the talk. */
  failed: "border-2 border-dashed border-destructive/60 bg-app-paper text-app-ink [border-bottom-right-radius:5px]",
} as const;

/**
 * One message (G5, D245): theirs on the left in green, ours on the right in
 * ink, and a note for the crew across the middle in yellow. It says its words
 * and at most one line under them; everything else is in the menu that a press
 * opens. A done message is crossed out, with a check.
 *
 * Memoized: the thread virtualizer re-renders on every scroll, but the cached
 * `message` object + primitive props are referentially stable, so a shallow
 * compare skips re-rendering every visible bubble.
 */
export const MessageBubble = memo(MessageBubbleView);

function MessageBubbleView({
  message,
  reaction,
  showsArrival = false,
  conversationId,
  contactName,
  contactTimeZone = null,
  senderName = null,
  namesSender = false,
  task,
  onSelectPhone,
  allowFailureActions = false,
}: {
  message: Message;
  reaction?: string;
  /** The last thing said, and ours: whether it arrived is news. */
  showsArrival?: boolean;
  conversationId: string;
  contactName: string;
  /** #720: the customer's own zone, when we know it. */
  contactTimeZone?: string | null;
  /** #101: the teammate who sent or wrote it, or the automation. Null for the customer. */
  senderName?: string | null;
  /** The first of somebody else's texts says whose they are. */
  namesSender?: boolean;
  /** The task it became, once its day is loaded. */
  task?: ChecklistTask;
  onSelectPhone?: (number: string) => void;
  allowFailureActions?: boolean;
}) {
  const t = useT();
  const { direction } = message;
  const outbound = direction === "outbound";
  const note = direction === "note";
  const author = direction === "inbound" ? contactName : (senderName ?? t("inbox.teammateFallback"));
  const authorId = useId();
  const bodyId = useId();
  const hasBody = message.body.trim() !== "";
  const attachments = message.attachments ?? [];
  const done = isDone(message);
  const madeTask = done || task?.done ? null : taskOf(message);
  const unsent = outbound && (message.status === "failed" || message.status === "queued");

  let line: ReactNode = null;
  if (unsent || (showsArrival && madeTask === null)) {
    line = (
      <DeliveryState
        message={message}
        conversationId={conversationId}
        contactName={contactName}
        allowFailureActions={allowFailureActions}
      />
    );
  } else if (madeTask) {
    line = <TaskLine task={madeTask} planned={task} />;
  }

  return (
    // #712: right-click, long-press, a press on a phone or the menu key all open
    // the action list the ⋯ button does.
    <MessageMenuScope
      message={message}
      conversationId={conversationId}
      details={messageDetails(message, author, t, contactTimeZone ? { timeZone: contactTimeZone, whose: contactName } : undefined)}
    >
    <div
      className={cn(
        "group/message flex w-full items-center gap-0.5",
        // Mirrored for right-aligned bubbles so what sits beside one stays on screen.
        outbound && "flex-row-reverse",
      )}
    >
      <div
        className={cn(
          "flex min-w-0 flex-col gap-1",
          note ? "flex-1" : "max-w-[82%] md:max-w-[min(85%,34rem)]",
          outbound ? "items-end" : "items-start",
        )}
      >
        {!note && namesSender && senderName && (
          <span aria-hidden className="px-1 text-[13px] text-app-muted">{senderName}</span>
        )}
        <span id={authorId} className="sr-only">
          {note ? t("thread.noteFrom", { name: author }) : t("thread.messageAuthorPrefix", { name: author })}
          {!hasBody && attachments.length > 0 && ` ${t("thread.attachments")}. `}
        </span>
        {!note && attachments.length > 0 && (
          <MessageMedia message={message} author={author} contactName={contactName} />
        )}
        {(hasBody || note) && (
          <div
            className={cn(
              "max-w-full whitespace-pre-wrap break-words rounded-[18px] px-3.5 py-2.5 text-[16px] leading-[1.45] md:text-[14px]",
              FILL[message.status === "failed" ? "failed" : direction],
              // Which one the open menu is about.
              "group-data-[state=open]/message:ring-2 group-data-[state=open]/message:ring-app-ink/40",
              done && "opacity-65",
            )}
          >
            {note && (
              <span aria-hidden className="block text-[13px] font-semibold">
                {t("thread.noteFrom", { name: author })}
              </span>
            )}
            {hasBody && (
              <span id={bodyId} className={cn(done && "line-through")}>
                {/* #690: only a note's words are read for references. */}
                {note ? <ReferenceText text={message.body} /> : (
                  <MessagePhoneText body={message.body} onSelect={onSelectPhone} />
                )}
              </span>
            )}
            {/* Inside the card, so an internal photo never looks like one the customer got. */}
            {note && attachments.length > 0 && (
              <div className={cn(hasBody && "mt-2")}>
                <MessageMedia message={message} author={author} contactName={contactName} />
              </div>
            )}
          </div>
        )}
        {reaction && (
          <span className="rounded-full border border-border bg-card px-2 py-0.5 text-sm">
            {reaction}
          </span>
        )}
        <time className="sr-only" dateTime={message.created_at}>
          {formatAbsoluteDateTime(message.created_at, undefined, t.locale)}
        </time>
        {line}
      </div>
      <MessageActions
        message={message}
        conversationId={conversationId}
        describedBy={hasBody ? `${authorId} ${bodyId}` : authorId}
      />
    </div>
    </MessageMenuScope>
  );
}
