"use client";

import { SettingRow } from "@/components/settings/setting-row";
import { WarnBadge } from "@/components/settings/warn-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { isIosBrowserTab, permissionRecoverySteps } from "@/lib/push/support";
import { usePushSubscription } from "@/lib/push/use-push-subscription";

/**
 * Notifications on this device: one switch that is on only while they arrive here.
 * Where they can't, what is wrong and how to allow it take the switch's place.
 * All of somebody's devices are turned off under "When they arrive".
 *
 * The browser's own permission question only ever follows a press here or in
 * the notification list, never a page load.
 */
export function PushSetting({
  enabled,
  onEnable,
  confirmOff,
}: {
  /** Push belongs to the person: while it is off, no device gets any. */
  enabled: boolean;
  onEnable: () => void;
  /** Runs `turnOff`, after asking whoever is on call. */
  confirmOff: (turnOff: () => void) => void;
}) {
  const t = useT();
  const push = usePushSubscription();
  const { phase, error } = push;

  const row = { label: t("appShell.notifPushLabel") };
  if (enabled && phase === "unsupported") {
    return <SettingRow {...row} hint={unsupportedHint(t)} />;
  }
  if (enabled && phase === "denied") {
    return (
      <SettingRow
        {...row}
        hint={permissionRecoverySteps(navigator.userAgent, t)}
        control={<WarnBadge>{t("misc.pushBlocked")}</WarnBadge>}
      />
    );
  }

  function toggle(on: boolean) {
    if (!on) {
      confirmOff(() => void push.unsubscribe());
      return;
    }
    if (!enabled) onEnable();
    if (phase === "idle") void push.subscribe();
  }

  return (
    <SettingRow
      {...row}
      htmlFor="pref-push"
      hint={t("appShell.notifPushBody")}
      control={
        enabled && phase === "initializing" ? (
          <Skeleton
            className="h-[1.15rem] w-8 rounded-full"
            aria-label={t("misc.pushCheckingAria")}
          />
        ) : (
          <Switch
            id="pref-push"
            checked={enabled && (phase === "subscribed" || phase === "subscribing")}
            disabled={phase === "subscribing" || phase === "unsubscribing"}
            onCheckedChange={toggle}
          />
        )
      }
    >
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </SettingRow>
  );
}

function unsupportedHint(t: Translate): string {
  const needsInstall = isIosBrowserTab(
    navigator.userAgent,
    window.matchMedia("(display-mode: standalone)").matches,
  );
  return t(needsInstall ? "misc.pushIosInstall" : "misc.pushUnsupported");
}
