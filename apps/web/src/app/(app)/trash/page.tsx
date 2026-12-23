"use client";

import { SettingsCard } from "@/components/settings/section";
import { TrashList } from "@/components/settings/trash-list";
import { PageFrame } from "@/components/ui/page-frame";
import { PageHeader } from "@/components/ui/page-header";
import { useT } from "@/i18n/provider";
import { useCanDeleteRecords } from "@/lib/hooks/use-records-delete";

/**
 * #735: the Trash, one step from anywhere. Deleted conversations, messages,
 * calls and voicemails wait here for 30 days, then are purged. It used to
 * live under Settings › History, where nobody looking for something they had
 * just deleted would think to look.
 */
export default function TrashPage() {
  const t = useT();
  const canDelete = useCanDeleteRecords();

  return (
    <PageFrame className="space-y-6">
      <PageHeader title={t("trash.title")} description={t("trash.description")} />
      {canDelete ? (
        <TrashList />
      ) : (
        <SettingsCard>
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">
            {t("trash.noAccess")}
          </p>
        </SettingsCard>
      )}
    </PageFrame>
  );
}
