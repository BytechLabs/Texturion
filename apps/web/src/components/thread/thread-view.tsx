"use client";

import { roleHasCapability } from "@loonext/shared";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { ContactPanel } from "@/components/contact-panel/contact-panel";
import { PanelResizeHandle, usePanelWidth } from "@/components/thread/panel-width";
import { SpamSuspectedBanner } from "@/components/thread/spam-suspected-banner";
import { Button } from "@/components/ui/button";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import { useT } from "@/i18n/provider";
import { findListRow } from "@/lib/api/cache";
import { useBlockedSenders } from "@/lib/api/blocked-senders";
import { useCompany } from "@/lib/api/companies";
import { useActiveCompany,useCompanyId } from "@/lib/company/provider";
import { useMe } from "@/lib/api/me";
import { useConversationPresence } from "@/lib/realtime/presence";
import { PresenceStrip } from "@/components/thread/presence-strip";
import { useContact } from "@/lib/api/contacts";
import {
  readCoveredThrough,
  useConversation,
  useMarkConversationRead,
} from "@/lib/api/conversations";
import { ApiError } from "@/lib/api/error";
import { useAttachmentGallery } from "@/lib/api/gallery";
import { flattenPages } from "@/lib/api/pagination";
import { useMessages } from "@/lib/api/messages";
import { useScheduledMessages } from "@/lib/api/scheduled-messages";
import type { ScheduledMessage } from "@/lib/api/scheduled-messages";
import type {
  ConversationDetail,
  ConversationListItem,
  Message,
} from "@/lib/api/types";
import { useUsage } from "@/lib/api/usage";
import { contactDisplayName, formatPhone } from "@/lib/format/phone";
import { restoreComposerDraft } from "@/lib/messaging/composer-drafts";
import { useDocumentTitle } from "@/lib/push/document-title";
import {
  inboxHref,
  THREAD_ASK_PARAM,
  THREAD_ASK_TASK_PARAM,
  THREAD_CALL_PARAM,
  THREAD_FIND_PARAM,
  THREAD_MESSAGE_PARAM,
  THREAD_PANEL_PARAM,
  THREAD_TASK_PARAM,
} from "@/lib/inbox/thread-href";
import { updateSearch } from "@/lib/url/search-state";
import { useIsBelowMd } from "@/lib/use-is-below-md";
import { useHasPanelBeside } from "@/lib/use-is-xl";
import { cn } from "@/lib/utils";
import { uuidOrNull } from "@/lib/uuid";
import { useAskedNow } from "@/components/tasks/ask-to-text";
import { RunningLateDialog } from "@/components/tasks/running-late-dialog";
import { TaskDetailPanel } from "@/components/tasks/task-detail-panel";
import { LoadError } from "@/components/ui/load-error";

import { AttachmentsGallery } from "./attachments-gallery";
import {
  destinationCountry,
  selectComposerBanner,
  usSendApproved,
  usSuspended,
  usTextingOff,
} from "./composer-banner";
import { History } from "./history";
import { ComposerBannerCard } from "./composer-banners";
import { Composer } from "./composer";
import { AlertBanner } from "./alert-banner";
import { ScheduledStrip } from "./scheduled-strip";
import { MessageList } from "./message-list";
import { MessagePhoneActions } from "./message-phone-actions";
import { ThreadHeader } from "./thread-header";
import { ThreadFindBar } from "./thread-find-bar";
import { ThreadBodySkeleton, ThreadSkeleton } from "./thread-skeleton";
import { useCatchUp } from "./use-catch-up";
import { useMoney } from "./use-money";
import { useWork } from "./use-work";
import { UnsentTexts, useUnsentTexts } from "./unsent-texts";
import { WorkBar } from "./work-bar";
import { WorkPanel } from "./work-panel";

/** What is open beside the conversation, or over it on a phone (D245). */
type PanelView = "work" | "history" | "details";

