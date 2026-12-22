"use client";

import { Monitor, MonitorSmartphone, Smartphone, Tablet } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import { Badge } from "@/components/ui/badge";
import { useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import type { SessionClient } from "@/lib/api/sessions";
import { browserAndSystem } from "@/lib/format/browser-name";
import { formatTimestamp } from "@/lib/format/time";
import { cn } from "@/lib/utils";

/**
 * #236 — one signed-in device, in the shape somebody scans a security list in.
 *
 * The whole job of this row is RECOGNITION: the person reads down the list
 * looking for the one that is not theirs. So the two facts that make a device
 * recognisable — which app, and roughly where — are the headline, and
 * everything else (the exact sign-in time, the user agent) is subordinate.
 *
 * A browser is named from its user agent ("Chrome on Windows"), so two browsers
 * can be told apart. The string itself tells a plumber nothing, so it shows only
 * when no name could be read from it.
 */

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

function deviceLabel(client: SessionClient, t: Translate): string {
  return t(`settings.${CLIENT_LABEL[client] ?? CLIENT_LABEL.unknown}`);
}

export function DeviceRow({
  client,
  location,
  signedInAt,
  lastActiveAt,
  userAgent,
  current = false,
  secondary,
  action,
}: {
  client: SessionClient;
  location: string | null;
  signedInAt: string;
  lastActiveAt: string;
  userAgent?: string | null;
  current?: boolean;
  /** Overrides the location line — the workspace view names the member here. */
  secondary?: string;
  action?: React.ReactNode;
}) {
  const t = useT();
  const Icon = CLIENT_ICON[client] ?? CLIENT_ICON.unknown;
  const browser = client === "web" && userAgent ? browserAndSystem(userAgent) : null;
  return (
    <div className="flex items-start gap-3 py-3.5 first:pt-0 last:pb-0">
      <Icon
        className={cn(
          "mt-0.5 size-5 shrink-0",
          current ? "text-primary" : "text-muted-foreground",
        )}
        strokeWidth={1.75}
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-sm font-medium">
            {browser ? t("settings.deviceBrowserOn", browser) : deviceLabel(client, t)}
          </span>
          {current && (
            // The one row nobody should worry about, said before they read
            // any further.
            <Badge variant="secondary" className="font-normal">
              {t("settings.deviceThisOne")}
            </Badge>
          )}
        </div>
        <p className="mt-0.5 truncate text-sm text-muted-foreground">
          {secondary ?? location ?? t("settings.deviceNoLocation")}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {t("settings.deviceLastActive", {
            when: formatTimestamp(lastActiveAt, { style: "long", t }),
          })}
          {" · "}
          {t("settings.deviceSignedIn", {
            when: formatTimestamp(signedInAt, { style: "long", t }),
          })}
        </p>
        {userAgent && !browser && (
          <p className="mt-1 truncate text-xs text-muted-foreground">
            {userAgent}
          </p>
        )}
      </div>
      {action && <div className="shrink-0 pl-2">{action}</div>}
    </div>
  );
}
