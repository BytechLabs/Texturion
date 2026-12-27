"use client";

import { PhoneMissed, PhoneOutgoing, Voicemail } from "lucide-react";

import { useBlockedNumber } from "@/components/blocked/block-number";
import { BlockedBadge, OptedOutBadge } from "@/components/blocked/blocked-badge";
import { Avatar, Row, SeeAll, Sign } from "@/components/for-you/row";
import { Section } from "@/components/for-you/section";
import { Timestamp } from "@/components/ui/timestamp";
import { useT } from "@/i18n/provider";
import { useCalls } from "@/lib/api/calls";
import type { Call } from "@/lib/api/types";
import { callerName, callOutcomeLabel, callsToReturn, foldCalls, isNewVoicemail, isStillMissed, knownCaller } from "@/lib/format/call";

const RECENT_CALLS_SHOWN = 5;

/** The face, unless nobody got to talk: then what to do about it has to show at a glance. */
function Lead({ call, waits }: { call: Call; waits: boolean }) {
  if (waits) return <Sign icon={PhoneMissed} tone="failed" />;
  if (call.outcome === "voicemail") return <Sign icon={Voicemail} />;
  if (call.outcome === "missed" && call.direction === "outbound") return <Sign icon={PhoneOutgoing} />;
  return <Avatar name={knownCaller(call) ?? ""} />;
}

function CallLine({ call, times, toReturn }: { call: Call; times: number; toReturn: ReadonlySet<string> }) {
  const t = useT();
  const blocked = useBlockedNumber(call.caller_e164).blocked !== undefined;
  const waits = isStillMissed(call) && toReturn.has(call.id) && !blocked;
  const fresh = isNewVoicemail(call) && !blocked;
  // Why nobody answered a blocked caller is no news.
  const said = blocked ? { ...call, ended_reason: null, routing: null } : call;
  return (
    <Row
      href={call.conversation_id ? `/inbox/${call.conversation_id}` : "/calls"}
      lead={<Lead call={call} waits={waits} />}
      title={callerName(call, t)}
      badge={blocked ? <BlockedBadge /> : (call.opted_out && <OptedOutBadge />)}
      detail={fresh ? t("misc.callNewVoicemail") : callOutcomeLabel(said, t, times)}
      tone={waits ? "failed" : (fresh ? "new" : undefined)}
      figure={
        <span className="flex items-center gap-1.5">
          {fresh && <span aria-hidden className="size-1.5 rounded-full bg-primary" />}
          <Timestamp at={call.started_at} style="short" />
        </span>
      }
    />
  );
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
  const toReturn = callsToReturn(rest);
  return (
    <Section label={t("inbox.forYouRecentCalls")}>
      {foldCalls(rest).slice(0, RECENT_CALLS_SHOWN).map(({ call, times }) => (
        <CallLine key={call.id} call={call} times={times} toReturn={toReturn} />
      ))}
      <SeeAll label={t("inbox.forYouViewAllCalls")} href="/calls" />
    </Section>
  );
}
