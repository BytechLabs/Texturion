import { InboxRows } from "@/components/marketing/features/inbox-list-visual";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { templatesCopy } from "@/i18n/marketing/templates";

/** The inbox filtered by one tag: every quote that is still out. */
export function QuotesVisual({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = templatesCopy(locale);
  return (
    <InboxRows
      heading={copy.tagQuoteSent}
      rows={[
        { name: "Karen M", snippet: copy.tagHeater, time: copy.tagTuesday },
        { name: "Marcus T", snippet: copy.tagBathroom, time: copy.tagTuesday },
        { name: "Bri L", snippet: copy.tagSink, time: copy.tagFriday },
      ]}
    />
  );
}
