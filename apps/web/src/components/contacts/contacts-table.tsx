"use client";

import { ListSkeleton } from "@/components/ui/list-skeleton";
import { useQueryClient } from "@tanstack/react-query";
import { Users } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

import { roleHasCapability } from "@loonext/shared";

import { EmptyState } from "@/components/ui/empty-state";
import { LoadError } from "@/components/ui/load-error";
import { BlockedBadge, OptedOutBadge } from "@/components/blocked/blocked-badge";
import { useBlockedNumber } from "@/components/blocked/block-number";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { contactDetailOptions, useContacts } from '@/lib/api/contacts';
import type { ContactListItem } from "@/lib/api/types";
import { ContactActiveFilters, ContactListFilter } from "@/components/contacts/contact-filter";
import { ContactsBulkBar } from "@/components/contacts/contacts-bulk-bar";
import { useContactActions } from "@/components/contacts/contact-record-actions";
import { RecordContextMenu } from "@/components/ui/record-menu";
import { useT } from "@/i18n/provider";
import { useActiveCompany, useCompanyId } from "@/lib/company/provider";
import { flattenPages } from "@/lib/api/pagination";
import { contactDisplayName } from "@/lib/format/phone";
import { Timestamp } from "@/components/ui/timestamp";
import { SearchField } from "@/components/ui/search-field";
import { ResultsStatus } from "@/components/ui/results-status";
import { PICKED_ROW_CLASS, useReportPicking } from "@/components/ui/selection-bar";
import { cn } from "@/lib/utils";
import { contactsViewFromSearch, writeField, writeQuery, writeSort, writeTag } from "@/lib/url/contact-list-url";

const SEARCH_DEBOUNCE_MS = 250;
const HOVER_PREFETCH_MS = 100;
const TAGS_ON_ROW = 2;

/** The picked contacts. Null outside of picking. */
export type ContactSelection = ReadonlySet<string> | null;

/**
 * #712: right-click, long-press or the menu key on a contact row opens the
 * contact's one action list (the same one the contact page's ⋯ opens).
 */
function ContactRowMenu({
  contact,
  children,
}: {
  contact: Parameters<typeof useContactActions>[0]["contact"];
  children: React.ReactElement;
}) {
  const { actions, dialogs } = useContactActions({
    contact,
    openHref: `/contacts/${contact.id}`,
  });
  return (
    <>
      <RecordContextMenu actions={actions}>{children}</RecordContextMenu>
      {dialogs}
    </>
  );
}

function SkeletonRows() {
  const t = useT();
  return (
    <ListSkeleton
      rows={6}
      label={t("contacts.loadingContacts")}
      className="p-4"
    />
  );
}

