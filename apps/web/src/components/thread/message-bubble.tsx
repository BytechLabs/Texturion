"use client";

import { Users } from "lucide-react";
import Link from "next/link";
import { Fragment, memo, useId, useState } from "react";
import type { ReactNode } from "react";

import {
  failureReasonOf,
  mmsMediaKind,
  normalizeNanpInput,
  sendFailureAction,
  sendFailureMessageKey,
} from "@loonext/shared";

import { NoteUploads } from "@/components/attachments/note-uploads";
import { CallButton } from "@/components/calls/call-button";
import { ReferenceText } from "@/components/tasks/reference-text";
import { useTaskDrawer } from "@/components/tasks/use-task-drawer";
import { Button } from "@/components/ui/button";
import { otherClock } from "@/components/ui/timestamp";
import type { Elsewhere } from "@/components/ui/timestamp";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { useRetryMessage } from "@/lib/api/messages";
import type { AlsoTo, AttachmentSummary, ChecklistTask, Message, MessageTaskLink } from "@/lib/api/types";
import { formatAbsoluteDateTime, formatTimestamp } from "@/lib/format/time";
import { useCanReachCustomers } from "@/lib/hooks/use-may";
import { othersInWords } from "@/lib/messaging/also-to";
import { requestSendAgain } from "@/lib/messaging/composer-drafts";
import { cn } from "@/lib/utils";

