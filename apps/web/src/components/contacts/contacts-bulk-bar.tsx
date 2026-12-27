"use client";

import { Download, Merge, Tag, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { MergeDialog } from "@/components/contacts/duplicate-contacts";
import { SelectionBar } from "@/components/ui/selection-bar";
import { TagChecklist } from "@/components/ui/tag-checklist";
import type { ChecklistTag } from "@/components/ui/tag-checklist";
import { undoableToast } from "@/components/ui/optimistic-undo";
import { useT } from "@/i18n/provider";
import { useBulkContacts } from '@/lib/api/contacts';
import type { ContactBulkRequest, DuplicatePair } from '@/lib/api/contacts';
import { useExportContacts } from "@/lib/api/contacts-export-hook";
import { ApiError } from "@/lib/api/error";
import { useTags } from "@/lib/api/tags";
import type { ContactListItem } from "@/lib/api/types";
import { useCanDeleteRecords, useDeletedToast } from "@/lib/hooks/use-records-delete";
import type { RecordAction } from "@/lib/record-actions/types";

/**
 * #695 - the selection bar over the customer list.
 *
 * Shown while picking, in the shared `SelectionBar`.
 *
 * *Ethical Friction.* Tag and untag apply at once. Delete asks first, because it
 * takes many customers off the list. All three offer an Undo built from what the
 * server says it changed (docs/UNDO-AUDIT.md).
 *
 * There is no bulk text. Selecting customers and composing to all of them is a
 * mass-texting tool, which this product deliberately does not have.
 */
export function ContactsBulkBar({
  selected,
  canEdit,
  canMerge,
  canExport,
  onClear,
}: {
  selected: ContactListItem[];
  /** Tagging, untagging and deleting need `conversations.note`. */
  canEdit: boolean;
  /** Merging needs `settings.manage`, the same gate as the merge route. */
  canMerge: boolean;
  /** Exporting needs `contacts.bulk`. */
  canExport: boolean;
  onClear: () => void;
}) {
  const t = useT();
  const canDeleteRecords = useCanDeleteRecords();
  const announceDeleted = useDeletedToast();
  const tags = useTags();
  const bulk = useBulkContacts();
  const exportContacts = useExportContacts();
  const [merging, setMerging] = useState<DuplicatePair | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const ids = selected.map((row) => row.id);
  const tagList = tags.data?.data ?? [];

  function run(request: ContactBulkRequest, onDone: (applied: string[]) => void, onFailed?: () => void) {
    bulk.mutate(request, {
      onSuccess: (result) => {
        if (result.failed.length > 0) {
          toast.warning(t("contacts.bulkSomeMissing", { count: result.failed.length }));
        }
        onDone(result.applied.map((row) => row.id));
      },
      onError: (cause) => {
        onFailed?.();
        toast.error(cause instanceof ApiError ? cause.message : t("contacts.bulkFailed"));
      },
    });
  }

  function changeTag(action: "add_tag" | "remove_tag", tag: ChecklistTag, onFailed: () => void) {
    run({ action, ids, tag_id: tag.id }, (applied) => {
      if (applied.length === 0) {
        toast(t("contacts.bulkNothingChanged"));
        return;
      }
      const inverse = action === "add_tag" ? "remove_tag" : "add_tag";
      undoableToast({
        undoLabel: t("thread.undo"),
        message: t(
          action === "add_tag" ? "contacts.bulkTagged" : "contacts.bulkUntagged",
          { count: applied.length, tag: tag.name },
        ),
        // Only the rows that actually changed go back, so an undo never strips
        // a tag somebody already had.
        onUndo: () =>
          run({ action: inverse, ids: applied, tag_id: tag.id }, () => undefined),
      });
    }, onFailed);
  }

  const mergePair: DuplicatePair | null =
    selected.length === 2
      ? {
          contact_a: selected[0].id,
          name_a: selected[0].name,
          phone_a: selected[0].phone_e164,
          contact_b: selected[1].id,
          name_b: selected[1].name,
          phone_b: selected[1].phone_e164,
          reason: "",
        }
      : null;

  const exportSelected = () =>
    exportContacts.mutate(
      { q: "", ids },
      {
        onError: (cause) =>
          toast.error(cause instanceof ApiError ? cause.message : t("contacts.exportFailed")),
      },
    );

  const actions: RecordAction[] = [
    {
      id: "export",
      label: t("contacts.bulkExport"),
      icon: Download,
      group: "state",
      allowed: selected.length > 0 && canExport,
      onSelect: exportSelected,
    },
    {
      id: "merge",
      label: t("contacts.bulkMerge"),
      icon: Merge,
      group: "state",
      allowed: canMerge && mergePair !== null,
      onSelect: () => setMerging(mergePair),
    },
    {
      id: "delete",
      label: t("contacts.bulkDelete"),
      icon: Trash2,
      group: "danger",
      allowed: selected.length > 0 && canDeleteRecords,
      destructive: true,
      onSelect: () => setConfirmingDelete(true),
    },
  ];

  return (
    <>
      <SelectionBar
        count={selected.length}
        onLeave={onClear}
        pending={bulk.isPending || exportContacts.isPending}
        main={
          canEdit
            ? {
                label: t("contacts.bulkTags"),
                icon: <Tag className="size-3.5" strokeWidth={1.75} aria-hidden />,
                disabled: selected.length === 0,
                choices: (
                  <TagChecklist
                    tags={tagList}
                    itemTagIds={selected.map((row) => (row.tags ?? []).map((tag) => tag.id))}
                    selectionKey={ids.join(",")}
                    emptyLabel={t("contacts.bulkNoTags")}
                    onToggle={(tag, action, failed) =>
                      changeTag(action === "add" ? "add_tag" : "remove_tag", tag, failed)
                    }
                  />
                ),
              }
            : undefined
        }
        actions={actions}
      />

      <MergeDialog pair={merging} onClose={() => setMerging(null)} />

      <ConfirmDialog
        open={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        title={t("contacts.bulkDeleteTitle", { count: selected.length })}
        description={t("contacts.bulkDeleteBody")}
        confirmLabel={t("contacts.bulkDeleteConfirm", { count: selected.length })}
        pending={bulk.isPending}
        onConfirm={() =>
          run({ action: "delete", ids }, (applied) => {
            setConfirmingDelete(false);
            announceDeleted(
              applied.length === 1
                ? t("trash.contactDeleted")
                : t("contacts.bulkDeleted", { count: applied.length }),
              applied.map((id) => ({ kind: "contact" as const, id })),
            );
            onClear();
          })
        }
      />
    </>
  );
}
