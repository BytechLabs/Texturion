"use client";

import { Copy, Pencil, Trash2 } from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import type { RecordAction } from "@/lib/record-actions/types";
import { RecordHoverMenu, RecordPressMenu } from "@/components/ui/record-menu";
import { undoableToast } from "@/components/ui/optimistic-undo";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { arrivedKeys, useMessages, useSendingKeys, useSendMessage } from "@/lib/api/messages";
import { useActiveCompany } from "@/lib/company/provider";
import {
  filesOfUnsavedNote,
  loadUnansweredTexts,
  markTextFailed,
  putBackUnansweredText,
  removeUnansweredText,
  restoreComposerDraft,
  watchUnsentTexts,
} from "@/lib/messaging/composer-drafts";
import type { UnansweredText } from "@/lib/messaging/composer-drafts";
import { cn } from "@/lib/utils";

import { useSaveNote } from "./use-save-note";
import { FAILED_FILL, SENDING_FILL } from "./message-bubble";

interface UnsentTextsState {
  texts: readonly UnansweredText[];
  /** The key of one that failed since the conversation was opened. */
  justFailed: string | undefined;
}

/** The newest text or note in the conversation that this person wrote. */
function useNewestOwn(conversationId: string): string | undefined {
  const { userId } = useActiveCompany();
  return useMessages(conversationId).data?.pages
    .flatMap((page) => page.data)
    .find((message) => message.direction !== "inbound" && message.sent_by_user_id === userId)?.id;
}

/** The server puts a text in the conversation before it answers, and then it stands there itself. */
function useIsInConversation(newest: string | undefined, sendingKey: string | undefined): boolean {
  const [start, setStart] = useState({ sendingKey, newest });
  if (start.sendingKey !== sendingKey) setStart({ sendingKey, newest });
  return sendingKey !== undefined && start.sendingKey === sendingKey && start.newest !== newest;
}

/**
 * The texts of one conversation that are on their way or did not go out.
 * `isShown` is false while the end of the conversation isn't loaded.
 */
export function useUnsentTexts(conversationId: string, isShown = true): UnsentTextsState {
  const { userId, companyId } = useActiveCompany();
  const sending = useSendingKeys(conversationId);
  const newest = useNewestOwn(conversationId);
  const [state, setState] = useState<UnsentTextsState>({ texts: [], justFailed: undefined });
  const sendingRef = useRef(sending);
  sendingRef.current = sending;
  useEffect(() => {
    setState({ texts: loadUnansweredTexts(userId, conversationId), justFailed: undefined });
    if (!isShown) return;
    return watchUnsentTexts(() => setState((before) => {
      const texts = loadUnansweredTexts(userId, conversationId);
      const failed = texts.find((text) => text.failed && before.texts.every(({ key, failed: known }) => key !== text.key || !known));
      return { texts, justFailed: failed?.key ?? before.justFailed };
    }), conversationId);
  }, [userId, conversationId, isShown]);

  // The page can close, or the connection drop, before the answer comes, so only
  // the server knows. It is asked before one is called failed, and again when a
  // new one of theirs shows up or the connection is back.
  useEffect(() => {
    let isOpen = true;
    const ask = async () => {
      const unknown = loadUnansweredTexts(userId, conversationId).filter(({ key }) => !sendingRef.current.includes(key));
      if (unknown.length === 0) return;
      const arrived = await arrivedKeys(companyId, conversationId, unknown.map(({ key }) => key));
      if (!isOpen) return;
      for (const { key, failed } of unknown) {
        if (arrived.includes(key)) removeUnansweredText(userId, conversationId, key);
        else if (!failed && !sendingRef.current.includes(key)) markTextFailed(userId, conversationId, key);
      }
    };
    void ask();
    const onOnline = () => { void ask(); };
    window.addEventListener("online", onOnline);
    return () => {
      isOpen = false;
      window.removeEventListener("online", onOnline);
    };
  }, [userId, companyId, conversationId, newest]);

  const isInConversation = useIsInConversation(newest, sending[0]);
  return {
    ...state,
    texts: state.texts.filter((text) => !(isInConversation && text.key === sending[0])),
  };
}

