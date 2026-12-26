"use client";

import { Monitor, MonitorSmartphone, Smartphone, Tablet } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import { Badge } from "@/components/ui/badge";
import { ItemRow } from "@/components/ui/item-row";
import { useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import type { SessionClient } from "@/lib/api/sessions";
import { browserAndSystem } from "@/lib/format/browser-name";
import { timeInWords } from "@/lib/format/time";
import { cn } from "@/lib/utils";

import type { FoldedDevice, SignIn } from "./fold-devices";

const CLIENT_ICON: Record<SessionClient, LucideIcon> = {
  web: Monitor,
  android: Smartphone,
  ios: Tablet,
  unknown: MonitorSmartphone,
};

/** The catalogue key for each client, so the row is named in the reader's own
 *  language rather than in the one this file happened to be written in. */
const CLIENT_LABEL = {
  web: "deviceWeb",
  android: "deviceAndroid",
  ios: "deviceIos",
  unknown: "deviceUnknown",
} as const satisfies Record<SessionClient, string>;

/** "Chrome on Windows" or "Android app". The user agent itself tells nobody anything and never shows. */
export function deviceName(session: SignIn, t: Translate): string {
  const browser =
    session.client === "web" && session.user_agent ? browserAndSystem(session.user_agent) : null;
  return browser
    ? t("settings.deviceBrowserOn", browser)
    : t(`settings.${CLIENT_LABEL[session.client] ?? CLIENT_LABEL.unknown}`);
}

export function lastActive(at: string, t: Translate): string {
  return t("settings.deviceLastActive", { when: timeInWords(at, t, "long") });
}

/** One device. This one is in use now, so it has no time. */
export function DeviceRow({
  device,
  showsPlace = false,
  onOpen,
}: {
  device: FoldedDevice;
  /** For a list whose rows open nothing that says it. */
  showsPlace?: boolean;
  onOpen?: () => void;
}) {
  const t = useT();
  const Icon = CLIENT_ICON[device.client] ?? CLIENT_ICON.unknown;
  return (
    <ItemRow
      leading={
        <Icon
          className={cn("size-5 shrink-0", device.current ? "text-primary" : "text-muted-foreground")}
          strokeWidth={1.75}
          aria-hidden
        />
      }
      title={device.name}
      state={
        device.current && (
          <Badge variant="secondary" className="font-normal">
            {t("settings.deviceThisOne")}
          </Badge>
        )
      }
      detail={
        !device.current && (
          <>
            {showsPlace && device.location && <span className="block">{device.location}</span>}
            {lastActive(device.lastActiveAt, t)}
          </>
        )
      }
      onOpen={onOpen}
    />
  );
}
