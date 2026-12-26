"use client";

import { WHATS_NEW } from "@loonext/shared";
import { useEffect, useState } from "react";

import { SettingsCard, SettingsPage } from "@/components/settings/section";
import { Button } from "@/components/ui/button";
import { ItemRow } from "@/components/ui/item-row";
import { SectionLabel } from "@/components/ui/section-label";
import { sayWith, useT } from "@/i18n/provider";
import { markWhatsNewSeen } from "@/lib/whats-new/seen";

/** The rest is one press away. */
const ENTRIES_SHOWN = 5;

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
  useEffect(() => {
    markWhatsNewSeen();
  }, []);
  const [showsAll, setShowsAll] = useState(false);
  const shown = showsAll ? WHATS_NEW : WHATS_NEW.slice(0, ENTRIES_SHOWN);
  // The entries come newest first, so each day's are together.
  const days = [...new Set(shown.map((entry) => entry.date))];

  return (
    <SettingsPage id="whats-new-feed" title={t("appShell.whatsNewTitle")}>
      {days.map((day) => (
        <section key={day} className="space-y-2">
          <SectionLabel>
            {new Date(`${day}T00:00:00Z`).toLocaleDateString(t.locale, {
              month: "long",
              day: "numeric",
              year: "numeric",
              timeZone: "UTC",
            })}
          </SectionLabel>
          <SettingsCard>
            <div className="divide-y divide-border-subtle">
              {shown.filter((entry) => entry.date === day).map((entry) => (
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
      {shown.length < WHATS_NEW.length && (
        <Button type="button" variant="outline" onClick={() => setShowsAll(true)}>
          {t("appShell.historyShowOlder")}
        </Button>
      )}
    </SettingsPage>
  );
}
