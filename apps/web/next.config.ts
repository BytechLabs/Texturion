import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
import createMDX from "@next/mdx";
import type { NextConfig } from "next";

import { reportingEndpoints, SECURITY_HEADERS } from "./src/lib/observability/security-headers";

/**
 * The shipped version, read from this package at build time. release-please
 * bumps package.json on every release, so the string a user reads in Settings
 * is exactly the release that built the bundle — nothing to keep in sync by
 * hand. Read from disk rather than an npm_* env var so it is correct however
 * the build is invoked (next build, the OpenNext adapter, CI).
 */
const APP_VERSION: string = (
  JSON.parse(
    readFileSync(new URL("package.json", import.meta.url), "utf8"),
  ) as { version: string }
).version;

const auditWebrtc = process.env.LOONEXT_AUDIT_WEBRTC === "1";
if (auditWebrtc && !/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\/?$/.test(process.env.NEXT_PUBLIC_API_URL ?? "")) {
  throw new Error("The softphone audit fixture needs a local Worker URL");
}

/**
 * #559 — public links whose HTML must never sit in a shared cache.
 *
 * D75 promises revocation works. These pages are reached with a token and can be
 * revoked at any moment, so an hour of edge TTL is an hour of a revoked link
 * still opening for whoever already has the address. The photo page's own
 * comment already claimed no-store; the header on the wire said otherwise.
 *
 * The same list drives the exclusion from the apex cache rule and the positive
 * no-store rule, so the two cannot disagree — which is the whole reason a
 * `/photos` that nobody had excluded came to be cached for an hour.
 *
 * Kept in step with the redaction list in src/lib/observability/scrub.ts by
 * next-config-headers.test.ts: a link type whose token must be scrubbed is a
 * link type that can be revoked.
 */
// #224: `pay` joins them, and it is the one where an hour of stale edge TTL
// would be worst — the page has to stop opening the MOMENT the bill is paid,
// or a homeowner meets a card form for money they already sent.
// #287 adds "q": a quote link opens a page with a price on it, and a shared
// machine must not keep it after the link stops opening.
const UNCACHEABLE_TOKEN_PREFIXES = ["photos", "invite", "pay", "q", "calendar", "not-me", "recovery"] as const;
/**
 * The alternation is wrapped, and that is load-bearing: `(?!photos|invite/)`
 * binds the slash to the LAST alternative only, so it would exclude every path
 * beginning "photos" — `/photos-for-plumbers` included — while requiring the
 * slash for `invite`. `(?:…)` makes the group mean what it reads as.
 */