function panelView(value: string | null): PanelView | null {
  return value === "work" || value === "history" || value === "details" ? value : null;
}

/** A new history entry, so Back closes it again. */
function showPanel(view: PanelView | null, mode: "push" | "replace" = "push") {
  updateSearch((params) => {
    if (view) params.set(THREAD_PANEL_PARAM, view);
    else params.delete(THREAD_PANEL_PARAM);
  }, mode);
}

function closeThreadTask() {
  updateSearch((params) => params.delete(THREAD_TASK_PARAM));
}

function forgetAsk() {
  updateSearch((params) => {
    params.delete(THREAD_ASK_PARAM);
    params.delete(THREAD_ASK_TASK_PARAM);
  });
}

// Back to the plain thread: the anchor is dropped and the newest page loads.
function jumpToLatest() {
  updateSearch((params) => {
    params.delete(THREAD_MESSAGE_PARAM);
    params.delete(THREAD_CALL_PARAM);
  });
}

/** The newest loaded message that `userId` did not send, newest page first. */
function newestNotSentBy(
  pages: readonly { data: Message[] }[] | undefined,
  userId: string,
): Message | undefined {
  for (const page of pages ?? []) {
    const message = page.data.find((m) => m.sent_by_user_id !== userId);
    if (message) return message;
  }
  return undefined;
}

// G4: the server counts a thread unread when the newest message the member did not send is newer than their last read.
function readIsCurrent({
  row,
  newestIsMine,
  otherAt,
  otherFromCustomer,
  coveredThrough,
}: {
  row: ConversationListItem | undefined;
  newestIsMine: boolean;
  otherAt: string | null;
  otherFromCustomer: boolean;
  coveredThrough: string | undefined;
}): boolean {
  if (row?.unread !== false) return false;
  const covered =
    otherAt !== null &&
    coveredThrough !== undefined &&
    Date.parse(otherAt) <= Date.parse(coveredThrough);
  if (!newestIsMine) return covered;
  // Realtime flags a row unread for a customer's message only, so a teammate's or an automated one needs this tab's read.
  return otherAt === null || otherFromCustomer || covered;
}

/**
 * One conversation (G5, D245): who it is with, the line that says what needs
 * somebody now, what was said, and the box to answer in. The money, the tasks,
 * the notes and the rest are beside it on a computer; on a phone that line
 * opens them over it. While the detail loads, the inbox row already in cache
 * draws the header; without one, a skeleton. not_found and network errors are
 * distinct, designed states.
 */
export function ThreadView({ conversationId }: { conversationId: string }) {
  const t = useT();
  const searchParams = useSearchParams();
  const backHref = inboxHref({ listQuery: searchParams.toString() });
  const queryClient = useQueryClient();
  const companyId = useCompanyId();
  const detail = useConversation(conversationId);
  const hasThread = detail.data !== undefined;

  useEffect(() => {
    if (!hasThread || !navigator.serviceWorker) return;
    void navigator.serviceWorker.ready
      .then((registration) => {
        registration.active?.postMessage({ type: "loonext:thread-opened", conversationId });
      })
      .catch(() => {});
  }, [conversationId, hasThread]);

  if (detail.isPending) {
    const row = findListRow(queryClient, companyId, conversationId);
    return row ? <ThreadPlaceholder row={row} backHref={backHref} /> : <ThreadSkeleton />;
  }

  // #299: a failed refetch keeps the open thread on screen; a conversation that is gone does not.
  const notFound =
    detail.isError &&
    detail.error instanceof ApiError &&
    detail.error.code === "not_found";
  if (detail.isLoadingError || notFound) {
    return (
      <LoadError
        variant="fill"
        className="h-full"
        message={notFound ? t("thread.conversationNotFound") : t("thread.conversationLoadFailed")}
        onRetry={() => void detail.refetch()}
        action={
          notFound ? (
            <Button asChild variant="outline" size="sm">
              <Link href={backHref}>{t("thread.backToInbox")}</Link>
            </Button>
          ) : undefined
        }
      />
    );
  }

  return <ThreadLoaded key={conversationId} conversation={detail.data} backHref={backHref} searchParams={searchParams} />;
}

