"use client";

import { SettingRow } from "@/components/settings/setting-row";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n/provider";
import { isIosBrowserTab, permissionRecoverySteps } from "@/lib/push/support";
import { usePushSubscription } from "@/lib/push/use-push-subscription";

/**
 * Push, as one switch. It belongs to the person and covers all their devices,
 * but a browser stays silent until it has been allowed too, so switching push
 * on also asks for this browser. The line underneath says where this device
 * stands, with the one thing to do about it.
 *
 * The browser's own permission question only ever follows a press here or in
 * the notification list, never a page load.
 */
export function PushSetting({
  enabled,
  onChange,
}: {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}) {
  const t = useT();
  const push = usePushSubscription();

  function toggle(next: boolean) {
    onChange(next);
    if (next && push.phase === "idle") void push.subscribe();
  }

  return (
    <SettingRow
      htmlFor="pref-push"
      label={t("appShell.notifPushLabel")}
      hint={t(enabled ? "appShell.notifPushBody" : "appShell.notifPushOffBody")}
      control={
        <Switch id="pref-push" checked={enabled} onCheckedChange={toggle} />
      }
    >
      {enabled && <ThisDevice push={push} />}
    </SettingRow>
  );
}

function ThisDevice({
  push,
}: {
  push: ReturnType<typeof usePushSubscription>;
}) {
  const t = useT();
  if (push.phase === "initializing") {
    return (
      <div className="flex h-8 items-center" aria-label={t("misc.pushCheckingAria")}>
        <Skeleton className="h-4 w-48" />
      </div>
    );
  }
  if (push.phase === "unsupported") {
    const needsInstall = isIosBrowserTab(
      navigator.userAgent,
      window.matchMedia("(display-mode: standalone)").matches,
    );
    return (
      <p className="text-sm">
        {t(needsInstall ? "misc.pushIosInstall" : "misc.pushUnsupported")}
      </p>
    );
  }
  if (push.phase === "denied") {
    return (
      <p className="text-sm">
        {t("misc.pushBlockedInBrowser")}{" "}
        {permissionRecoverySteps(navigator.userAgent, t)}
      </p>
    );
  }

  const busy = push.phase === "subscribing" || push.phase === "unsubscribing";
  return (
    <div className="space-y-1">
      <div className="flex min-h-8 items-center justify-between gap-4">
        <p className="text-sm">
          {t(push.subscribed ? "misc.pushDeviceOn" : "misc.pushDeviceOff")}
        </p>
        {push.subscribed ? (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void push.unsubscribe()}
          >
            {t(busy ? "misc.pushTurningOff" : "misc.pushTurnOffHere")}
          </Button>
        ) : (
          <Button size="sm" disabled={busy} onClick={() => void push.subscribe()}>
            {t(busy ? "misc.pushTurningOn" : "misc.pushTurnOnHere")}
          </Button>
        )}
      </div>
      {push.error && (
        <p role="alert" className="text-sm text-destructive">
          {push.error}
        </p>
      )}
    </div>
  );
}
