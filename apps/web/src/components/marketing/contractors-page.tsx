import { PublicPage } from "@/components/marketing/page/public-page";
import { SavedRepliesPicker } from "@/components/marketing/trades/saved-replies-picker";
import { contractorsScript } from "@/components/marketing/trades/scripts";
import { TradeThread } from "@/components/marketing/trades/trade-thread";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { CONTRACTORS_WORDS, contractorsCopy } from "@/i18n/marketing/for-contractors";
import { LIVE_ROUTES } from "@/lib/marketing/site";

/** /for/contractors, in both languages. */
export function ContractorsPageBody({ locale = "en" }: { locale?: MarketingLocale }) {
  const copy = contractorsCopy(locale);
  return (
    <PublicPage
      path={LIVE_ROUTES.forContractors}
      words={CONTRACTORS_WORDS[locale]}
      pictures={[
        <TradeThread key="thread" script={contractorsScript(locale)} locale={locale} />,
        <SavedRepliesPicker
          key="replies"
          replies={[
            { name: copy.replyChangeName, text: copy.replyChangeText },
            { name: copy.replyDecisionName, text: copy.replyDecisionText },
            { name: copy.replyWalkthroughName, text: copy.replyWalkthroughText },
          ]}
          locale={locale}
        />,
      ]}
      seeAlso={[LIVE_ROUTES.featuresTasks, LIVE_ROUTES.featuresSharedInbox, LIVE_ROUTES.featuresBusinessNumber]}
      locale={locale}
    />
  );
}
