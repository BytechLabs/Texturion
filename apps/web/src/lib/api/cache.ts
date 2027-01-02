import { replaceEqualDeep } from '@tanstack/react-query';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';

import { mmsMediaKind } from "@loonext/shared";
import { sharedMediaKind } from "@/lib/attachments/media-label";
import { conversationMatchesFilters } from './filters';
import type { ConversationFilters } from './filters';
import { keys } from "./keys";
import type {
  ConversationDetail,
  ConversationListItem,
  ConversationSnippet,
  Message,
  MessagesPage,
  MessageStatus,
  Page,
} from "./types";

/**
 * Pure cache-patch reducers (G12): realtime events and mutation results are
 * applied to the Query cache by ID with these functions — no refetch storms.
 * Every reducer returns a NEW object when something changed and the SAME
 * reference when nothing did (so setQueryData can no-op cheaply). All are
 * side-effect free and unit-tested as plain functions.
 */

export type ThreadData = InfiniteData<MessagesPage>;
export type ConversationListData = InfiniteData<Page<ConversationListItem>>;

/** DESC comparator over (timestamp, id) — the SPEC §7 sort key. */
function byKeyDesc(
  aTs: string,
  aId: string,
  bTs: string,
  bId: string,
): number {
  const a = Date.parse(aTs);
  const b = Date.parse(bTs);
  if (a !== b) return b - a;
  return bId < aId ? -1 : (bId > aId ? 1 : 0);
}

const HOUR_MS = 60 * 60_000;

/**
 * The text a row shows, out of the newest ones. When the app answered somebody by itself,
 * what they wrote says more than the answer everybody gets. The same as api_list_conversations.
 */
export function rowText<T extends { direction: string; created_at: string; automated?: boolean | null }>(
  newestFirst: readonly T[],
): T | undefined {
  const newest = newestFirst.at(0);
  if (!newest?.automated) return newest;
  const before = newestFirst.find((message) => !message.automated);
  const isAnswered = before?.direction === "inbound" && Date.parse(newest.created_at) - Date.parse(before.created_at) <= HOUR_MS;
  return isAnswered ? before : newest;
}

/** Shape a full message into the list row's `last_message` embed (G4). */
export function snippetFromMessage(message: Message): ConversationSnippet {
  // Derive the kind exactly as the server does for the snippet (migration
  // 20260724080000), so a row seeded from a just-sent message and the same row
  // after a list refetch read identically.
  const kinds = (message.attachments ?? []).map((a) =>
    mmsMediaKind(a.content_type),
  );
  return {
    id: message.id,
    direction: message.direction,
    automated: message.automated === true,
    sent_by_user_id: message.sent_by_user_id,
    body: message.body,
    created_at: message.created_at,
    has_attachments: kinds.length > 0,
    attachment_count: kinds.length,
    attachment_kind:
      kinds.length === 0
        ? null
        : (sharedMediaKind(kinds) ?? "file"),
  };
}

/** An empty single-page infinite structure to seed from realtime/compose. */
export function emptyThread(): ThreadData {
  return { pages: [{ data: [], next_cursor: null }], pageParams: [undefined] };
}

/**
 * Merge messages into a thread (newest-first pages). Existing rows are
 * replaced in place by id (status/segments updates); unseen rows are inserted
 * into page 1, which is then re-sorted on (created_at, id) DESC. Used for
 * send results, note creation, and `message.created` refetches.
 */
/**
 * How far along an outbound message is. A send only ever moves FORWARD:
 * queued (accepted by us) → sent (Telnyx took it) → delivered/failed (final).
 *
 * `received` is the inbound resting state and shares the floor, since an
 * inbound message never transitions.
 */
const STATUS_RANK: Record<string, number> = {
  received: 0,
  queued: 0,
  sent: 1,
  delivered: 2,
  failed: 2,
};

/**
 * Keep whichever status is further along.
 *
 * The status broadcast and a page refetch race constantly, because the send
 * inserts the queued row and bumps the conversation in ONE transaction, before
 * Telnyx is even called: the refetch that bump triggers reads the row while it
 * still says queued, and lands AFTER the broadcast that says sent. Replacing
 * the cached row wholesale then walked the bubble backwards to "Sending…" and
 * left it there, because nothing refetches again and the broadcast does not
 * replay. The message had in fact been sent.
 */
