"use client";

import { Monitor, MonitorSmartphone, Smartphone, Tablet } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import { Badge } from "@/components/ui/badge";
import { ItemRow } from "@/components/ui/item-row";
import { useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import type { DeviceSession, SessionClient } from "@/lib/api/sessions";
import { browserAndSystem } from "@/lib/format/browser-name";
import { formatTimestamp } from "@/lib/format/time";
import { cn } from "@/lib/utils";

import type { FoldedDevice } from "./fold-devices";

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
export function deviceName(session: DeviceSession, t: Translate): string {
  const browser =
    session.client === "web" && session.user_agent ? browserAndSystem(session.user_agent) : null;
  return browser
    ? t("settings.deviceBrowserOn", browser)
    : t(`settings.${CLIENT_LABEL[session.client] ?? CLIENT_LABEL.unknown}`);
}

/** Where a device was, and when. This one is in use now, so only where. */
export function DeviceDetail({ device }: { device: FoldedDevice }) {
  const t = useT();
  const when = formatTimestamp(device.lastActiveAt, { style: "long", t });
  const count = device.sessionIds.length;
  return (
    <>
      {device.location && <span className="block">{device.location}</span>}
      {!device.current && (
        <span className="block">
          {count === 1
            ? t("settings.deviceLastActive", { when })
            : t("settings.deviceSignIns", { count, when })}
        </span>
      )}
    </>
  );
}

/** One device. Which app and roughly where come first: the reader is looking for the one that isn't theirs. */
export function DeviceRow({ device, onOpen }: { device: FoldedDevice; onOpen?: () => void }) {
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
      detail={<DeviceDetail device={device} />}
      onOpen={onOpen}
    />
  );
}
