import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { toast } from "sonner";

import { useT } from "@/i18n/provider";
import { useCompanyId } from "@/lib/company/provider";
import {
  clearDraft,
  clearFailedSend,
  loadDraft,
  NEW_CONVERSATION_DRAFT,
  saveFailedSend,
} from "@/lib/messaging/composer-drafts";

import { threadUpsertMessages } from './cache';
import type { ThreadData } from './cache';
import { apiFetch } from "./client";
import { ApiError } from "./error";
import { keys } from "./keys";
import type { OutboundMedia } from "./messages";
import { scheduledKeys } from "./scheduled-messages";
import type { ComposeResult } from "./types";

/**
 * POST /v1/conversations — outbound-first compose (SPEC §5/§7, G5):
 * exactly one of contact_id | phone_e164; consent is attested implicitly
 * server-side now (the visible checkbox was removed), so no consent flag is
 * sent. quiet_hours_confirmed only after the user confirms the G5 dialog (the
 * API answers 409 `quiet_hours_confirmation_required` when it's needed).
 */
export interface ComposeInput {
  contact_id?: string;
  phone_e164?: string;
  contact_phone_e164?: string;
  phone_number_id: string;
  body: string;
  quiet_hours_confirmed?: boolean;
  /** #12 outbound MMS — ≤3 jpeg/png/gif items, ≤1 MB each (§7). */
  media?: OutboundMedia[];
  /**
   * Supplied by the caller so a RETRY of the same message can reuse it. Minted
   * per attempt, a compose whose response was lost sent the customer their
   * FIRST-EVER text from this business twice — and billed twice.
   */
  idempotencyKey?: string;
  /** Everything that makes it this message, so the key above is kept for sending it again. */
  signature?: string;
  /** #475: the saved reply this message was built from, if any. */
  template_id?: string;
  /** Send it then rather than now. */
  send_at?: string;
  /** #274: whether the words changed after it was inserted. */
  template_edited?: boolean;
}

/**
 * The answer is handled here, because it can come after the screen has been
 * left. Only the question about a late hour is the screen's own.
 */
export function useStartConversation() {
  const t = useT();
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  const isOpen = useRef(false);
  useEffect(() => {
    isOpen.current = true;
    return () => { isOpen.current = false; };
  }, []);
  return useMutation({
    mutationFn: ({ idempotencyKey, signature: _, ...input }: ComposeInput) =>
      apiFetch<ComposeResult>("/v1/conversations", {
        method: "POST",
        companyId,
        idempotencyKey: idempotencyKey ?? crypto.randomUUID(),
        body: input,
      }),
    onError: (error, { idempotencyKey, signature, send_at }) => {
      if (signature && idempotencyKey) {
        saveFailedSend(NEW_CONVERSATION_DRAFT, { signature, key: idempotencyKey });
      }
      const asksFirst = error instanceof ApiError && error.code === "quiet_hours_confirmation_required";
      if (asksFirst && isOpen.current) return;
      toast.error(
        error instanceof ApiError && !asksFirst
          ? error.message
          : t(send_at ? "thread.scheduleFailed" : "inbox.composeSendFailed"),
      );
    },
    onSuccess: ({ conversation, message }, { body }) => {
      clearFailedSend(NEW_CONVERSATION_DRAFT);
      // Leaving the screen kept the words. Anything written since is another text.
      if (loadDraft(NEW_CONVERSATION_DRAFT) === body) clearDraft(NEW_CONVERSATION_DRAFT);
      // Seed the thread so navigating into /inbox/[id] renders instantly.
      if (message) {
        queryClient.setQueryData<ThreadData>(
          keys.thread(companyId, conversation.id),
          (thread) =>
            threadUpsertMessages(thread, [
              { ...message, attachments: message.attachments ?? [] },
            ]),
        );
      } else {
        void queryClient.invalidateQueries({ queryKey: scheduledKeys.all(companyId) });
      }
      // The list needs the contact/tags embed the compose response doesn't
      // carry — one targeted refetch of active lists, then realtime keeps up.
      void queryClient.invalidateQueries({
        queryKey: keys.conversations.lists(companyId),
        refetchType: "active",
      });
      void queryClient.invalidateQueries({
        queryKey: keys.conversations.detail(companyId, conversation.id),
        refetchType: "active",
      });
    },
  });
}
