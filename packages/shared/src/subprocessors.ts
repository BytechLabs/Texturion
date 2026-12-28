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

/** Who still has a copy from before we moved. It goes once the copy is deleted (issue 1501). */
export const FORMER_SUBPROCESSORS = [
  {
    name: "Supabase",
    purpose: "supabasePurpose",
    data: "supabaseData",
    region: "supabaseRegion",
  },
  {
    name: "Resend",
    purpose: "resendPurpose",
    data: "resendData",
    region: "resendRegion",
  },
] as const;
