"use client";

import { Avatar, Row, SeeAll } from "@/components/for-you/row";
import { Section } from "@/components/for-you/section";
import { Timestamp } from "@/components/ui/timestamp";
import { useT } from "@/i18n/provider";
import { useCalls } from "@/lib/api/calls";
import { callerName, callOutcomeLabel, knownCaller } from "@/lib/format/call";

const RECENT_CALLS_SHOWN = 5;

/**
 * #133: the last few calls, and on a phone the way in to the rest. Never part
 * of what needs somebody: a missed call nobody answered is in that list as a
 * customer waiting.
 */
export function RecentCallsSection() {
  const t = useT();
  const calls = useCalls();
  const loaded = calls.data?.pages[0]?.data ?? [];
  const [latest] = loaded;
  if (latest === undefined) return null;
  return (
    <Section label={t("inbox.forYouRecentCalls")} glance={<Timestamp at={latest.started_at} style="short" />}>
      {loaded.slice(0, RECENT_CALLS_SHOWN).map((call) => (
        <Row
          key={call.id}
          href={call.conversation_id ? `/inbox/${call.conversation_id}` : "/calls"}
          lead={<Avatar name={knownCaller(call) ?? ""} />}
          title={callerName(call, t)}
          detail={callOutcomeLabel(call, t)}
          warn={call.outcome === "missed" && call.direction !== "outbound"}
          figure={<Timestamp at={call.started_at} style="short" />}
        />
      ))}
      <SeeAll label={t("inbox.forYouViewAllCalls")} href="/calls" />
    </Section>
  );
}
