import { TradeThread } from "@/components/marketing/trades/trade-thread";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { remindersCopy } from "@/i18n/marketing/reminders";
import { demoClock } from "@/lib/marketing/demo-clock";

/** A reminder and the customer's answer, in the conversation. */
export function ReminderVisual({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = remindersCopy(locale);
  return (
    <>
      <TradeThread
        locale={locale}
        script={{
          contact: { name: "Alex B", number: "(416) 555-0132" },
          status: "open",
          assignee: "Dale K",
          beats: [
            { id: "reminder", kind: "outbound", body: copy.reminder, time: demoClock("10:00 AM", locale) },
            { id: "reply", kind: "inbound", body: "C", time: demoClock("10:06 AM", locale) },
          ],
        }}
      />
      <p className="bg-background pb-5 text-center text-xs text-app-muted">{copy.confirmed}</p>
    </>
  );
}
