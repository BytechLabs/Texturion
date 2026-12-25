"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { SettingRow } from "@/components/settings/setting-row";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useLeaveWorkspace } from "@/lib/api/team";
import { endSessionOnThisDevice } from "@/lib/auth/end-session";
import { useActiveCompany } from "@/lib/company/provider";

/**
 * Leaving a workspace yourself (#406). The button isn't red: nothing is deleted,
 * and what the person sent keeps their name.
 */
export function LeaveWorkspaceRow() {
  const t = useT();
  const { companyId, membership, role } = useActiveCompany();
  const router = useRouter();
  const leave = useLeaveWorkspace();
  const [open, setOpen] = useState(false);

  async function confirm() {
    try {
      const result = await leave.mutateAsync();
      // A push that was already on its way must not reach somebody who left.
      await endSessionOnThisDevice(companyId);
      toast.success(
        result.conversations_released + result.tasks_released > 0
          ? t("settings.leaveWorkspaceDoneHandoff")
          : t("settings.leaveWorkspaceDone"),
      );
      router.replace("/login");
    } catch (error) {
      setOpen(false);
      toast.error(
        error instanceof ApiError
          ? error.message
          : t("settings.leaveWorkspaceFailed"),
      );
    }
  }

  // An owner leaving would strand a workspace nobody can run (#332).
  if (role === "owner") return null;

  return (
    <SettingRow
      id="leave-workspace"
      label={membership.name}
      hint={t("account.leaveHint")}
      control={
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          {t("account.leaveWorkspace")}
        </Button>
      }
    >
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        tone="default"
        title={t("settings.leaveWorkspaceConfirmTitle", { name: membership.name })}
        description={t("settings.leaveWorkspaceConfirmDescription")}
        cancelLabel={t("settings.leaveWorkspaceStay")}
        confirmLabel={t("account.leaveWorkspace")}
        pendingLabel={t("settings.leaveWorkspaceLeaving")}
        pending={leave.isPending}
        onConfirm={() => { void confirm(); }}
      />
    </SettingRow>
  );
}
