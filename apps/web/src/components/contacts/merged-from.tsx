"use client";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import { useUnmergeContact } from "@/lib/api/contacts";
import { ApiError } from "@/lib/api/error";
import type { ContactDetail } from "@/lib/api/types";
import { contactDisplayName } from "@/lib/format/phone";
import { useActiveCompany } from "@/lib/company/provider";
import { roleHasCapability } from "@loonext/shared";

/**
 * #695 - "Merged with Jane Smith", and the way back.
 *
 * Shown on the SURVIVING contact for the most recent record folded into it.
 * Unmerge is gated like merge (`settings.manage`): the line is information for
 * everybody, the action only for those who could have done the merge.
 * The confirmation says that an opt-out stays before the button does anything.
 */
export function MergedFrom({ contact }: { contact: ContactDetail }) {
  const t = useT();
  const { role } = useActiveCompany();
  const unmerge = useUnmergeContact();
  const [confirming, setConfirming] = useState(false);

  const merged = contact.merged_from;
  if (!merged) return null;

  const canUnmerge = roleHasCapability(role, "settings.manage");
  const name = contactDisplayName(
    { name: merged.name, phone_e164: merged.phone_e164 },
    t,
  );

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-sm break-words text-muted-foreground">
          {t("contacts.mergedFromLine", { name })}
        </p>
        {canUnmerge && (
          <Button variant="outline" size="sm" onClick={() => setConfirming(true)}>
            {t("contacts.unmergeAction")}
          </Button>
        )}
      </div>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        tone="default"
        title={t("contacts.unmergeTitle", { name })}
        description={t("contacts.unmergeBody", { name })}
        confirmLabel={t("contacts.unmergeConfirm")}
        pendingLabel={t("contacts.unmerging")}
        pending={unmerge.isPending}
        onConfirm={() =>
          unmerge.mutate(merged.id, {
            onSuccess: () => {
              setConfirming(false);
              toast.success(t("contacts.unmerged", { name }));
            },
            onError: (cause) =>
              toast.error(
                cause instanceof ApiError
                  ? cause.message
                  : t("contacts.unmergeFailed"),
              ),
          })
        }
      />
    </>
  );
}