function mergeMessage(existing: Message, incoming: Message): Message {
  const existingRank = STATUS_RANK[existing.status ?? ""] ?? 0;
  const incomingRank = STATUS_RANK[incoming.status ?? ""] ?? 0;
  if (existing.status === null || incoming.status === null) return incoming;
  if (incomingRank >= existingRank) return incoming;
  // The incoming row is otherwise newer (it may carry attachments or edits the
  // broadcast never had), so take it and keep only the status it is behind on.
  return {
    ...incoming,
    status: existing.status,
    error_code: existing.error_code,
    error_detail: existing.error_detail,
  };
}

export function threadUpsertMessages(
  thread: ThreadData | undefined,
  incoming: readonly Message[],
): ThreadData {
  const base = thread ?? emptyThread();
  if (incoming.length === 0) return base;

  const byId = new Map(incoming.map((message) => [message.id, message]));
  const inserted = new Set<string>();
  let changed = false;

  const pages = base.pages.map((page) => {
    let pageChanged = false;
    const data = page.data.map((existing) => {
      const updatedRow = byId.get(existing.id);
      if (!updatedRow) return existing;
      inserted.add(existing.id);
      if (existing === updatedRow) return existing;
      const replacement = mergeMessage(existing, updatedRow);
      if (existing === replacement) return existing;
      pageChanged = true;
      return replacement;
    });
    if (!pageChanged) return page;
    changed = true;
    return { ...page, data };
  });

  const fresh = incoming.filter((message) => !inserted.has(message.id));
  const first: MessagesPage = pages[0] ?? { data: [], next_cursor: null };
  // #718: a thread opened at an old message holds a window that stops short of
  // the newest. A live message is newer than every row in it, so it belongs
  // after the gap rather than at the window's edge; the server has it, and it
  // arrives when the window grows to reach the newest.
  if (fresh.length > 0 && !first.newer_cursor) {
    changed = true;
    const merged = [...fresh, ...first.data].toSorted((a, b) =>
      byKeyDesc(a.created_at, a.id, b.created_at, b.id),
    );
    pages[0] = { ...first, data: merged };
  }

  if (!changed) return base;
  return { pages, pageParams: base.pageParams };
}

/** {@link threadUpsertMessages} for a page just read: a message deleted elsewhere goes. */
export function threadMergePage(thread: ThreadData, page: readonly Message[]): ThreadData {
  const ids = new Set(page.map((message) => message.id));
  const times = page.map((message) => message.created_at).toSorted();
  // Between two rows of the page and not on it: somebody deleted it.
  const isGone = (row: Message) =>
    !ids.has(row.id) && row.created_at > times[0] && row.created_at < times[times.length - 1];
  const pages = thread.pages.map((shown) =>
    shown.data.some(isGone) ? { ...shown, data: shown.data.filter((row) => !isGone(row)) } : shown,
  );
  return threadUpsertMessages({ ...thread, pages }, page);
}

/**
 * Targeted patch of one message by id (the `message.status` broadcast and the
 * retry mutation). Returns the same reference when the message is not cached.
 */
export function threadPatchMessage(
  thread: ThreadData,
  messageId: string,
  patch: Partial<Message>,
): ThreadData {
  let changed = false;
  const pages = thread.pages.map((page) => {
    const index = page.data.findIndex((message) => message.id === messageId);
    if (index === -1 || !changesSomething(page.data[index], patch)) return page;
    const current = page.data[index];
    const next = { ...current, ...patch };
    changed = true;
    const data = page.data.slice();
    data[index] = next;
    return { ...page, data };
  });
  if (!changed) return thread;
  return { pages, pageParams: thread.pageParams };
}

/** Convenience wrapper for the `message.status` broadcast payload. */
export function threadApplyStatus(
  thread: ThreadData,
  messageId: string,
  status: MessageStatus,
): ThreadData {
  return threadPatchMessage(thread, messageId, { status });
}

/**
 * The optimistic D14 done patch (PATCH /v1/messages/:id): done=true stamps
 * now + the acting user; done=false clears both — mirroring exactly what the
 * API writes so the optimistic row and the server row agree in shape.
 */
