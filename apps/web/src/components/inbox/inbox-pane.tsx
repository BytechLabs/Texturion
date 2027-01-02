"use client";

import { ListChecks, Search, SquarePen } from "lucide-react";
import Link from "next/link";
import {
  useParams,
  usePathname,
  useRouter,
  useSearchParams,
} from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { HeaderMoreMenu } from "@/components/ui/header-more-menu";
import { focusSelectionBar } from "@/components/ui/selection-bar";
import { ConversationsNavigation } from "@/components/shell/conversations-navigation";
import { usePhoneLine } from "@/components/shell/phone-line";
import { useT } from "@/i18n/provider";
import { useSavedViews } from "@/lib/api/saved-views";
import { useActiveCompany } from "@/lib/company/provider";
import { useCanReachCustomers, useCanWrite } from "@/lib/hooks/use-may";
import { EMPTY_SELECTION } from "@/lib/inbox/bulk-selection";
import type { BulkSelection } from "@/lib/inbox/bulk-selection";
import { onInboxSearchFocusRequest } from "@/lib/inbox/shortcuts";
import { inboxHref, mergeInboxListParams } from "@/lib/inbox/thread-href";
import { cn } from "@/lib/utils";

import { ConversationList } from "./conversation-list";
import { FilterBar } from "./filter-bar";
import { GettingStartedCard } from "./getting-started-card";
import { hasActiveFilters, isSearchingInbox, parseInboxSearchParams, searchQueryOf, serializeInboxFilters, toConversationFilters } from './filter-url';
import type { InboxUrlFilters } from './filter-url';
import { viewFiltersToUrl } from "./saved-view-filters";
import { SearchResults } from "./search-results";

/**
 * The G4 list pane: filter bar → virtualized conversation list, or grouped
 * search results when a query ≥2 chars is active. (The workspace status banner
 * now lives app-wide in the shell.) URL owns every filter (G3); `router.replace`
 * keeps back-button history clean while filtering.
 */
