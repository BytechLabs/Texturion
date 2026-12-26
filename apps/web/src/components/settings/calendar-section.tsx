"use client";

import { roleHasCapability } from "@loonext/shared";

import { CalendarConnectionsCard } from "@/components/settings/calendar-connections-card";
import { CalendarFeedCard } from "@/components/settings/calendar-feed-card";
import { SettingsCard } from "@/components/settings/section";
import { useT } from "@/i18n/provider";
import { useCalendarConnections } from "@/lib/api/calendar";
import { useActiveCompany } from "@/lib/company/provider";

/** Your tasks in the calendar you already use (#744). Bookkeepers have no tasks. */
export function CalendarSection() {
  const { role } = useActiveCompany();
  if (!roleHasCapability(role, "conversations.read")) return null;
  return <CalendarSettings />;
}

function CalendarSettings() {
  const t = useT();
  const view = useCalendarConnections();

  return (
    <SettingsCard id="calendar" title={t("calendarFeed.sectionTitle")}>
      <div className="space-y-4">
        <CalendarConnectionsCard />
        {!view.isLoading && <CalendarFeedCard />}
      </div>
    </SettingsCard>
  );
}
