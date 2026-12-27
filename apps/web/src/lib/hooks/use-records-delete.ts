"use client";

import { roleHasCapability } from "@loonext/shared";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { showBookingCorrection } from "@/components/tasks/task-correction-toast";
import { undoableToast } from "@/components/ui/optimistic-undo";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import { ApiError } from "@/lib/api/error";
import { useRestoreFromTrash } from '@/lib/api/trash';
import type { TrashTarget } from '@/lib/api/trash';
import type { BookingCorrection } from "@/lib/api/types";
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
 * `correction` is the text telling a customer that their visit is off. It has a notice of
 * its own, which goes when Undo stops that text.
 */
export function useDeletedToast() {
  const t = useT();
  const router = useRouter();
  const canOpenTrash = useCanDeleteRecords();
  const { mutateAsync: restore } = useRestoreFromTrash();
  return (message: string, targets: readonly TrashTarget[], correction?: BookingCorrection) => {
    if (targets.length === 0) return;
    showBookingCorrection(correction);
    undoableToast({
      message,
      undoLabel: t("thread.undo"),
      // #710: the Trash is otherwise only under Settings > History, and not everybody has it.
      ...(canOpenTrash && {
        secondary: { label: t("trash.viewTrash"), onClick: () => router.push("/trash") },
      }),
      onUndo: async () => {
        try {
          const { scheduledMissed, corrections } = await restore(targets);
          if (correction) toast.dismiss(correction.id);
          for (const sent of corrections) showBookingCorrection(sent);
          toast.success(restoreNotice(t, scheduledMissed));
        } catch (error) {
          toast.error(error instanceof ApiError ? error.message : t("trash.restoreFailed"));
        }
      },
    });
  };
}
