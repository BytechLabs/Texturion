"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { toast } from "sonner";

import { mmsMediaKind } from "@loonext/shared";
import type { ScheduledMessageStatus } from "@loonext/shared";

import { undoableToast } from "@/components/ui/optimistic-undo";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";

import { apiFetch } from "./client";
import type { ApiError } from "./error";
import { keys } from "./keys";
import type { OutboundMedia } from "./messages";
import type { TaskDetail, TextOffer } from "./types";
import { attachmentLabel, sharedMediaKind } from "@/lib/attachments/media-label";
import { useCompanyId } from "@/lib/company/provider";

/**
 * #233 — the texts that have not gone yet.
 *
 * A scheduled message is deliberately NOT a `messages` row (see the migration
 * header), so it has its own cache key and never touches the thread cache. That
 * separation is the point: nothing that reads messages can accidentally show an
 * unsent one as sent.
 */
export interface ScheduledMessage {
  id: string;
  conversation_id: string;
  body: string;
  send_at: string;
  clock_timezone: string;
  clock_source: "contact" | "area_code" | "company";
  status: ScheduledMessageStatus;
  /** Why it is not going, in words. Null while it is simply waiting. */
  held_reason: string | null;
  /**
   * #228: the same reason as a catalogue key, so it can be read in the
   * reader's language. Null on rows written before 2026-08-17 — render it
   * through `scheduledHoldText`, which falls back to `held_reason`.
   */
  held_reason_key: string | null;
  held_at: string | null;
  /** D317: nobody has said that it may go. Absent from an older server. */
  needs_yes?: boolean;
  expires_at: string;
  sent_message_id: string | null;
  created_by: string;
  created_at: string;
  /** What goes with the words. Absent from an older server. */
  media?: readonly { content_type: string; size_bytes: number }[];
  /**
   * #722: what this member may do to it in its state (`edit`, `cancel`), from
   * the shared machine. Absent from an older server, which allowed both.
   */
  allowed_actions?: readonly string[];
  /**
   * Who it is going to, embedded by the list route.
   *
   * The thread strip does not need this — the customer's name is already in
   * the header above it — but the workspace view is a list of texts to
   * DIFFERENT people, and a list of bodies with no names is the surprise #233
   * asks us to prevent rather than the answer to it.
   */
  conversations?: {
    contacts: { name: string | null; phone_e164: string } | null;
  } | null;
}

export interface QuietHoursConfirmation {
  sendAt: string;
  localHour: number | null;
}

export function scheduledQuietHour(error: ApiError): number | null {
  const rawHour = error.messageVars?.hour;
  if (rawHour === undefined || !/^\d{1,2}$/.test(rawHour)) return null;
  const hour = Number(rawHour);
  return hour <= 23 ? hour : null;
}

/** "2 photos", or null when the text is only words. */
export function scheduledMediaLabel(row: ScheduledMessage, t: Translate): string | null {
  const kinds = (row.media ?? []).map((file) => mmsMediaKind(file.content_type));
  return kinds.length === 0 ? null : attachmentLabel(sharedMediaKind(kinds), kinds.length, t);
}

/** The customer's name, their number, or an honest fallback. */
export function scheduledRecipient(row: ScheduledMessage): string {
  const contact = row.conversations?.contacts;
  if (!contact) return "This conversation";
  const name = contact.name?.trim();
  return name && name !== "" ? name : formatE164(contact.phone_e164);
}

