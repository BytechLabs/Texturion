"use client";

import { Check, Flag, Trash2, Undo2, UserPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { MemberAvatar, useMemberNames } from "@/components/inbox/member-avatar";
import { Button } from "@/components/ui/button";
import { TagChecklist } from "@/components/ui/tag-checklist";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT } from "@/i18n/provider";
import { useTags } from "@/lib/api/tags";
import { useBulkTasks } from "@/lib/api/tasks";
import type { BulkTasksBody } from "@/lib/api/tasks";
import { useActiveMembers } from "@/lib/api/team";
import type { Task } from "@/lib/api/types";
import { useCanDeleteRecords } from "@/lib/hooks/use-records-delete";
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
function BulkAssign({
  pending,
  onAssign,
}: {
  pending: boolean;
  onAssign: (userIds: string[]) => void;
}) {
  const t = useT();
  const roster = useMemberNames();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const atMax = picked.length >= MAX_ASSIGNEES;

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setPicked([]);
      }}
    >
      <PopoverTrigger asChild>
        <Button size="sm" variant="outline" disabled={pending}>
          <UserPlus className="size-3.5" aria-hidden />
          {t("tasks.assign")}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-1">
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
                  className="tap-target flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-app-hover focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  <MemberAvatar name={name} memberId={userId} />
                  <span className="flex-1 truncate">{name}</span>
                  {selected && <Check className="size-4 text-primary" aria-hidden />}
                </button>
              </div>
            );
          })}
        </div>
        <p className="px-2 pb-2 pt-2 text-xs text-muted-foreground">
          {atMax
            ? t("tasks.assigneesMax", { max: MAX_ASSIGNEES })
            : t("tasks.bulkAssignHint")}
        </p>
        <Button
          size="sm"
          className="w-full"
          disabled={picked.length === 0}
          onClick={() => {
            onAssign(picked);
            setOpen(false);
          }}
        >
          {t("tasks.bulkAssignApply")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}

/** Shown while selecting tasks. An action ends the selection, and so does Cancel. */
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
  const disabled = bulk.isPending || selection.size === 0;
  const allSelected = tasks.every((task) => selection.has(task.id));

  function run(body: Omit<BulkTasksBody, "ids" | "filter">) {
    bulk.mutate({ ...body, ids: [...selection] }, {
      onSuccess: (result) => {
        toast.success(bulkResultMessage(BULK_DONE[body.action], result, t));
        onSelectionChange(null);
      },
      onError: () => toast.error(t("tasks.bulkFailed")),
    });
  }

  return (
    <div className="sticky top-0 z-20 flex flex-wrap items-center gap-2 rounded-app-ctrl bg-app-inset px-2 py-2">
      <span className="text-[13px] font-medium tabular-nums">
        {t("tasks.selectedCount", { count: selection.size })}
      </span>
      {!allSelected && (
        <Button size="sm" variant="ghost" onClick={() => onSelectionChange(new Set(tasks.map((task) => task.id)))}>
          {t("tasks.selectAll", { count: tasks.length })}
        </Button>
      )}
      <Button size="sm" variant="ghost" className="ml-auto sm:order-last sm:ml-0" onClick={() => onSelectionChange(null)}>
        {t("common.cancel")}
      </Button>
      <div className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto">
        <Button size="sm" onClick={() => run({ action: "mark_done" })} disabled={disabled}>
          <Check className="size-3.5" aria-hidden />
          {t("tasks.markDone")}
        </Button>
        {people.length > 1 && (
          <BulkAssign pending={disabled} onAssign={(ids) => run({ action: "assign", assignee_ids: ids })} />
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="ghost" disabled={disabled}>
              {t("tasks.bulkMore")}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => run({ action: "mark_undone" })}>
              <Undo2 className="size-3.5" aria-hidden />
              {t("tasks.markNotDone")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="flex items-center gap-1.5">
              <Flag className="size-3.5" aria-hidden />
              {t("tasks.bulkSetPriority")}
            </DropdownMenuLabel>
            {PRIORITY_CHOICES.map((priority) => (
              <DropdownMenuItem key={priority} onSelect={() => run({ action: "set_priority", priority })}>
                {t(priorityLabelKey(priority))}
              </DropdownMenuItem>
            ))}
            {tags.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <TagChecklist
                  asSubmenu
                  label={t("tasks.labels")}
                  tags={tags}
                  itemTagIds={tasks
                    .filter((task) => selection.has(task.id))
                    .map((task) => (task.labels ?? []).map((label) => label.id))}
                  selectionKey={[...selection].toSorted().join(",")}
                  onToggle={(tag, action) =>
                    run({ action: action === "add" ? "add_label" : "remove_label", tag_id: tag.id })
                  }
                />
              </>
            )}
            {canDelete && (
              <DropdownMenuItem variant="destructive" onSelect={() => run({ action: "delete" })}>
                <Trash2 className="size-3.5" aria-hidden />
                {t("common.delete")}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