export function InboxPane({
  compact,
  displayItems,
}: {
  compact: boolean;
  /** Menu items for how the list is drawn. */
  displayItems: React.ReactNode;
}) {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentQuery = searchParams.toString();
  const params = useParams<{ conversationId?: string }>();
  const { userId } = useActiveCompany();
  const { selected, select } = usePhoneLine();

  const filters = useMemo(
    () => parseInboxSearchParams(new URLSearchParams(currentQuery)),
    [currentQuery],
  );
  useEffect(() => {
    if (filters.line) select(filters.line);
  }, [filters.line, select]);

  const setFilters = useCallback(
    (next: InboxUrlFilters) => {
      const query = mergeInboxListParams(currentQuery, serializeInboxFilters(next)).toString();
      router.replace(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    },
    [router, pathname, currentQuery],
  );

  // #280: land on the view this member chose.
  //
  // Only when the URL carries NOTHING. A person who arrived through a link, or
  // who cleared the filters on purpose, has said what they want to see, and a
  // default that overrides that would be a screen that argues with you. The ref
  // makes it a once-per-mount redirect rather than a rule that fights every
  // later navigation back to a bare /inbox.
  const savedViews = useSavedViews("conversations");
  const landed = useRef(false);
  useEffect(() => {
    if (landed.current || pathname !== "/inbox" || currentQuery !== "") return;
    const defaultId = savedViews.data?.defaults.conversations ?? null;
    if (defaultId === null) return;
    const view = savedViews.data?.data.find((v) => v.id === defaultId);
    if (!view) return;
    landed.current = true;
    router.replace(
      `${pathname}${serializeInboxFilters(viewFiltersToUrl(view.filters))}`,
      { scroll: false },
    );
  }, [savedViews.data, currentQuery, router, pathname]);

  const q = searchQueryOf(filters);
  const [searchOpen, setSearchOpen] = useState(false);
  /** Null until picking starts. */
  const [selection, setSelection] = useState<BulkSelection | null>(null);
  const [picking, setPicking] = useState(false);
  const [canPick, setCanPick] = useState(false);
  const canWrite = useCanWrite();
  const canReach = useCanReachCustomers();
  const [searchFocusNonce, setSearchFocusNonce] = useState(0);
  const searchVisible = searchOpen || (filters.q ?? "") !== "";

  const openSearch = useCallback(() => {
    setSearchOpen(true);
    setSearchFocusNonce((n) => n + 1);
  }, []);

  useEffect(() => onInboxSearchFocusRequest(openSearch), [openSearch]);

  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    if (filters.q !== undefined) {
      const { q: _cleared, ...rest } = filters;
      setFilters(rest);
    }
  }, [filters, setFilters]);

  const toggleSearch = useCallback(() => {
    if (searchVisible) {
      closeSearch();
    } else {
      openSearch();
    }
  }, [closeSearch, openSearch, searchVisible]);

  // #548: the same rule the filter bar goes quiet on. Written out twice, the
  // bar could leave a status tab lit over results that ignore it.
  const searching = isSearchingInbox(filters);
  // What was picked, or "all matching", belongs to the list it was picked in. The
  // search results can't be picked at all.
  const list = `${serializeInboxFilters(filters)} ${selected?.id ?? ""}`;
  const [pickedIn, setPickedIn] = useState(list);
  if (pickedIn !== list) {
    setPickedIn(list);
    setSelection(null);
  } else if (searching && selection) {
    setSelection(null);
  }
  const activeConversationId =
    typeof params.conversationId === "string" && params.conversationId !== "new"
      ? params.conversationId
      : null;

  return (
    <div className="flex h-full min-h-0 flex-col bg-app-ground">
      <ConversationsNavigation />
      <FilterBar
        filters={filters}
        onChange={setFilters}
        searchOpen={searchVisible}
        searchFocusNonce={searchFocusNonce}
        onCloseSearch={closeSearch}
        picking={picking}
        search={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("inbox.searchAria")}
            aria-expanded={searchVisible}
            title={t("inbox.searchAria")}
            className={cn("text-muted-foreground", searchVisible && "bg-accent text-app-ink")}
            onClick={toggleSearch}
          >
            <Search className="size-4" strokeWidth={1.75} aria-hidden />
          </Button>
        }
        menu={
          <HeaderMoreMenu name={t("inbox.title")} className="max-[339px]:mx-0" onCloseAutoFocus={focusSelectionBar}>
            {canWrite && (
              <>
                <DropdownMenuItem
                  className="min-h-11 md:min-h-8"
                  disabled={!canPick}
                  onSelect={() => setSelection(EMPTY_SELECTION)}
                >
                  <ListChecks strokeWidth={1.75} aria-hidden />
                  {t("inbox.selectConversations")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            {displayItems}
          </HeaderMoreMenu>
        }
        primary={canReach && (
          <Button asChild size="icon-sm">
            <Link
              href={inboxHref({ conversationId: "new", listQuery: currentQuery })}
              aria-label={t("inbox.newTextAction")}
              title={t("inbox.newTextAction")}
            >
              <SquarePen className="size-4" strokeWidth={1.75} aria-hidden />
            </Link>
          </Button>
        )}
      />
      {searching ? (
        <SearchResults q={q} listQuery={currentQuery} activeConversationId={activeConversationId} />
      ) : (
        <>
          {/* G7 step 7: the dismissible getting-started checklist sits atop
              the list (renders null when dismissed, or once every step is
              done). */}
          <div className="px-4 pb-2 pt-1 empty:hidden">
            <GettingStartedCard />
          </div>
          <ConversationList
            compact={compact}
            filters={toConversationFilters({ ...filters, line: filters.line ?? selected?.id }, userId)}
            hasUrlFilters={hasActiveFilters(filters)}
            activeConversationId={activeConversationId}
            listQuery={currentQuery}
            selection={selection}
            onSelectionChange={setSelection}
            onCanPickChange={setCanPick}
            onPickingChange={setPicking}
          />
        </>
      )}
    </div>
  );
}