/** "(416) 555-0134" for NANP, otherwise the number as stored. */
function formatE164(e164: string): string {
  const digits = e164.replaceAll(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) {
    return `(${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  }
  return e164;
}

export const scheduledKeys = {
  all: (companyId: string) => [companyId, "scheduled-messages"] as const,
  lists: (companyId: string) => [...scheduledKeys.all(companyId), "list"] as const,
  list: (companyId: string, lineId?: string) =>
    [...scheduledKeys.lists(companyId), ...(lineId ? [lineId] : [])] as const,
  thread: (companyId: string, conversationId: string) =>
    [...scheduledKeys.all(companyId), "thread", conversationId] as const,
};

/**
 * What is queued, for one thread or for the whole workspace.
 *
 * Live rows only. The finished ones are history, and a composer that had to
 * scroll past last month's sent messages to show what is coming would be
 * showing the wrong thing.
 */
export function useScheduledMessages(conversationId?: string, lineId?: string) {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: conversationId
      ? scheduledKeys.thread(companyId, conversationId)
      : scheduledKeys.list(companyId, lineId),
    queryFn: () =>
      apiFetch<{ scheduled_messages: ScheduledMessage[] }>(
        conversationId
          ? `/v1/scheduled-messages?conversation_id=${conversationId}`
          : "/v1/scheduled-messages",
        { companyId, searchParams: { phone_number_id: lineId } },
      ),
    select: (data) => data.scheduled_messages,
  });
}

export interface ScheduleInput {
  conversationId: string;
  body: string;
  idempotencyKey?: string;
  /** The instant, absolute. The picker resolves the wall clock. */
  sendAt: string;
  /**
   * Set once the person has seen the quiet-hours warning and chosen to go
   * ahead. Mirrors compose's flag — #225 ask 2 is warned, never blocked.
   */
  quietHoursConfirmed?: boolean;
  media?: OutboundMedia[];
}

export function useScheduleMessage() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ScheduleInput) =>
      apiFetch<{ scheduled_message: ScheduledMessage }>(
        "/v1/scheduled-messages",
        {
          method: "POST",
          companyId,
          idempotencyKey: input.idempotencyKey,
          body: {
            conversation_id: input.conversationId,
            body: input.body,
            send_at: input.sendAt,
            ...(input.quietHoursConfirmed
              ? { quiet_hours_confirmed: true }
              : {}),
            ...(input.media?.length ? { media: input.media } : {}),
          },
        },
      ),
    onSuccess: () => {
      // The workspace key prefixes every thread's, so this one call covers both.
      void queryClient.invalidateQueries({
        queryKey: scheduledKeys.all(companyId),
      });
    },
  });
}

/** What can be changed about a waiting text. `send_now` goes by the server's clock. */
export interface ScheduledTextPatch {
  body?: string;
  send_at?: string;
  send_now?: true;
  quiet_hours_confirmed?: boolean;
}

export function useUpdateScheduledMessage() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: ScheduledTextPatch & { id: string }) => apiFetch<{ scheduled_message: ScheduledMessage }>(`/v1/scheduled-messages/${id}`, {
      method: "PATCH",
      companyId,
      body,
    }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: scheduledKeys.all(companyId) });
    },
  });
}

/** Writes the text with a visit's new time again, for a customer who still expects somebody earlier (D313). */
export function useOfferLateText() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (taskId: string) => apiFetch<{ offers: TextOffer[] }>(`/v1/tasks/${taskId}/late-text`, { method: "POST", companyId }),
    // With nothing to offer somebody has told them in the meantime, and the task says so.
    onSettled: () => refreshOffers(queryClient, companyId),
  });
}

/** Send: lets offered texts go. The ones left out go nowhere. `sent` misses what a teammate settled first. */
export function useSendOfferedTexts() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ texts, drop }: { texts: { id: string; body?: string; task_id?: string | null }[]; drop: string[] }) => {
      const answer = await apiFetch<{ sent: { id: string; sends_at: string | null }[] }>("/v1/scheduled-messages/send", {
        method: "POST", companyId, body: { texts: texts.map(({ id, body }) => ({ id, body })) },
      });
      // The others are on their way by now, so this failing leaves these waiting and says nothing.
      if (drop.length > 0) await dropOffers(companyId, drop).catch(() => undefined);
      return answer;
    },
    // A task says at once that they are being told, and not only when it is read again.
    onSuccess: ({ sent }, { texts }) => {
      for (const { id, task_id } of texts) {
        if (!task_id || !sent.some((text) => text.id === id)) continue;
        queryClient.setQueryData<TaskDetail>(keys.tasks.detail(companyId, task_id), (task) =>
          task?.on_my_way ? { ...task, on_my_way: { ...task.on_my_way, sending: true } } : task);
      }
    },
    onSettled: () => refreshOffers(queryClient, companyId),
  });
}

/** Don't send. */
export function useDropOfferedTexts() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => dropOffers(companyId, ids),
    onSettled: () => refreshOffers(queryClient, companyId),
  });
}

const dropOffers = (companyId: string, ids: string[]) =>
  apiFetch<undefined>("/v1/scheduled-messages/drop", { method: "POST", companyId, body: { ids } });

/** For when the question about them is gone, however it was answered. */
export function useRefreshOffers() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useCallback(() => refreshOffers(queryClient, companyId), [queryClient, companyId]);
}

/** They wait in the conversation and on For you, which must stop saying so, and a task says what its customer expects. */
function refreshOffers(queryClient: QueryClient, companyId: string) {
  void queryClient.invalidateQueries({ queryKey: scheduledKeys.all(companyId) });
  void queryClient.invalidateQueries({ queryKey: keys.forYou(companyId) });
  void queryClient.invalidateQueries({ queryKey: keys.tasks.details(companyId) });
}

export function useCancelScheduledMessage() {
  const t = useT();
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: scheduledKeys.all(companyId) });
  const restore = useMutation({
    mutationFn: ({ id, canceled_at }: { id: string; canceled_at: string }) =>
      apiFetch(`/v1/scheduled-messages/${id}/restore`, {
        method: "POST",
        companyId,
        body: { canceled_at },
      }),
    onSuccess: () => { void refresh(); },
    onError: () => { toast.error(t("thread.scheduledRestoreFailed")); },
  });
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ canceled_at: string } | undefined>(`/v1/scheduled-messages/${id}`, {
        method: "DELETE",
        companyId,
        searchParams: { undo_receipt: 1 },
      }),
    onSuccess: (receipt, id) => {
      void refresh();
      const message = t("thread.scheduledCancelled");
      if (!receipt) {
        toast.success(message);
        return;
      }
      undoableToast({
        message,
        undoLabel: t("thread.undo"),
        onUndo: () => restore.mutate({ id, canceled_at: receipt.canceled_at }),
      });
    },
    onError: () => {
      // It still goes out, or already did, so show where it stands.
      void refresh();
      toast.error(t("thread.scheduledUpdateFailed"));
    },
  });
}

/** #722: whether the server lets this member take `action` on the text now. */
export function scheduledActionAllowed(row: ScheduledMessage, action: "edit" | "cancel"): boolean {
  return row.allowed_actions?.includes(action) ?? true;
}
