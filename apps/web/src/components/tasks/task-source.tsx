"use client";

import { textSaysMore } from "@loonext/shared";
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";

import { VoicemailPlayer } from "@/components/calls/voicemail-player";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import { Timestamp } from "@/components/ui/timestamp";
import { useT } from "@/i18n/provider";
import type { TaskDetail } from "@/lib/api/types";
import { formatCallDuration } from "@/lib/format/call";
import { useHasPanelBeside } from "@/lib/use-is-xl";
import { cn } from "@/lib/utils";

import { taskSourceLink } from "./task-format";

/** The text, note or call a task was made from. */
export function TaskSource({ task }: { task: TaskDetail }) {
  const t = useT();
  // A narrow screen can't show the task beside the conversation.
  const besideTask = useHasPanelBeside();
  const { source_message: message, source_call: call } = task;
  if (!message && !call) return null;
  const link = taskSourceLink(task, t, { besideTask });
  // "From a text" alone when the name already says what they wrote.
  const words = message && (!link || textSaysMore(message.body, task.title)) ? message : null;
  return (
    <section
      aria-label={t(call ? "tasks.sourceCallAria" : "tasks.sourceMessageAria")}
      className={cn("text-sm", (words ?? call) && "space-y-2 rounded-app-card bg-app-inset p-3")}
    >
      {link && (
        <Link href={link.href} className="inline-flex items-center gap-1 text-[13px] wrap-anywhere text-app-muted hover:text-app-ink">
          {link.label}
          <ArrowUpRight className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
        </Link>
      )}
      {words && (
        <p className="whitespace-pre-wrap break-words text-app-ink">
          {words.body.trim() === "" ? t("tasks.sourcePhotoOnly") : words.body}
        </p>
      )}
      {call && (
        <p className="flex flex-wrap items-center gap-x-2 text-[13px] tabular-nums text-app-muted">
          <Timestamp at={call.started_at} style="long" />
          {call.forward_seconds > 0 && (
            <span>{t("tasks.callTalkTime", { duration: formatCallDuration(call.forward_seconds, t) })}</span>
          )}
          {!call.caller_name && call.caller_e164 && <CopyablePhoneNumber number={call.caller_e164} iconOnly />}
        </p>
      )}
      {call?.has_voicemail && <VoicemailPlayer callSessionId={call.call_session_id} seconds={null} showTranscript />}
    </section>
  );
}
