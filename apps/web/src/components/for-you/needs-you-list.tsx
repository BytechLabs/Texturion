"use client";

import { firstNeeds, NEEDS_SHOWN } from "@loonext/shared";
import { BellRing, Check, MessageCircleOff, PhoneMissed, TriangleAlert, Voicemail } from "lucide-react";
import { useState } from "react";

import { Avatar, Row, SeeAll, ShowAll, Sign } from "@/components/for-you/row";
import { MyTaskRow } from "@/components/for-you/task-rows";
import { EmptyState } from "@/components/ui/empty-state";
import { Timestamp } from "@/components/ui/timestamp";
import { useT } from "@/i18n/provider";
import type { ForYouTextAlert, ForYouTriageConversation, ForYouWaiting } from "@/lib/api/types";
import type { NeedRow } from "@/lib/for-you/needs-you";
import { contactDisplayName } from "@/lib/format/phone";
import { formatTimestamp } from "@/lib/format/time";
import { previewFromSnippet, previewLine } from "@/lib/inbox/message-preview";
import { useIsXl } from "@/lib/use-is-xl";

function TextAlertRow({ item }: { item: ForYouTextAlert }) {
  const t = useT();
  const failed = item.kind === "text_failed";
  return (
    <Row
      href={`/inbox/${item.conversation_id}`}
      lead={<Sign icon={failed ? TriangleAlert : MessageCircleOff} warn />}
      title={contactDisplayName(item.contact, t)}
      detail={t(failed ? "inbox.rowNotDelivered" : "inbox.forYouOptOutHint")}
      warn
    />
  );
}

function WaitingRow({ item }: { item: ForYouWaiting | ForYouTriageConversation }) {
  const t = useT();
  const name = contactDisplayName(item.contact, t);
  const { missed_call: missed, last_message: said } = item;
  return (
    <Row
      href={`/inbox/${item.conversation_id}`}
      lead={missed ? <Sign icon={missed.voicemail ? Voicemail : PhoneMissed} warn /> : <Avatar name={name} />}
      title={name}
      chip={item.status === "new" ? t("inbox.forYouNewLead") : undefined}
      detail={
        missed
          ? t(missed.voicemail ? "thread.sysLeftVoicemail" : "thread.sysMissedCall")
          : said && previewLine(previewFromSnippet(said), t)
      }
      warn={Boolean(missed)}
      figure={<Timestamp at={missed?.at ?? item.last_message_at} style="short" />}
    />
  );
}

function NeedLine({ need }: { need: NeedRow }) {
  const t = useT();
  switch (need.kind) {
    case "text_alert": {
      return <TextAlertRow item={need.item} />;
    }
    case "visit":
    case "task": {
      return <MyTaskRow task={need.item} />;
    }
    case "reminder": {
      const { item } = need;
      return (
        <Row
          href={`/inbox/${item.conversation_id}`}
          lead={<Sign icon={BellRing} />}
          title={contactDisplayName(item.contact, t)}
          // What they wrote down, which three days later is the only thing that says what to do.
          detail={
            item.note ?? t("inbox.forYouWhyNoReply", { when: formatTimestamp(item.last_message_at, { style: "long", t }) })
          }
        />
      );
    }
    case "lead":
    case "waiting": {
      return <WaitingRow item={need.item} />;
    }
  }
}

/**
 * D247: what needs this member today, as one list with one kind of row. A few
 * show, so what the rest of the page says is in view without scrolling.
 */
export function NeedsYouList({
  needs,
  notSent,
  emptyTitle,
}: {
  needs: readonly NeedRow[];
  /** Customers waiting beyond the ones the server sent. */
  notSent: number;
  emptyTitle: string;
}) {
  const t = useT();
  const [all, setAll] = useState(false);
  // Beside the lines on a computer there is room for more.
  const room = useIsXl() ? 2 * NEEDS_SHOWN : NEEDS_SHOWN;
  const shown = all ? needs : firstNeeds(needs, room);

  return (
    <div className="overflow-hidden rounded-app-card border border-app-line bg-app-paper">
      {needs.length === 0 ? (
        <EmptyState size="panel" icon={<Check strokeWidth={1.75} />} title={emptyTitle} description={t("inbox.forYouNewLeadsHere")} />
      ) : (
        <div className="divide-y divide-app-line-soft">
          {shown.map((need) => (
            <NeedLine key={`${need.kind}:${need.id}`} need={need} />
          ))}
          {shown.length < needs.length ? (
            <ShowAll count={needs.length + notSent} onShow={() => setAll(true)} />
          ) : (
            notSent > 0 && <SeeAll label={t("inbox.forYouMoreInInbox", { count: notSent })} href="/inbox" />
          )}
        </div>
      )}
    </div>
  );
}