/** Owns the typed text, so a keystroke re-renders the box and not the table. */
function ContactSearch({
  query,
  onSettle,
}: {
  query: string;
  onSettle: (query: string) => void;
}) {
  const t = useT();
  const [input, setInput] = useState(query);
  const written = useRef(query);
  const [seen, setSeen] = useState(query);
  // A URL this box did not write, such as the nav link to plain /contacts, replaces the text.
  if (query !== seen) {
    setSeen(query);
    if (query !== written.current) setInput(query);
  }
  useEffect(() => {
    const handle = setTimeout(() => {
      written.current = input.trim();
      onSettle(written.current);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [input, onSettle]);
  return (
    <SearchField
      containerClassName="min-w-0 flex-1 sm:max-w-sm"
      value={input}
      onValueChange={setInput}
      placeholder={t("contacts.searchPlaceholder")}
      aria-label={t("contacts.searchLabel")}
    />
  );
}

/** On a phone the boxes are only there while picking. */
const PICK_CELL_CLASS =
  "hidden w-9 pl-3 md:table-cell group-data-[picking=true]/list:table-cell";
const NAME_CELL_CLASS = "max-md:pl-4 max-md:pr-4 group-data-[picking=true]/list:pl-2";

const ContactRow = memo(ContactRowView);

function ContactRowView({
  contact,
  selected,
  canPick,
  isPicking,
  onToggle,
}: {
  contact: ContactListItem;
  selected: boolean;
  /** Whether the reader can do anything to picked rows. */
  canPick: boolean;
  /** A ref, so the first pick doesn't redraw every row. */
  isPicking: React.RefObject<boolean>;
  onToggle: (id: string, on: boolean) => void;
}) {
  const t = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const companyId = useCompanyId();
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const href = `/contacts/${contact.id}`;
  const name = contactDisplayName(contact, t);
  const tags = contact.tags ?? [];
  const { blocked } = useBlockedNumber(contact.phone_e164);
  // A contact with no name goes by its number, which is then on the row already.
  const number = contact.name?.trim() ? (
    <CopyablePhoneNumber number={contact.phone_e164} inRow />
  ) : null;

  // Starts the detail read before the route lands, so the page opens on it.
  function prefetch() {
    void queryClient.query(contactDetailOptions(companyId, contact.id)).catch(() => undefined);
  }
  const cancelHover = useCallback(() => {
    if (hoverTimer.current !== null) clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
  }, []);
  useEffect(() => cancelHover, [cancelHover]);

  // A CSV import or note edit does not count as conversation activity.
  const activity = contact.last_activity_at ? (
    <Timestamp at={contact.last_activity_at} style="short" />
  ) : (
    <>
      <span aria-hidden>–</span>
      <span className="sr-only">{t("contacts.noTextingActivity")}</span>
    </>
  );

  return (
    <ContactRowMenu contact={contact}>
      <TableRow
        className={cn("group/row group/phone cursor-pointer", selected && PICKED_ROW_CLASS)}
        onFocus={prefetch}
        onTouchStart={prefetch}
        onPointerEnter={(event) => {
          if (event.pointerType !== "mouse") return;
          cancelHover();
          hoverTimer.current = setTimeout(prefetch, HOVER_PREFETCH_MS);
        }}
        onPointerLeave={cancelHover}
        // While picking, a press anywhere picks: neither the link nor the copy button acts.
        onClickCapture={(event) => {
          if (
            !isPicking.current ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey ||
            (event.target as HTMLElement).closest("[role=checkbox]")
          ) {
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          onToggle(contact.id, !selected);
        }}
        // Mouse convenience only. Keyboard and screen reader users get the
        // real link in the name cell, so the row itself stays a plain table row.
        onClick={(event) => {
          const target = event.target as HTMLElement;
          if (
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey ||
            target.closest("button")
          ) {
            return;
          }
          prefetch();
          // The name link navigates by itself and prevents the default.
          if (event.defaultPrevented || target.closest("a")) return;
          router.push(href);
        }}
      >
        {canPick && (
          <TableCell className={PICK_CELL_CLASS}>
            {/* Its space is always there on a computer, so nothing moves when it shows. */}
            <Checkbox
              className="opacity-0 group-hover/row:opacity-100 group-data-[picking=true]/list:opacity-100 focus-visible:opacity-100"
              aria-label={t("contacts.selectContact", { name })}
              checked={selected}
              onCheckedChange={(on) => onToggle(contact.id, on === true)}
            />
          </TableCell>
        )}
        <TableCell className={cn(NAME_CELL_CLASS, "py-2.5 font-medium whitespace-normal")}>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Link
              href={href}
              className="rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {name}
            </Link>
            {blocked && <BlockedBadge />}
            {contact.opted_out && <OptedOutBadge />}
            {tags.slice(0, TAGS_ON_ROW).map((tag) => (
              <span
                key={tag.id}
                className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground"
              >
                {tag.name}
              </span>
            ))}
            {tags.length > TAGS_ON_ROW && (
              <span className="text-[11px] text-muted-foreground">
                +{tags.length - TAGS_ON_ROW}
              </span>
            )}
          </span>
          <div className="mt-0.5 flex items-center gap-x-3 text-xs font-normal tabular-nums text-muted-foreground md:hidden">
            {number}
            <span className="ml-auto">
              <span className="sr-only">{t("contacts.fieldLastActivity")} </span>
              {activity}
            </span>
          </div>
        </TableCell>
        <TableCell className="hidden tabular-nums text-muted-foreground md:table-cell">
          {number}
        </TableCell>
        <TableCell className="hidden pr-4 text-right tabular-nums text-muted-foreground md:table-cell">
          {activity}
        </TableCell>
      </TableRow>
    </ContactRowMenu>
  );
}

/** The contact list (G6): search, filter, the rows, and the bar for picked ones. */
export function ContactsTable({
  selection,
  onSelectionChange,
  onCanPickChange,
  onPickingChange,
  duplicates,
  emptyAction,
}: {
  selection: ContactSelection;
  onSelectionChange: React.Dispatch<React.SetStateAction<ContactSelection>>;
  /** Whether there are rows to pick, for somebody who may. */
  onCanPickChange?: (canPick: boolean) => void;
  /** Whether the bar for the picked rows is showing. */
  onPickingChange?: (picking: boolean) => void;
  /** The row about two contacts that look like one. It belongs to the whole list. */
  duplicates?: React.ReactNode;
  /** The one button of the list nobody is on yet. */
  emptyAction?: React.ReactNode;
}) {
  const t = useT();
  const selectAllId = useId();
  const { role } = useActiveCompany();
  const canEdit = roleHasCapability(role, "conversations.note");
  const canMerge = roleHasCapability(role, "settings.manage");
  const canExport = roleHasCapability(role, "contacts.bulk");
  const mayPick = canEdit || canMerge || canExport;
  // #291 / #695: the search, the tag and the one-field answer, from the URL.
  const searchParams = useSearchParams();
  const { query, tagId: tagFilter, field: fieldFilter, sort } =
    contactsViewFromSearch(searchParams);

  const contacts = useContacts(query, { field: fieldFilter, tagId: tagFilter, sort });
  const rows = useMemo(() => flattenPages(contacts.data), [contacts.data]);
  const searching = query.trim() !== "";
  const narrowed = searching || tagFilter !== undefined || fieldFilter !== undefined;
  const nobodyYet =
    contacts.isSuccess && !contacts.isPlaceholderData && rows.length === 0 && !narrowed;

  // The selection is only ever rows still on screen: a delete, a merge or a
  // new filter drops the ones that left, so the bar never counts a ghost.
  const selectedRows = useMemo(
    () => rows.filter((row) => selection?.has(row.id)),
    [rows, selection],
  );
  const canPick = mayPick && !contacts.isError && rows.length > 0;
  const picking = selection !== null && canPick;
  useReportPicking(canPick, onCanPickChange);
  useReportPicking(picking, onPickingChange);
  const isPicking = useRef(picking);
  useEffect(() => {
    isPicking.current = picking;
  }, [picking]);
  const allSelected = rows.length > 0 && selectedRows.length === rows.length;
  const toggleRow = useCallback(
    (id: string, on: boolean) =>
      onSelectionChange((current) => {
        const next = new Set(current);
        if (on) next.add(id);
        else next.delete(id);
        return next.size > 0 ? next : null;
      }),
    [onSelectionChange],
  );

  let tableBody;
  if (contacts.isPending) {
    tableBody = <SkeletonRows />;
  } else if (contacts.isError) {
    tableBody = (
      <div className="p-4">
        <LoadError onRetry={() => void contacts.refetch()} />
      </div>
    );
  } else if (nobodyYet) {
    tableBody = (
      <EmptyState
        icon={<Users strokeWidth={1.5} aria-hidden />}
        title={t("contacts.emptyTitle")}
        action={emptyAction ?? undefined}
      />
    );
  } else if (rows.length === 0) {
    let title = t("contacts.filteredEmptyTitle");
    if (searching) title = t("contacts.noMatchesFor", { query: query.trim() });
    else if (tagFilter !== undefined) title = t("contacts.tagFilteredEmptyTitle");
    tableBody = <EmptyState title={title} />;
  } else {
    tableBody = (
      <>
        <Table>
          <TableHeader className="hidden md:table-header-group group-data-[picking=true]/list:table-header-group">
            <TableRow>
              {mayPick && (
                <TableHead className={PICK_CELL_CLASS}>
                  <Checkbox
                    id={selectAllId}
                    className="invisible group-data-[picking=true]/list:visible"
                    aria-label={t("tasks.selectAll", { count: rows.length })}
                    checked={allSelected || (selectedRows.length > 0 && "indeterminate")}
                    onCheckedChange={(on) =>
                      onSelectionChange(on === true ? new Set(rows.map((row) => row.id)) : null)
                    }
                  />
                </TableHead>
              )}
              <TableHead className={NAME_CELL_CLASS}>
                {/* A phone has no column titles, so while picking this names the box. */}
                <label htmlFor={selectAllId} className="md:hidden">
                  {t("tasks.selectAll", { count: rows.length })}
                </label>
                <span className="hidden md:inline">{t("contacts.fieldName")}</span>
              </TableHead>
              <TableHead className="hidden md:table-cell">{t("contacts.fieldNumber")}</TableHead>
              <TableHead className="hidden pr-4 text-right md:table-cell">
                {t("contacts.fieldLastActivity")}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((contact) => (
              <ContactRow
                key={contact.id}
                contact={contact}
                selected={selection?.has(contact.id) ?? false}
                canPick={mayPick}
                isPicking={isPicking}
                onToggle={toggleRow}
              />
            ))}
          </TableBody>
        </Table>
        {contacts.hasNextPage && (
          <div className="border-t p-3 text-center">
            <Button
              variant="ghost"
              size="sm"
              disabled={contacts.isFetchingNextPage}
              onClick={() => void contacts.fetchNextPage()}
            >
              {contacts.isFetchingNextPage
                ? t("contacts.loading")
                : t("contacts.loadMore")}
            </Button>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {!nobodyYet && (
        <div className="flex items-center gap-2">
          <ContactSearch query={query} onSettle={writeQuery} />
          <ContactListFilter
            sort={sort}
            onSort={writeSort}
            field={fieldFilter}
            onField={writeField}
            tag={tagFilter}
            onTag={writeTag}
          />
        </div>
      )}
      <ContactActiveFilters
        sort={nobodyYet ? "name" : sort}
        onSort={writeSort}
        field={fieldFilter}
        onField={writeField}
        tag={tagFilter}
        onTag={writeTag}
      />
      {!narrowed && !picking && duplicates}

      <ResultsStatus
        query={query}
        count={contacts.isSuccess && !contacts.isPlaceholderData ? rows.length : null}
      />
      {picking && (
        <ContactsBulkBar
          selected={selectedRows}
          canEdit={canEdit}
          canMerge={canMerge}
          canExport={canExport}
          onClear={() => onSelectionChange(null)}
        />
      )}
      <div data-picking={picking} className="group/list rounded-lg border bg-card">
        {tableBody}
      </div>
    </div>
  );
}
