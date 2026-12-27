import { useEffect, useRef } from "react";

import { enrichmentOutcome } from "@/lib/ai/outcome";
import { enrichTaskFromMessage, useAiSettings } from "@/lib/api/ai-settings";
import { reportAiOutcome } from "@/lib/api/conversations";
import { enrichTaskFromVoicemail } from "@/lib/api/task-enrichment";
import type { AddressProvenance, TaskEnrichment } from "@/lib/api/types";
import { useCompanyId } from "@/lib/company/provider";

import { addressLine } from "./task-address";
import type { AddressParts } from "./task-address";
import { useTaskClock } from "./task-clock";
import { dueFromInstant, sameDue } from "./task-due";
import type { TaskDue } from "./task-due";

/** Filling fields in while the dialog is still moving focus into the form takes the focus away. */
const APPLY_DELAY_MS = 300;

export interface TaskSuggestion {
  due: TaskDue | null;
  address: { line: string; parts: AddressParts; from: AddressProvenance | null } | null;
}

function readSuggestion(found: TaskEnrichment, wants: { due: boolean; address: boolean }, timeZone?: string): TaskSuggestion {
  return {
    due: wants.due && found.due_at ? dueFromInstant(found.due_at, timeZone) : null,
    address: wants.address && found.address
      ? { line: addressLine(found.address), parts: found.address, from: found.address_provenance }
      : null,
  };
}

/** The date and address Lou reads from the text or voicemail a task is made from, when the workspace has that on. */
export function useTaskSuggestions(
  source: { conversationId?: string; message?: { id: string; body: string }; voicemailCallId?: string },
  onSuggest: (suggestion: TaskSuggestion) => void,
) {
  const companyId = useCompanyId();
  const settings = useAiSettings().data;
  const suggested = useRef<TaskSuggestion | null>(null);
  const asked = useRef(false);
  const apply = useRef(onSuggest);
  apply.current = onSuggest;
  const zone = useRef<string>(undefined);
  zone.current = useTaskClock().timeZone;
  const { conversationId, message, voicemailCallId } = source;
  const text = message?.body.trim();

  useEffect(() => {
    if (!settings || asked.current) return;
    const wants = { due: settings.enrich_task_due, address: settings.enrich_task_address };
    let pending: Promise<TaskEnrichment> | undefined;
    if (voicemailCallId && wants.address) {
      pending = enrichTaskFromVoicemail(companyId, voicemailCallId);
    } else if (message && text && conversationId && (wants.address || wants.due)) {
      pending = enrichTaskFromMessage(companyId, { message_id: message.id, conversation_id: conversationId, text });
    }
    if (!pending) return;

    asked.current = true;
    let closed = false;
    const wait = new Promise((resolve) => { setTimeout(resolve, APPLY_DELAY_MS); });
    void Promise.all([pending, wait]).then(([found]) => {
      if (closed || found.enrichment_disabled) return;
      suggested.current = readSuggestion(found, wants, zone.current);
      apply.current(suggested.current);
    });
    return () => {
      closed = true;
    };
  }, [settings, companyId, conversationId, message, text, voicemailCallId]);

  /** Tells the workspace's AI record whether the suggestion was kept (#431). Only a created task says anything. */
  const report = (made: { due: TaskDue | null; address: string }) => {
    const { due = null, address = null } = suggested.current ?? {};
    const outcome = enrichmentOutcome({
      suggestedAddress: address !== null,
      suggestedDue: due !== null,
      addressEdited: made.address !== "" && made.address !== address?.line,
      addressCleared: made.address === "",
      dueEdited: made.due !== null && !sameDue(made.due, due),
      dueCleared: made.due === null,
    });
    if (outcome) reportAiOutcome(companyId, "enrich", outcome);
  };

  return { report };
}
