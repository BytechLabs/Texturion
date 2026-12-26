"use client";

import {
  isOnCallNow,
  ON_CALL_SILENCE_CANCEL,
  ON_CALL_SILENCE_CONFIRM,
  onCallSilenceWarning,
} from "@loonext/shared";
import { useState } from "react";
import { toast } from "sonner";

import { PushSetting } from "@/components/notifications/push-setting";
import { EmailReachabilityCard } from "@/components/settings/email-reachability-card";
import { PushTimingRows } from "@/components/settings/push-timing-rows";
import { SettingsCard, SettingsPage } from "@/components/settings/section";
import { SettingRow } from "@/components/settings/setting-row";
import { TeamNotificationsCard } from "@/components/settings/team-notifications-card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useMe } from "@/lib/api/me";
import {
  useNotificationPrefs,
  useUpdateNotificationPrefs,
} from "@/lib/api/notifications";
import { useOnCallShifts } from "@/lib/api/on-call";
import type { NotificationPrefs } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";

interface TurningOff {
  channel: "email" | "push";
  turnOff: () => void;
}

/**
 * Settings > Notifications: how we reach this person, when push arrives, and
 * for owners and admins, what applies to the whole crew.
 */
export default function NotificationsSettingsPage() {
  const t = useT();
  const prefs = useNotificationPrefs();
  const update = useUpdateNotificationPrefs();
  const { role } = useActiveCompany();
  const managesTeam = role === "owner" || role === "admin";
  // #538: customers' urgent texts go to whoever is on call. Switching off then
  // means nobody hears them, so that one case asks first.
  const shifts = useOnCallShifts();
  const me = useMe();
  const onCall = isOnCallNow(shifts.data ?? [], me.data?.user_id ?? "");
  const [silencing, setSilencing] = useState<TurningOff | null>(null);

  function save(next: NotificationPrefs) {
    update.mutate(next, {
      onError: (cause) =>
        toast.error(
          cause instanceof ApiError
            ? cause.message
            : t("appShell.saveThatFailed"),
        ),
    });
  }

  function confirmOff(turningOff: TurningOff) {
    if (onCall) setSilencing(turningOff);
    else turningOff.turnOff();
  }

  let content;
  if (prefs.isPending) {
    content = (
      <div className="space-y-6" aria-label={t("appShell.notifLoading")}>
        <Skeleton className="h-96 w-full rounded-lg" />
        {managesTeam && <Skeleton className="h-52 w-full rounded-lg" />}
      </div>
    );
  } else if (prefs.isError) {
    content = <LoadError onRetry={() => void prefs.refetch()} />;
  } else {
    const current = prefs.data;
    const turnOffEmail = () => save({ ...current, email_enabled: false });
    const turnOffPush = () => save({ ...current, push_enabled: false });
    content = (
      <div className="space-y-6">
        <EmailReachabilityCard />
        <SettingsCard
          id="notification-types"
          title={t("appShell.notifCardTitle")}
        >
          <div className="divide-y divide-border-subtle">
            <PushSetting
              enabled={current.push_enabled}
              onEnable={() => save({ ...current, push_enabled: true })}
              confirmOff={(turnOff) => confirmOff({ channel: "push", turnOff })}
            />
            <PushTimingRows
              prefs={current}
              onSave={save}
              onNever={() => confirmOff({ channel: "push", turnOff: turnOffPush })}
            />
            <SettingRow
              htmlFor="pref-email"
              label={t("appShell.notifEmailLabel")}
              hint={t(
                managesTeam && !current.email_enabled
                  ? "appShell.notifEmailOffBody"
                  : "appShell.notifEmailBody",
              )}
              control={
                <Switch
                  id="pref-email"
                  checked={current.email_enabled}
                  onCheckedChange={(on) =>
                    on
                      ? save({ ...current, email_enabled: true })
                      : confirmOff({ channel: "email", turnOff: turnOffEmail })
                  }
                />
              }
            />
          </div>
        </SettingsCard>
        {managesTeam && <TeamNotificationsCard />}
      </div>
    );
  }

  return (
    <SettingsPage title={t("appShell.notifTitle")}>
      {content}
      <ConfirmDialog
        open={silencing !== null}
        onOpenChange={(open) => !open && setSilencing(null)}
        title={t("appShell.notifOnCallTitle")}
        description={onCallSilenceWarning(true, true, silencing?.channel ?? "email", t)}
        cancelLabel={t(ON_CALL_SILENCE_CANCEL)}
        confirmLabel={t(ON_CALL_SILENCE_CONFIRM)}
        onConfirm={() => {
          silencing?.turnOff();
          setSilencing(null);
        }}
      />
    </SettingsPage>
  );
}
