"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { roleHasCapability } from "@loonext/shared";

import {
  CalendarConnectionsCard,
  hasCalendarConnections,
} from "@/components/settings/calendar-connections-card";
import { CalendarFeedCard } from "@/components/settings/calendar-feed-card";
import { SettingsCard } from "@/components/settings/section";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import { useCalendarConnections, useCalendarFeed } from "@/lib/api/calendar";
import { useActiveCompany } from "@/lib/company/provider";
import { cn } from "@/lib/utils";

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
    <SettingsCard
      id="calendar"
      title={t("calendarFeed.sectionTitle")}
      description={t("calendarFeed.sectionDescription")}
    >
      <div className="space-y-4">
        <CalendarConnectionsCard />
        {!view.isLoading &&
          (hasCalendarConnections(view) ? <CalendarLinkInstead /> : <CalendarFeedCard />)}
      </div>
    </SettingsCard>
  );
}

/** The link is the second choice where a calendar can be connected, unless it's already in use. */
function CalendarLinkInstead() {
  const t = useT();
  const id = useId();
  const isUsed = useCalendarFeed().data?.active === true;
  const [open, setOpen] = useState(false);
  const isShown = isUsed || open;

  return (
    <>
      {!isUsed && (
        <Button
          variant="outline"
          size="sm"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          {t("calendarFeed.useLink")}
          <ChevronDown
            className={cn("transition-transform duration-150", open && "rotate-180")}
            aria-hidden
          />
        </Button>
      )}
      <div id={id} hidden={!isShown}>
        {isShown && <CalendarFeedCard />}
      </div>
    </>
  );
}
