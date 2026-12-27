/** Vendor names are proper nouns; every reader-facing description is a key. */
export const SUBPROCESSORS = [
  {
    name: "Telnyx",
    purpose: "telnyxPurpose",
    data: "telnyxData",
    region: "telnyxRegion",
  },
  {
    name: "Stripe",
    purpose: "stripePurpose",
    data: "stripeData",
    region: "stripeRegion",
  },
  {
    name: "Amazon Web Services",
    purpose: "amazonPurpose",
    data: "amazonData",
    region: "amazonRegion",
  },
  {
    name: "Cloudflare",
    note: "cloudflareNote",
    purpose: "cloudflarePurpose",
    data: "cloudflareData",
    region: "cloudflareRegion",
  },
  {
    name: "Resend",
    purpose: "resendPurpose",
    data: "resendData",
    region: "resendRegion",
  },
  {
    name: "Google",
    note: "firebaseNote",
    purpose: "firebasePurpose",
    data: "firebaseData",
    region: "firebaseRegion",
  },
  {
    name: "PostHog",
    purpose: "posthogPurpose",
    data: "posthogData",
    region: "posthogRegion",
  },
] as const;
