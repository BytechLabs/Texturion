"use client";

import { formatMoney } from "@loonext/shared";
import type { BillingCurrency } from "@loonext/shared";
import {
  Check,
  CircleDollarSign,
  ClipboardList,
  FileText,
  Image,
  MessageSquare,
  Paperclip,
  PhoneIncoming,
  StickyNote,
  Undo2,
  User,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { WarnBadge } from "@/components/settings/warn-badge";
import { AiOrb } from "@/components/ui/ai-orb";
import { Badge } from "@/components/ui/badge";
import { ItemRow } from "@/components/ui/item-row";
import { LoadError } from "@/components/ui/load-error";
import { Timestamp } from "@/components/ui/timestamp";
import type { MessageKey } from "@/i18n/provider";
import { useT } from "@/i18n/provider";
import { askLouFailure, canAskAgain } from "@/lib/api/ask-lou";
import type { LouSource, LouSourceKind, LouSourceState, LouTurn } from "@/lib/api/ask-lou";
import { reportAiOutcome } from "@/lib/api/conversations";
import { useCompanyId } from "@/lib/company/provider";
import { formatScheduledTime, getFormatter } from "@/lib/format/time";
import { threadHref } from "@/lib/inbox/thread-href";

const KINDS: Record<LouSourceKind, { icon: LucideIcon; name: MessageKey }> = {
  conversation: { icon: MessageSquare, name: "trash.kindConversation" },
  note: { icon: StickyNote, name: "thread.modeNote" },
  task: { icon: ClipboardList, name: "shell.louSourceTask" },
  contact: { icon: User, name: "trash.kindContact" },
  call: { icon: PhoneIncoming, name: "trash.kindCall" },
  payment: { icon: CircleDollarSign, name: "shell.louSourcePayment" },
  quote: { icon: FileText, name: "shell.louSourceQuote" },
  file: { icon: Paperclip, name: "trash.kindFile" },
  photo: { icon: Image, name: "thread.photo" },
};

/** A state without an icon needs somebody. */
const STATES: Record<LouSourceState, { name: MessageKey; icon?: LucideIcon }> = {
  late: { name: "tasks.overdue" },
  done: { name: "contacts.timelineDone", icon: Check },
  paid: { name: "payments.statePaid", icon: Check },
  accepted: { name: "quotes.statusAccepted", icon: Check },
  refunded: { name: "payments.stateRefunded", icon: Undo2 },
  disputed: { name: "payments.stateDisputed" },
  cancelled: { name: "payments.stateCancelled", icon: X },
  declined: { name: "quotes.statusDeclined", icon: X },
  expired: { name: "quotes.statusExpired", icon: X },
  withdrawn: { name: "quotes.statusWithdrawn", icon: X },
};

/** Where a record opens, or nothing when it has no place of its own. A task opens beside the answer. */
export function sourceHref(source: LouSource): string | undefined {
  switch (source.kind) {
    case "task": {
      return `/lou?task=${source.id}`;
    }
    case "contact": {
      return `/contacts/${source.id}`;
    }
    case "call": {
      return `/calls/${source.id}`;
    }
    default: {
      return source.conversation_id
        ? threadHref(source.conversation_id, { messageId: source.message_id })
        : undefined;
    }
  }
}

/** One question and what Lou said: the answer first, then the records it came from. */
export function LouTurnRow({ turn, onAskAgain }: { turn: LouTurn; onAskAgain: () => void }) {
  const t = useT();
  const { result } = turn;
  return (
    <article className="space-y-4">
      <p className="app-bubble-out ml-auto w-fit max-w-[85%] rounded-app-bub px-3.5 py-2.5 text-base break-words whitespace-pre-wrap [border-top-right-radius:5px] md:text-sm">
        {turn.question}
      </p>
      {result === null && (
        <p className="flex items-center gap-2 text-base text-app-muted md:text-sm">
          <AiOrb state="thinking" size={16} />
          {t("shell.louAskLooking")}
        </p>
      )}
      {result?.answer && (
        <p className="text-base leading-relaxed break-words whitespace-pre-line text-app-ink">{result.answer}</p>
      )}
      {result && !result.answer && (
        <LoadError
          variant="inline"
          message={askLouFailure(result.reason, t)}
          onRetry={canAskAgain(result.reason) ? onAskAgain : undefined}
        />
      )}
      {result && result.sources.length > 0 && (
        <div className="divide-y divide-app-line overflow-hidden rounded-app-card border border-app-line bg-app-paper">
          {result.sources.map((source) => (
            <SourceRow key={`${source.kind}:${source.id}`} source={source} />
          ))}
        </div>
      )}
    </article>
  );
}

function SourceRow({ source }: { source: LouSource }) {
  const t = useT();
  const companyId = useCompanyId();
  const { icon: Icon, name } = KINDS[source.kind];
  const href = sourceHref(source);
  return (
    <ItemRow
      className="px-4"
      leading={
        <>
          <Icon className="size-4 shrink-0 text-app-muted" strokeWidth={1.75} aria-hidden />
          {source.kind !== "photo" && source.kind !== "note" && <span className="sr-only">{t(name)}</span>}
        </>
      }
      title={source.title || t(source.kind === "photo" ? "thread.photo" : "trash.unknownContact")}
      state={
        source.kind === "note" ? (
          <Badge variant="secondary">{t(name)}</Badge>
        ) : (
          source.state && <StateSign state={source.state} />
        )
      }
      detail={
        source.text && (
          <span className="line-clamp-2">
            {source.from_crew && t("inbox.rowPreviewYou")}
            {source.text}
          </span>
        )
      }
      value={<SourceValue source={source} />}
      href={href}
      onOpen={href ? () => reportAiOutcome(companyId, "ask", "used") : undefined}
    />
  );
}

/** What has ended is signed, and what is late. Anything else open is what a row means by itself. */
function StateSign({ state }: { state: LouSourceState }) {
  const t = useT();
  const { name, icon: Icon } = STATES[state];
  if (!Icon) return <WarnBadge>{t(name)}</WarnBadge>;
  return (
    <Badge variant="secondary">
      <Icon strokeWidth={1.75} aria-hidden />
      {t(name)}
    </Badge>
  );
}

/** One figure: what it costs, or else when it was. */
function SourceValue({ source }: { source: LouSource }) {
  const t = useT();
  if (source.amount_cents !== null && source.currency) {
    const currency = source.currency as BillingCurrency;
    return formatMoney(source.amount_cents, currency, currency, t.locale);
  }
  if (!source.at) return null;
  const when = "font-normal text-app-muted";
  if (source.all_day) {
    const day = getFormatter(t.locale, "UTC", { month: "short", day: "numeric" });
    return <time dateTime={source.at.slice(0, 10)} className={when}>{day.format(new Date(source.at))}</time>;
  }
  if (source.hour_only) {
    return <time dateTime={source.at} className={when}>{formatScheduledTime(source.at, t.locale)}</time>;
  }
  return <Timestamp at={source.at} style={source.kind === "task" ? "long" : "short"} className={when} />;
}