// No composer, read or presence here: viewer level, opt-out and the clock come only from the detail (#106/#363).
function ThreadPlaceholder({ row, backHref }: { row: ConversationListItem; backHref: string }) {
  const t = useT();
  const name = contactDisplayName(row.contact);
  useDocumentTitle(name);

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col bg-app-thread" aria-busy>
      <header className="flex min-h-14 items-center gap-1.5 border-b border-app-line bg-app-paper py-1.5 pl-2 pr-2 md:pl-4">
        <Button
          asChild
          variant="ghost"
          size="icon-sm"
          className="md:hidden lg:group-data-[full-list=true]/inbox:inline-flex"
          aria-label={t("thread.backToInbox")}
        >
          <Link href={backHref}>
            <ArrowLeft className="size-4" strokeWidth={1.75} />
          </Link>
        </Button>
        <div className="min-w-0 flex-1">
          <p className="truncate px-1 text-[16px] font-bold leading-snug text-app-ink">
            {row.contact.name === null ? <CopyablePhoneNumber number={row.contact.phone_e164} /> : name}
          </p>
          {row.contact.name !== null && (
            <p className="hidden truncate px-1 text-[13px] tabular-nums text-app-muted md:block">
              <CopyablePhoneNumber number={row.contact.phone_e164} />
            </p>
          )}
        </div>
      </header>
      <ThreadBodySkeleton />
    </div>
  );
}

