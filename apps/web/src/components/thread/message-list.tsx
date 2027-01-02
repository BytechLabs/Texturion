"use client";

import { foldTapbacks, mmsMediaKind, resentTexts } from "@loonext/shared";
import { LoadError } from "@/components/ui/load-error";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";

import { useMemberNames } from "@/components/inbox/member-avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { showNoticesAtTopOf } from "@/components/ui/sonner";
import { useT } from "@/i18n/provider";
import { useConversationEvents } from "@/lib/api/conversations";
import {
  useConversationPinnedMessages,
  useMessages,
  useThreadAnchor,
} from "@/lib/api/messages";
import { flattenPages } from "@/lib/api/pagination";
import type { ScheduledMessage } from "@/lib/api/scheduled-messages";
import { useConversationTasks } from "@/lib/api/tasks";
import { useHasTeammates } from "@/lib/api/team";
import type { Message } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";
import { sentAutomaticallyLabel } from "@/lib/format/message-automation";
import { lastToSameOthers } from "@/lib/messaging/also-to";
import { contactDisplayName } from "@/lib/format/phone";
import { THREAD_MESSAGE_PARAM } from "@/lib/inbox/thread-href";
import { reducedMotionScrollBehavior } from "@/lib/motion";
import { updateSearch } from "@/lib/url/search-state";
import { cn } from "@/lib/utils";

import { buildThreadItems } from './clusters';
import type { ThreadItem } from './clusters';
import { AnchorMissingNotice } from "./anchor-missing-notice";
import { taskOf } from "./message-actions";
import { MessageBubble } from "./message-bubble";
import { sendAtLabel } from "./scheduled-strip";
import {
  PinnedStack,
  sortPinned,
} from "./pinned-banner";
import { CallLine } from "./call-line";
import { ThreadSummaryCard } from "./thread-summary-card";

type JumpTarget = { kind: "message" | "call"; id: string };

/** Whether a thread item is the message, or the call's line, a jump is after. */
function itemHasTarget(item: ThreadItem, target: JumpTarget): boolean {
  if (target.kind === "message") {
    return (
      item.kind === "cluster" && item.messages.some((m) => m.id === target.id)
    );
  }
  return (
    item.kind === "event" &&
    item.event.type === "call_completed" &&
    item.event.payload.call_session_id === target.id
  );
}

const NEAR_BOTTOM_PX = 96;
const PREPEND_TRIGGER_PX = 320;
const MESSAGE_ESTIMATE_PX = 52;
const IMAGES_PER_ROW = 3;
const IMAGE_ROW_ESTIMATE_PX = 182;
const AUDIO_ESTIMATE_PX = 96;
const FILE_ESTIMATE_PX = 62;

/** A message's estimated height, with its attachments laid out as the bubble draws them. */
function estimateMessageHeight(message: Message): number {
  let images = 0;
  let height = MESSAGE_ESTIMATE_PX;
  for (const attachment of message.attachments ?? []) {
    const kind = mmsMediaKind(attachment.content_type);
    if (kind === "image") images += 1;
    else height += kind === "audio" ? AUDIO_ESTIMATE_PX : FILE_ESTIMATE_PX;
  }
  return height + Math.ceil(images / IMAGES_PER_ROW) * IMAGE_ROW_ESTIMATE_PX;
}

function byChronology(a: { created_at: string; id: string }, b: { created_at: string; id: string }): number {
  const at = Date.parse(a.created_at);
  const bt = Date.parse(b.created_at);
  if (at !== bt) return at - bt;
  return a.id < b.id ? -1 : 1;
}

/** When a stretch of talk began (D245): "Today 8:27 AM", so no text needs a time of its own. */
function TimeHeading({ label }: { label: string }) {
  return (
    <p role="separator" aria-label={label} className="py-2.5 text-center text-[13px] text-app-muted">
      {label}
    </p>
  );
}

