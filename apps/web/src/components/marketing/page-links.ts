import { footerCopy } from "@/i18n/marketing/footer";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { LIVE_ROUTES } from "@/lib/marketing/site";

/** The footer's words for whichever language the route is serving. */
type FooterCopy = ReturnType<typeof footerCopy>;

export interface FooterLinkItem {
  label: string;
  href: string;
  // False for a page that must be fetched on click: the router keeps a prefetch for 30 minutes.
  prefetch?: false;
}

/* Every page once, in the column its reader would look in. */
export const PRODUCT = (copy: FooterCopy): FooterLinkItem[] => [
  { label: copy.sharedInbox, href: LIVE_ROUTES.featuresSharedInbox },
  { label: copy.calls, href: LIVE_ROUTES.featuresCalls },
  { label: copy.tasks, href: LIVE_ROUTES.featuresTasks },
  { label: copy.reminders, href: LIVE_ROUTES.featuresReminders },
  { label: copy.contacts, href: LIVE_ROUTES.featuresContacts },
  { label: copy.assistant, href: LIVE_ROUTES.featuresAssistant },
  { label: copy.businessNumber, href: LIVE_ROUTES.featuresBusinessNumber },
  { label: copy.compliance, href: LIVE_ROUTES.featuresCompliance },
  { label: copy.templatesAndTags, href: LIVE_ROUTES.featuresTemplatesAndTags },
  { label: copy.pricing, href: LIVE_ROUTES.pricing },
  { label: copy.developers, href: LIVE_ROUTES.developers },
  { label: copy.whatsNew, href: LIVE_ROUTES.whatsNew },
  { label: copy.canada, href: LIVE_ROUTES.canada },
];

export const WHO_ITS_FOR = (copy: FooterCopy): FooterLinkItem[] => [
  { label: copy.plumbers, href: LIVE_ROUTES.forPlumbers },
  { label: copy.landscapers, href: LIVE_ROUTES.forLandscapers },
  { label: copy.cleaners, href: LIVE_ROUTES.forCleaners },
  { label: copy.hvac, href: LIVE_ROUTES.forHvac },
  { label: copy.salons, href: LIVE_ROUTES.forSalons },
  { label: copy.contractors, href: LIVE_ROUTES.forContractors },
];

export const COMPARE = (copy: FooterCopy): FooterLinkItem[] => [
  { label: copy.compareIndex, href: LIVE_ROUTES.compareIndex },
  { label: copy.compareHeymarket, href: LIVE_ROUTES.compareHeymarket },
  { label: copy.compareQuo, href: LIVE_ROUTES.compareQuo },
];

export const COMPANY = (copy: FooterCopy): FooterLinkItem[] => [
  { label: copy.blog, href: LIVE_ROUTES.blog },
  { label: copy.guarantee, href: LIVE_ROUTES.refunds },
  { label: copy.security, href: LIVE_ROUTES.security },
  { label: copy.status, href: LIVE_ROUTES.status, prefetch: false },
  { label: copy.contact, href: LIVE_ROUTES.contact },
];

export const LEGAL = (copy: FooterCopy): FooterLinkItem[] => [
  { label: copy.terms, href: LIVE_ROUTES.terms },
  { label: copy.privacy, href: LIVE_ROUTES.privacy },
  { label: copy.cookies, href: LIVE_ROUTES.cookies },
  { label: copy.aup, href: LIVE_ROUTES.aup },
  { label: copy.fairUse, href: LIVE_ROUTES.fairUse },
  { label: copy.messaging, href: LIVE_ROUTES.messaging },
  { label: copy.dpa, href: LIVE_ROUTES.dpa },
  { label: copy.subprocessors, href: LIVE_ROUTES.subprocessors },
  // #227: somebody who has lost access has to find this without signing in.
  { label: copy.deleteData, href: LIVE_ROUTES.deleteMyData },
  { label: copy.accessibility, href: LIVE_ROUTES.accessibility },
  // #285: the repository is public, so a researcher needs an obvious place to write.
  {
    label: copy.vulnerability,
    href: LIVE_ROUTES.vulnerabilityDisclosure,
  },
];

/** What the site calls the page at an English path, wherever it links to it. */
export function pageName(path: string, locale: MarketingLocale): string {
  const copy = footerCopy(locale);
  const link = [PRODUCT, WHO_ITS_FOR, COMPARE, COMPANY, LEGAL]
    .flatMap((column) => column(copy))
    .find((item) => item.href === path);
  if (!link) throw new Error(`No page at ${path}`);
  return link.label;
}