function ThreadLoaded({
  conversation,
  backHref,
  searchParams,
}: {
  conversation: ConversationDetail;
  backHref: string;
  searchParams: URLSearchParams;
}) {
  useDocumentTitle(contactDisplayName(conversation.contact));
  const t = useT();
  const conversationId = conversation.id;
  const queryClient = useQueryClient();
  const companyId = useCompanyId();
  const { userId, role } = useActiveCompany();
  const blockedSenders = useBlockedSenders(conversation.contact.phone_e164);
  const canLinkPhones = !conversation.is_spam && !conversation.spam_suspected_at &&
    blockedSenders.isSuccess && !blockedSenders.data.data.some((row) => row.phone_e164 === conversation.contact.phone_e164);
  const [messagePhone, setMessagePhone] = useState<string | null>(null);

  useEffect(() => {
    if (!canLinkPhones) setMessagePhone(null);
  }, [canLinkPhones]);

  // #302: who else is on this thread, and whether they are replying. The hook
  // owns its own realtime channel (see lib/realtime/presence.ts for why it is
  // not the number topic), announces this viewer, and returns nothing at all
  // when the connection is not healthy — stale presence is worse than none.
  const me = useMe();
  const presence = useConversationPresence({
    companyId,
    phoneNumberId: conversation.phone_number_id,
    conversationId,
    selfUserId: me.data?.user_id,
    displayName: me.data?.display_name,
  });
  const contact = useContact(conversation.contact_id);
  const company = useCompany();
  // The server sends cap_segments only to billing.manage, so the cap banner needs nobody else's read.
  const usage = useUsage({ enabled: roleHasCapability(role, "billing.manage") });
  const messages = useMessages(conversationId);
  const markRead = useMarkConversationRead();

  const initialFind = searchParams.get(THREAD_FIND_PARAM);
  const [findOpen, setFindOpen] = useState(false);
  const [findHit, setFindHit] = useState<{ id: string } | null>(null);

  useEffect(() => {
    function openFind(event: KeyboardEvent) {
      const findKey = event.key === "f" || event.key === "F";
      if (findKey && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        setFindOpen(true);
      }
    }
    window.addEventListener("keydown", openFind);
    return () => window.removeEventListener("keydown", openFind);
  }, []);

  // #718: a link can open the thread at a message (`?message=`) or a call
  // (`?call=`) and with a task beside it (`?task=`). The task takes the side
  // panel's place where there is one; elsewhere the global task drawer shows it.
  const taskId = uuidOrNull(searchParams.get(THREAD_TASK_PARAM));
  const callSessionId = searchParams.get(THREAD_CALL_PARAM);
  const wide = useHasPanelBeside();
  const isPhone = useIsBelowMd();

  const view = panelView(searchParams.get(THREAD_PANEL_PARAM));
  // On a computer the work is always there, so only what replaces it is open.
  const beside = view ?? "work";
  // Where the work isn't always in sight, the name is the way to it.
  const nameOpens = wide ? "details" : "work";
  const covers = !wide && view !== null;
  const cover = useRef<HTMLDivElement>(null);
  /** The arrow goes back one step: to the work, when that is where this was opened. */
  const fromWork = useRef(false);
  useEffect(() => {
    // A form that opened with it has the cursor already.
    if (covers && !cover.current?.contains(document.activeElement)) cover.current?.focus({ preventScroll: true });
  }, [covers, view]);
  // Panel width starts at the default (so server + first client paint agree),
  // then adopts the stored value on mount — avoids a hydration mismatch on the
  // inline style. A ref mirrors it so the drag handler reads the live width.
  const {
    width: panelWidth,
    widthRef: panelWidthRef,
    resize: resizePanel,
    commit: setAndPersistPanelWidth,
  } = usePanelWidth();
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [nameAsked, setNameAsked] = useState(false);
  const nameIsReady = useCallback(() => setNameAsked(false), []);

  // G4: opening a thread, and each newer message while viewing, marks it read unless the server already counts it read.
  const newest = messages.data?.pages[0]?.data[0]; // newest-first (SPEC §7)
  const newestMessageId = newest?.id ?? null;
  const newestIsMine = newest?.sent_by_user_id === userId;
  const other = newestNotSentBy(messages.data?.pages, userId);
  const otherAt = other?.created_at ?? null;
  const otherFromCustomer = other?.direction === "inbound";
  const failedAt = conversation.last_outbound_failed_at;
  // #718: an anchored window that stops short of the newest cannot vouch for it.
  const windowHasNewer =  messages.hasPreviousPage;
  const markReadMutate = markRead.mutate;
  useEffect(() => {
    const markReadWhenVisible = () => {
      if (document.visibilityState !== "visible") return;
      const coveredThrough = readCoveredThrough(conversationId, userId);
      const failedAfterRead = failedAt != null &&
        (!coveredThrough || Date.parse(failedAt) > Date.parse(coveredThrough));
      const current =
        !windowHasNewer && !failedAfterRead &&
        readIsCurrent({
          row: findListRow(queryClient, companyId, conversationId),
          newestIsMine,
          otherAt,
          otherFromCustomer,
          coveredThrough,
        });
      if (!current) markReadMutate(conversationId);
    };
    markReadWhenVisible();
    document.addEventListener("visibilitychange", markReadWhenVisible);
    return () => document.removeEventListener("visibilitychange", markReadWhenVisible);
  }, [
    conversationId,
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- two messages can share a timestamp.
    newestMessageId,
    newestIsMine,
    otherAt,
    otherFromCustomer,
    failedAt,
    windowHasNewer,
    queryClient,
    companyId,
    userId,
    markReadMutate,
  ]);

  // #716: offered here, so the header menu and the composer's orb can ask and
  // the card above the stream answers.
  const catchUp = useCatchUp(conversationId, me.data?.user_id);

  const banner =
    company.data && contact.data
      ? selectComposerBanner({
          // #363: the reader's own level on THIS number. Checked first,
          // because it is the only fact here about them rather than about the
          // conversation.
          viewerLevel: conversation.viewer_level === "note" ? "note" : "text",
          // #315: the role and the per-number rule COMPOSE — whichever is more
          // restrictive wins. An observer is read-only on every number; a
          // note-level member is note-only on this one.
          viewerReadOnly: role === "read_only",
          contactOptedOut: conversation.opted_out ?? contact.data.opted_out,
          contactOptOutSource: conversation.opted_out === undefined
            ? contact.data.opt_out_source
            : conversation.opt_out_source ?? null,
          subscriptionStatus: company.data.subscription_status,
          destinationCountry: destinationCountry(
            conversation.contact_phone_e164 ?? conversation.contact.phone_e164,
          ),
          usApproved: usSendApproved(company.data),
          usTextingOff: usTextingOff(company.data),
          usSuspended: usSuspended(company.data),
          usage: usage.data ?? null,
          // #396: the thread itself is the only place this is known, and the
          // only place it matters — a shared inbox means the person replying
          // is often not the person who read the request.
          optOutHint: Boolean(conversation.opt_out_hint_at),
        })
      : null;

  const canText = role !== "read_only" && conversation.viewer_level === "text" && !banner;
  const contactLocale = contact.data?.locale ?? null;
  const money = useMoney({
    conversationId,
    contactLocale,
    onOpenForm: () => {
      if (!wide) showPanel("work");
      else if (view !== null) showPanel(null, "replace");
      if (taskId !== null) closeThreadTask();
    },
    onWrite: canText
      ? (text) => {
          if (covers) showPanel(null, "replace");
          if (!restoreComposerDraft(conversationId, text, "sms")) toast.info(t("thread.finishCurrentDraft"));
        }
      : undefined,
    askFor: uuidOrNull(searchParams.get(THREAD_ASK_PARAM)),
    askForTask: uuidOrNull(searchParams.get(THREAD_ASK_TASK_PARAM)),
    onAskedFor: forgetAsk,
  });
  /** To a message, from the panel: on a phone the panel gives way to it. */
  const jumpTo = (id: string) => {
    if (covers) showPanel(null, "replace");
    setFindHit({ id });
  };
  const work = useWork({ conversation, money, contactLocale, canText, wide, onShowNote: jumpTo });
  const files = useAttachmentGallery({ conversationId });
  // One that is being asked about waits here once that is over.
  const askedNow = useAskedNow();
  const waiting = (useScheduledMessages(conversationId).data ?? []).filter(({ id }) => askedNow.every((offer) => offer.id !== id));
  const unsent = useUnsentTexts(conversationId, !windowHasNewer);
  // In a window from the middle of the history, what was just sent isn't on screen.
  const showWhatWasSent = () => {
    if (windowHasNewer) jumpToLatest();
  };
  const [justScheduled, setJustScheduled] = useState<ScheduledMessage | null>(null);

  const threadNotices = (
    <AlertBanner
      conversationId={conversationId}
      alert={conversation.open_alert ?? null}
      viewerId={me.data?.user_id ?? null}
    />
  );
  const threadActions = (
    <PresenceStrip viewers={presence.viewers} />
  );

  const canWrite = roleHasCapability(role, "conversations.note");
  const hasFiles = flattenPages(files.data).length > 0;
  const openFromWork = (next: "history" | "details") => {
    fromWork.current = view === "work";
    showPanel(next);
  };
  const panelTitle = t(view === "history" ? "thread.whatHappened" : "thread.customerDetails");
  const person = contact.data ?? conversation.contact;
  const panel = (
    <WorkPanel
      who={[
        // Anything wider has the number in the header.
        isPhone && person.name && formatPhone(conversation.contact_phone_e164 ?? person.phone_e164),
        person.address,
      ].filter((line): line is string => typeof line === "string" && line.trim() !== "")}
      tags={conversation.tags}
      memo={person.notes?.trim() || null}
      conversationId={conversationId}
      work={work}
      money={money}
      canAddTasks={canWrite}
      hasFiles={hasFiles}
      onOpenGallery={() => setGalleryOpen(true)}
      onOpenHistory={() => openFromWork("history")}
      onOpenDetails={() => openFromWork("details")}
    />
  );
  const history = <History conversationId={conversationId} onJump={jumpTo} />;
  const details = (
    <ContactPanel
      conversation={conversation}
      contact={contact.data}
      contactPending={contact.isPending}
      nameAsked={nameAsked}
      onNameAsked={nameIsReady}
    />
  );

  return (
    <div className="flex h-full min-h-0 w-full flex-1 overflow-hidden">
      {money.dialog}
      {work.handleCloseLate && <RunningLateDialog people={[userId]} onClose={work.handleCloseLate} />}
      <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-app-thread">
        <ThreadHeader
          conversation={conversation}
          contact={contact.data}
          backHref={backHref}
          onBack={covers ? () => {
            showPanel(fromWork.current && view !== "work" ? "work" : null, "replace");
            fromWork.current = false;
          } : undefined}
          nameOpened={view === nameOpens}
          onOpenPanel={() => showPanel(view === nameOpens ? null : nameOpens, wide || covers ? "replace" : "push")}
          onAddName={view === "details" ? undefined : () => {
            setNameAsked(true);
            showPanel("details");
          }}
          onCatchUp={catchUp.offered ? catchUp.ask : undefined}
          onFind={() => setFindOpen(true)}
        />
        {!wide && !covers && <WorkBar lead={work.lead} onOpen={() => showPanel("work")} />}
        <div className="relative flex min-h-0 flex-1 flex-col">
        {covers && (
          <div
            ref={cover}
            tabIndex={-1}
            className="absolute inset-0 z-20 overflow-y-auto overscroll-contain bg-app-paper outline-none"
          >
            {view !== "work" && <h2 className="px-4 pb-1 pt-4 text-[14px] font-semibold">{panelTitle}</h2>}
            {view === "work" && panel}
            {view === "history" && history}
            {view === "details" && details}
          </div>
        )}
        {/* What it covers stays as it was: the place in the talk and a half-typed text. */}
        <div className="flex min-h-0 flex-1 flex-col" inert={covers}>
        {(findOpen || initialFind !== null) && (
          <ThreadFindBar
            key={initialFind}
            conversationId={conversationId}
            initialQuery={initialFind ?? ""}
            initialMessage={searchParams.get(THREAD_MESSAGE_PARAM)}
            openedManually={findOpen}
            onJump={(id) => setFindHit({ id })}
            onClose={() => {
              setFindOpen(false);
              setFindHit(null);
              updateSearch((params) => params.delete(THREAD_FIND_PARAM));
            }}
          />
        )}
        {/* #250: above what was said, because it is about all of it. */}
        <div className="shrink-0 px-4 md:px-6">
          <div className="mx-auto w-full max-w-[42rem] [&>*]:my-2">
            <SpamSuspectedBanner
              conversation={conversation}
              canAct={role !== "read_only"}
            />
          </div>
        </div>
        <MessageList
          key={`messages-${conversationId}`}
          conversationId={conversationId}
          contact={conversation.contact}
          contactTimeZone={
            conversation.destination_clock &&
            conversation.destination_clock.source !== "company"
              ? conversation.destination_clock.timezone
              : null
          }
          callSessionId={callSessionId}
          findHit={findHit}
          waiting={(unsent.texts.length > 0 || waiting.length > 0) && (
            <>
              {unsent.texts.length > 0 && <UnsentTexts conversationId={conversationId} {...unsent} canSend={canText} />}
              {waiting.length > 0 && <ScheduledStrip rows={waiting} clock={conversation.destination_clock} />}
            </>
          )}
          justScheduled={justScheduled}
          onJumpToLatest={jumpToLatest}
          onSelectPhone={canLinkPhones ? setMessagePhone : undefined}
          allowFailureActions={canText}
          catchUp={{
            offered: catchUp.offered,
            askToken: catchUp.askToken,
            newestMessageId: catchUp.newestMessageId,
            onDismiss: catchUp.recapClosed,
          }}
        />
        {canLinkPhones && messagePhone && (
          <MessagePhoneActions
            number={messagePhone}
            canContact={conversation.viewer_level === "text" && role !== "read_only"}
            onClose={() => setMessagePhone(null)}
          />
        )}
        {banner ? (
          <>
            {/* The header already says an opt-out the crew wrote down, and its menu takes it back. */}
            {(banner.kind !== "opted_out" || banner.carrierBlocked) && (
              <ComposerBannerCard
                optOutHintAt={conversation.opt_out_hint_at}
                banner={banner}
                thread={{
                  conversationId,
                  contactId: conversation.contact_id,
                  contactName: contactDisplayName(conversation.contact),
                  canCall: conversation.viewer_level === "text",
                }}
              />
            )}
            {threadNotices}
            {/* Keyed so the draft state cannot survive into a different
                conversation: without it the half-typed reply to one customer
                appeared in the box for the next one. The key is namespaced
                because the composer and the message list are siblings: React
                requires keys to be unique among siblings, and matching two
                different components on one key is undefined behaviour. */}
            {canWrite ? (
              <Composer
                key={`composer-${conversationId}`}
                threadActions={threadActions}
                conversationId={conversationId}
                onSent={showWhatWasSent}
                noteOnly
              />
            ) : threadActions}
          </>
        ) : (
          // #106: a notes-only member (viewer_level 'note') gets the note
          // composer — texting the customer needs level 'text' on this number.
          <>
            {threadNotices}
            <Composer
              key={`composer-${conversationId}`}
              threadActions={threadActions}
              conversationId={conversationId}
              noteOnly={conversation.viewer_level === "note"}
              theirTime={{
                clock: conversation.destination_clock,
                contactId: role === "read_only" ? null : conversation.contact.id,
              }}
              onTyping={() => presence.onTyping()}
              onSent={showWhatWasSent}
              onScheduled={setJustScheduled}
              moneyActions={money.actions}
              catchUp={{
                shown: catchUp.hintShown,
                onRecap: catchUp.ask,
                onNotNow: catchUp.notNow,
              }}
            />
          </>
        )}
        </div>
        </div>
      </div>

      {wide && (
        <aside
          aria-label={taskId === null
            ? t("thread.conversationInfoForAria", { name: contactDisplayName(conversation.contact) })
            : t("tasks.drawerTitle")}
          style={{ width: panelWidth }}
          className="relative flex h-full min-h-0 shrink-0 flex-col overflow-hidden border-l border-app-line bg-app-paper"
        >
          <PanelResizeHandle
            width={panelWidth}
            widthRef={panelWidthRef}
            onResize={resizePanel}
            onCommit={setAndPersistPanelWidth}
          />
          {(taskId !== null || beside !== "work") && (
            <div className="flex min-h-14 shrink-0 items-center gap-1.5 border-b border-app-line px-2">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("common.back")}
                onClick={() => (taskId === null ? showPanel(null, "replace") : closeThreadTask())}
              >
                <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden />
              </Button>
              {taskId === null && (
                <h2 className="text-[14px] font-semibold">{panelTitle}</h2>
              )}
            </div>
          )}
          <div className={cn("min-h-0 flex-1", taskId === null && "overflow-y-auto")}>
            {taskId !== null && <TaskDetailPanel taskId={taskId} onClose={closeThreadTask} />}
            {taskId === null && beside === "work" && panel}
            {taskId === null && beside === "history" && history}
            {taskId === null && beside === "details" && details}
          </div>
        </aside>
      )}

      <AttachmentsGallery
        scope={{ conversationId }}
        open={galleryOpen}
        onOpenChange={setGalleryOpen}
        contactName={contactDisplayName(conversation.contact)}
      />
    </div>
  );
}
