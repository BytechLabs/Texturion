"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import { useSendingKeys, useSendMessage } from "@/lib/api/messages";
import { useActiveCompany } from "@/lib/company/provider";
import {
  clearSendAttempt,
  loadUnsentTexts,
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
    return watchUnsentTexts(conversationId, () => setState((before) => {
      const texts = loadUnsentTexts(userId, conversationId);
      const added = texts.find((text) => before.texts.every(({ key }) => key !== text.key));
      return { texts, justFailed: added?.key ?? before.justFailed };
    }));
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
  const justFailedRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (justFailed) justFailedRef.current?.scrollIntoView({ block: "nearest" });
  }, [justFailed]);

  return (
    <ul className="mx-auto flex w-full max-w-[42rem] flex-col items-end gap-2 pt-2">
      {texts.map((text) => (
        <li
          key={text.key}
          ref={text.key === justFailed ? justFailedRef : undefined}
          className="flex max-w-[82%] flex-col items-end gap-1 md:max-w-[min(85%,34rem)]"
        >
          <div
            className={cn(
              "max-w-full whitespace-pre-wrap break-words rounded-[18px] px-3.5 py-2.5 text-[16px] leading-[1.45] md:text-[14px]",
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
          {sending.includes(text.key) ? (
            <span role="status" className="px-1 text-[13px] text-app-muted">{t("thread.deliverySending")}</span>
          ) : (
            <div className="flex flex-wrap items-center justify-end gap-1.5 px-1 text-[13px] text-app-clay">
              <span role={text.key === justFailed ? "alert" : "status"}>{text.reason ?? t("thread.outboxNotSent")}</span>
              {canSend && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="text-app-ink"
                  onClick={() => send.mutate({
                    body: text.body,
                    media: text.media.map(({ content_type, base64 }) => ({ content_type, base64 })),
                    idempotencyKey: text.key,
                    draftSignature: text.signature,
                    templateId: text.templateId,
                    templateEdited: text.templateEdited,
                  })}
                >
                  {t("thread.sendAgain")}
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="text-app-ink"
                onClick={() => clearSendAttempt(userId, conversationId, text.key)}
              >
                {t("common.delete")}
              </Button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
