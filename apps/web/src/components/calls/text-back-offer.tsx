"use client";

import { messageInBox, roleHasCapability } from "@loonext/shared";
import type { MemberRole } from "@loonext/shared";
import { MessageSquareReply, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { MessagePreview, useMessageWords } from "@/components/settings/auto-message-field";
import { onlyHostedNumbers } from "@/components/settings/text-enable-state";
import { usSendApproved } from "@/components/thread/composer-banner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useT } from "@/i18n/provider";
import { useCompany, useUpdateCompany } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";
import type { Call, CompanyView } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";
import { isSpamWithoutWords } from "@/lib/format/call";
import { useLocalStorageFlag } from "@/lib/hooks/use-local-storage-flag";

const PUT_AWAY_KEY_PREFIX = "loonext:text-back-offer-put-away:";

/**
 * Whether texting missed callers back is worth offering: somebody rang and nobody answered,
 * the setting is off, this person can turn it on, and the text could go out. A message
 * somebody wrote means the setting was used and turned off, so it isn't offered again.
 */
export function offersTextBack(
  company: CompanyView,
  role: MemberRole,
  calls: readonly Call[],
): boolean {
  return (
    !company.mctb_enabled &&
    company.mctb_message === null &&
    roleHasCapability(role, "settings.manage") &&
    (company.country === "CA" || usSendApproved(company)) &&
    !onlyHostedNumbers(company.numbers) &&
    calls.some((call) => call.direction !== "outbound" && call.outcome === "missed" && !isSpamWithoutWords(call))
  );
}

/** One line on Calls that turns on the text a missed caller gets, showing its words first. */
export function TextBackOffer({ calls }: { calls: readonly Call[] }) {
  const { role } = useActiveCompany();
  const company = useCompany();
  if (!company.data || !offersTextBack(company.data, role, calls)) return null;
  return <Offer company={company.data} />;
}

function Offer({ company }: { company: CompanyView }) {
  const t = useT();
  const [putAway, setPutAway] = useLocalStorageFlag(PUT_AWAY_KEY_PREFIX + company.id, null);
  const [open, setOpen] = useState(false);
  const update = useUpdateCompany();
  const words = useMessageWords(["business_name"], company.name);
  if (putAway !== false) return null;

  // Not a callback of `mutate`: once the setting is on this offer is gone, and so would they be.
  async function turnOn() {
    try {
      await update.mutateAsync({ mctb_enabled: true });
      setOpen(false);
      toast.success(t("shell.textBackOn"));
    } catch {
      // The dialog stays open and says why.
    }
  }

  return (
    <div className="inline-flex max-w-full items-center rounded-full border border-app-line bg-app-paper">
      <button
        type="button"
        onClick={() => {
          update.reset();
          setOpen(true);
        }}
        className="tap-target flex min-h-9 items-center gap-2 rounded-l-full py-1 pl-3 pr-1 text-left text-[13px] font-medium text-app-ink transition-colors duration-150 ease-out hover:bg-app-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <MessageSquareReply className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
        {t("appShell.mctbEnabledLabel")}
      </button>
      <button
        type="button"
        aria-label={t("thread.notNow")}
        onClick={() => setPutAway(true)}
        className="tap-target flex size-9 shrink-0 items-center justify-center rounded-full text-app-muted transition-colors duration-150 ease-out hover:bg-app-hover hover:text-app-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="size-4" strokeWidth={1.75} aria-hidden />
      </button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t("appShell.mctbEnabledLabel")}
        description={t("shell.textBackOfferBody")}
        confirmLabel={t("misc.turnOn")}
        pending={update.isPending}
        onConfirm={() => void turnOn()}
        tone="default"
      >
        <MessagePreview text={messageInBox(company.mctb_effective_message, words)} />
        {update.isError && (
          <p role="alert" className="text-sm text-destructive">
            {update.error instanceof ApiError ? update.error.message : t("settings.saveFailed")}
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}
