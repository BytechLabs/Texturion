"use client";

/**
 * #129/#205 — the ONE call-log row, extracted verbatim from calls-view so the
 * /calls log and the contact detail's call history render the identical row
 * grammar: 38px tinted-initial avatar, 14px name, 11.5px tabular time, a muted
 * direction glyph, the outcome in words (inbound missed = the row's ONE tinted
 * element, accent budget #64). D279: a voicemail nobody has heard is marked like
 * an unread text and plays in place, and one somebody heard keeps its first words
 * and plays on its own page. #734: the row is quiet. A
 * missed call or a voicemail draws Call back, no other call draws a button, and
 * a tap on the row opens the call's details, never the conversation. Everything
 * else is on that page and in the row's right-click menu.
 */
import { avatarInitials } from "@loonext/shared";
import {
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Voicemail,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import {
  screeningLabel,
  VoicemailPlayer,
} from "@/components/calls/voicemail-player";
import { VoicemailIntakeSummary } from "@/components/calls/voicemail-intake-summary";
import { BlockedBadge, OptedOutBadge } from "@/components/blocked/blocked-badge";
import {
  callBackTarget,
  callWantsCallBack,
  useCallActions,
} from "@/components/calls/call-actions";
import { usePlaceCall } from "@/components/calls/call-button";
import { avatarColorClass } from "@/components/shell/avatar-color";
import { useT } from '@/i18n/provider';
import type { Call } from "@/lib/api/types";
import { callerName, callOutcomeLabel, isNewVoicemail, isStillMissed, knownCaller } from "@/lib/format/call";
import { RecordContextMenu } from "@/components/ui/record-menu";
import { Timestamp } from "@/components/ui/timestamp";
import { cn } from "@/lib/utils";

/** #133: a small direction glyph on the meta line, so who called whom reads at a
 *  glance. It takes the colour of the words beside it. */
function DirectionIcon({ call, missed }: { call: Call; missed: boolean }) {
  const incoming = call.outcome === "voicemail" ? Voicemail : PhoneIncoming;
  const received = call.outcome === "missed" ? PhoneMissed : incoming;
  const Icon = call.direction === "outbound" ? PhoneOutgoing : received;
  return (
    <Icon
      aria-hidden
      className={cn("size-3.5 shrink-0", missed ? "text-app-clay" : "text-app-muted-2")}
      strokeWidth={1.75}
    />
  );
}

/** What happened. `missed` is the one tinted line in the list: a call somebody
 *  still has to return, in the same red words as on the call's own page. */
function OutcomeText({ call, missed, fresh, times }: { call: Call; missed: boolean; fresh: boolean; times: number }) {
  const t = useT();
  const label = fresh ? t("misc.callNewVoicemail") : callOutcomeLabel(call, t, times);
  // #566: THE one flexible element on this line, and the only one that can be
  // long — `callOutcomeLabel` renders "Answered by <display_name> · 4m 32s", and
  // display_name is capped at 80 characters (routes/me.ts), so this string
  // reaches ~100. Unconstrained it wrapped between words, grew the row, and
  // starved the screening chip beside it. `title` keeps the full text reachable
  // now that it ellipsizes.
  return (
    <span
      className={cn(
        "min-w-0 truncate text-[12.5px]",
        missed && "font-medium text-app-clay",
        fresh && "font-medium text-app-ink",
        !missed && !fresh && "text-muted-foreground",
      )}
      title={label}
    >
      {label}
    </span>
  );
}

export function CallRow({
  call,
  waits = true,
  times = 1,
}: {
  call: Call;
  /** False when the same caller has a newer call to return, so only that one asks. */
  waits?: boolean;
  /** How many times in a row they rang, when the row stands for all of them. */
  times?: number;
}) {
  const t = useT();
  const name = callerName(call, t);
  const screening = screeningLabel(call.screening_result, call.caller_name, t);
  // #712: one action list for the ⋯ button and the right-click menu. #734:
  // it holds every action that leaves the row, so the row draws only one.
  const { actions, dialogs, blocked } = useCallActions(call);
  // Nobody calls a blocked number back, so theirs isn't waiting for anybody.
  const missed = waits && isStillMissed(call) && !blocked;
  const fresh = isNewVoicemail(call) && !blocked;
  // Playing it makes it heard, and the player must not go while it plays.
  const [opened, setOpened] = useState(fresh);
  if (fresh && !opened) setOpened(true);
  const plays = opened && !blocked;
  const body = (
    <>
      <span
        aria-hidden
        className={cn(
          "grid size-[38px] shrink-0 place-items-center rounded-xl text-[13px] font-semibold text-app-olive-deep",
          avatarColorClass(call.contact_id || name),
        )}
      >
        {avatarInitials(knownCaller(call) ?? "")}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          {/* #734: the name is the row's one link, stretched over the row, so
              a tap anywhere opens the call's details and the keyboard has one
              stop for it. The controls below sit above it (z-[1]). */}
          <span className="flex min-w-0 items-center gap-1">
            <Link
              href={`/calls/${call.call_session_id}`}
              className={cn(
                "truncate text-[14px] text-app-ink after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring",
                fresh ? "font-semibold" : "font-medium",
              )}
            >
              {name}
            </Link>
          </span>
          <span className="flex shrink-0 items-center gap-1.5 text-[11.5px] tabular-nums text-app-muted-2">
            {/* The inbox's dot for a text nobody has read. The words beside it say the same. */}
            {fresh && <span aria-hidden className="size-1.5 rounded-full bg-primary" />}
            <Timestamp at={call.started_at} style="short" />
          </span>
        </span>
        {/* #566: `min-w-0` so this line may be narrower than its content —
            without it the line's automatic minimum is its widest child and the
            whole row overflowed, silently clipped by the card's `overflow-hidden`
            rather than scrolling. Exactly one child is allowed to yield, and it
            is the outcome label. */}
        <span className="mt-0.5 flex min-w-0 items-center gap-2">
          {/* D43: honest carrier-screening label — quiet, never a color
              scream; the verdict itself came from the network.

              #566: FIRST on the line, and immovable. It used to sit after the
              outcome label, so a long answerer name squeezed it past its own
              minimum and broke "Spam likely" into a two-line pill — a mark that
              changes shape depending on whose name is beside it is a mark people
              stop reading. It is also a judgement about the CALLER, not about how
              the call went, so it belongs before the outcome rather than after
              it: it tells you whether the rest of the line is worth reading. */}
          {blocked && <BlockedBadge />}
          {call.opted_out && <OptedOutBadge />}
          {screening && !blocked && !call.opted_out && (
            <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-app-inset px-2 py-0.5 text-[11px] font-medium text-app-muted dark:bg-white/5">
              {screening}
            </span>
          )}
          <DirectionIcon call={call} missed={missed} />
          <OutcomeText call={blocked ? { ...call, ended_reason: null, routing: null } : call} missed={missed} fresh={fresh} times={times} />
        </span>
        {plays && call.voicemail_seconds ? (
          <span className="relative z-[1] mt-1.5 block">
            <VoicemailPlayer
              callSessionId={call.call_session_id}
              seconds={call.voicemail_seconds}
              // Only when this row has no words of its own, or the same
              // transcript would appear twice.
              showTranscript={!call.voicemail_transcript}
            />
            {/* #367: what they want, or else what they said. The call's page has both. */}
            <VoicemailIntakeSummary intake={call.voicemail_intake} className="mt-1.5" />
            {call.voicemail_transcript && !call.voicemail_intake && (
              <span className="mt-1.5 block text-[12.5px] leading-[1.45] text-app-muted">{call.voicemail_transcript}</span>
            )}
          </span>
        ) : (call.outcome === "voicemail" && call.voicemail_transcript && (
          <span className="mt-0.5 block truncate text-[12.5px] text-app-muted">{call.voicemail_transcript}</span>
        ))}
      </span>
      {waits && callWantsCallBack(call) && !blocked && <CallBackButton call={call} name={name} />}
      {dialogs}
    </>
  );

  return (
    <RecordContextMenu actions={actions}>
      <div className="relative flex items-start gap-[11px] border-b border-app-line-soft p-[11px] transition-colors duration-150 last:border-b-0 hover:bg-app-hover data-[state=open]:bg-app-hover">
        {body}
      </div>
    </RecordContextMenu>
  );
}

/**
 * #734: the one inline action, an icon button with its name spoken. A full
 * touch target (`tap-target` pads the 32px button to 44px).
 */
function CallBackButton({ call, name }: { call: Call; name: string }) {
  const { place, busy } = usePlaceCall();
  const label = useT()("shell.callActionCallBackFor", { name });
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="tap-target relative z-[1] -my-1 grid size-8 shrink-0 place-items-center rounded-full text-app-ink transition-colors duration-150 hover:bg-app-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      disabled={busy}
      onClick={() => place({ ...callBackTarget(call), contactName: name })}
    >
      <Phone aria-hidden className="size-4" strokeWidth={1.75} />
    </button>
  );
}