const UNCACHEABLE_PREFIX_GROUP = `(?:${UNCACHEABLE_TOKEN_PREFIXES.join("|")})`;

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_APP_VERSION: APP_VERSION,
    // The update check compares this with /app-version.json.
    NEXT_PUBLIC_WEB_BUILD_ID: process.env.WEB_BUILD_ID || "",
  },
  poweredByHeader: false,
  // ship.yml hashes what the web build reads, so an unchanged bundle keeps its id and open tabs navigate in place.
  generateBuildId: async () => process.env.WEB_BUILD_ID || null,
  // D146: maps for PostHog to unminify browser errors with. Only the deploy
  // workflow asks, and it uploads and deletes them before anything is served.
  productionBrowserSourceMaps: process.env.UPLOAD_SOURCE_MAPS === "1",
  // Optional isolated build output dir (LOONEXT_DIST_DIR) so a production build
  // can run without colliding with a concurrently-running `next dev` that shares
  // the default `.next`. No effect when the env var is unset.
  ...(process.env.LOONEXT_DIST_DIR
    ? { distDir: process.env.LOONEXT_DIST_DIR }
    : {}),
  // mdx MUST be listed here (the documented @next/mdx step). Beyond enabling
  // .mdx route files, Next builds its layer-scoped vendored-React alias rule
  // from this list (webpack-config.ts aliasCodeConditionTest): without "mdx",
  // an RSC-layer content.mdx module resolves `react/jsx-dev-runtime` to the
  // USERLAND client runtime while its `react` import resolves to the VENDORED
  // react-server flavor, and `next dev` 500s every post page with
  // "Cannot read properties of undefined (reading 'recentlyCreatedOwnerStacks')".
  // Production was never affected (stable jsx runtime), but dev needs the pair
  // matched. No .js/.jsx route files exist under src/app, so they stay unlisted.
  pageExtensions: ["ts", "tsx", "md", "mdx"],
  // SPEC §3: next/image runs unoptimized on Cloudflare Workers (Cloudflare
  // Images is separately billed and the dashboard doesn't need it).
  images: {
    unoptimized: true,
  },
  /**
   * Repo markdown imports as a STRING, resolved at build time.
   *
   * The three legal pages generated from `docs/*.md` and `SECURITY.md` used to
   * `readFileSync` those documents while rendering. That is fine in `next build`
   * and fatal in the deployed Worker, which has no repo on disk and a
   * `process.cwd()` of `/` — every one of them answered 500 in production from
   * the day it shipped, because a page that renders on the server renders on the
   * SERVER, and this server is not a filesystem.
   *
   * `asset/source` hands the module its raw text, so the document is bundled
   * with the page and the request path never touches `fs`. Only `.md` — the
   * blog's `.mdx` still goes through the MDX loader below, which claims that
   * extension and not this one.
   */
  webpack(config) {
    config.module.rules.push(
      { test: /\.md$/, type: "asset/source" },
      {
        test: /\.bin$/,
        loader: fileURLToPath(new URL("loaders/base64-source-loader.mjs", import.meta.url)),
        type: "javascript/auto",
      },
    );
    return config;
  },
  /*
   * THE SAME RULE FOR TURBOPACK, which is the bundler production builds with.
   *
   * Turbopack does not read the `webpack` config at all, so the rule above
   * only runs on a `next build --webpack` rollback. Without this one, all three
   * legal documents fail with "Unknown module type" and /legal/accessibility,
   * /legal/dpa and /legal/vulnerability-disclosure go straight back to the 500s
   * they once served. Both bundlers read their own entry; neither reads the
   * other's.
   */
  turbopack: {
    ...(auditWebrtc ? {
      resolveAlias: { "@telnyx/webrtc": "./test-support/audit-webrtc.ts" },
    } : {}),
    rules: {
      "*.md": { loaders: ["./loaders/markdown-source-loader.mjs"], as: "*.js" },
      // Pictures and fonts a share card is drawn with.
      "*.bin": { loaders: ["./loaders/base64-source-loader.mjs"], as: "*.js" },
    },
  },
  // Keep the Next.js badge out of product captures from the local demo.
  devIndicators: false,
  // Barrel-import optimization (iteration-4 Lighthouse fix): the marketing +
  // app code imports named exports from the `lucide-react` and `radix-ui`
  // META-packages in 98 / 19 files. Without this, a barrel import can pull far
  // more of the package into the shared vendor chunk than the few symbols used;
  // rewriting them to per-module deep imports keeps the shared chunk (and thus
  // its parse/eval cost, the TBT driver) to only what's actually referenced.
  experimental: {
    globalNotFound: true,
    optimizePackageImports: ["lucide-react", "radix-ui"],
    // Off: under Turbopack, inlining copies the global stylesheet into every
    // segment of every page's client-reference manifest, and the Worker no
    // longer fits Cloudflare's 10 MB compressed limit (D141). The web Worker
    // size check in checks.yml fails the build if it is turned back on.
    inlineCss: false,
    // App pages are data-free client shells, so only static shells are reused (30 min).
    staleTimes: { dynamic: 0, static: 1800 },
  },
  // Security response headers on every route (D8 defense in depth). The list
  // + the proof that headers() survives the OpenNext/Workers adapter live in
  // src/lib/observability/security-headers.ts.
  async headers() {
    return [
      {
        // Browsers enforce both policies if the global frame denial also matches a widget document.
        source: "/((?!(?:widget-preview|widget-challenge)$).*)",
        headers: [...SECURITY_HEADERS, ...reportingEndpoints(process.env.NEXT_PUBLIC_POSTHOG_KEY)],
      },
      {
        // The preview's own posture: framed by US and nobody else.
        source: "/widget-preview",
        headers: [
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'none'",
              "script-src 'self'",
              "style-src 'unsafe-inline'",
              "img-src 'self' data:",
              "connect-src 'self'",
              "frame-src 'self'",
              "base-uri 'none'",
              "form-action 'self'",
              "frame-ancestors 'self'",
            ].join("; "),
          },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
      // Edge-cache the marketing HTML so repeat requests skip the OpenNext
      // worker (and its Cloudflare cold-isolate TTFB, ~1.3-1.9s on a cold hit;
      // Ahrefs Site Audit "Slow page", 2026-07). Every (marketing) page is
      // fully static SSG — no cookies()/headers()/dynamic — and identical for
      // all visitors (country, consent, theme are client-side), so the HTML is
      // safe to share-cache. HOST-scoped to the apex: `source` matches PATH
      // only, and `/` (plus other shared paths) also resolves on
      // app.loonext.com, so a path rule alone would cache authed pages too.
      //
      // #559: the host value is ANCHORED. Next anchors a `has` host predicate;
      // OpenNext compiles it to an UNANCHORED regex, where a bare
      // "loonext.com" also matches app.loonext.com — verified live, the app
      // host was returning this same s-maxage with no Vary: Cookie. `^…$` is
      // correct under both matchers, so this is the value to write regardless
      // of which one is running. It has never leaked anything: there is no
      // cookies() or next/headers anywhere under app/(app), so signed-in HTML
      // is an empty client-fetched shell. What it DID risk is a stale app shell
      // pointing at chunk hashes a deploy has already purged.
      //
      // Pairs with a Cloudflare Cache Rule that marks http.host eq
      // "loonext.com" eligible for cache (HTML is not cached by default);
      // s-maxage drives the shared-cache TTL, max-age=0 keeps browsers
      // revalidating so a deploy-time purge is visible on the next reload.
      {
        // #559: excluded by PATTERN, not by rule order. A shared photo link is
        // revocable, and an hour of shared-cache TTL is an hour of a revoked
        // link still opening. Relying on the more specific rule below to win
        // would be relying on precedence nobody here has verified.
        source: `/:path((?!${UNCACHEABLE_PREFIX_GROUP}/).*)`,
        has: [{ type: "host", value: String.raw`^loonext\.com$` }],
        headers: [
          {
            key: "Cache-Control",
            value:
              "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
          },
        ],
      },
      // #559: and stated positively as well, so the page carries the header it
      // has always claimed to. Matches what the API sends for the same token
      // from apps/api/src/public-links/guard.ts. Not host-scoped: a revocable
      // link must be uncacheable wherever it is served.
      ...UNCACHEABLE_TOKEN_PREFIXES.map((prefix) => ({
        source: `/${prefix}/:token*`,
        headers: [{ key: "Cache-Control", value: "no-store, private" }],
      })),
      // The manifest is a metadata route, so the Worker renders it with no
      // validator; without this a browser fetched it again on every page load.
      {
        source: "/manifest.webmanifest",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400" }],
      },
    ];
  },
  async redirects() {
    return [
      // The API's invite email points at /invites/accept?invite_id=… (see
      // apps/api/src/routes/team.ts); the canonical accept page lives at
      // /invite/[token] (G3). Other query params (Supabase auth code) pass
      // through automatically.
      {
        source: "/invites/accept",
        has: [{ type: "query", key: "invite_id", value: "(?<inviteId>.*)" }],
        destination: "/invite/:inviteId",
        permanent: false,
      },
      // Defense in depth for notification links: the thread route is
      // /inbox/[conversationId]. Emails now link there directly, and the
      // service worker normalizes push URLs — this catches anything already
      // in flight (queued pushes, old emails) that still carries the legacy
      // /conversations/:id shape.
      {
        source: "/conversations/:id",
        destination: "/inbox/:id",
        permanent: false,
      },
      {
        // Profile and Account are one page. Redirected here because this keeps
        // the calendar sign-in's answer, which arrives in the query.
        source: "/settings/profile",
        destination: "/settings/account",
        permanent: false,
      },
    ];
  },
};

// #130: MDX blog. `content.mdx` files are imported into each post's thin
// page.tsx and compiled to React at BUILD time (the MDX loader @next/mdx
// registers for whichever bundler runs), so there's no runtime MDX and the
// OpenNext/Workers output is unchanged. rehype-slug gives every `##` heading a
// stable id so in-article anchors keep working. The element→component styling
// map is src/mdx-components.tsx (Next App Router convention). The dev-server
// 500 the blog used to hit was NOT an upstream limitation: it was the missing
// "mdx" pageExtensions entry above.
//
// @next/mdx must stay on the same version as next. The Turbopack rule it
// registers changed shape in Next 16, and a mismatched pair fails every .mdx
// file with "Unknown module type". The plugin is named as a string rather than
// imported because Turbopack hands loader options across a serialization
// boundary that a function does not survive.
const withMDX = createMDX({
  options: {
    rehypePlugins: ["rehype-slug"],
  },
});

export default withMDX(nextConfig);

// Gives `next dev` access to the Cloudflare bindings declared in wrangler.jsonc.
// No-op outside the dev server.
void initOpenNextCloudflareForDev();
