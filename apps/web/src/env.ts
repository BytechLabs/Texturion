import { z } from "zod";

import { SITE_URL } from "@/lib/marketing/site";

// Without this zod tries `new Function` once per page, and the script policy
// reports it (lib/observability/script-policy.ts). Every form page reads this
// module before its first check.
z.config({ jitless: true });

const publicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
  NEXT_PUBLIC_API_URL: z.url(),
  // Optional: when set, the auth screens render Cloudflare Turnstile and pass
  // its token to Supabase Auth (SPEC §10 front door). Local dev and CI run
  // without it — Supabase only enforces captcha when enabled in the dashboard.
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().min(1).optional(),
  // Optional: the app portal origin (e.g. https://app.loonext.com). When set,
  // the middleware enforces the marketing/app host split — app-surface paths
  // on loonext.com redirect here, marketing paths on this host redirect to
  // the marketing site (lib/hosts.ts). Unset (dev/CI/previews) = no gating;
  // every route stays reachable on one origin.
  NEXT_PUBLIC_APP_ORIGIN: z.url().optional(),
  // Optional: the blog subdomain origin (#130, e.g. https://blog.loonext.com).
  // When set, the middleware serves the blog at this host's ROOT via an
  // internal rewrite (blog.loonext.com/<slug> → the /blog/<slug> route), while
  // loonext.com/blog keeps working. Unset (dev/CI/previews) = no blog host.
  NEXT_PUBLIC_BLOG_ORIGIN: z.url().optional(),
  // Optional: the origin of the sample business anybody can press around in (D340,
  // e.g. https://try.loonext.com). Unset = no sample anywhere.
  NEXT_PUBLIC_TRY_ORIGIN: z.url().optional(),
  // Optional: PostHog project API key (D8/D12 product analytics, D146 error
  // tracking). When set, the client instrumentation lazily loads posthog-js:
  // sanitized pageviews, company UUIDs and scrubbed exceptions only,
  // autocapture/recording off (lib/analytics/posthog.ts), and the server sends
  // its request errors (instrumentation.ts); unset = both silently off.
  NEXT_PUBLIC_POSTHOG_KEY: z.string().min(1).optional(),
  // Optional: Google Tag Manager container id (#124), e.g. "GTM-MTL658DD".
  // When set, the MARKETING layout loads GTM (marketing pages only, never the
  // app). Unset (dev/CI/previews) = GTM off, so only production feeds the real
  // container. Format-guarded so a stray value can't silently load a wrong id.
  NEXT_PUBLIC_GTM_ID: z
    .string()
    .regex(/^GTM-[A-Z0-9]+$/)
    .optional(),
  // D142, D146: which deployment this build is, stamped by the deploy
  // workflow. Every exception carries it, and PostHog's alerts read
  // `production` only. Unset is a laptop or CI.
  NEXT_PUBLIC_DEPLOY_ENV: z.enum(["local", "rig", "production"]).optional(),
});

// Where the sample shows, no crew reaches its workspace.
const checkedEnvSchema = publicEnvSchema.refine(
  ({ NEXT_PUBLIC_TRY_ORIGIN: sample, NEXT_PUBLIC_APP_ORIGIN: app, NEXT_PUBLIC_BLOG_ORIGIN: blog }) =>
    !sample || hasItsOwnHost(sample, app, blog),
  { path: ["NEXT_PUBLIC_TRY_ORIGIN"] },
);

/**
 * The browser compares this value with its own origin and the middleware with the host, so it has to
 * be exactly an origin. Without an app origin the whole product is on one host, which may be this one.
 */
function hasItsOwnHost(sample: string, app: string | undefined, blog: string | undefined): boolean {
  const { host, hostname, origin, protocol } = new URL(sample);
  if (sample !== origin) return false;
  if (hostname === "localhost") return true;
  const site = new URL(SITE_URL).host;
  return (
    protocol === "https:" &&
    app !== undefined &&
    ![new URL(app).host, site, `www.${site}`, blog && new URL(blog).host].includes(host)
  );
}

// NEXT_PUBLIC_* variables are inlined at build time, so each one must be
// referenced explicitly — iterating over process.env would read nothing in
// the browser bundle.
const parsed = checkedEnvSchema.safeParse({
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
  // A blank value (e.g. an empty line in .env.local) means "not configured".
  NEXT_PUBLIC_TURNSTILE_SITE_KEY:
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || undefined,
  NEXT_PUBLIC_APP_ORIGIN: process.env.NEXT_PUBLIC_APP_ORIGIN || undefined,
  NEXT_PUBLIC_BLOG_ORIGIN: process.env.NEXT_PUBLIC_BLOG_ORIGIN || undefined,
  NEXT_PUBLIC_TRY_ORIGIN: process.env.NEXT_PUBLIC_TRY_ORIGIN || undefined,
  NEXT_PUBLIC_POSTHOG_KEY: process.env.NEXT_PUBLIC_POSTHOG_KEY || undefined,
  NEXT_PUBLIC_GTM_ID: process.env.NEXT_PUBLIC_GTM_ID || undefined,
  NEXT_PUBLIC_DEPLOY_ENV: process.env.NEXT_PUBLIC_DEPLOY_ENV || undefined,
});

if (!parsed.success) {
  const keys = [...new Set(parsed.error.issues.map((i) => i.path.join(".")))];
  throw new Error(
    `Public environment validation failed. Missing or invalid: ${keys.join(", ")}`,
  );
}

export type PublicEnv = z.infer<typeof publicEnvSchema>;

/**
 * The only environment values the browser bundle receives (SPEC §10).
 * Marketing client code reads them through `public-env.ts` instead, so the
 * schema stays off the marketing first load.
 */
export const publicEnv = parsed.data;
