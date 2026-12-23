"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { supportMailto } from "@loonext/shared";

import { SettingsCard } from "@/components/settings/section";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sayEnglish, sayWith, useT } from "@/i18n/provider";
import { useCloseWorkspace } from "@/lib/api/companies";
import { useActionConfirmation } from "@/lib/hooks/use-action-confirmation";
import { HandoverConfirmDialog } from "@/components/ownership/handover-confirm-dialog";
import { ApiError } from "@/lib/api/error";
import type { CompanyView } from "@/lib/api/types";
import { formatAbsoluteDateTime } from "@/lib/format/time";
import { endSessionOnThisDevice } from "@/lib/auth/end-session";

/**
 * #341 / D48: closing the workspace. The card says it in a sentence, and the
 * dialog says what happens to the number and the data before the name is typed.
 * It also says what outlives the workspace, because total erasure is not ours
 * to promise.
 */
export function CloseWorkspaceCard({ company }: { company: CompanyView }) {
  const t = useT();
  // #228: the shared support module takes the lookup. `say` is this reader's
  // language; `sayEnglish` is the mail SUBJECT, which stays one heading so the
  // support inbox stays searchable.
  const say = sayWith(t);
  const router = useRouter();
  const close = useCloseWorkspace();
  // #537 audit: this file's own copy calls the closure irreversible after 30 days,
  // and the number release irreversible immediately. Being the owner is what a
  // stolen session already is, so the server now asks who this actually is.
  const gate = useActionConfirmation();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");

  const confirmed = typed.trim() === company.name.trim();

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
        // second Supabase challenge — a double-fire on the one action nobody can
        // undo after 30 days.
        gate.handleDismiss();
        setOpen(false);
        // The session is already dead server-side; clear this browser too so
        // nothing lingers on a shared machine.
        void endSessionOnThisDevice(company.id).then(() => {
          const when = result.purge_after
            ? formatAbsoluteDateTime(result.purge_after, undefined, t.locale)
            : t("settings.closeWorkspaceInThirtyDays");
          toast.success(
            t("settings.closeWorkspaceDone", { when }),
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

      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setTyped("");
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t("settings.closeWorkspaceConfirmTitle", { name: company.name })}
            </DialogTitle>
            <DialogDescription>
              {t("settings.closeWorkspaceConfirmDescription")}
            </DialogDescription>
          </DialogHeader>
          <ul className="list-disc space-y-1.5 pl-5 text-sm">
            <li>{t("settings.closeWorkspaceNumberReleased")}</li>
            <li>
              {t("settings.closeWorkspaceUndoLead")}{" "}
              <a
                className="font-medium underline underline-offset-2 hover:no-underline"
                href={supportMailto({
                  companyId: company.id,
                  companyName: company.name,
                  plan: company.plan,
                  platform: "web",
                  subject: `Please undo the closure of ${company.name}`,
                }, say, sayEnglish)}
              >
                {t("settings.closeWorkspaceEmailUs")}
              </a>{" "}
              {t("settings.closeWorkspaceUndoTail")}
            </li>
            <li>{t("settings.closeWorkspaceRecordsKept")}</li>
          </ul>
          <a
            href="#export-data"
            className="text-sm font-medium underline underline-offset-2"
            onClick={() => {
              setOpen(false);
              setTyped("");
            }}
          >
            {t("settings.closeWorkspaceExportFirst")}
          </a>
          <div className="space-y-2">
            <Label htmlFor="close-confirm">
              {t("settings.typeToConfirmLead")}
              {" "}
              <span className="font-medium text-foreground">{company.name}</span>
              {" "}
              {t("settings.typeToConfirmTail")}
            </Label>
            <Input
              id="close-confirm"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              placeholder={company.name}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t("settings.closeWorkspaceKeep")}
            </Button>
            <Button
              variant="destructive"
              disabled={!confirmed || close.isPending}
              onClick={() => void confirm()}
            >
              {close.isPending
                ? t("settings.closeWorkspaceClosing")
                : t("settings.closeWorkspaceConfirmAction")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* #537 audit: the proof the server asks for before a business account ends.
          A sibling of the type-to-confirm dialog, so it stacks over it. */}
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
