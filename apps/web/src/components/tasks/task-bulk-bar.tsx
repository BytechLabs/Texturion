"use client";

import { Check, CheckCheck, Flag, Trash2, Undo2, UserPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { MemberAvatar, useMemberNames } from "@/components/inbox/member-avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { useBulkTasks } from "@/lib/api/tasks";
import type { BulkTasksBody } from "@/lib/api/tasks";
import { useActiveMembers } from "@/lib/api/team";
import type { Task } from "@/lib/api/types";
import { useCanDeleteRecords, useDeletedToast } from "@/lib/hooks/use-records-delete";
import type { BulkDone } from "@/lib/inbox/bulk-selection";
import { bulkResultMessage } from "@/lib/inbox/bulk-selection";

import { MAX_ASSIGNEES, toggleAssignee } from "./task-assignees";
import { PRIORITY_CHOICES, priorityLabelKey } from "./task-planning";

const BULK_DONE: Record<BulkTasksBody["action"], BulkDone> = {
  mark_done: { one: "tasks.bulkMarkedDoneOne", many: "tasks.bulkMarkedDoneMany" },
  mark_undone: { one: "tasks.bulkMarkedNotDoneOne", many: "tasks.bulkMarkedNotDoneMany" },
  assign: { one: "tasks.bulkAssignedOne", many: "tasks.bulkAssignedMany" },
  delete: { one: "tasks.bulkDeletedOne", many: "tasks.bulkDeletedMany" },
  set_priority: { one: "tasks.bulkPrioritySetOne", many: "tasks.bulkPrioritySetMany" },
  add_label: { one: "tasks.bulkLabelAddedOne", many: "tasks.bulkLabelAddedMany" },
  remove_label: { one: "tasks.bulkLabelRemovedOne", many: "tasks.bulkLabelRemovedMany" },
};

/**
 * Pick people, then add them. Assigning here ADDS to each task's crew and takes
 * nobody off, so a batch of jobs that already have different crews keeps them.
 */
function BulkAssignDialog({
  onClose,
  onAssign,
}: {
  onClose: () => void;
  onAssign: (userIds: string[]) => void;
}) {
  const t = useT();
  const roster = useMemberNames();
  const [picked, setPicked] = useState<string[]>([]);
  const atMax = picked.length >= MAX_ASSIGNEES;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("tasks.assign")}</DialogTitle>
          <DialogDescription>
            {atMax ? t("tasks.assigneesMax", { max: MAX_ASSIGNEES }) : t("tasks.bulkAssignHint")}
          </DialogDescription>
        </DialogHeader>
        <div role="listbox" aria-multiselectable aria-label={t("tasks.assign")} className="max-h-64 overflow-y-auto">
          {[...roster].map(([userId, name]) => {
            const selected = picked.includes(userId);
            return (
              <div key={userId} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  disabled={!selected && atMax}
                  onClick={() => setPicked((ids) => toggleAssignee(ids, userId))}
                  className="tap-target flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-app-hover focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  <MemberAvatar name={name} memberId={userId} />
                  <span className="flex-1 truncate">{name}</span>
                  {selected && <Check className="size-4 text-primary" aria-hidden />}
                </button>
              </div>
            );
          })}
        </div>
        <DialogFooter>
          <Button disabled={picked.length === 0} onClick={() => onAssign(picked)}>
            {t("tasks.bulkAssignApply")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Shown while selecting tasks. An action ends the selection, and so does leaving. */
export function TaskBulkBar({
  tasks,
  selection,
  onSelectionChange,
}: {
  /** The open tasks on the page, which "Select all" takes. */
  tasks: readonly Task[];
  selection: ReadonlySet<string>;
  onSelectionChange: (next: ReadonlySet<string> | null) => void;
}) {
  const t = useT();
  const canDelete = useCanDeleteRecords();
  const tags = useTags().data?.data ?? [];
  const people = useActiveMembers();
  const bulk = useBulkTasks();
  const announceDeleted = useDeletedToast();
  const [assigning, setAssigning] = useState(false);
  const allSelected = tasks.every((task) => selection.has(task.id));
  const openIds = new Set(tasks.map((task) => task.id));
  const hasDone = [...selection].some((id) => !openIds.has(id));

  function run(body: Omit<BulkTasksBody, "ids" | "filter">) {
    bulk.mutate({ ...body, ids: [...selection] }, {
      onSuccess: (result) => {
        const told = result.customers_told ?? 0;
        const message = [
          bulkResultMessage(BULK_DONE[body.action], result, t),
          told > 0 && t(told === 1 ? "tasks.bulkDeletedTellsOne" : "tasks.bulkDeletedTellsMany", { count: told }),
        ].filter(Boolean).join(". ");
        const deleted = body.action === "delete" ? result.applied : [];
        if (deleted.length > 0) announceDeleted(message, deleted.map(({ id }) => ({ kind: "task", id })));
        else toast.success(message);
        onSelectionChange(null);
      },
      onError: () => toast.error(t("tasks.bulkFailed")),
    });
  }

  const selectAll = !allSelected && (
    <DropdownMenuItem onSelect={() => onSelectionChange(new Set(tasks.map((task) => task.id)))}>
      <CheckCheck strokeWidth={1.75} aria-hidden />
      {t("tasks.selectAll", { count: tasks.length })}
    </DropdownMenuItem>
  );
  const changes = selection.size > 0 && (
    <>
      {selectAll && <DropdownMenuSeparator />}
      {people.length > 1 && (
        <DropdownMenuItem onSelect={() => setAssigning(true)}>
          <UserPlus strokeWidth={1.75} aria-hidden />
          {t("tasks.assign")}
        </DropdownMenuItem>
      )}
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>
          <Flag strokeWidth={1.75} aria-hidden />
          {t("tasks.bulkSetPriority")}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent>
          {PRIORITY_CHOICES.map((priority) => (
            <DropdownMenuItem key={priority} onSelect={() => run({ action: "set_priority", priority })}>
              {t(priorityLabelKey(priority))}
            </DropdownMenuItem>
          ))}
        </DropdownMenuSubContent>
      </DropdownMenuSub>
      {tags.length > 0 && (
        <TagChecklist
          submenuLabel={t("tasks.labels")}
          tags={tags}
          itemTagIds={tasks
            .filter((task) => selection.has(task.id))
            .map((task) => (task.labels ?? []).map((label) => label.id))}
          selectionKey={[...selection].toSorted().join(",")}
          onToggle={(tag, action) =>
            run({ action: action === "add" ? "add_label" : "remove_label", tag_id: tag.id })
          }
        />
      )}
      {hasDone && (
        <DropdownMenuItem onSelect={() => run({ action: "mark_undone" })}>
          <Undo2 strokeWidth={1.75} aria-hidden />
          {t("tasks.markNotDone")}
        </DropdownMenuItem>
      )}
      {canDelete && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => run({ action: "delete" })}>
            <Trash2 strokeWidth={1.75} aria-hidden />
            {t("common.delete")}
          </DropdownMenuItem>
        </>
      )}
    </>
  );

  return (
    <>
      <SelectionBar
        count={selection.size}
        onLeave={() => onSelectionChange(null)}
        pending={bulk.isPending}
        main={{
          label: t("tasks.bulkMarkDone"),
          icon: <Check className="size-3.5" strokeWidth={1.75} aria-hidden />,
          disabled: selection.size === 0,
          onPress: () => run({ action: "mark_done" }),
        }}
        menu={
          (selectAll || changes) && (
            <>
              {selectAll}
              {changes}
            </>
          )
        }
      />
      {assigning && (
        <BulkAssignDialog
          onClose={() => setAssigning(false)}
          onAssign={(ids) => {
            setAssigning(false);
            run({ action: "assign", assignee_ids: ids });
          }}
        />
      )}
    </>
  );
}
