"use client";

import { Ban } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useMemberNames } from "@/components/inbox/member-avatar";
import { CallEffectNote } from "@/components/settings/call-effect-note";
import { SettingsCard, SettingsPage } from "@/components/settings/section";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import { EmptyState } from "@/components/ui/empty-state";
import { ItemRow } from "@/components/ui/item-row";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import { useBlockedSenders, useUnblockSender } from "@/lib/api/blocked-senders";
import type { BlockedSender } from "@/lib/api/blocked-senders";
import { ApiError } from "@/lib/api/error";
import { formatPhone } from "@/lib/format/phone";
import { formatCalendarDate } from "@/lib/format/time";

/** Settings > Blocked numbers. Pressing one opens who blocked it, when and why, with Unblock. */
export default function BlockedNumbersPage() {
  const t = useT();
  const { data, isError, isPending, refetch } = useBlockedSenders();
  const unblock = useUnblockSender();
  const memberNames = useMemberNames();
  const [target, setTarget] = useState<BlockedSender | null>(null);
  const rows = data?.data ?? [];

  if (isError) {
    return (
      <SettingsPage title={t("blockedNumbers.title")}>
        <LoadError message={t("blockedNumbers.loadFailed")} onRetry={() => void refetch()} />
      </SettingsPage>
    );
  }
  if (!isPending && rows.length === 0) {
    return (
      <SettingsPage title={t("blockedNumbers.title")}>
        <SettingsCard id="blocked-list">
          <EmptyState
            size="panel"
            icon={<Ban strokeWidth={1.75} />}
            title={t("blockedNumbers.empty")}
            description={t("blockedNumbers.emptyBody")}
          />
        </SettingsCard>
      </SettingsPage>
    );
  }

  return (
    <SettingsPage title={t("blockedNumbers.title")} description={t("blockedNumbers.intro")}>
      <CallEffectNote reason="blocked" />
      {isPending ? (
        <Skeleton className="h-24 w-full rounded-lg" />
      ) : (
        <SettingsCard id="blocked-list">
          <div className="divide-y divide-border-subtle">
            {rows.map((row) => (
              <ItemRow
                key={row.id}
                title={nameOf(row)}
                detail={row.contact_name && formatPhone(row.phone_e164)}
                onOpen={() => setTarget(row)}
              />
            ))}
          </div>
        </SettingsCard>
      )}
      <ConfirmDialog
        open={target !== null}
        onOpenChange={() => setTarget(null)}
        tone="default"
        title={target && nameOf(target)}
        description={target && <BlockedDetail blocked={target} memberNames={memberNames} />}
        confirmLabel={t("blockedNumbers.unblockRowAction")}
        pending={unblock.isPending}
        onConfirm={() =>
          target &&
          unblock.mutate(target.id, {
            onSuccess: () => {
              setTarget(null);
              toast.success(t("blockedNumbers.unblocked"));
            },
            onError: (error) =>
              toast.error(
                error instanceof ApiError ? error.message : t("blockedNumbers.unblockFailed"),
              ),
          })
        }
      />
    </SettingsPage>
  );
}

function nameOf(blocked: BlockedSender) {
  return blocked.contact_name || formatPhone(blocked.phone_e164);
}

/** Who blocked it, when and why, under the number when the title is a name. */
function BlockedDetail({
  blocked: { contact_name: name, phone_e164: number, blocked_by: by, created_at: at, reason },
  memberNames,
}: {
  blocked: BlockedSender;
  memberNames: ReadonlyMap<string, string>;
}) {
  const t = useT();
  const date = formatCalendarDate(at, t.locale);
  return (
    <>
      {name && <CopyablePhoneNumber number={number} />}
      <span className="block">
        {by
          ? t("blockedNumbers.blockedBy", {
              name: memberNames.get(by) ?? t("blockedNumbers.teammate"),
              date,
            })
          : t("blockedNumbers.blockedOn", { date })}
      </span>
      {reason && <span className="block">{t("blockedNumbers.reason", { reason })}</span>}
    </>
  );
}
