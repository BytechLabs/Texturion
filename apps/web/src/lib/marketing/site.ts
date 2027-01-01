/**
 * Marketing route + link inventory, the single source of truth that drives the
 * nav, the footer, the sitemap, and JSON-LD BreadcrumbLists (BLUEPRINT §11.3:
 * "generated from the same route-data maps that drive nav/footer").
 *
 * Iteration 3 SEO content: the feature pages (shared-inbox, business-number,
 * compliance, templates-and-tags), /canada, the six trade pages, and the two
 * comparison pages are REAL routes. Every link in the nav and footer resolves
 * to a shipped page. The menu triggers ("Product ▾", "Who it's for ▾",
 * "Compare ▾") are dropdown openers (Radix NavigationMenu.Trigger) — they open
 * the panel rather than navigate; every dropdown item and every footer link
 * goes to a real standalone page. There are ZERO dead links.
 */

import type { PlanId, PlanModule } from "@/lib/api/types";
import type { Locale } from "@loonext/shared";

import { localizedPath } from "./translated-pages";

export const SITE_URL = "https://loonext.com";

/** Absolute canonical for a path (leading slash), e.g. "/legal/terms". */
export function absoluteUrl(path: string): string {
  return path === "/" ? SITE_URL : `${SITE_URL}${path}`;
}

/**
 * Real marketing routes that exist. These are the paths the sitemap emits and the
 * paths the nav/footer link to as real routes.
 */
export const LIVE_ROUTES = {
  home: "/",
  pricing: "/pricing",
  // Blog index (#127). Individual post paths live in lib/marketing/blog.ts —
  // the registry that also drives the index page, the sitemap, and the RSS
  // feed — so LIVE_ROUTES stays a fixed-route inventory.
  blog: "/blog",
  // #321: what shipped, for customers rather than developers. Separate from
  // the per-app CHANGELOG.md release-please generates, deliberately — those
  // are honest history and this is news.
  whatsNew: "/whats-new",
  developers: "/developers",
  security: "/security",
  contact: "/contact",
  status: "/status",
  terms: "/legal/terms",
  privacy: "/legal/privacy",
  aup: "/legal/aup",
  messaging: "/legal/messaging",
  subprocessors: "/legal/subprocessors",
  /** #227: the public deletion URL filed with Google Play. Path is STABLE. */
  deleteMyData: "/legal/delete-my-data",
  refunds: "/legal/refunds",
  accessibility: "/legal/accessibility",
  dpa: "/legal/dpa",
  /*
   * #285 — where security.txt's Policy field points. A researcher arrives here
   * from a machine-readable file, and a buyer's compliance function asks for a
   * URL it can paste into a questionnaire; both want a stable path.
   */
  vulnerabilityDisclosure: "/legal/vulnerability-disclosure",
  fairUse: "/legal/fair-use",
  cookies: "/legal/cookies",

  // Feature pages (BLUEPRINT §2, §5).
  featuresSharedInbox: "/features/shared-inbox",
  // #491: calling has been included on every plan since D36-D43 and the site
  // never said so. The omission made the product look like a texting tool.
  featuresCalls: "/features/calls",
  // #491: five AI features had shipped with no page. The assistant is the part
  // a buyer compares against everybody else's "AI receptionist".
  featuresAssistant: "/features/assistant",
  // #491: both are whole app tabs the site never described. /for/contractors
  // went further and told buyers the tasks screen did not exist.
  featuresTasks: "/features/tasks",
  featuresReminders: "/features/reminders",
  featuresContacts: "/features/contacts",
  featuresBusinessNumber: "/features/business-number",
  featuresCompliance: "/features/compliance",
  featuresTemplatesAndTags: "/features/templates-and-tags",

  // Canada (BLUEPRINT §2, §7).
  canada: "/canada",

  // Trade pages (BLUEPRINT §2, §5 template).
  forPlumbers: "/for/plumbers",
  forLandscapers: "/for/landscapers",
  forCleaners: "/for/cleaners",
  forHvac: "/for/hvac",
  forSalons: "/for/salons",
  forContractors: "/for/contractors",

  // Comparison pages (BLUEPRINT §2, §6). `compareIndex` is the /compare hub the
  // two head-to-head pages' breadcrumbs terminate on (seo.ts breadcrumbJsonLd
  // emits { name: "Compare", path: "/compare" }) and the Compare menu points at.
  compareIndex: "/compare",
  compareHeymarket: "/compare/heymarket",
  compareQuo: "/compare/quo",
} as const;

/**
 * Base for links into the app surface. When NEXT_PUBLIC_APP_ORIGIN is set
 * (production's marketing/app host split), app links must be ABSOLUTE:
 * a relative /signup on loonext.com 30x-redirects to app.loonext.com, and
 * the Next router's RSC prefetch (?_rsc=) follows that redirect cross-origin
 * and dies on CORS — a failed fetch on every marketing page before the CTA
 * click even lands (#115). An absolute href is never treated as an app route,
 * so it is never prefetched and navigates in one hop. Unset (dev/CI/previews)
 * the links stay relative and same-origin. Exported for tests.
 */
export function appLinkBase(origin: string | undefined): string {
  if (!origin) return "";
  try {
    return new URL(origin).origin;
  } catch {
    return ""; // misconfigured origin → relative links, never a broken nav
  }
}

const APP_BASE = appLinkBase(process.env.NEXT_PUBLIC_APP_ORIGIN);
const SIGNUP_URL = `${APP_BASE}/signup`;

/** On the app host, / opens the signed-in workspace. Link back to the public site directly. */
export function siteFromApp(path: string, locale: Locale): string {
  const target = localizedPath(path, locale);
  return APP_BASE ? absoluteUrl(target) : target;
}

export function appLink(path: string, locale: Locale): string {
  if (locale === "en") return path;
  const url = new URL(path, "https://app.invalid");
  url.searchParams.set("lang", locale);
  return path.startsWith("/") ? `${url.pathname}${url.search}${url.hash}` : url.href;
}

/** The app (separate Worker origin in production; same-origin route locally). */
export const APP_LINKS = {
  login: `${APP_BASE}/login`,
  signup: SIGNUP_URL,
  signupForPlan(plan: PlanId, modules: readonly PlanModule[] = []) {
    const params = new URLSearchParams({ plan });
    if (modules.length > 0) params.set("modules", modules.join(","));
    return `${SIGNUP_URL}?${params.toString()}`;
  },
} as const;
