"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { SettingsCard } from "@/components/settings/section";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useT } from "@/i18n/provider";
import { useCloseWorkspace } from "@/lib/api/companies";
import { useActionConfirmation } from "@/lib/hooks/use-action-confirmation";
import { HandoverConfirmDialog } from "@/components/ownership/handover-confirm-dialog";
import { ApiError } from "@/lib/api/error";
import type { CompanyView } from "@/lib/api/types";
import { formatCalendarDate } from "@/lib/format/time";
import { endSessionOnThisDevice } from "@/lib/auth/end-session";

/**
 * #341 / D48: closing the workspace. The card says it in a sentence, and the
 * dialog says what is kept for 30 days and what outlives the workspace, because
 * total erasure is not ours to promise.
 */
export function CloseWorkspaceCard({ company }: { company: CompanyView }) {
  const t = useT();
  const router = useRouter();
  const close = useCloseWorkspace();
  // #537 audit: being the owner is what a stolen session already is, so the server
  // asks who this actually is.
  const gate = useActionConfirmation();
  const [open, setOpen] = useState(false);

  async function confirm(code?: string) {
    close.mutate(code, {
      onSuccess: (result) => {
        // The gate cannot see a mutation succeed, so it is told — first, before
        // anything below is awaited. Every sibling call site dismisses on
        // success; this one did not, and the cost here is worse than a stale
        // dialog. Ending the session is a real round trip (push release, session
        // revoke, GoTrue sign-out) and the redirect waits on it, so the code
        // prompt stayed on screen with Confirm live over a workspace that had
        // ALREADY been closed. A second press fired a third `close.mutate` and a
        // second Supabase challenge.
        gate.handleDismiss();
        setOpen(false);
        // The session is already dead server-side; clear this browser too so
        // nothing lingers on a shared machine.
        void endSessionOnThisDevice(company.id).then(() => {
          toast.success(
            t("settings.closeWorkspaceDone", {
              when: formatCalendarDate(result.purge_after, t.locale),
            }),
            result.receipt_emailed
              ? { description: t("settings.closeWorkspaceReceipt") }
              : undefined,
          );
          router.replace("/login");
        });
      },
      onError: (cause) => {
        if (gate.demanded(cause, "close_workspace", (digits) => void confirm(digits))) {
          return;
        }
        gate.handleDismiss();
        toast.error(
          cause instanceof ApiError
            ? cause.message
            : t("settings.closeWorkspaceFailed"),
        );
      },
    });
  }

  return (
    <SettingsCard id="close-workspace"
      title={t("settings.closeWorkspaceTitle")}
      description={t("settings.closeWorkspaceDescription")}
    >
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        {t("settings.closeWorkspaceAction")}
      </Button>

      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t("settings.closeWorkspaceConfirmTitle", { name: company.name })}
        description={t("settings.closeWorkspaceConfirmDescription")}
        cancelLabel={t("settings.closeWorkspaceKeep")}
        confirmLabel={t("settings.closeWorkspaceConfirmAction")}
        pendingLabel={t("settings.closeWorkspaceClosing")}
        pending={close.isPending}
        onConfirm={() => void confirm()}
      >
        <ul className="list-disc space-y-1.5 pl-5 text-sm">
          <li>{t("settings.closeWorkspaceKept")}</li>
          <li>{t("settings.closeWorkspaceErased")}</li>
          <li>{t("settings.closeWorkspaceRecordsKept")}</li>
        </ul>
        <a
          href="#export-data"
          className="text-sm font-medium underline underline-offset-2"
          onClick={() => setOpen(false)}
        >
          {t("settings.closeWorkspaceExportFirst")}
        </a>
      </ConfirmDialog>

      {/* #537 audit: the proof the server asks for before a business account ends.
          A sibling of the confirm dialog, so it stacks over it. */}
      <HandoverConfirmDialog
        kind={gate.kind}
        pending={close.isPending || gate.requesting}
        rejected={gate.rejected}
        onConfirm={gate.handleConfirm}
        onResend={gate.handleResend}
        onCancel={gate.handleDismiss}
      />
    </SettingsCard>
  );
}
