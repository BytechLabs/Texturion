"use client";

import { roleHasCapability } from "@loonext/shared";
import { ShieldAlert } from "lucide-react";
import { useState } from "react";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/i18n/provider";
import { useReleaseAttachment } from "@/lib/api/attachments";
import { ApiError } from "@/lib/api/error";
import { useActiveCompany } from "@/lib/company/provider";
import { cn } from "@/lib/utils";

/**
 * #317: was it reported, before this list was read or since? A file hidden by number access
 * answers not_found on purpose, so a 403 for its link means nothing else.
 */
export function isOnHold(file: { quarantined_at?: string | null }, linkError: unknown): boolean {
  return Boolean(file.quarantined_at) || (linkError instanceof ApiError && linkError.code === "forbidden");
}

/**
 * A reported file, where the file was (D102, D349). Pressing it says why, and lets an owner
 * or admin release it. It never offers Retry: nothing went wrong.
 */
export function HeldFile({ id, name, isPhoto = false, className }: {
  id: string;
  name: string;
  /** A square in a photo's place, and not a row. */
  isPhoto?: boolean;
  className?: string;
}) {
  const t = useT();
  const mayRelease = roleHasCapability(useActiveCompany().role, "settings.manage");
  const release = useReleaseAttachment();
  const [open, setOpen] = useState(false);
  const onHold = t("misc.fileOnHold");
  const title = t("misc.fileOnHoldTitle");
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`${name}, ${onHold}`}
        className={cn(
          "flex items-center rounded-lg border border-app-amber-line bg-app-amber-bg text-app-amber-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          isPhoto ? "aspect-square flex-col justify-center gap-1 text-xs" : "w-full gap-3 px-3 py-2.5 text-left",
          className,
        )}
      >
        <ShieldAlert className="size-5 shrink-0 text-app-amber" strokeWidth={1.75} aria-hidden />
        {isPhoto ? onHold : (
          <span className="min-w-0">
            <span className="block truncate text-sm text-foreground">{name}</span>
            <span className="block text-xs">{onHold}</span>
          </span>
        )}
      </button>
      {mayRelease ? (
        <ConfirmDialog
          open={open}
          onOpenChange={setOpen}
          title={title}
          description={t("misc.fileOnHoldReason")}
          confirmLabel={t("misc.releaseFile")}
          pendingLabel={t("misc.releasingFile")}
          pending={release.isPending}
          tone="default"
          onConfirm={() => release.mutate({ attachmentId: id }, { onSuccess: () => setOpen(false) })}
        >
          {release.isError && <p className="text-sm text-destructive">{release.error.message}</p>}
        </ConfirmDialog>
      ) : (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>{t("misc.fileOnHoldReason")} {t("misc.fileOnHoldWho")}</DialogDescription>
            </DialogHeader>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
