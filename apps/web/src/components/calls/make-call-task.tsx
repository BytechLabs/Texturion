"use client";

import type { VoicemailTaskDraft } from "@loonext/shared";
import { ListPlus } from "lucide-react";

import { openNewTask } from "@/components/tasks/new-task";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import { cn } from "@/lib/utils";

/** Opens New task from an answered call, or from what a voicemail said. */
export function MakeCallTask({
  sessionId,
  voicemailDraft,
  conversationId,
  callerName,
  className,
}: {
  sessionId?: string;
  voicemailDraft?: VoicemailTaskDraft;
  conversationId: string;
  callerName: string;
  className?: string;
}) {
  const t = useT();
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={t("thread.makeTaskFromCallAria")}
      title={t("thread.makeATask")}
      className={cn("relative z-[1] text-app-muted-2 hover:text-app-ink", className)}
      onClick={() => openNewTask({
        conversationId,
        title: voicemailDraft?.title ?? t("thread.callTaskTitle", { name: callerName }),
        ...(voicemailDraft && { call: { id: voicemailDraft.call_id }, voicemailNotes: voicemailDraft.description }),
        ...(sessionId && { call: { sessionId } }),
      })}
    >
      <ListPlus strokeWidth={1.75} aria-hidden />
    </Button>
  );
}
