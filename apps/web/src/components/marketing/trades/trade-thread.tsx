import { threadDemoCopy } from '@/i18n/marketing/thread-demo';
import type { ThreadDemoCopy } from '@/i18n/marketing/thread-demo';
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { avatarInitials } from "@loonext/shared";

/**
 * TradeThread (trades crew), v4 "FIRST RESPONSE" Law 2: the example thread on
 * every /for/<trade> page, rendered as a static, server-only depiction of the
 * app's real thread built from the app's own component patterns and tokens.
 *
 * It is designed to sit INSIDE a marketing <PanelFrame>, whose `.app-scope`
 * wrapper resolves every app token here to the product's real values: petrol
 * `--primary` outbound bubbles (`app-bubble-out` carries its own AA text
 * pair), the amber internal-note card, the calm paper ground, the app's radii
 * (`rounded-app-bub` with the squared inner corner, exactly like
 * components/thread/message-bubble.tsx). Marketing cobalt NEVER appears in
 * here; nothing in this file references an --fr-* token.
 *
 * The app's thread components (MessageBubble, ThreadHeader) and
 * the inbox <StatusPill> are reproduced as static DOM with the same classes
 * and structure. The real pill imports the i18n provider, which would put the
 * whole app catalogue on every trade page's first load.
 *
 * Accessibility: the thread adds no tab stops (DESIGN-DIRECTION §7); the
 * photo placeholders carry content-describing labels. No text in this file
 * is a label about the artifact (Law 1): the caption lives on the PanelFrame
 * outside, and no demo-labeling chip is attached (owner amendment 2026-07-08).
 */

import { CheckCheck, Lock } from "lucide-react";

import { DemoStatusPill, VoicemailPill } from "@/components/marketing/thread-demo/thread-primitives";
import { formatCallDuration } from "@/lib/format/call-duration";
import { cn } from "@/lib/utils";

import type {
  TradeBeat,
  TradeCallBeat,
  TradeInboundBeat,
  TradeNoteBeat,
  TradeOutboundBeat,
  TradeScript,
} from "./scripts";

/** Initials, same rule as the app's avatar helpers. */
/** Flat single-tone avatar: petrol tint fill, petrol-deep initials (the
 *  app's calm avatar treatment, PORTAL-UX §4). */
function Avatar({ name }: { name: string }) {
  return (
    <span
      className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-app-tint text-[11px] font-medium text-app-olive-deep"
      aria-hidden
    >
      {avatarInitials(name)}
    </span>
  );
}

/** Static render of the app's G5 thread header: contact name + number, the
 *  status pill, the assignee avatar. */
function Header({
  script,
  locale,
}: {
  script: TradeScript;
  locale: MarketingLocale;
}) {
  return (
    <div className="flex items-center gap-3 border-b border-app-line bg-app-paper px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14px] font-semibold leading-tight text-app-ink">
          {script.contact.name}
        </p>
        <p className="truncate text-[12px] tabular-nums text-app-muted">
          {script.contact.number}
        </p>
      </div>
      <DemoStatusPill status={script.status} locale={locale} />
      <Avatar name={script.assignee} />
    </div>
  );
}

