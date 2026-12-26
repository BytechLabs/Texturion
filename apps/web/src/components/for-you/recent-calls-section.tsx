"use client";

import { PhoneMissed, PhoneOutgoing, Voicemail } from "lucide-react";

import { Avatar, Row, SeeAll, Sign } from "@/components/for-you/row";
import { Section } from "@/components/for-you/section";
import { Timestamp } from "@/components/ui/timestamp";
import { useT } from "@/i18n/provider";
import { useCalls } from "@/lib/api/calls";
import type { Call } from "@/lib/api/types";
import { callerName, callOutcomeLabel, isStillMissed, knownCaller } from "@/lib/format/call";

const RECENT_CALLS_SHOWN = 5;

/** The face, unless nobody got to talk: then what to do about it has to show at a glance. */
function Lead({ call }: { call: Call }) {
  if (isStillMissed(call)) return <Sign icon={PhoneMissed} tone="failed" />;
  if (call.outcome === "voicemail") return <Sign icon={Voicemail} />;
  if (call.outcome === "missed" && call.direction === "outbound") return <Sign icon={PhoneOutgoing} />;
  return <Avatar name={knownCaller(call) ?? ""} />;
}

/**
 * #133: the last few calls, and on a phone the way in to the rest. A call the
 * list of needs already names isn't said again here: `missed` has when each
 * customer in it rang, by conversation.
 */
export function RecentCallsSection({ missed }: { missed: ReadonlyMap<string, string> }) {
  const t = useT();
  const calls = useCalls();
  const loaded = calls.data?.pages[0]?.data ?? [];
  if (loaded.length === 0) return null;
  const rest = loaded.filter((call) => {
    const at = missed.get(call.conversation_id ?? "");
    return at === undefined || !(isStillMissed(call) || at === call.started_at);
  });
  return (
    <Section label={t("inbox.forYouRecentCalls")}>
      {rest.slice(0, RECENT_CALLS_SHOWN).map((call) => (
        <Row
          key={call.id}
          href={call.conversation_id ? `/inbox/${call.conversation_id}` : "/calls"}
          lead={<Lead call={call} />}
          title={callerName(call, t)}
          detail={callOutcomeLabel(call, t)}
          tone={isStillMissed(call) ? "failed" : undefined}
          figure={<Timestamp at={call.started_at} style="short" />}
        />
      ))}
      <SeeAll label={t("inbox.forYouViewAllCalls")} href="/calls" />
    </Section>
  );
}