export function doneMutationPatch(
  done: boolean,
  userId: string | null,
  now: Date = new Date(),
): Pick<Message, "done_at" | "done_by_user_id"> {
  return done
    ? { done_at: now.toISOString(), done_by_user_id: userId }
    : { done_at: null, done_by_user_id: null };
}

/**
 * The optimistic #3 pin patch (PATCH /v1/messages/:id { pinned }): pinned=true
 * stamps now + the acting user; pinned=false clears both — mirroring exactly
 * what the API writes so the optimistic row and the server row agree in shape.
 */
export function pinMutationPatch(
  pinned: boolean,
  userId: string | null,
  now: Date = new Date(),
): Pick<Message, "pinned_at" | "pinned_by_user_id"> {
  return pinned
    ? { pinned_at: now.toISOString(), pinned_by_user_id: userId }
    : { pinned_at: null, pinned_by_user_id: null };
}

/**
 * Patch one message inside a detail response's embedded first page (the
 * GET /v1/conversations/:id cache). Same reference when nothing changed.
 */
export function detailPatchMessage(
  detail: ConversationDetail | undefined,
  messageId: string,
  patch: Partial<Message>,
): ConversationDetail | undefined {
  if (!detail) return detail;
  let changed = false;
  const data = detail.messages.data.map((message) => {
    if (message.id !== messageId) return message;
    changed = true;
    return { ...message, ...patch };
  });
  if (!changed) return detail;
  return { ...detail, messages: { ...detail.messages, data } };
}

/**
 * Apply a fresh conversation snapshot to one cached list (G12: message
 * arrives → patch + reorder, no refetch):
 *
 * - row exists, still matches, and still sorts between its neighbours →
 *   replace it where it is, on whichever page; the same list when the row is
 *   deep-equal, so the echo of a change this tab already made re-renders
 *   nothing;
 * - row exists, still matches, and its sort key moved it → replace + re-sort
 *   page 1 by (last_message_at, id) DESC (rows on later pages are moved to
 *   page 1);
 * - row exists but no longer matches → remove it;
 * - row missing and matches → insert into page 1 + re-sort;
 * - filters not client-evaluable (`q` searches) → patch when present,
 *   otherwise leave the list untouched (staleness handles it).
 */
export function listApplyConversation(
  list: ConversationListData,
  item: ConversationListItem,
  filters: ConversationFilters,
): ConversationListData {
  const matches = conversationMatchesFilters(item, filters);
  if (matches !== false) {
    const inPlace = replaceInPlace(list, item);
    if (inPlace) return inPlace;
  }

  // Remove every existing occurrence, remembering whether we saw one.
  let existed = false;
  const strippedPages = list.pages.map((page) => {
    if (!page.data.some((row) => row.id === item.id)) return page;
    existed = true;
    return { ...page, data: page.data.filter((row) => row.id !== item.id) };
  });

  if (matches === false) {
    if (!existed) return list;
    return { pages: strippedPages, pageParams: list.pageParams };
  }
  if (matches === null && !existed) {
    // Unevaluable filter and the row was never in this list — don't guess.
    return list;
  }

  const pages = strippedPages.slice();
  const first = pages[0] ?? { data: [], next_cursor: null };
  const data = [item, ...first.data].toSorted((a, b) =>
    byKeyDesc(a.last_message_at, a.id, b.last_message_at, b.id),
  );
  pages[0] = { ...first, data };
  return { pages, pageParams: list.pageParams };
}

/**
 * `item` swapped in where the list holds it, when it is there exactly once and
 * still sorts between its neighbours; the same list when it is deep-equal.
 * Null when the row is missing, duplicated, or has to move.
 */