/**
 * The conversation (G5, D245): what was said, by the customer, by us, in calls
 * and in the crew's notes, and nothing else. Virtualized
 * (@tanstack/react-virtual, G11), with infinite scroll-back anchored on
 * prepend, stick-to-bottom for new messages, a "New message ↓" pill when one
 * arrives while scrolled up, and an aria-live=polite announcer for texts.
 */
export function MessageList({
  conversationId,
  contact,
  contactTimeZone = null,
  catchUp,
  callSessionId = null,
  onJumpToLatest,
  onSelectPhone,
  findHit,
  allowFailureActions = false,
  waiting,
  justScheduled = null,
}: {
  conversationId: string;
  contact: { name: string | null; phone_e164: string };
  /** #720: the customer's zone when it is theirs (set or from their area code),
   * never the workspace's fallback. */
  contactTimeZone?: string | null;
  /** #718: open at this call's line in the stream (`?call=`). */
  callSessionId?: string | null;
  /** #718: leave an anchored window for the newest messages. */
  onJumpToLatest?: () => void;
  onSelectPhone?: (number: string) => void;
  /** The message to go to, from a search, a note in the panel or what happened. A new object goes again. */
  findHit?: { id: string } | null;
  allowFailureActions?: boolean;
  /** #716: the thread view's catch-up (`useCatchUp`), answered here. */
  catchUp: {
    offered: boolean;
    askToken: number;
    newestMessageId: string | undefined;
    onDismiss: () => void;
  };
  /** The texts that go out later, at the end of what was said. */
  waiting?: ReactNode;
  /** The text this reader has just put off. It comes into view, and is read out. */
  justScheduled?: ScheduledMessage | null;
}) {
  const t = useT();
  const messagesQuery = useMessages(conversationId);
  // #718: the message this thread was opened at (`?message=`). Its window is the
  // first page; a window that stops short of the newest has `hasPreviousPage`.
  const anchorId = useThreadAnchor();
  const anchorMissing =
    messagesQuery.data?.pages.some((page) => page.anchor_missing === true) ??
    false;
  const hasNewer =  messagesQuery.hasPreviousPage;
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  const eventsQuery = useConversationEvents(conversationId);
  const memberNames = useMemberNames();
  const { userId } = useActiveCompany();
  const hasTeammates = useHasTeammates();
  const checklist = useConversationTasks(conversationId);
  const taskById = useMemo(() => new Map((checklist.data?.data ?? []).map((task) => [task.id, task])), [checklist.data]);

  const loadedMessages = useMemo(
    () => flattenPages(messagesQuery.data).slice().toSorted(byChronology),
    [messagesQuery.data],
  );
  const { messages, reactions } = useMemo(() => foldTapbacks(loadedMessages), [loadedMessages]);
  // #13: the banner shows the conversation's COMPLETE pinned set from a
  // dedicated query (so a pin on a not-yet-loaded page still appears), merged
  // with the loaded-page pins so an optimistic pin shows before the query
  // refetches. Deduped by id (loaded row wins → optimistic state), newest-pin
  // first.
  const pinnedQuery = useConversationPinnedMessages(conversationId);
  const pinnedMessages = useMemo(() => {
    const byId = new Map<string, (typeof messages)[number]>();
    for (const m of pinnedQuery.data ?? []) byId.set(m.id, m);
    for (const m of messages) byId.set(m.id, m);
    return sortPinned([...byId.values()]);
  }, [pinnedQuery.data, messages]);

  const oldestLoadedMessageAt = loadedMessages[0]?.created_at ?? null;
  const allMessagesLoaded = ! messagesQuery.hasNextPage;

  // Keep the events timeline at least as deep as the loaded message history
  // so system lines never appear to "start" mid-thread.
  const events = useMemo(
    () => flattenPages(eventsQuery.data).slice().toSorted(byChronology),
    [eventsQuery.data],
  );
  const oldestLoadedEventAt = events[0]?.created_at ?? null;
  useEffect(() => {
    if (
      eventsQuery.hasNextPage &&
      !eventsQuery.isFetchingNextPage &&
      oldestLoadedEventAt !== null &&
      oldestLoadedMessageAt !== null &&
      oldestLoadedEventAt > oldestLoadedMessageAt
    ) {
      void eventsQuery.fetchNextPage();
    }
  }, [eventsQuery, oldestLoadedEventAt, oldestLoadedMessageAt]);

  const newestLoadedMessageAt = loadedMessages.at(-1)?.created_at ?? null;
  const visibleEvents = useMemo(() => {
    // A window that stops short of the newest must not show the events past it.
    const upTo = (rows: typeof events) =>
      hasNewer && newestLoadedMessageAt !== null
        ? rows.filter((e) => e.created_at <= newestLoadedMessageAt)
        : rows;
    if (allMessagesLoaded) return upTo(events);
    if (oldestLoadedMessageAt === null) return [];
    return upTo(events.filter((e) => e.created_at >= oldestLoadedMessageAt));
  }, [events, allMessagesLoaded, oldestLoadedMessageAt, hasNewer, newestLoadedMessageAt]);

  const items: ThreadItem[] = useMemo(
    () => buildThreadItems(messages, visibleEvents, undefined, t),
    [messages, visibleEvents, t],
  );
  // One that was sent again isn't drawn, so what points at it lands on the one that is.
  const resent = useMemo(() => resentTexts(messages), [messages]);
  const isAt = useCallback(
    (item: ThreadItem, target: JumpTarget) => itemHasTarget(item, { ...target, id: resent.get(target.id) ?? target.id }),
    [resent],
  );

  // #718: a link that opens the thread at a message or a call owns the first position.
  const liveAnchor = (anchorId !== null && !anchorMissing) || callSessionId !== null;
  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => {
      const item = items[index];
      if (!item) return 56;
      if (item.kind === "divider") return 36;
      if (item.kind === "event") return item.event.payload.kind === "voicemail" ? 130 : 44;
      return item.messages.reduce(
        (height, message) => height + estimateMessageHeight(message),
        18,
      );
    },
    // The virtualizer clamps this to the end, so the first rows it mounts are the newest.
    initialOffset: liveAnchor ? undefined : () => Number.MAX_SAFE_INTEGER,
    overscan: 6,
    getItemKey: (index) => items[index]?.key ?? index,
  });

  const memberName = useCallback(
    (memberId: string | null) =>
      memberId ? memberNames.get(memberId) ?? t("thread.aTeammate") : null,
    [memberNames, t],
  );

  // --- Scroll behaviors -----------------------------------------------------

  const [atBottom, setAtBottom] = useState(true);
  const atBottomRef = useRef(true);
  const didInitialScroll = useRef(false);
  const [newWhileScrolledUp, setNewWhileScrolledUp] = useState(false);

  // Initial position: the bottom of the thread, before the first paint.
  const listPending = messagesQuery.isPending;
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (listPending || didInitialScroll.current || liveAnchor || items.length === 0 || !el) {
      return;
    }
    el.scrollTop = el.scrollHeight;
    didInitialScroll.current = true;
  }, [items.length, liveAnchor, listPending]);
  // Back from an old message to the newest: it opens at the bottom, as if for the first time.
  useLayoutEffect(() => {
    if (!listPending || liveAnchor || !didInitialScroll.current) return;
    didInitialScroll.current = false;
    openedAtTarget.current = null;
    settle.current = null;
    prevLastMessageId.current = undefined;
    atBottomRef.current = true;
    setAtBottom(true);
  }, [listPending, liveAnchor]);

  const scrollToBottom = useCallback(
    (behavior: ScrollBehavior = "auto") => {
      const el = scrollRef.current;
      if (!el) return;
      el.scrollTo({
        top: el.scrollHeight,
        behavior: reducedMotionScrollBehavior(behavior),
      });
      setNewWhileScrolledUp(false);
    },
    [],
  );

  // #3, #718: a jump lands on a message, or on a call's line in the stream. One
  // that is not loaded yet stays pending until the effect below finds it.
  const pendingJump = useRef<JumpTarget | null>(null);
  // #465: the message a jump landed on says so for a moment. Without it the
  // thread scrolls and nothing tells you which of the bubbles now on screen
  // was the one you asked for. (A call's line is found by its session id.)
  const [foundMessageId, setFoundMessageId] = useState<string | null>(null);
  const foundTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Estimated row heights shift as the real ones are measured; for a moment
  // after a jump the target is re-centred so the thread does not drift off it.
  const settle = useRef<{ target: JumpTarget; until: number } | null>(null);
  const markFound = useCallback((target: JumpTarget) => {
    if (foundTimer.current) clearTimeout(foundTimer.current);
    setFoundMessageId(resent.get(target.id) ?? target.id);
    settle.current = { target, until: Date.now() + 900 };
    foundTimer.current = setTimeout(() => setFoundMessageId(null), 1600);
  }, [resent]);
  useEffect(
    () => () => {
      if (foundTimer.current) clearTimeout(foundTimer.current);
    },
    [],
  );
  const scrollToTarget = useCallback(
    (target: JumpTarget) => {
      const index = items.findIndex((item) => isAt(item, target));
      if (index !== -1) {
        virtualizer.scrollToIndex(index, { align: "center" });
        markFound(target);
        return;
      }
      // On an older page: the effect below pulls pages until it appears.
      if (messagesQuery.hasNextPage) {
        pendingJump.current = target;
        void messagesQuery.fetchNextPage();
      }
    },
    [items, isAt, virtualizer, messagesQuery, markFound],
  );
  // #3: jump to a pinned message from the banner.
  const scrollToMessage = useCallback(
    (messageId: string) => scrollToTarget({ kind: "message", id: messageId }),
    [scrollToTarget],
  );

  const lastFindHit = useRef<typeof findHit>(null);
  useEffect(() => {
    if (!findHit || findHit === lastFindHit.current || !messagesQuery.data) return;
    lastFindHit.current = findHit;
    const target = { kind: "message", id: findHit.id } as const;
    if (items.some((item) => isAt(item, target))) {
      scrollToMessage(findHit.id);
    } else {
      updateSearch((params) => params.set(THREAD_MESSAGE_PARAM, findHit.id));
    }
  }, [items, isAt, findHit, messagesQuery.data, scrollToMessage]);

  // #718: opened at a message (or a call) by a link. The window the API sent
  // is already the first page, so this is the same jump as a pin's, just
  // started once the first page lands — and the thread does not open at the
  // bottom, which is where it would otherwise go.
  const openedAtTarget = useRef<string | null>(null);
  useEffect(() => {
    if (!messagesQuery.data) return;
    const target: JumpTarget | null =
      anchorId !== null && !anchorMissing
        ? { kind: "message", id: anchorId }
        : (callSessionId === null
          ? null
          : { kind: "call", id: callSessionId });
    if (target === null || openedAtTarget.current === target.id) return;
    openedAtTarget.current = target.id;
    didInitialScroll.current = true;
    atBottomRef.current = false;
    setAtBottom(false);
    pendingJump.current = target;
  }, [messagesQuery.data, anchorId, anchorMissing, callSessionId]);

  // Finish a pending jump: once the (possibly older) stream includes
  // the target, scroll to it. While it's still absent, pull the next older page
  // and re-check on the next render; give up cleanly when the whole thread is
  // loaded and the target genuinely isn't there.
  useEffect(() => {
    const target = pendingJump.current;
    if (target === null || !messagesQuery.data) return;
    const index = items.findIndex((item) => isAt(item, target));
    if (index !== -1) {
      pendingJump.current = null;
      virtualizer.scrollToIndex(index, { align: "center" });
      markFound(target);
      return;
    }
    if (target.kind === "call") {
      // A call's line lives in the events stream, which is shown only as deep
      // as the messages loaded: pull events first, then older messages.
      if (eventsQuery.isPending) return;
      if (eventsQuery.hasNextPage) {
        if (!eventsQuery.isFetchingNextPage) void eventsQuery.fetchNextPage();
        return;
      }
    }
    if (messagesQuery.hasNextPage) {
      if (!messagesQuery.isFetchingNextPage) void messagesQuery.fetchNextPage();
    } else {
      pendingJump.current = null; // fully loaded, still absent — stop.
    }
  }, [items, isAt, virtualizer, messagesQuery, eventsQuery, markFound]);

  // Anchored prepend: remember total size + scrollTop before older pages
  // land, restore the visual position after (G5 "anchored scroll on
  // prepend"). Keyed on the oldest message id — it always changes when a
  // page prepends (a same-day prepend keeps the first divider key).
  const prependAnchor = useRef<{ total: number; scrollTop: number } | null>(null);
  const oldestMessageId = messages[0]?.id;
  const prevOldestMessageId = useRef(oldestMessageId);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (prependAnchor.current && oldestMessageId !== prevOldestMessageId.current) {
      const delta = virtualizer.getTotalSize() - prependAnchor.current.total;
      if (delta > 0) {
        el.scrollTop = prependAnchor.current.scrollTop + delta;
      }
      prependAnchor.current = null;
    }
    prevOldestMessageId.current = oldestMessageId;
  }, [oldestMessageId, virtualizer, items.length]);

  // #718: in a window that stops short of the newest, reaching the bottom pulls
  // the next newer page. Those rows are not "arrivals": no pill, no announcement.
  const loadingNewer = useRef(false);
  const loadNewerIfNear = useCallback(() => {
    const el = scrollRef.current;
    if (
      !el ||
      !didInitialScroll.current ||
      !messagesQuery.hasPreviousPage ||
      messagesQuery.isFetchingPreviousPage ||
      el.scrollHeight - el.scrollTop - el.clientHeight > PREPEND_TRIGGER_PX
    ) {
      return;
    }
    loadingNewer.current = true;
    void messagesQuery.fetchPreviousPage().then((result) => {
      if (result.isError) loadingNewer.current = false;
    });
  }, [messagesQuery]);
  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isBottom = distance <= NEAR_BOTTOM_PX;
    atBottomRef.current = isBottom;
    setAtBottom(isBottom);
    if (isBottom) setNewWhileScrolledUp(false);

    if (
      el.scrollTop < PREPEND_TRIGGER_PX &&
      messagesQuery.hasNextPage &&
      !messagesQuery.isFetchingNextPage &&
      !prependAnchor.current &&
      didInitialScroll.current
    ) {
      prependAnchor.current = {
        total: virtualizer.getTotalSize(),
        scrollTop: el.scrollTop,
      };
      void messagesQuery.fetchNextPage().then((result) => {
        // A failed page fetch must not wedge future prepend triggers.
        if (result.isError) prependAnchor.current = null;
      });
    }
    loadNewerIfNear();
  }, [messagesQuery, virtualizer, loadNewerIfNear]);

  // Stay pinned through layout growth (#101): the initial scroll lands on
  // ESTIMATED row heights; as the virtualizer measures real bubbles (and
  // images load) the total grows and the viewport would drift mid-thread,
  // opening the conversation somewhere before its newest message. While the
  // reader is at the bottom, growth re-pins; an in-flight anchored prepend
  // owns the position instead.
  const totalSize = virtualizer.getTotalSize();
  const prevTotalSize = useRef(totalSize);
  useLayoutEffect(() => {
    if (totalSize === prevTotalSize.current) return;
    prevTotalSize.current = totalSize;
    const settling = settle.current;
    if (settling && Date.now() < settling.until) {
      const index = items.findIndex((item) => isAt(item, settling.target));
      if (index !== -1) virtualizer.scrollToIndex(index, { align: "center" });
      return;
    }
    if (!didInitialScroll.current) return;
    if (prependAnchor.current) return;
    if (!atBottomRef.current) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [totalSize, items, isAt, virtualizer]);

  // The space under the list grows and shrinks with what is above the message
  // box, texts that go out later come and go at its end, and the end stays in
  // view through both.
  const waitingRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || listPending) return;
    const watcher = new ResizeObserver(() => {
      if (didInitialScroll.current && atBottomRef.current && !prependAnchor.current) el.scrollTop = el.scrollHeight;
    });
    watcher.observe(el);
    if (waitingRef.current) watcher.observe(waitingRef.current);
    return () => watcher.disconnect();
  }, [listPending]);

  useEffect(() => {
    if (!listPending && scrollRef.current) return showNoticesAtTopOf(scrollRef.current);
  }, [listPending]);

  // A window shorter than the viewport never scrolls, so it asks on its own.
  useEffect(() => {
    loadNewerIfNear();
  }, [loadNewerIfNear, totalSize]);

  // New tail message: stick when at bottom; pill when scrolled up (G5).
  const lastMessage: Message | undefined = messages[messages.length - 1];
  // Only the last text says whether it arrived, and only when it is ours.
  const lastText = messages.findLast((message) => message.direction !== "note");
  const saysOthers = useMemo(() => lastToSameOthers(messages), [messages]);
  const lastTextId = lastText?.direction === "outbound" ? lastText.id : undefined;
  const lastMessageId = lastMessage?.id;
  const prevLastMessageId = useRef<string | undefined>(lastMessageId);
  const [announcement, setAnnouncement] = useState("");
  // The just-arrived message gets the G2 200ms fade + 4px rise — arrivals
  // only, never replayed as virtual rows re-mount while scrolling.
  const [recentArrivalId, setRecentArrivalId] = useState<string | null>(null);
  useEffect(() => {
    if (!lastMessageId || lastMessageId === prevLastMessageId.current) return;
    const firstLoad = prevLastMessageId.current === undefined;
    prevLastMessageId.current = lastMessageId;
    if (!didInitialScroll.current || firstLoad) return;
    if (loadingNewer.current) {
      loadingNewer.current = false;
      return;
    }
    setRecentArrivalId(lastMessageId);
    const timer = setTimeout(() => setRecentArrivalId(null), 400);
    // What you sent yourself always comes into view.
    if (atBottomRef.current || lastMessage?.sent_by_user_id === userId) {
      requestAnimationFrame(() => scrollToBottom("smooth"));
    } else if (lastMessage?.direction === "inbound") {
      setNewWhileScrolledUp(true);
    }
    if (lastMessage?.direction === "inbound") {
      const body = lastMessage.body.trim();
      setAnnouncement(
        t("thread.newMessageAnnouncement", {
          name: contactDisplayName(contact),
          body: body === "" ? t("thread.attachmentWord") : body,
        }),
      );
    }
    return () => clearTimeout(timer);
  }, [lastMessageId, lastMessage, contact, scrollToBottom, t, userId]);

  // What you put off comes into view like what you send, wherever you had scrolled to.
  const shownScheduled = useRef<ScheduledMessage | null>(null);
  useEffect(() => {
    if (!justScheduled || shownScheduled.current === justScheduled) return;
    shownScheduled.current = justScheduled;
    if (hasNewer) onJumpToLatest?.();
    // The row lands after the refetch, and the end stays in view through that.
    atBottomRef.current = true;
    scrollToBottom("smooth");
    setAnnouncement(t("thread.scheduledGoesOut", { when: sendAtLabel(justScheduled, t) }));
  }, [justScheduled, hasNewer, onJumpToLatest, scrollToBottom, t]);

  // --- Render ----------------------------------------------------------------

  if (messagesQuery.isPending) {
    return <MessagesSkeleton />;
  }
  // #299: same rule as the inbox list. A failed refetch on an open thread used
  // to blank the conversation the member was reading mid-sentence; the messages
  // are still in the cache and still true, they are just not the newest. Only
  // an empty thread with an error has nothing better to show.
  if (messagesQuery.isError && items.length === 0) {
    return (
      <LoadError
        variant="fill"
        message={t("thread.conversationLoadFailed")}
        onRetry={() => void messagesQuery.refetch()}
        className="p-8"
      />
    );
  }

  const virtualItems = virtualizer.getVirtualItems();
  const contactName = contactDisplayName(contact);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col bg-app-thread">
      {pinnedMessages.length > 0 && (
        <PinnedStack
          conversationId={conversationId}
          messages={pinnedMessages}
          onJump={scrollToMessage}
        />
      )}
      {/* #247, BELOW the pinned strip on purpose: a pin is a crew member's own
          deliberate act and a catch-up is Lou's reading of the thread, so the
          human record sits above the machine one. Same reading track, same
          chrome, so the two read as one family of strips rather than as an
          AI feature bolted on top.
          #716: mounted from the first ask and kept for the thread, so a
          dismissed card still holds its last standing for the next ask.
          `empty:hidden` drops the padding while it renders nothing.
          Keyed by conversation so switching threads cannot leave one thread's
          catch-up standing over another's messages. */}
      {catchUp.askToken > 0 && (
        <div className="shrink-0 px-4 pb-1 pt-2 empty:hidden md:px-6 md:pt-1">
          <ThreadSummaryCard
            key={conversationId}
            className="mx-auto w-full max-w-[42rem]"
            conversationId={conversationId}
            offered={catchUp.offered}
            askToken={catchUp.askToken}
            newestMessageId={catchUp.newestMessageId}
            // The SAME jump the pinned banner and the done lines use, so a
            // cited message that is filtered out or on an older page still
            // resolves instead of dead-ending.
            onJump={scrollToMessage}
            onDismiss={() => catchUp.onDismiss()}
          />
        </div>
      )}
      {anchorMissing && !noticeDismissed && (
        <AnchorMissingNotice onDismiss={() => setNoticeDismissed(true)} />
      )}
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 md:px-6"
        role="log"
        aria-live="off"
        aria-label={t("thread.messagesWithAria", { name: contactName })}
      >
        {messagesQuery.isFetchingNextPage && (
          <p className="py-2 text-center text-xs text-muted-foreground">
            {t("thread.loadingEarlier")}
          </p>
        )}
        {items.length === 0 ? !waiting && (
          <div className="flex h-full items-center justify-center">
            <p className="text-sm text-muted-foreground">
              {t("thread.emptyAll")}
            </p>
          </div>
        ) : (
          // §1.2: the message column is a centered 42rem reading track (≈66ch)
          // inside the wide 1fr thread pane — dividers, event lines, and
          // bubbles all live in this one measure.
          <div
            className="relative mx-auto w-full max-w-[42rem]"
            style={{ height: virtualizer.getTotalSize() }}
          >
            {virtualItems.map((virtualItem) => {
              const item = items[virtualItem.index];
              if (!item) return null;
              return (
                <div
                  key={virtualItem.key}
                  data-index={virtualItem.index}
                  ref={virtualizer.measureElement}
                  className={cn(
                    "absolute inset-x-0 top-0",
                    item.kind === "event" &&
                      foundMessageId !== null &&
                      item.event.payload.call_session_id === foundMessageId &&
                      "app-motion-message-found",
                  )}
                  style={{ transform: `translateY(${virtualItem.start}px)` }}
                >
                  {item.kind === "divider" ? (
                    <TimeHeading label={item.label} />
                  ) : (item.kind === "event" ? (
                    <CallLine event={item.event} when={item.when} memberName={memberName} customerName={contactName} />
                  ) : (
                    <div className="flex flex-col gap-0.5 py-1.5">
                      {item.messages.map((message, index) => (
                        <div
                          key={message.id}
                          className={cn(
                            // The house arrival motion (app-message-in: 200ms
                            // fade + 4px rise on --ease-out, auto-zeroed under
                            // reduced-motion) — one source of truth instead of
                            // a parallel tailwindcss-animate vocabulary (#4).
                            message.id === recentArrivalId &&
                              "app-motion-message-in",
                            message.id === foundMessageId &&
                              "app-motion-message-found",
                          )}
                        >
                          <MessageBubble
                            message={message}
                            reaction={reactions.get(message.id)}
                            showsArrival={message.id === lastTextId}
                            showsOthers={saysOthers.has(message.id)}
                            conversationId={conversationId}
                            contactName={contactName}
                            contactTimeZone={contactTimeZone}
                            onSelectPhone={onSelectPhone}
                            allowFailureActions={allowFailureActions}
                            // #101: clusters split per author (clusters.ts), so
                            // one name is honest for the whole run, and said once.
                            namesSender={index === 0 && item.direction === "outbound" && (item.automated || item.senderUserId !== userId)}
                            ownNote={!hasTeammates && item.senderUserId === userId}
                            task={taskById.get(taskOf(message)?.id ?? "")}
                            senderName={
                              item.direction === "inbound"
                                ? null
                                : (item.automated
                                  ? sentAutomaticallyLabel(item.named ? null : item.automation, t)
                                  : memberName(item.senderUserId))
                            }
                          />
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        )}
        {messagesQuery.isFetchingPreviousPage && (
          <p className="py-2 text-center text-xs text-muted-foreground">
            {t("thread.loadingNewer")}
          </p>
        )}
        <div ref={waitingRef}>{!hasNewer && waiting}</div>
      </div>

      {hasNewer && onJumpToLatest && (
        <div className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2">
          <button
            type="button"
            onClick={onJumpToLatest}
            className="app-motion-message-in flex items-center gap-1.5 rounded-full bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors duration-150 ease-out hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t("thread.jumpToLatest")}{" "}
            <ArrowDown className="size-3.5" strokeWidth={1.75} aria-hidden />
          </button>
        </div>
      )}

      {newWhileScrolledUp && !atBottom && !hasNewer && (
        // Centering lives on the wrapper: the pill's own transform is spent by
        // the app-message-in keyframe (fade + 4px rise), so it can't also hold
        // the -translate-x-1/2. The pill now eases in instead of hard-cutting
        // into existence (#4).
        <div className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2">
          <button
            type="button"
            onClick={() => scrollToBottom("smooth")}
            className="app-motion-message-in flex items-center gap-1.5 rounded-full bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors duration-150 ease-out hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t("thread.newMessage")}{" "}
            <ArrowDown className="size-3.5" strokeWidth={1.75} />
          </button>
        </div>
      )}

      {/* The log virtualizes old rows. Announce only real arrivals here. */}
      <div aria-live="polite" role="status" className="sr-only">
        {announcement}
      </div>
    </div>
  );
}

function MessagesSkeleton() {
  return (
    <div aria-hidden className="flex-1 space-y-4 overflow-hidden px-6 py-4">
      <Skeleton className="mx-auto h-3 w-16" />
      <div className="flex justify-start">
        <Skeleton className="h-14 w-3/5 rounded-[10px]" />
      </div>
      <div className="flex justify-end">
        <Skeleton className="h-10 w-2/5 rounded-[10px]" />
      </div>
      <div className="flex justify-start">
        <Skeleton className="h-9 w-1/2 rounded-[10px]" />
      </div>
      <div className="flex justify-end">
        <Skeleton className="h-16 w-3/5 rounded-[10px]" />
      </div>
    </div>
  );
}
