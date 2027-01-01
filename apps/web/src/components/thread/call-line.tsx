"use client";

import { ListPlus, PhoneIncoming, PhoneMissed, PhoneOutgoing } from "lucide-react";
import Link from "next/link";

import { MakeCallTask, openCallTask } from "@/components/calls/make-call-task";
import { VoicemailIntakeSummary } from "@/components/calls/voicemail-intake-summary";
import { VoicemailPlayer } from "@/components/calls/voicemail-player";
import { RecordContextMenu } from "@/components/ui/record-menu";
import { useLocale } from "@/i18n/provider";
import type { ConversationEvent } from "@/lib/api/types";
import { useCanWrite } from "@/lib/hooks/use-may";
import { cn } from "@/lib/utils";

import { ON_POINTER_CLASS } from "./message-actions";
import { eventSentence } from "./system-line";

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);

/**
 * A call, where it happened (D245), on the side of whoever called: one line that
 * opens the call's own page, or a voicemail, which is something they said. A task
 * is made from either the way one is made from a text. The other thing drawn
 * here is a file of theirs that could not be kept, said in one quiet line.
 */
export function CallLine({
  event,
  when,
  memberName,
  customerName,
}: {
  event: ConversationEvent;
  /** When it was, unless what is above already says so. */
  when: string | null;
  memberName: (userId: string | null) => string | null;
  customerName: string;
}) {
  const { t, locale } = useLocale();
  const canWrite = useCanWrite();
  const { payload } = event;
  const sentence = eventSentence(event, memberName, undefined, t, locale);
  if (!sentence) return null;
  const sessionId = text(payload.call_session_id);
  if (event.type !== "call_completed" || !sessionId) {
    return <p className="mx-auto max-w-[34rem] py-2 text-center text-[13px] text-app-muted">{sentence}</p>;
  }

  const voicemail = payload.kind === "voicemail";
  const draft = event.voicemail_task ?? undefined;
  const answered = payload.outcome === "answered" && payload.kind === undefined;
  const call = draft || answered
    ? { ...(draft ? { voicemailDraft: draft } : { sessionId }), conversationId: event.conversation_id, callerName: customerName }
    : null;
  const makeTask = call && <MakeCallTask {...call} className={cn("shrink-0", ON_POINTER_CLASS)} />;
  const actions = call
    ? [{ id: "make-task", label: t("thread.makeATask"), icon: ListPlus, group: "primary" as const, allowed: canWrite, onSelect: () => openCallTask(call, t) }]
    : [];

  if (voicemail) {
    const words = text(payload.transcript);
    return (
      <RecordContextMenu actions={actions}>
        <div className="group/message flex w-full items-center gap-0.5 py-1.5">
          <div className="max-w-[82%] min-w-0 rounded-[18px] bg-app-bubble-in px-3.5 py-2.5 text-app-ink [border-bottom-left-radius:5px] md:max-w-[min(85%,34rem)]">
            <Link
              href={`/calls/${sessionId}`}
              className="block text-[13px] font-semibold underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t("thread.sysLeftVoicemail")}
            </Link>
            {words && <p className="whitespace-pre-wrap break-words pt-1 text-[16px] leading-[1.45] md:text-[14px]">{words}</p>}
            <VoicemailIntakeSummary intake={event.voicemail_intake} className="pt-1.5" />
            <div className="pt-1.5">
              <VoicemailPlayer
                callSessionId={sessionId}
                seconds={Number(payload.voicemail_seconds ?? 0) || null}
                // Only for one written before its words were kept.
                showTranscript={!words}
              />
            </div>
          </div>
          {makeTask}
        </div>
      </RecordContextMenu>
    );
  }

  const ours = payload.direction === "outbound";
  const missed = !ours && payload.outcome === "missed";
  const theirs = missed ? PhoneMissed : PhoneIncoming;
  const Icon = ours ? PhoneOutgoing : theirs;
  return (
    <RecordContextMenu actions={actions}>
      <div className={cn("group/message flex items-center py-1.5", ours && "flex-row-reverse")}>
        <Link
          href={`/calls/${sessionId}`}
          className="flex min-h-9 min-w-0 items-center gap-2 rounded-[18px] bg-app-paper px-3.5 py-1 text-[13px] text-app-ink transition-colors hover:bg-app-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Icon className={cn("size-4 shrink-0", missed && "text-destructive")} strokeWidth={1.75} aria-hidden />
          <span className="flex min-w-0 flex-wrap gap-x-2">
            <span>{sentence}</span>
            {when && <span className="text-app-muted">{when}</span>}
          </span>
        </Link>
        {makeTask}
      </div>
    </RecordContextMenu>
  );
}
