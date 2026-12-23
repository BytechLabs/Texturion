"use client";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { SettingsCard } from "@/components/settings/section";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import { useLeaveWorkspace } from "@/lib/api/team";
import { ApiError } from "@/lib/api/error";
import { endSessionOnThisDevice } from "@/lib/auth/end-session";
import { useActiveCompany } from "@/lib/company/provider";

/**
 * #406 — leaving a workspace yourself.
 *
 * Every membership action was something done TO a member and never BY one, so
 * a tech who quit on Friday still had the customer list on Monday: the app kept
 * working until the owner remembered to open settings. The person with the
 * strongest reason to sever the connection was the only one who could not.
 *
 * Deliberately NOT in the destructive-red family that closing a workspace uses.
 * Leaving is not destruction — nothing is deleted, everything the person sent
 * stays attributed to them, and the workspace carries on without them. Dressing
 * it as demolition would misdescribe it.
 *
 * It still confirms, because it is disruptive and one tap on a phone in a truck
 * should not end somebody's access to their own work.
 * *Applying: Ethical Friction, and the Safety Principle — a consequential
 * action states its consequences before it happens, in the words they happen
 * in.*
 */
export function LeaveWorkspaceCard() {
  const t = useT();
  const { companyId, membership, role } = useActiveCompany();
  const router = useRouter();
  const leave = useLeaveWorkspace();
  const [open, setOpen] = useState(false);

  async function confirm() {
    try {
      const result = await leave.mutateAsync();
      // The seat is gone server-side; clear this device so a stale push cannot
      // arrive for a workspace the person has left.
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
    <SettingsCard id="leave-workspace"
      title={t("settings.leaveWorkspaceTitle")}
      description={t("settings.leaveWorkspaceDescription", { name: membership.name })}
    >
      <Button variant="outline" onClick={() => setOpen(true)}>
        {t("settings.leaveWorkspaceAction")}
      </Button>

      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        tone="default"
        title={t("settings.leaveWorkspaceConfirmTitle", { name: membership.name })}
        description={t("settings.leaveWorkspaceConfirmDescription")}
        cancelLabel={t("settings.leaveWorkspaceStay")}
        confirmLabel={t("settings.leaveWorkspaceAction")}
        pendingLabel={t("settings.leaveWorkspaceLeaving")}
        pending={leave.isPending}
        onConfirm={() => { void confirm(); }}
      />
    </SettingsCard>
  );
}
