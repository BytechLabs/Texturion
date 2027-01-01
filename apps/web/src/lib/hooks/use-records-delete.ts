"use client";

import { roleHasCapability } from "@loonext/shared";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { askToText } from "@/components/tasks/ask-to-text";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import { ApiError } from "@/lib/api/error";
import { useRestoreFromTrash } from '@/lib/api/trash';
import type { TrashTarget } from '@/lib/api/trash';
import type { TextOffer } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";

/**
 * #691 — may this member delete records. Every delete control hides behind it;
 * the server refuses the call with a 403 regardless, so this is a courtesy that
 * keeps a dead button off the screen.
 */
export function useCanDeleteRecords(): boolean {
  return roleHasCapability(useActiveCompany().role, "records.delete");
}

/** May this member delete a file: the one who added it, or whoever may delete records. */
export function useCanDeleteFile(): (file: { uploaded_by_user_id?: string | null }) => boolean {
  const { role, userId } = useActiveCompany();
  const canWrite = roleHasCapability(role, "conversations.note");
  const canDelete = roleHasCapability(role, "records.delete");
  return (file) => canDelete || (canWrite && file.uploaded_by_user_id === userId);
}

export function restoreNotice(t: Translate, count: number): string {
  if (count === 0) return t("trash.restored");
  return t(count === 1 ? "trash.restoredOneMissed" : "trash.restoredManyMissed", { count });
}

/**
 * The undo half of every reversible delete: the "moved to Trash" toast whose
 * Undo restores exactly what was deleted. A restore that the server refuses
 * (the conversation went to the Trash in the meantime, for one) says so in the
 * server's own sentence instead of silently leaving the item deleted.
 *
 * `offers` are the texts telling customers that their visit is off. They are asked about in
 * the same notice, and Undo takes the question away.
 */
export function useDeletedToast() {
  const t = useT();
  const router = useRouter();
  const canOpenTrash = useCanDeleteRecords();
  const { mutateAsync: restore } = useRestoreFromTrash();
  return (message: string, targets: readonly TrashTarget[], offers?: readonly TextOffer[]) => {
    if (targets.length === 0) return;
    const tasks = targets.map(({ id }) => id);
    askToText({ tasks, offers, t, done: {
      message,
      undoLabel: t("thread.undo"),
      // #710: the Trash is otherwise only under Settings > History, and not everybody has it.
      ...(canOpenTrash && {
        secondary: { label: t("trash.viewTrash"), onClick: () => router.push("/trash") },
      }),
      onUndo: async () => {
        try {
          const { scheduledMissed, offers: again } = await restore(targets);
          askToText({ tasks, offers: again, t });
          toast.success(restoreNotice(t, scheduledMissed));
        } catch (error) {
          toast.error(error instanceof ApiError ? error.message : t("trash.restoreFailed"));
        }
      },
    } });
  };
}
