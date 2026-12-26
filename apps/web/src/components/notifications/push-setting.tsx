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
 * on also asks for this browser. While this browser still has to be turned on,
 * the button for that takes the switch's place: a switch that shows on beside a
 * silent device reads as working.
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
  const isOffHere = enabled && (push.phase === "idle" || push.phase === "subscribing");

  function toggle(next: boolean) {
    onChange(next);
    if (next && push.phase === "idle") void push.subscribe();
  }

  let control = <Switch id="pref-push" checked={enabled} onCheckedChange={toggle} />;
  if (enabled && push.phase === "initializing") {
    control = (
      <Skeleton className="h-[1.15rem] w-8 rounded-full" aria-label={t("misc.pushCheckingAria")} />
    );
  } else if (isOffHere) {
    control = (
      <Button
        size="sm"
        disabled={push.phase === "subscribing"}
        onClick={() => void push.subscribe()}
      >
        {t(push.phase === "subscribing" ? "misc.pushTurningOn" : "misc.pushTurnOnHere")}
      </Button>
    );
  }

  return (
    <SettingRow
      htmlFor={isOffHere ? undefined : "pref-push"}
      label={t("appShell.notifPushLabel")}
      hint={t(enabled ? "appShell.notifPushBody" : "appShell.notifPushOffBody")}
      control={control}
    >
      {enabled && <ThisDevice push={push} />}
    </SettingRow>
  );
}

/** Why this browser can't, or the way to silence only this one. */
function ThisDevice({ push }: { push: ReturnType<typeof usePushSubscription> }) {
  const t = useT();
  const { phase, error } = push;

  if (phase === "unsupported") {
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
  if (phase === "denied") {
    return (
      <p className="text-sm">
        {t("misc.pushBlockedInBrowser")}{" "}
        {permissionRecoverySteps(navigator.userAgent, t)}
      </p>
    );
  }
  return (
    <>
      {(phase === "subscribed" || phase === "unsubscribing") && (
        <Button
          size="sm"
          variant="outline"
          disabled={phase === "unsubscribing"}
          onClick={() => void push.unsubscribe()}
        >
          {t(phase === "unsubscribing" ? "misc.pushTurningOff" : "misc.pushTurnOffHere")}
        </Button>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </>
  );
}
