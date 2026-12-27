import { useState } from "react";
import { toast } from "sonner";

import { useT } from "@/i18n/provider";
import { sendEach } from "@/lib/api/send-each";
import { useDeleteTask } from "@/lib/api/tasks";
import type { Task } from "@/lib/api/types";
import { useDeletedToast } from "@/lib/hooks/use-records-delete";

import { taskThreadId } from "./task-format";
import { needsScopeChoice } from "./task-planning";
import type { TaskScope } from "./task-planning";
import { ScopeDialog } from "./task-planning-ui";

/**
 * Puts a task in the Trash at once, from wherever it is shown. Undo brings it back whole.
 * Only a task that repeats asks first, because "delete" can mean two things there.
 */
export function useRemoveTask(task: Task, onRemoved?: () => void) {
  const t = useT();
  const del = useDeleteTask(taskThreadId(task));
  const announceDeleted = useDeletedToast();
  const [asking, setAsking] = useState(false);

  const send = (scope?: TaskScope) =>
    sendEach(del, { taskId: task.id, scope }, {
      onSuccess: (result) => {
        announceDeleted(t("tasks.deleted"), [{ kind: "task", id: task.id }], result?.correction);
        onRemoved?.();
      },
      onError: () => toast.error(t("tasks.deleteFailed")),
    });

  return {
    isRemoving: del.isPending,
    remove: () => (needsScopeChoice(task.repeat) ? setAsking(true) : send()),
    /** Rendered outside any menu, which would take it away as it closes. */
    question: (
      <ScopeDialog
        open={asking}
        mode="delete"
        onChoose={(scope) => {
          setAsking(false);
          send(scope);
        }}
        onCancel={() => setAsking(false)}
      />
    ),
  };
}
