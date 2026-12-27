"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { undoableToast } from "@/components/ui/optimistic-undo";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useSendingKeys, useSendMessage } from "@/lib/api/messages";
import { useActiveCompany } from "@/lib/company/provider";
import {
  clearSendAttempt,
  loadUnsentTexts,
  putBackUnsentText,
  watchUnsentTexts,
} from "@/lib/messaging/composer-drafts";
import type { StoredSendAttempt } from "@/lib/messaging/composer-drafts";
import { cn } from "@/lib/utils";

import { FAILED_FILL } from "./message-bubble";

interface UnsentTextsState {
  texts: StoredSendAttempt[];
  /** The key of one that failed since the conversation was opened. */
  justFailed: string | undefined;
}

/**
 * The texts of one conversation that did not go out and are no longer in the
 * message box. `isShown` is false while the end of the conversation isn't loaded.
 */
export function useUnsentTexts(conversationId: string, isShown = true): UnsentTextsState {
  const { userId } = useActiveCompany();
  const [state, setState] = useState<UnsentTextsState>({ texts: [], justFailed: undefined });
  useEffect(() => {
    setState({ texts: loadUnsentTexts(userId, conversationId), justFailed: undefined });
    if (!isShown) return;
    return watchUnsentTexts(() => setState((before) => {
      const texts = loadUnsentTexts(userId, conversationId);
      const added = texts.find((text) => before.texts.every(({ key }) => key !== text.key));
      return { texts, justFailed: added?.key ?? before.justFailed };
    }), conversationId);
  }, [userId, conversationId, isShown]);
  return state;
}

/**
 * What did not go out, where it would have been said, as the phones show their
 * outbox (#234). Sending one again keeps its key, so a text that did arrive the
 * first time isn't sent twice.
 */
export function UnsentTexts({ conversationId, texts, justFailed, canSend }: UnsentTextsState & {
  conversationId: string;
  canSend: boolean;
}) {
  const t = useT();
  const { userId } = useActiveCompany();
  const send = useSendMessage(conversationId);
  const sending = useSendingKeys(conversationId);

  // Shown here instead of a notice, so it has to be in view.
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (justFailed) endRef.current?.scrollIntoView({ block: "nearest" });
  }, [justFailed]);

  const isSending = texts.some((text) => sending.includes(text.key));

  /** In the order they were written. Without a signal the rest would fail too, so they wait. */
  async function sendAgain() {
    for (const text of texts) {
      try {
        await send.mutateAsync({
          body: text.body,
          media: text.media.map(({ content_type, base64 }) => ({ content_type, base64 })),
          idempotencyKey: text.key,
          draftSignature: text.signature,
          templateId: text.templateId,
          templateEdited: text.templateEdited,
        });
      } catch (error) {
        if (!(error instanceof ApiError)) return;
      }
    }
  }

  function remove(text: StoredSendAttempt) {
    const place = texts.indexOf(text);
    clearSendAttempt(userId, conversationId, text.key);
    undoableToast({
      message: t("thread.unsentDeleted"),
      undoLabel: t("thread.undo"),
      onUndo: () => putBackUnsentText(userId, conversationId, text, place),
    });
  }

  return (
    <div className="mx-auto flex w-full max-w-[42rem] flex-col items-end gap-1.5 pt-2">
      <ul className="flex w-full flex-col items-end gap-2">
        {texts.map((text) => (
          <li key={text.key} className="flex max-w-[92%] flex-col items-end gap-1 md:max-w-[min(90%,37rem)]">
            <div className="flex max-w-full items-center gap-1">
              {!isSending && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="text-app-muted"
                  aria-label={t("thread.deleteUnsent", { body: text.body.trim() || t("thread.oneAttachment") })}
                  title={t("common.delete")}
                  onClick={() => remove(text)}
                >
                  <X aria-hidden />
                </Button>
              )}
              <div
                className={cn(
                  "min-w-0 whitespace-pre-wrap break-words rounded-[18px] px-3.5 py-2.5 text-[16px] leading-[1.45] md:text-[14px]",
                  FAILED_FILL,
                )}
              >
                {text.body}
                {text.media.length > 0 && (
                  <span className={cn("block", text.body.trim() !== "" && "text-[13px] text-app-muted")}>
                    {text.media.length === 1
                      ? t("thread.oneAttachment")
                      : t("thread.manyAttachments", { count: text.media.length })}
                  </span>
                )}
              </div>
            </div>
            {!isSending && text.reason && (
              <span className="px-1 text-right text-[13px] text-app-clay">{text.reason}</span>
            )}
          </li>
        ))}
      </ul>
      <div ref={endRef} className="flex min-h-8 items-center gap-2 px-1 text-[13px]">
        {isSending ? (
          <span role="status" className="text-app-muted">{t("thread.deliverySending")}</span>
        ) : (
          <>
            <span role={justFailed ? "alert" : "status"} className="text-app-clay">{t("thread.outboxNotSent")}</span>
            {canSend && (
              <Button type="button" variant="outline" size="sm" className="text-app-ink" onClick={() => void sendAgain()}>
                {t("thread.sendAgain")}
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
