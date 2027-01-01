import type { Metadata } from "next";

import { StatusPageBody } from "@/components/marketing/status-page";
import { statusEn } from "@/i18n/marketing/status";
import { buildMetadata } from "@/lib/marketing/seo";

const PATH = "/status";


export const metadata: Metadata = buildMetadata({
  title: statusEn.metadataTitle,
  description: statusEn.metadataDescription,
  path: PATH,
});

/**
 * STATUS (DESIGN-DIRECTION v4 §6 + owner amendment 11, binding): the page
 * renders NO operational indicators (no green dots, no gauges, no "all
 * systems operational") until it is wired to a real monitoring provider.
 * Until then it plainly states where status is published (this page), posts
 * incident reports as ops writes them, and explains the two conditions that
 * look like outages but aren't. QA gate 6: no green dot on /status while
 * unwired; Flare likewise appears nowhere here until it can be literal data.
 *
 * Ops posting flow: add an entry to INCIDENTS (newest first) and bump
 * LAST_UPDATED, then deploy. Nothing on this page pretends to be a probe.
 *
 * #242 — WHAT THIS PAGE DOES NOT CLAIM, said out loud rather than implied.
 *
 * "UPDATED <date>" was ambiguous in the one direction that matters. It is the
 * date somebody last EDITED this file, and a reader takes it as the date
 * somebody last CHECKED the service — so an eighteen-day-old date read as
 * eighteen days of confirmed health, when it actually meant nobody had touched
 * the page. During an incident that is worse than silence: the absence of a
 * report reads as an assertion that nothing is wrong.
 *
 * So the line now says what it is (when a report was last posted), and the page
 * states plainly that it is maintained by hand and is not a probe. A customer
 * who needs to know whether something is wrong RIGHT NOW is told to write to
 * support, which is a channel that does not share a failure domain with the
 * deploy pipeline this page does.
 *
 * #242, RESOLVED HALF: publishing while CI, the deploy pipeline and the API are
 * all broken. The live line comes from Cloudflare KV, which the founder edits
 * from the dashboard on a phone — no repo, no CI, no deploy, no API worker. See
 * `lib/marketing/status-feed.ts` for why KV and not a database table, and why
 * the value is plain text rather than JSON.
 *
 * The split follows the failure boundary, not the data shape: the KV line is the
 * URGENT half (one sentence, while things are broken), and INCIDENTS below is the
 * CONSIDERED half (the written record, added calmly afterward through a normal
 * deploy). Neither is a probe, so the no-indicator rule is untouched.
 */

/**
 * #242: rendered on every visit, so an incident line written in KV shows at once.
 *
 * Not `revalidate`: finished pages are served from the files the build made
 * (open-next.config.ts), which a running Worker cannot rewrite, so a timed page
 * would show the line it was built with until the next release. KV keeps what it
 * read for a minute in each place, so a link storm reads the same copy.
 */
export const dynamic = "force-dynamic";

/**
 * The page: read the live feed, then render.
 *
 * The binding is reached through `getCloudflareContext`, imported lazily so a
 * non-Workers context (vitest, `next build`'s prerender pass, a plain node
 * render) does not need it to exist. Anything that goes wrong here — no adapter,
 * no binding, KV unreachable — resolves to EMPTY_STATUS_FEED, which renders the
 * same page this was before the feed existed and says nobody has confirmed
 * anything. It cannot fail toward reassurance.
 */
export default async function StatusPage() {
  return <StatusPageBody />;
}
