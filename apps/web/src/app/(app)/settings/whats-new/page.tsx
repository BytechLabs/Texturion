"use client";

import { unseenEntries, WHATS_NEW } from "@loonext/shared";
import { useEffect, useMemo } from "react";

import { SettingsCard, SettingsPage } from "@/components/settings/section";
import { Badge } from "@/components/ui/badge";
import { ItemRow } from "@/components/ui/item-row";
import { SectionLabel } from "@/components/ui/section-label";
import { sayWith, useT } from "@/i18n/provider";
import { useCompany } from "@/lib/api/companies";
import { markWhatsNewSeen, readWhatsNewSeen } from "@/lib/whats-new/seen";

/** The entries come newest first, so each day's are together. */
const DAYS = [...new Set(WHATS_NEW.map((entry) => entry.date))];

/**
 * #321: what shipped, day by day. A row is a link to the thing itself. An entry
 * with no single home has nowhere to go, so its row has no arrow.
 *
 * Opening this page is what "I have seen it" means. A stamp when the app starts
 * would clear the marker for somebody who never looked.
 */
export default function WhatsNewSettingsPage() {
  const t = useT();
  const say = sayWith(t);
  const company = useCompany();
  const joinedAt = company.data?.created_at ?? null;

  // Read before the stamp below, so what was new on arrival stays marked.
  const seenAtOpen = useMemo(() => readWhatsNewSeen(), []);
  useEffect(() => {
    markWhatsNewSeen();
  }, []);
  const unseenDays = new Set(unseenEntries(seenAtOpen, joinedAt).map((entry) => entry.date));

  return (
    <SettingsPage id="whats-new-feed" title={t("appShell.whatsNewTitle")}>
      {DAYS.map((day) => (
        <section key={day} className="space-y-2">
          <div className="flex items-center gap-2">
            <SectionLabel>
              {new Date(`${day}T00:00:00Z`).toLocaleDateString(t.locale, {
                month: "long",
                day: "numeric",
                year: "numeric",
                timeZone: "UTC",
              })}
            </SectionLabel>
            {unseenDays.has(day) && <Badge>{t("appShell.whatsNewBadge")}</Badge>}
          </div>
          <SettingsCard>
            <div className="divide-y divide-border-subtle">
              {WHATS_NEW.filter((entry) => entry.date === day).map((entry) => (
                <ItemRow
                  key={entry.title}
                  title={say(entry.title)}
                  detail={say(entry.body)}
                  href={entry.href ?? undefined}
                />
              ))}
            </div>
          </SettingsCard>
        </section>
      ))}
    </SettingsPage>
  );
}
