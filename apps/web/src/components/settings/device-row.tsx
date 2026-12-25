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
 * The person reads down the list looking for the one that is not theirs, so
 * which app and roughly where come first. A browser is named from its user agent
 * ("Chrome on Windows"); the string itself tells nobody anything and never shows.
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
  lastActiveAt,
  userAgent,
  current = false,
  action,
}: {
  client: SessionClient;
  location: string | null;
  lastActiveAt: string;
  userAgent?: string | null;
  current?: boolean;
  action?: React.ReactNode;
}) {
  const t = useT();
  const Icon = CLIENT_ICON[client] ?? CLIENT_ICON.unknown;
  const browser = client === "web" && userAgent ? browserAndSystem(userAgent) : null;
  return (
    <div className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
      <Icon
        className={cn(
          "size-5 shrink-0",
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
        {location && <p className="truncate text-sm text-muted-foreground">{location}</p>}
        {!current && (
          <p className="text-sm text-muted-foreground">
            {t("settings.deviceLastActive", {
              when: formatTimestamp(lastActiveAt, { style: "long", t }),
            })}
          </p>
        )}
      </div>
      {action && <div className="shrink-0 pl-2">{action}</div>}
    </div>
  );
}
