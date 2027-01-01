import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

/**
 * Pages the build finished are served as the build made them. Without this the
 * Worker rendered each one again on every visit: about three times the CPU, and
 * a slow first page whenever Cloudflare started a fresh copy.
 *
 * The files are read-only, so nothing may ask to be rebuilt on a timer
 * (`revalidate`): a page that changes between releases is `force-dynamic`.
 * open-next-config.test.ts holds that. Middleware still runs first, and the
 * interception answers before the Next server loads.
 */
export default defineCloudflareConfig({
  incrementalCache: staticAssetsIncrementalCache,
  enableCacheInterception: true,
});
