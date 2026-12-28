"use client";

import { roleHasCapability } from "@loonext/shared";
import { toast } from "sonner";

import { MessagePreview } from "@/components/settings/auto-message-field";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import { useCompany, useUpdateCompany } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";
import { useActiveCompany } from "@/lib/company/provider";

/**
 * D316: the reply to an emergency was on without anybody choosing it, and went
 * off. An owner or admin hears that here, with the words customers no longer
 * get, until one of them answers.
 */
export function EmergencyReplyOff() {
  const t = useT();
  const { role } = useActiveCompany();
  const { data: company } = useCompany();
  const update = useUpdateCompany();
  if (!company?.emergency_reply_went_off || !roleHasCapability(role, "settings.manage")) return null;

  // Not a callback of `mutate`: the answer takes this card away, and so would they be.
  async function answer(on: boolean) {
    try {
      await update.mutateAsync({ emergency_reply_enabled: on });
      toast.success(t(on ? "inbox.emergencyReplyIsOn" : "inbox.emergencyReplyStaysOff"));
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : t("settings.saveFailed"));
    }
  }

  return (
    <section
      aria-labelledby="emergency-reply-off"
      className="rounded-app-card border border-app-line bg-app-paper p-4 md:p-5"
    >
      <h2 id="emergency-reply-off" className="text-sm font-semibold">
        {t("inbox.emergencyReplyOffTitle")}
      </h2>
      <p className="mb-3 mt-1 text-sm text-muted-foreground">{t("inbox.emergencyReplyOffBody")}</p>
      <MessagePreview text={company.emergency_effective_message} />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" disabled={update.isPending} onClick={() => void answer(true)}>
          {t("misc.turnOn")}
        </Button>
        <Button size="sm" variant="outline" disabled={update.isPending} onClick={() => void answer(false)}>
          {t("inbox.emergencyReplyLeaveOff")}
        </Button>
      </div>
    </section>
  );
}