function replaceInPlace(
  list: ConversationListData,
  item: ConversationListItem,
): ConversationListData | null {
  const rows = list.pages.flatMap((page) => page.data);
  const index = rows.findIndex((row) => row.id === item.id);
  if (index === -1 || rows.filter((row) => row.id === item.id).length > 1) {
    return null;
  }
  const inOrder = (a: ConversationListItem | undefined, b: ConversationListItem | undefined) =>
    !a || !b || byKeyDesc(a.last_message_at, a.id, b.last_message_at, b.id) <= 0;
  if (!inOrder(rows[index - 1], item) || !inOrder(item, rows[index + 1])) return null;
  const current = rows[index];
  if (replaceEqualDeep(current, item) === current) return list;
  const pages = list.pages.map((page) =>
    page.data.includes(current)
      ? { ...page, data: page.data.map((row) => (row === current ? item : row)) }
      : page,
  );
  return { pages, pageParams: list.pageParams };
}

/**
 * The cached list row for one conversation, from any loaded list page or any
 * pinned supplement. The row carries the caller's own `unread`, which no
 * detail response does.
 */
export function findListRow(
  queryClient: QueryClient,
  companyId: string,
  conversationId: string,
): ConversationListItem | undefined {
  const cache = queryClient.getQueryCache();
  for (const query of cache.findAll({
    queryKey: keys.conversations.lists(companyId),
  })) {
    const data = query.state.data as ConversationListData | undefined;
    for (const page of data?.pages ?? []) {
      const row = page.data.find((r) => r.id === conversationId);
      if (row) return row;
    }
  }
  for (const query of cache.findAll({
    queryKey: keys.conversations.pinnedRoot(companyId),
  })) {
    const data = query.state.data as Page<ConversationListItem> | undefined;
    const row = data?.data.find((r) => r.id === conversationId);
    if (row) return row;
  }
  return undefined;
}

/** Patch a list row in place by id — no re-sort (status/assignee/tags edits). */
export function listPatchConversation(
  list: ConversationListData,
  conversationId: string,
  patch: Partial<ConversationListItem>,
): ConversationListData {
  let changed = false;
  const pages = list.pages.map((page) => {
    const index = page.data.findIndex((row) => row.id === conversationId);
    if (index === -1 || !changesSomething(page.data[index], patch)) return page;
    changed = true;
    const data = page.data.slice();
    data[index] = { ...data[index], ...patch };
    return { ...page, data };
  });
  if (!changed) return list;
  return { pages, pageParams: list.pageParams };
}

/**
 * Whether a patch would change any field of the row. A delivery receipt or a
 * read echo usually repeats what the cache already holds, and a new object for
 * it made every listener see a change that did not happen.
 */
export function changesSomething<T extends object>(row: T, patch: Partial<T>): boolean {
  return (Object.keys(patch) as (keyof T)[]).some((key) => !Object.is(row[key], patch[key]));
}

/** Flip the per-user unread flag (open-thread /read posts, inbound arrivals). */
export function listSetUnread(
  list: ConversationListData,
  conversationId: string,
  unread: boolean,
): ConversationListData {
  return listPatchConversation(list, conversationId, { unread });
}

/**
 * The fields a patch touched, as they stand in the cache right now.
 *
 * This is what an optimistic mutation needs to undo itself. Rolling back by
 * restoring a whole-thread snapshot also reverted anything that arrived while
 * the request was in flight, so a customer's reply that landed over realtime
 * mid-mutation was deleted from an open thread and did not come back.
 *
 * Returns null when the message is not cached, which is also the right answer:
 * there is nothing to put back.
 */
export function threadInversePatch(
  thread: ThreadData | undefined,
  messageId: string,
  patch: Partial<Message>,
): Partial<Message> | null {
  if (!thread) return null;
  for (const page of thread.pages) {
    const current = page.data.find((message) => message.id === messageId);
    if (!current) continue;
    const inverse: Record<string, unknown> = {};
    for (const key of Object.keys(patch)) {
      inverse[key] = (current as unknown as Record<string, unknown>)[key];
    }
    return inverse;
  }
  return null;
}

/** The same, for the conversation-detail projection's embedded first page. */
export function detailInversePatch(
  detail: ConversationDetail | undefined,
  messageId: string,
  patch: Partial<Message>,
): Partial<Message> | null {
  const current = detail?.messages.data.find((message) => message.id === messageId);
  if (!current) return null;
  const inverse: Record<string, unknown> = {};
  for (const key of Object.keys(patch)) {
    inverse[key] = (current as unknown as Record<string, unknown>)[key];
  }
  return inverse;
}
