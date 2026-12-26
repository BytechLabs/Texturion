"use client";

import type { VoicemailTaskDraft } from "@loonext/shared";
import { ListPlus } from "lucide-react";

import { openNewTask } from "@/components/tasks/new-task";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { cn } from "@/lib/utils";

interface CallToMakeTaskOf {
  sessionId?: string;
  voicemailDraft?: VoicemailTaskDraft;
  conversationId: string;
  callerName: string;
}

/** Opens New task from an answered call, or from what a voicemail said. */
export function openCallTask({ sessionId, voicemailDraft, conversationId, callerName }: CallToMakeTaskOf, t: Translate) {
  openNewTask({
    conversationId,
    title: voicemailDraft?.title ?? t("thread.callTaskTitle", { name: callerName }),
    ...(voicemailDraft && { call: { id: voicemailDraft.call_id }, voicemailNotes: voicemailDraft.description }),
    ...(sessionId && { call: { sessionId } }),
  });
}

export function MakeCallTask({ className, ...call }: CallToMakeTaskOf & { className?: string }) {
  const t = useT();
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={t("thread.makeTaskFromCallAria")}
      title={t("thread.makeATask")}
      className={cn("relative z-[1] text-app-muted-2 hover:text-app-ink", className)}
      onClick={() => openCallTask(call, t)}
    >
      <ListPlus strokeWidth={1.75} aria-hidden />
    </Button>
  );
}
