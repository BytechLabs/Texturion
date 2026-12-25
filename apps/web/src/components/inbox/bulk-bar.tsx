"use client";

import { Check, CheckCheck, MailOpen, ShieldAlert, Trash2, UserPlus } from "lucide-react";

import { MemberAvatar, useMemberNames } from "@/components/inbox/member-avatar";
import { SelectionBar } from "@/components/ui/selection-bar";
import { TagChecklist } from "@/components/ui/tag-checklist";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import { useT } from "@/i18n/provider";
import { useTags } from "@/lib/api/tags";
import { canEscalate, isEmpty, selectionCount } from '@/lib/inbox/bulk-selection';
import type { BulkSelection } from '@/lib/inbox/bulk-selection';

/**
 * #275 — the selection bar over the inbox list.
 *
 * Appears only while picking, and replaces nothing: the shared
 * `SelectionBar` puts it at the foot of the list, because a bar that displaces
 * the list makes the row you just ticked jump out from under the pointer.
 *
 * *The count is never invented.* In filter mode the label reads "All matching"
 * with no number in it, because the client does not know the number: the server
 * counts the set when it runs the action. A confident "340 selected" that acts on
 * the 25 loaded rows is the exact trap #275 names.
 *
 * *The escalation is a separate, explicit step.* Ticking every visible row does
 * not silently widen the selection; the menu offers a step that says what it will do.
 *
 * No bulk send, and there is nothing here to add it to: the actions are a fixed
 * list, and the server rejects anything outside it.
 */
export function BulkBar({
  selection,
  loadedIds,
  hasMore,
  pending,
  onSelectLoaded,
  onSelectAllMatching,
  onClear,
  onMarkRead,
  onClose,
  onSpam,
  onAssign,
  onTag,
  selectedTagIds,
  onDelete,
}: {
  selection: BulkSelection;
  loadedIds: readonly string[];
  hasMore: boolean;
  pending: boolean;
  onSelectLoaded: () => void;
  onSelectAllMatching: () => void;
  onClear: () => void;
  onMarkRead: () => void;
  onClose: () => void;
  onSpam: () => void;
  onAssign: (userId: string | null) => void;
  onTag: (tagId: string, action: "add" | "remove") => void;
  /** #713: each selected row's tag ids; null when the selection is a filter. */
  selectedTagIds: readonly (readonly string[])[] | null;
  /** #691: absent when the member cannot delete records, or the selection is
   *  a filter (the delete endpoint takes named ids only, never a filter). */
  onDelete?: () => void;
}) {
  const t = useT();
  const memberNames = useMemberNames();
  const tags = useTags();
  const hasPicked = !isEmpty(selection);
  const showEscalate = canEscalate(selection, loadedIds, hasMore);
  // The step BEFORE the escalation: without it, reaching "all matching" would
  // mean ticking every visible row by hand, which is the tedium this issue is
  // about. Progressive disclosure — one row, then the page, then the filter.
  const showSelectLoaded =
    selection.mode === "ids" &&
    loadedIds.length > 0 &&
    !loadedIds.every((id) => selection.ids.has(id));

  return (
    <SelectionBar
      className="mx-2.5 mb-2"
      count={selectionCount(selection)}
      onLeave={onClear}
      pending={pending}
      main={{
        label: t("inbox.bulkClose"),
        icon: <Check className="size-3.5" strokeWidth={1.75} aria-hidden />,
        disabled: !hasPicked,
        onPress: onClose,
      }}
      menu={
        <>
          {showSelectLoaded && (
            <DropdownMenuItem onSelect={onSelectLoaded}>
              <CheckCheck strokeWidth={1.75} aria-hidden />
              {t("inbox.bulkSelectAllLoaded", { count: loadedIds.length })}
            </DropdownMenuItem>
          )}
          {showEscalate && (
            // Explicit, and it says what it will do rather than "Select all".
            <DropdownMenuItem onSelect={onSelectAllMatching}>
              <CheckCheck strokeWidth={1.75} aria-hidden />
              {t("inbox.bulkSelectAllMatching")}
            </DropdownMenuItem>
          )}
          {hasPicked && (
            <>
              {(showSelectLoaded || showEscalate) && <DropdownMenuSeparator />}
              <DropdownMenuItem onSelect={onMarkRead}>
                <MailOpen strokeWidth={1.75} aria-hidden />
                {t("inbox.bulkMarkRead")}
              </DropdownMenuItem>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <UserPlus strokeWidth={1.75} aria-hidden />
                  {t("inbox.bulkAssignTo")}
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="max-h-72 overflow-y-auto">
                  {[...memberNames.entries()].map(([userId, name]) => (
                    <DropdownMenuItem key={userId} onSelect={() => onAssign(userId)}>
                      <MemberAvatar name={name} memberId={userId} />
                      {name}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuItem onSelect={() => onAssign(null)}>
                    {t("inbox.bulkNobody")}
                  </DropdownMenuItem>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              {(tags.data?.data.length ?? 0) > 0 && (
                <TagChecklist
                  submenuLabel={t("inbox.bulkTags")}
                  tags={tags.data?.data ?? []}
                  itemTagIds={selectedTagIds}
                  selectionKey={selection.mode === "ids" ? [...selection.ids].toSorted().join(",") : "filter"}
                  onToggle={(tag, action) => onTag(tag.id, action)}
                />
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={onSpam}>
                <ShieldAlert strokeWidth={1.75} aria-hidden />
                {t("inbox.bulkSpam")}
              </DropdownMenuItem>
              {onDelete && (
                <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                  <Trash2 strokeWidth={1.75} aria-hidden />
                  {t("trash.bulkDelete")}
                </DropdownMenuItem>
              )}
            </>
          )}
        </>
      }
    />
  );
}
