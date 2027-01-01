"use client";

import { useVirtualizer } from "@tanstack/react-virtual";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { useT } from "@/i18n/provider";
import {
  useBulkConversations,
  useConversations,usePinnedConversations
} from "@/lib/api/conversations";
import type { ConversationFilters } from "@/lib/api/filters";
import type { ConversationListItem } from "@/lib/api/types";
import { flattenPages } from "@/lib/api/pagination";
import { sendEach } from "@/lib/api/send-each";
import { useInboxFocus } from "@/lib/inbox/navigation-focus";
import { prefersReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { Checkbox } from "@/components/ui/checkbox";
import { bulkConversationsDone, bulkResultMessage, EMPTY_SELECTION, isRowSelected, selectAllMatching, selectionIds, selectLoaded, toggleRow, undoBulkCalls } from '@/lib/inbox/bulk-selection';
import type { BulkConversationsBody, BulkSelection } from '@/lib/inbox/bulk-selection';
import { undoableToast } from "@/components/ui/optimistic-undo";
import { toast } from "sonner";

import { DeleteConversationsDialog } from "@/components/thread/delete-conversations-dialog";
import { useCanDeleteRecords } from "@/lib/hooks/use-records-delete";
import { useReportPicking } from "@/components/ui/selection-bar";
import { LoadError } from "@/components/ui/load-error";

import { BulkBar } from "./bulk-bar";
import type { RowPlace } from "./use-flip-rows";
import { useFlipRows } from "./use-flip-rows";
import { useInboxShortcuts } from "./use-inbox-shortcuts";
import { ConversationRow } from "./conversation-row";
import {
  ActivationEmptyState,
  FilteredEmptyState,
  InboxListSkeleton,
} from "./empty-states";

const ROW_GAP = 4;
const COMPACT_ROW_ESTIMATE = 56;
const PREVIEW_ROW_ESTIMATE = 80;

/**
 * #11 exit animation: a leaving row (one an external status/spam/assign change
 * dropped from this filter) is captured as a "ghost" at its last on-screen
 * offset and rendered for 150ms playing the leave keyframe, while the real rows
 * FLIP up to close the gap. Ghosts live OUTSIDE the virtualizer's row set, so
 * the live render is never touched — worst case a ghost is skipped (today's
 * instant snap). Mirrors useFlipRows: rows + places are params, so their
 * per-render identity is expected (not a stale-closure hazard).
 */
type RowGhost = { id: string; row: ConversationListItem; top: number };
function useRowExit(
  rows: ConversationListItem[],
  places: ReadonlyMap<string, RowPlace>,
): RowGhost[] {
  const lastRows = useRef<Map<string, ConversationListItem>>(new Map());
  const lastPlaces = useRef<ReadonlyMap<string, RowPlace>>(new Map());
  const [ghosts, setGhosts] = useState<RowGhost[]>([]);

  useLayoutEffect(() => {
    const current = new Map(rows.map((row) => [row.id, row]));
    if (!prefersReducedMotion()) {
      const leaving: RowGhost[] = [];
      for (const [id, row] of lastRows.current) {
        // Only rows that were actually on screen can ghost.
        const top = lastPlaces.current.get(id)?.start;
        if (!current.has(id) && top !== undefined) leaving.push({ id, row, top });
      }
      if (leaving.length > 0) {
        setGhosts((g) => [
          ...g,
          ...leaving.filter((l) => !g.some((x) => x.id === l.id)),
        ]);
        for (const gh of leaving) {
          window.setTimeout(
            () => setGhosts((x) => x.filter((y) => y.id !== gh.id)),
            150,
          );
        }
      }
    }
    lastRows.current = current;
    lastPlaces.current = places;
  }, [rows, places]);

  return ghosts;
}

export function ConversationList({
  compact,
  filters,
  hasUrlFilters,
  activeConversationId,
  listQuery = "",
  selection,
  onSelectionChange,
  onCanPickChange,
  onPickingChange,
}: {
  compact: boolean;
  filters: ConversationFilters;
  hasUrlFilters: boolean;
  activeConversationId: string | null;
  listQuery?: string;
  /** Null outside of picking. */
  selection: BulkSelection | null;
  onSelectionChange: React.Dispatch<React.SetStateAction<BulkSelection | null>>;
  /** Whether there are rows to pick. */
  onCanPickChange?: (canPick: boolean) => void;
  /** Whether the bar for the picked rows is showing. */
  onPickingChange?: (picking: boolean) => void;
}) {
  const t = useT();
  const query = useConversations(filters);
  // #13: pinned threads come complete + server-ordered (pinned_at desc) from
  // their own query, so a pin past the loaded pages still shows at the top. We
  // filter pins out of the main rows to avoid a duplicate; the main list + its
  // keyset cursor are unchanged.
  const pinnedQuery = usePinnedConversations(filters);
  // Dedup by id (not "drop every pin") so a pin beyond the supplement's page
  // still shows via the main list rather than vanishing.
  const rows = useMemo(() => {
    const pinnedRows = pinnedQuery.data?.data ?? [];
    const pinnedIds = new Set(pinnedRows.map((row) => row.id));
    return [
      ...pinnedRows,
      ...flattenPages(query.data).filter((row) => !pinnedIds.has(row.id)),
    ];
  }, [pinnedQuery.data, query.data]);

  // #275 multi-select. `loadedIds` is what the client can name; anything wider
  // than that is filter mode, which the SERVER resolves — see
  // lib/inbox/bulk-selection.ts for why those are different things.
  const loadedIds = useMemo(() => rows.map((row) => row.id), [rows]);
  const toggle = useCallback(
    (id: string) =>
      onSelectionChange((current) => toggleRow(current ?? EMPTY_SELECTION, id, loadedIds)),
    [loadedIds, onSelectionChange],
  );
  const bulk = useBulkConversations();
  // #691: delete takes named ids, so it is offered for a pointed-at selection
  // only, and only to members who hold records.delete.
  const canDelete = useCanDeleteRecords();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const selectedIds = selection && selectionIds(selection);
  const loading = query.isPending || pinnedQuery.isLoading;
  const canPick = rows.length > 0 && !loading;
  const picking = selection !== null && canPick;
  useReportPicking(canPick, onCanPickChange);
  useReportPicking(picking, onPickingChange);

  /**
   * Run one bulk action, then offer ONE undo for the batch.
   *
   * The toast is built from the RESPONSE (`bulkResultMessage`), never from the
   * selection: the two differ whenever a row was on a denied number, already
   * gone, or past the cap, and that difference is what #275 says must not be
   * swallowed. The undo replays the server's own `previous` values back, grouped,
   * so 300 threads that were a mix of new/open/waiting each land where they were
   * (docs/UNDO-AUDIT.md §4).
   */
  const runBulkRequest = (request: BulkConversationsBody, onFailed?: () => void) => {
    const onError = () => toast.error(t("inbox.bulkActionFailed"));
    sendEach(bulk, request, {
      onSuccess: (result) => {
        onSelectionChange(null);
        const message = bulkResultMessage(bulkConversationsDone(request), result, t);
        const undoCalls = undoBulkCalls(result, request);
        if (undoCalls.length === 0) {
          toast.success(message);
          return;
        }
        undoableToast({
          undoLabel: t("thread.undo"),
          message,
          onUndo: () => {
            for (const call of undoCalls) sendEach(bulk, call, { onError });
          },
        });
      },
      onError: () => {
        onFailed?.();
        onError();
      },
    });
  };
  const runBulk = (body: Omit<BulkConversationsBody, "ids" | "filter">, onFailed?: () => void) => {
    const ids = selectedIds;
    runBulkRequest({ ...body, ...(ids ? { ids } : { filter: filters }) }, onFailed);
  };
  /** #694: a keyboard shortcut acting on one named row. */
  const runBulkOn = (ids: string[], body: Omit<BulkConversationsBody, "ids" | "filter">) =>
    runBulkRequest({ ...body, ids });

  const scrollRef = useRef<HTMLDivElement>(null);
  const rowElements = useRef<Map<string, HTMLElement>>(new Map());

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => compact ? COMPACT_ROW_ESTIMATE : PREVIEW_ROW_ESTIMATE,
    gap: ROW_GAP,
    overscan: 8,
    getItemKey: (index) => rows[index]?.id ?? index,
  });

  const virtualItems = virtualizer.getVirtualItems();

  const places = new Map<string, RowPlace>();
  for (const item of virtualItems) {
    const row = rows[item.index];
    if (row) places.set(row.id, item);
  }
  useFlipRows(rowElements, places);
  const ghosts = useRowExit(rows, places);
  const focus = useInboxFocus();
  useEffect(() => {
    const request = focus?.current;
    if (activeConversationId || window.location.pathname !== "/inbox") return;
    if (!request || request.headingPending) return;
    const index = rows.findIndex(({ id }) => id === request.conversationId);
    if (index !== -1) virtualizer.scrollToIndex(index);
  }, [activeConversationId, focus, rows, virtualizer]);

  // #694: j/k/e/s/a/l/r/u / ? on the list.
  const shortcuts = useInboxShortcuts({
    rows,
    activeConversationId,
    listQuery,
    scrollToIndex: (index) => virtualizer.scrollToIndex(index),
    runBulkOn,
    onPick: picking ? toggle : undefined,
  });

  // Infinite scroll: fetch the next cursor page as the end approaches.
  const lastIndex = virtualItems[virtualItems.length - 1]?.index ?? 0;
  useEffect(() => {
    if (
      rows.length > 0 &&
      lastIndex >= rows.length - 5 &&
      query.hasNextPage &&
      !query.isFetchingNextPage
    ) {
      void query.fetchNextPage();
    }
  }, [lastIndex, rows.length, query]);

  // Skeleton on FIRST load only (G4) — realtime updates never skeleton. The pinned
  // rows go on top, so showing the others first would move them.
  if (loading) return <InboxListSkeleton />;

  // #299: DATA OUTRANKS THE ERROR CARD. React Query keeps the last successful
  // pages when a refetch fails, and this branch threw them away — so a network
  // blip replaced a fully-populated inbox with "we couldn't load your
  // conversations", which is both false (they are loaded) and alarming. The
  // card is for having nothing to show, which is the only time it is true.
  //
  // The stale rows stay put and the shell's connection banner explains why they
  // may be behind; a per-list marker on top of that would be the same sentence
  // twice on a surface a crew reads all day.
  if (query.isError && rows.length === 0) {
    return (
      <LoadError
        variant="fill"
        message={t("inbox.listLoadFailed")}
        onRetry={() => void query.refetch()}
      />
    );
  }

  if (rows.length === 0) {
    return hasUrlFilters ? (
      <FilteredEmptyState
        snoozed={filters.snoozed === "only"}
        awaiting={filters.awaiting === "only"}
      />
    ) : (
      <ActivationEmptyState />
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {shortcuts.overlays}
      <p role="status" aria-live="polite" className="sr-only">
        {shortcuts.announcement}
      </p>
      {/* #275: only while picking. */}
      {picking && (
        <BulkBar
          selection={selection}
          loadedIds={loadedIds}
          hasMore={query.hasNextPage}
          pending={bulk.isPending}
          onSelectLoaded={() => onSelectionChange(selectLoaded(loadedIds))}
          onSelectAllMatching={() => onSelectionChange(selectAllMatching())}
          onClear={() => onSelectionChange(null)}
          onMarkRead={() => runBulk({ action: "mark_read" })}
          onClose={() => runBulk({ action: "set_status", target_status: "closed" })}
          onSpam={() => runBulk({ action: "set_spam", target_spam: true })}
          onAssign={(userId) => runBulk({ action: "assign", target_user_id: userId })}
          onTag={(tagId, action, failed) =>
            runBulk({ action: action === "add" ? "add_tag" : "remove_tag", target_tag_id: tagId }, failed)
          }
          selectedTagIds={
            selection.mode === "ids"
              ? rows
                  .filter((row) => selection.ids.has(row.id))
                  .map((row) => row.tags.map((tag) => tag.id))
              : null
          }
          onDelete={
            canDelete && selectedIds !== null
              ? () => setConfirmingDelete(true)
              : undefined
          }
        />
      )}
      {canDelete && selectedIds !== null && (
        <DeleteConversationsDialog
          ids={selectedIds}
          open={confirmingDelete}
          onOpenChange={setConfirmingDelete}
          onDeleted={() => onSelectionChange(null)}
        />
      )}
    <div
      ref={scrollRef}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 pb-3 pt-1.5"
    >
      <div
        role="list"
        aria-label={t("inbox.listAria")}
        className="relative w-full"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualItems.map((item) => {
          const row = rows[item.index];
          if (!row) return null;
          return (
            <div
              key={item.key}
              role="listitem"
              // Virtualization keeps only visible rows in the DOM, so tell
              // screen readers the true list size + this row's position —
              // otherwise they announce "N of <few>" instead of the real total.
              aria-setsize={rows.length}
              aria-posinset={item.index + 1}
              data-index={item.index}
              ref={(el) => {
                virtualizer.measureElement(el);
                if (el) rowElements.current.set(row.id, el);
                else rowElements.current.delete(row.id);
              }}
              data-picking={picking}
              className="group/list absolute inset-x-0 top-0"
              style={{ transform: `translateY(${item.start}px)` }}
            >
              <ConversationRow
                compact={compact}
                conversation={row}
                active={row.id === activeConversationId}
                picked={picking && isRowSelected(selection, row.id)}
                onPick={picking ? toggle : undefined}
                cursor={row.id === shortcuts.cursorId}
                spamView={filters.is_spam === true}
                listQuery={listQuery}
              />
              {/* #275: a sibling of the row's <Link>, never inside it: a control in
                  an anchor is invalid HTML and every click on it would also
                  navigate. It takes the avatar's place on hover, on focus and
                  while picking. */}
              <div
                className={cn(
                  "pointer-events-none absolute left-[13px] z-10 grid place-items-center transition-opacity",
                  compact ? "top-[9px] size-8" : "top-[13px] size-10",
                  picking
                    ? "opacity-100"
                    : "opacity-0 focus-within:opacity-100 group-hover/list:opacity-100",
                )}
              >
                <Checkbox
                  className="pointer-events-auto relative after:absolute after:-inset-2.5"
                  checked={picking && isRowSelected(selection, row.id)}
                  aria-label={t("inbox.listSelectRowAria", {
                    name: row.contact.name ?? row.contact.phone_e164,
                  })}
                  onCheckedChange={() => toggle(row.id)}
                />
              </div>
            </div>
          );
        })}
        {/* #11: leaving ghosts — a snapshot of the just-removed row fading out
            in place. `inert` (not just aria-hidden) so the ConversationRow's
            <Link> inside is removed from BOTH the a11y tree AND the tab order —
            aria-hidden alone left a keyboard user able to Tab into an
            invisible, animating-out row. */}
        {ghosts.map((ghost) => (
          <div
            key={`ghost-${ghost.id}`}
            inert
            className="app-motion-row-leave pointer-events-none absolute inset-x-0 top-0"
            style={{ transform: `translateY(${ghost.top}px)` }}
          >
            <ConversationRow
              compact={compact}
              conversation={ghost.row}
              active={false}
              spamView={filters.is_spam === true}
            />
          </div>
        ))}
      </div>
      {query.isFetchingNextPage && (
        <p
          role="status"
          aria-live="polite"
          className="p-3 text-center text-xs text-muted-foreground"
        >
          {t("inbox.listLoadingMore")}
        </p>
      )}
    </div>
    </div>
  );
}