import { AttachmentAudio } from "./attachment-audio";
import { AttachmentFileChip } from "./attachment-file";
import { AttachmentImage, AttachmentVideoStill } from "./attachment-image";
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
  const retry = useRetryMessage();
  const canReach = useCanReachCustomers();

  if (message.status === "failed") {
    // #241: the reason, not the vendor code it was derived from.
    const optedOut = failureReasonOf(message.error_reason, message.error_code) === "opt_out";
    const nextAction = allowFailureActions && !message.automated
      ? sendFailureAction(message.error_reason, message.error_code)
      : null;
    const call = nextAction === "call" && contactName;
    // A quote's link can't be written again by hand: the server sends that text with a new one.
    const hasLink = (message.public_link_ids?.length ?? 0) > 0;
    const sendAgain = nextAction === "send_again" && message.error_code !== "send_interrupted"
      && message.body.trim() !== "" && !hasLink;
    const retryable =
      (message.allowed_actions?.includes("retry") ?? true) &&
      canReach &&
      (message.telnyx_message_id === null || (hasLink && nextAction === "send_again")) &&
      !optedOut && !call && !sendAgain;
    return (
      <span
        className="px-1 text-[13px] text-app-clay"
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
          <Button type="button" variant="outline" size="sm" className="ml-1.5 text-app-ink" onClick={() => requestSendAgain(conversationId, message.body)}>
            {t("thread.sendAgain")}
          </Button>
        )}
        {retryable && (
          <Button type="button" variant="outline" size="sm" className="ml-1.5 text-app-ink" onClick={() => retry.mutate({ conversationId, messageId: message.id })} disabled={retry.isPending}>
            {retry.isPending ? t("thread.deliverySending") : t("thread.sendAgain")}
          </Button>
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

/** The one word under a text that is a task, and the way to open it. Its day is behind the line under the name. Gone once it is done. */
function TaskLine({ task }: { task: MessageTaskLink }) {
  const t = useT();
  const { openTask } = useTaskDrawer();
  return (
    <button
      type="button"
      onClick={() => openTask(task.id)}
      aria-label={t("thread.openTaskAria", { title: task.title })}
      className="tap-target rounded-sm px-1 text-[13px] text-app-muted hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {t("thread.task")}
    </button>
  );
}

const PERSON = "tap-target rounded-sm underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Who else the customer sent it to. Without it a text to two people reads like one to us. */
function OthersLine({ others, replyGoesTo, onSelectPhone }: {
  others: readonly AlsoTo[];
  /** Null for somebody who can't reply. */
  replyGoesTo: string | null;
  onSelectPhone?: (number: string) => void;
}) {
  const t = useT();
  const [all, setAll] = useState(false);
  const [before, after = ""] = t("thread.alsoSentTo", { names: "\n" }).split("\n");
  const pieces = othersInWords(others, t, all);
  // "Acme Inc." brings its own.
  const stop = pieces.at(-1)?.name.endsWith(".") ? "" : ".";

  function piece(name: string, person?: AlsoTo): ReactNode {
    if (!person) return <button type="button" onClick={() => setAll(true)} className={PERSON}>{name}</button>;
    if (person.contact_id) return <Link href={`/contacts/${person.contact_id}`} className={PERSON}>{name}</Link>;
    if (!onSelectPhone || !normalizeNanpInput(person.phone_e164)) return <span className="whitespace-nowrap">{name}</span>;
    return <button type="button" aria-haspopup="dialog" onClick={() => onSelectPhone(person.phone_e164)} className={PERSON}>{name}</button>;
  }

  return (
    <p className="flex gap-1.5 px-1 text-[13px] text-app-muted">
      <Users className="mt-[3px] size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
      <span className="min-w-0 wrap-anywhere">
        {before}
        {pieces.map(({ before: joined, name, person }) => <Fragment key={person?.phone_e164 ?? "rest"}>{joined}{piece(name, person)}</Fragment>)}
        {after}{stop}{replyGoesTo !== null && ` ${t("thread.onlyCustomerGetsReply", { name: replyGoesTo })}`}
      </span>
    </p>
  );
}

/**
 * What came with a message: photos and videos as thumbnails, then clips that play in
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
    const isPicture = kind === "image" || (kind === "video" && attachment.has_preview === true);
    (isPicture ? photos : (kind === "audio" ? clips : files)).push(attachment);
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
          {photos.map((photo) =>
            mmsMediaKind(photo.content_type) === "video" ? (
              <AttachmentVideoStill key={photo.id} attachment={photo} label={t("thread.mediaVideo")} />
            ) : (
              <AttachmentImage key={photo.id} attachment={photo} alt={photoName(photo)} />
            ),
          )}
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
function messageDetails(message: Message, author: string, t: Translate, showsOthers: boolean, elsewhere?: Elsewhere): string {
  const parts = [author, formatTimestamp(message.created_at, { style: "clock", t })];
  if (elsewhere && otherClock(message.created_at, elsewhere, t)) {
    parts.push(t("thread.sentTheirTime", { time: formatTimestamp(message.created_at, { style: "timeOnly", timeZone: elsewhere.timeZone, t }) }));
  }
  if (message.direction === "outbound" && message.status === "delivered") parts.push(t("thread.srDelivered"));
  if (message.edited_at) parts.push(t("tasks.commentEdited"));
  if (!showsOthers && message.also_to?.length) {
    const said = t("thread.alsoSentTo", { names: othersInWords(message.also_to, t).map(({ before, name }) => before + name).join("") });
    parts.push(said.charAt(0).toLowerCase() + said.slice(1));
  }
  return parts.join(", ");
}

/** They never got it, so it isn't one of ours in the talk. */
export const FAILED_FILL =
  "border-2 border-dashed border-destructive/60 bg-app-paper text-app-ink [border-bottom-right-radius:5px]";

// The utility carries its own theme-paired text color (#26).
const OUTBOUND_FILL = "app-bubble-out [border-bottom-right-radius:5px]";

/** Paler than one that went, so nobody drives off thinking it did. */
export const SENDING_FILL = `${OUTBOUND_FILL} opacity-60`;

const FILL = {
  inbound: "bg-app-bubble-in text-app-ink [border-bottom-left-radius:5px]",
  outbound: OUTBOUND_FILL,
  note: "w-full bg-app-note text-app-note-ink",
  failed: FAILED_FILL,
  queued: SENDING_FILL,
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
  showsOthers = false,
  conversationId,
  contactName,
  contactTimeZone = null,
  senderName = null,
  namesSender = false,
  ownNote = false,
  task,
  onSelectPhone,
  allowFailureActions = false,
}: {
  message: Message;
  reaction?: string;
  /** The last thing said, and ours: whether it arrived is news. */
  showsArrival?: boolean;
  /** The last of the texts that also went to these people. */
  showsOthers?: boolean;
  conversationId: string;
  contactName: string;
  /** #720: the customer's own zone, when we know it. */
  contactTimeZone?: string | null;
  /** #101: the teammate who sent or wrote it, or the automation. Null for the customer. */
  senderName?: string | null;
  /** The first of somebody else's texts says whose they are. */
  namesSender?: boolean;
  /** Written by the only person here, so it needs no name. */
  ownNote?: boolean;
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
  const noteLabel = ownNote ? t("thread.noteOwn") : t("thread.noteFrom", { name: author });
  const nameShown = !note && namesSender && senderName;
  const authorId = useId();
  const bodyId = useId();
  const hasBody = message.body.trim() !== "";
  const attachments = message.attachments ?? [];
  const done = isDone(message);
  const madeTask = done || task?.done ? null : taskOf(message);
  const unsent = outbound && (message.status === "failed" || message.status === "queued") ? message.status : null;

  let line: ReactNode = null;
  if (showsOthers && message.also_to?.length) {
    line = <OthersLine others={message.also_to} replyGoesTo={allowFailureActions ? contactName : null} onSelectPhone={onSelectPhone} />;
  } else if (unsent || (showsArrival && madeTask === null)) {
    line = (
      <DeliveryState
        message={message}
        conversationId={conversationId}
        contactName={contactName}
        allowFailureActions={allowFailureActions}
      />
    );
  } else if (madeTask) {
    line = <TaskLine task={madeTask} />;
  }

  return (
    // #712: right-click, long-press, a press on a phone or the menu key all open
    // the action list the ⋯ button does.
    <MessageMenuScope
      message={message}
      conversationId={conversationId}
      details={messageDetails(message, author, t, showsOthers, contactTimeZone ? { timeZone: contactTimeZone, whose: contactName } : undefined)}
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
        {nameShown && attachments.length > 0 && (
          <span aria-hidden className="px-1 text-[13px] text-app-muted">{senderName}</span>
        )}
        <span id={authorId} className="sr-only">
          {note ? noteLabel : t("thread.messageAuthorPrefix", { name: author })}
          {!hasBody && attachments.length > 0 && ` ${t("thread.attachments")}. `}
        </span>
        {!note && attachments.length > 0 && (
          <MessageMedia message={message} author={author} contactName={contactName} />
        )}
        {(hasBody || note) && (
          <div
            className={cn(
              "max-w-full whitespace-pre-wrap break-words rounded-[18px] px-3.5 py-2.5 text-[16px] leading-[1.45] md:text-[14px]",
              FILL[unsent ?? direction],
              // Which one the open menu is about.
              "group-data-[state=open]/message:ring-2 group-data-[state=open]/message:ring-app-ink/40",
              done && "opacity-75",
            )}
          >
            {(note || nameShown && attachments.length === 0) && (
              <span aria-hidden className="block text-[13px] font-semibold">
                {note ? noteLabel : senderName}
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
              <div className="mt-2">
                <MessageMedia message={message} author={author} contactName={contactName} />
              </div>
            )}
            {note && <NoteUploads noteId={message.id} />}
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
