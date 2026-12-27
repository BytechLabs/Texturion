import { avatarInitials } from "@loonext/shared";
import { Phone, PhoneIncoming, PhoneOff, Play } from "lucide-react";
import type { ReactNode } from "react";

import { callsCopy } from "@/i18n/marketing/calls";
import type { MarketingLocale } from "@/i18n/marketing/footer";

const RINGING = "Karen Mullins";
const VOICEMAIL = "Ray Delgado";
const ANSWERED = "Nadia Osei";

/** One call in the list (calls/call-row.tsx). */
function CallLine({
  name,
  time,
  outcome,
  children,
}: {
  name: string;
  time: string;
  outcome: string;
  children?: ReactNode;
}) {
  return (
    <li className="flex gap-3 px-4 py-3.5">
      <span
        aria-hidden
        className="grid size-[38px] shrink-0 place-items-center rounded-xl bg-app-tint text-[13px] font-semibold text-app-olive-deep"
      >
        {avatarInitials(name)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline justify-between gap-2">
          <span className="truncate text-[14px] font-medium text-app-ink">{name}</span>
          <span className="shrink-0 text-[12px] tabular-nums text-app-muted">{time}</span>
        </p>
        <p className="mt-0.5 flex items-center gap-2 text-[12.5px] text-app-muted">
          <PhoneIncoming className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
          {outcome}
        </p>
        {children}
      </div>
    </li>
  );
}

/** The Calls page while a call rings (calls/call-bar.tsx), with a voicemail written out under it. */
export function CallVisual({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = callsCopy(locale);
  return (
    <div className="bg-app-paper">
      <div
        data-phase="ringing"
        className="call-strip flex items-center gap-2.5 border-b border-app-line px-4 py-3"
      >
        <span className="grid size-9 shrink-0 place-items-center rounded-app-card bg-[var(--call-fill)] text-[var(--call-label)]">
          <PhoneIncoming className="size-5" strokeWidth={1.75} aria-hidden />
        </span>
        <p className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-semibold text-app-ink">{RINGING}</span>
          <span className="block text-[12px] font-medium text-[var(--call-label)]">
            {copy.visualIncoming}
          </span>
        </p>
        <span
          role="img"
          aria-label={copy.visualDecline}
          className="grid size-10 shrink-0 place-items-center text-destructive"
        >
          <PhoneOff className="size-4" strokeWidth={1.75} aria-hidden />
        </span>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-app-ctrl bg-[var(--app-lime)] px-3.5 py-2.5 text-[13px] font-medium text-[var(--app-lime-foreground)]">
          <Phone className="size-4" strokeWidth={1.75} aria-hidden />
          {copy.visualAnswer}
        </span>
      </div>
      <ul className="divide-y divide-app-line">
        <CallLine name={VOICEMAIL} time={copy.visualVoicemailTime} outcome={copy.visualLeftVoicemail}>
          <span className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-app-line px-2.5 py-1 text-[12px] font-medium text-app-ink">
            <Play className="size-3.5" strokeWidth={1.75} aria-hidden />
            {copy.visualPlay}
          </span>
          <p className="mt-2 text-[13px] leading-[1.5] text-app-muted">{copy.visualTranscript}</p>
        </CallLine>
        <CallLine name={ANSWERED} time={copy.visualAnsweredTime} outcome={copy.visualAnsweredBy} />
      </ul>
    </div>
  );
}