/** The photo a customer sent, drawn: a floor drain with water over it, or a thermostat with a fault on it. */
function Photo({ of, label }: { of: "drain" | "thermostat"; label: string }) {
  return (
    <svg viewBox="0 0 112 112" role="img" aria-label={label} className="size-28 rounded-app-ctrl">
      {of === "drain" ? (
        <>
          <rect width="112" height="112" fill="#a7a297" />
          <path d="M0 37h112M0 75h112M37 0v112M75 0v112" stroke="#8d887d" strokeWidth="2" />
          <path
            d="M12 60c-2-24 18-42 44-42 28 0 46 16 45 41-1 24-20 38-46 37-25-1-41-14-43-36Z"
            fill="#6f6a5c"
            opacity="0.75"
          />
          <circle cx="56" cy="57" r="21" fill="#4a4840" stroke="#c9c6bd" strokeWidth="3" />
          <path d="M44 48h24M41 57h30M44 66h24" stroke="#1f1e1a" strokeWidth="4" strokeLinecap="round" />
        </>
      ) : (
        <>
          <rect width="112" height="112" fill="#d9d3c7" />
          <rect x="16" y="26" width="80" height="60" rx="8" fill="#f6f4ef" stroke="#b8b2a5" strokeWidth="2" />
          <rect x="24" y="34" width="50" height="44" rx="3" fill="#a9b8a0" />
          <path
            d="M44 44H32v24h12M32 56h10M52 44v12h12M64 44v24"
            fill="none"
            stroke="#20261d"
            strokeWidth="4"
            strokeLinecap="square"
          />
          <path d="M85 41v8M81 45h8M81 67h8" stroke="#6f6a5c" strokeWidth="2.5" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

function InboundBeat({
  beat,
}: {
  beat: TradeInboundBeat;
}) {
  return (
    <div className="flex w-full flex-col items-start gap-1">
      {beat.photo && <Photo of={beat.photo.of} label={beat.photo.label} />}
      <div
        className="max-w-[85%] whitespace-pre-wrap break-words rounded-app-bub border border-app-line bg-app-paper px-3.5 py-2.5 text-[14px] leading-[1.5] text-app-ink [border-top-left-radius:5px] md:max-w-[80%]"
      >
        {beat.body}
      </div>
      <span className="text-[12px] text-muted-foreground">{beat.time}</span>
    </div>
  );
}

function OutboundBeat({
  beat,
  threadCopy,
}: {
  beat: TradeOutboundBeat;
  threadCopy: ThreadDemoCopy;
}) {
  return (
    <div className="flex w-full flex-col items-end gap-1">
      <div
        className="app-bubble-out max-w-[85%] whitespace-pre-wrap break-words rounded-app-bub px-3.5 py-2.5 text-[14px] leading-[1.5] [border-top-right-radius:5px] md:max-w-[80%]"
      >
        {beat.body}
      </div>
      <span className="flex items-center gap-1.5">
        {/* The app's G5 delivery-state line: time · Delivered ✓✓. */}
        <span className="text-[12px] text-muted-foreground">
          <span>{beat.time}</span>
          <span aria-hidden> · </span>
          <span>
            {threadCopy.delivered}{" "}
            <CheckCheck
              aria-hidden
              className="inline size-3"
              strokeWidth={1.75}
            />
          </span>
        </span>
      </span>
    </div>
  );
}

function NoteBeat({
  beat,
  threadCopy,
}: {
  beat: TradeNoteBeat;
  threadCopy: ThreadDemoCopy;
}) {
  return (
    <div className="flex w-full flex-col items-end gap-1">
      <div
        className="max-w-[85%] whitespace-pre-wrap break-words rounded-app-bub border border-app-amber-line bg-app-amber-bg px-3.5 py-2.5 text-[14px] leading-[1.5] text-app-amber-ink [border-bottom-right-radius:5px] md:max-w-[80%]"
      >
        <span className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-app-amber">
          <Lock className="size-3" strokeWidth={1.75} aria-hidden />
          {threadCopy.internalNote} · {beat.by}
        </span>
        {beat.body}
      </div>
      <span className="text-[12px] text-muted-foreground">{beat.time}</span>
    </div>
  );
}

/**
 * A call in the timeline. Every sentence is the app's own, from
 * `components/thread/system-line.tsx` `eventSentence`, so the six trade pages
 * cannot describe calling in words the product would never print.
 */
function callSentence(
  beat: TradeCallBeat,
  copy: ThreadDemoCopy,
): string {
  if (beat.direction === "outbound") {
    if (beat.outcome === "missed") return copy.callNoAnswer;
    return beat.seconds
      ? `${copy.callYouCalled}, ${formatCallDuration(beat.seconds)}`
      : copy.callYouCalled;
  }
  if (beat.voicemail) {
    return `${copy.callLeftVoicemail}, ${formatCallDuration(beat.voicemail.seconds)}`;
  }
  if (beat.outcome === "voicemail") return copy.callWentToVoicemail;
  if (beat.outcome === "missed") return copy.callMissed;
  return beat.seconds
    ? `${copy.callAnswered}, ${formatCallDuration(beat.seconds)}`
    : copy.callAnswered;
}

function CallBeat({
  beat,
  threadCopy,
}: {
  beat: TradeCallBeat;
  threadCopy: ThreadDemoCopy;
}) {
  return (
    <div className="space-y-1.5 py-1 text-center">
      <p className="text-[12px] text-app-muted">{callSentence(beat, threadCopy)}</p>
      {beat.voicemail && (
        <>
          <span className="flex justify-center">
            <VoicemailPill seconds={beat.voicemail.seconds} copy={threadCopy} />
          </span>
          {/* The words, right where the message is (#367): a line that only
              says a voicemail exists still leaves the reader having to play
              it, which on a marketing page means never. */}
          <p className="mx-auto max-w-[30rem] text-[12.5px] leading-[1.45] text-app-muted">
            {beat.voicemail.transcript}
          </p>
        </>
      )}
      {beat.textBack && (
        <p className="text-[12px] text-app-muted">
          {threadCopy.missedCallTextBack}
        </p>
      )}
    </div>
  );
}

function renderBeat(
  beat: TradeBeat,
  threadCopy: ThreadDemoCopy,
) {
  if (beat.kind === "call") {
    return <CallBeat key={beat.id} beat={beat} threadCopy={threadCopy} />;
  }
  if (beat.kind === "inbound") {
    return (
      <InboundBeat key={beat.id} beat={beat} />
    );
  }
  if (beat.kind === "outbound") {
    return (
      <OutboundBeat threadCopy={threadCopy} key={beat.id} beat={beat} />
    );
  }
  return <NoteBeat threadCopy={threadCopy} key={beat.id} beat={beat} />;
}

export interface TradeThreadProps {
  script: TradeScript;
  className?: string;
}

/**
 * The conversation: its header and what was said. Put it inside a <PanelFrame …>.
 */
export function TradeThread({
  script,
  className,
  locale = "en",
}: TradeThreadProps & { locale?: MarketingLocale }) {
  const threadCopy = threadDemoCopy(locale);

  return (
    <div className={cn("font-sans bg-background text-foreground", className)}>
      <Header script={script} locale={locale} />
      <div className="flex flex-col gap-3 px-4 py-4">
        {script.beats.map((beat) => renderBeat(beat, threadCopy))}
      </div>
    </div>
  );
}
