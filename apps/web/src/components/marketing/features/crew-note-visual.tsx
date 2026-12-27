import { TradeThread } from "@/components/marketing/trades/trade-thread";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { sharedInboxCopy } from "@/i18n/marketing/shared-inbox";
import { demoClock } from "@/lib/marketing/demo-clock";

/** A conversation with a note in it that only the crew can read. */
export function CrewNoteVisual({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = sharedInboxCopy(locale);
  return (
    <TradeThread
      locale={locale}
      script={{
        contact: { name: copy.listHenderson, number: "(647) 555-0164" },
        status: "open",
        assignee: "Marcus O",
        beats: [
          { id: "ask", kind: "inbound", body: copy.noteAsk, time: demoClock("10:12 AM", locale) },
          { id: "note", kind: "note", by: "Priya", body: copy.noteBody, time: demoClock("10:15 AM", locale) },
          { id: "reply", kind: "outbound", body: copy.noteReply, time: demoClock("10:21 AM", locale) },
        ],
      }}
    />
  );
}