/**
 * A text from the moment it is sent, where it is said, as the phones show their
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
  const sendingKeys = useSendingKeys(conversationId);
  // Those that go out again with one press, also while they wait for the one before.
  const [again, setAgain] = useState<string[]>([]);
  const isSending = (text: UnansweredText) => !text.failed || sendingKeys.includes(text.key) || again.includes(text.key);
  const sending = texts.filter(isSending);
  const failed = texts.filter((text) => !isSending(text));
  const saveNote = useSaveNote(conversationId);

  // It has to be in view: it replaces a notice.
  const failedRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (justFailed) failedRef.current?.scrollIntoView({ block: "nearest" });
  }, [justFailed]);
  const sendingRef = useRef<HTMLDivElement>(null);
  const lastSending = sending.at(-1)?.key;
  useEffect(() => {
    if (lastSending) sendingRef.current?.scrollIntoView({ block: "nearest" });
  }, [lastSending]);

  /** In the order they were written. Without a signal the rest would fail too, so they wait. */
  async function sendAgain(these: readonly UnansweredText[]) {
    setAgain((keys) => [...keys, ...these.map((text) => text.key)]);
    for (const text of these) {
      try {
        await send.mutateAsync({
          body: text.body,
          media: text.media.map(({ content_type, base64 }) => ({ content_type, base64 })),
          idempotencyKey: text.key,
          templateId: text.templateId,
          templateEdited: text.templateEdited,
        });
      } catch (error) {
        if (!(error instanceof ApiError)) break;
      }
      setAgain((keys) => keys.filter((key) => key !== text.key));
    }
    setAgain((keys) => keys.filter((key) => these.every((text) => text.key !== key)));
  }

  async function saveAgain(notes: readonly UnansweredText[]) {
    setAgain((keys) => [...keys, ...notes.map((note) => note.key)]);
    for (const note of notes) {
      await saveNote(note);
      setAgain((keys) => keys.filter((key) => key !== note.key));
    }
  }

  /** Back into the box, unless something else is being written there. */
  function edit(text: UnansweredText) {
    const files = filesOfUnsavedNote(text.key);
    if (!restoreComposerDraft(conversationId, text.body, text.note ? "note" : "sms", { ...text.note, files })) {
      toast.info(t("thread.finishCurrentDraft"));
      return;
    }
    removeUnansweredText(userId, conversationId, text.key);
    if (text.note && files.length < text.note.fileCount) toast.info(t("thread.noteFilesGone"));
  }

  function remove(text: UnansweredText) {
    const place = loadUnansweredTexts(userId, conversationId).findIndex(({ key }) => key === text.key);
    removeUnansweredText(userId, conversationId, text.key);
    undoableToast({
      message: t(text.note ? "thread.unsavedNoteDeleted" : "thread.unsentDeleted"),
      undoLabel: t("thread.undo"),
      onUndo: () => putBackUnansweredText(userId, conversationId, text, place),
    });
  }

  // What any text has, as far as it makes sense for one that never left.
  const actionsFor = (text: UnansweredText): RecordAction[] => [
    {
      id: "copy-text",
      label: t("thread.copyText"),
      icon: Copy,
      group: "primary",
      allowed: text.body.trim() !== "",
      onSelect: async () => {
        try {
          await navigator.clipboard.writeText(text.body);
          toast.success(t("thread.copied"));
        } catch {
          toast.error(t("thread.copyFailed"));
        }
      },
    },
    {
      id: "edit",
      label: t("thread.editFailedDraft"),
      icon: Pencil,
      group: "primary",
      // A text's photos can't go back into the box, so it is sent again or deleted.
      allowed: text.note !== undefined || (canSend && text.media.length === 0),
      afterClose: true,
      onSelect: () => edit(text),
    },
    {
      id: "delete",
      label: t("common.delete"),
      icon: Trash2,
      group: "danger",
      allowed: true,
      destructive: true,
      onSelect: () => remove(text),
    },
  ];

  const bubble = (text: UnansweredText, isFailed: boolean) => {
    const files = text.note?.fileCount ?? text.media.length;
    return (
      <div
        className={cn(
          "whitespace-pre-wrap break-words rounded-[18px] px-3.5 py-2.5 text-[16px] leading-[1.45] md:text-[14px]",
          "group-data-[state=open]/message:ring-2 group-data-[state=open]/message:ring-app-ink/40",
          text.note
            ? ["w-full bg-app-note text-app-note-ink", isFailed ? "border-2 border-dashed border-destructive/60" : "opacity-60"]
            : ["max-w-[82%] md:max-w-[min(85%,34rem)]", isFailed ? FAILED_FILL : SENDING_FILL],
        )}
      >
        {text.body}
        {files > 0 && (
          <span className={cn("block", text.body.trim() !== "" && "text-[13px] opacity-75")}>
            {files === 1 ? t("thread.oneAttachment") : t("thread.manyAttachments", { count: files })}
          </span>
        )}
      </div>
    );
  };

  /** What failed, with one button for all of it. A note never shares it with a text to the customer. */
  const failures = (these: UnansweredText[], state: string, button: React.ReactNode) => {
    const hasNew = these.some((text) => text.key === justFailed);
    // One that says why stands in the place of "Not sent", which would only repeat it.
    const onlyReason = these.length === 1 ? these[0].reason : undefined;
    return (
      <>
        <ul className="flex w-full flex-col items-end gap-2">
          {these.map((text) => (
            <li key={text.key} className="flex w-full flex-col items-end gap-1">
              <RecordPressMenu actions={actionsFor(text)}>
                <div className="group/message flex w-full flex-row-reverse items-center gap-0.5">
                  {bubble(text, true)}
                  <RecordHoverMenu actions={actionsFor(text)} label={t("thread.moreActions")} />
                </div>
              </RecordPressMenu>
              {text.reason && !onlyReason && (
                <span className="px-1 text-right text-[13px] text-app-clay">{text.reason}</span>
              )}
            </li>
          ))}
        </ul>
        <div ref={hasNew ? failedRef : undefined} className="[&:not(:last-child)]:mb-2 flex min-h-8 items-center justify-end gap-2 px-1 text-[13px]">
          <span role={hasNew ? "alert" : "status"} className="min-w-0 text-right text-app-clay">{onlyReason ?? state}</span>
          {button}
        </div>
      </>
    );
  };

  const failedTexts = failed.filter((text) => !text.note);
  const refusedNotes = failed.filter((text) => text.note && text.refused);
  const failedNotes = failed.filter((text) => text.note && !text.refused);
  const onTheirWay = [
    { texts: sending.filter((text) => !text.note), state: t("thread.deliverySending") },
    { texts: sending.filter((text) => text.note), state: t("common.saving") },
  ].filter((group) => group.texts.length > 0);
  return (
    <div className="mx-auto flex w-full max-w-[42rem] flex-col items-end gap-1.5 pt-2">
      {failedTexts.length > 0 && failures(failedTexts, t("thread.outboxNotSent"),
        canSend && (
          <Button type="button" variant="outline" size="sm" className="shrink-0 text-app-ink" onClick={() => void sendAgain(failedTexts)}>
            {t("thread.sendAgain")}
          </Button>
        ))}
      {failedNotes.length > 0 && failures(failedNotes, t("thread.noteNotSaved"),
        <Button type="button" variant="outline" size="sm" className="shrink-0 text-app-ink" onClick={() => void saveAgain(failedNotes)}>
          {t("thread.noteSaveAgain")}
        </Button>)}
      {refusedNotes.map((note) => (
        <Fragment key={note.key}>
          {failures([note], t("thread.noteNotSaved"),
            <Button type="button" variant="outline" size="sm" className="shrink-0 text-app-ink" onClick={() => edit(note)}>
              {t("thread.editFailedDraft")}
            </Button>)}
        </Fragment>
      ))}
      {onTheirWay.map(({ texts: these, state }, index) => (
        <Fragment key={state}>
          <ul className="flex w-full flex-col items-end gap-2">
            {these.map((text) => (
              // As wide as beside the menu button it gets once it is saved or fails.
              <li key={text.key} className={cn("flex w-full flex-col items-end", text.note && "[@media(hover:hover)]:pl-[26px]")}>{bubble(text, false)}</li>
            ))}
          </ul>
          <div ref={index === onTheirWay.length - 1 ? sendingRef : undefined} role="status" className="[&:not(:last-child)]:mb-2 flex min-h-8 items-center px-1 text-[13px] text-app-muted">
            {state}
          </div>
        </Fragment>
      ))}
    </div>
  );
}
