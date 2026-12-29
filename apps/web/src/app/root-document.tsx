import type { Locale } from "@loonext/shared";
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";

import "./globals.css";
// Validates the NEXT_PUBLIC_* configuration at module load: a missing variable
// fails `next dev` and `next build` loudly (SPEC §3, §10).
import "@/env";

import { FirstTouchCapture } from "@/components/first-touch-capture";
import { ReferralCapture } from "@/components/referral-capture";

import { Providers } from "./providers";

// Inter variable, self-hosted via next/font (DESIGN.md G2: "latin subset"). The
// stylistic sets (cv11, ss01) are applied in globals.css via
// font-feature-settings.
//
// The woff2 files are LATIN-SUBSET (scripts/subset-fonts.mjs) — ~109 KiB roman
// + ~120 KiB italic, down from the 344 + 379 KiB full-unicode originals (the
// iteration-4 font-payload regression). `unicodeRange` declares that latin
// coverage so the browser can skip either file on a page that renders no
// matching character, and never blocks on a range this font can't serve. The
// range mirrors the codepoints kept by the subsetter (Google-Fonts "latin" plus
// the arrows/math/✓ the marketing copy renders as text). next/font requires a
// literal here, so the range is inlined (keep it in sync with
// scripts/subset-fonts.mjs's LATIN_UNICODES).
const inter = localFont({
  src: [
    {
      path: "./fonts/InterVariable.woff2",
      weight: "100 900",
      style: "normal",
    },
    {
      path: "./fonts/InterVariable-Italic.woff2",
      weight: "100 900",
      style: "italic",
    },
  ],
  variable: "--font-inter",
  display: "swap",
  // Turbopack preloads every next/font face on every route. Inter renders only
  // outside the marketing and app scopes, which use their own faces, so
  // preloading it put 230 KiB in front of every page's LCP (D141).
  preload: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+2074,U+20AC,U+2122,U+2190-2199,U+21D2,U+2212,U+2215,U+2248,U+2260,U+2264-2265,U+2713-2714,U+FEFF,U+FFFD",
    },
  ],
});

export const metadata: Metadata = {
  // Canonical/OG resolution base + the "%s · Loonext" title template
  // (BLUEPRINT §11.1). The marketing home overrides this with an absolute
  // title; every other marketing page supplies just the "%s" half.
  metadataBase: new URL("https://loonext.com"),
  title: {
    default: "Loonext: the shared inbox for your crew",
    template: "%s · Loonext",
  },
  // #491: the fallback description for every route that sets none of its own,
  // which includes the whole signup and onboarding funnel and the app shell.
  // It described a texting-only product, and it also carried the number-count
  // claim (marketing)/page.tsx deliberately dropped: Pro carries two numbers,
  // so "a local business number" oversells the constraint.
  description:
    "Local business numbers your whole team works from. Texts and calls land in one shared inbox anyone can answer, assign, turn into a job, and close.",
  // Favicons + PWA icons (G9): the double-o brand tile (#206). The SVG
  // favicon is the runtime default; the unread-title manager
  // (lib/push/use-unread-title.ts) swaps its href to /favicon-unread.svg when
  // unread conversations exist. The .ico is the legacy fallback; every raster
  // comes from brand/generate.mjs (brand/README.md).
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
  },
  // iOS PWA meta tags (G9): installable from Safari share sheet, opens
  // standalone with the petrol status bar treatment.
  appleWebApp: {
    capable: true,
    title: "Loonext",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  // #362: the browser/OS chrome matches the page GROUND, not the accent. An
  // accent-coloured bar reads as a second header above the real one; the ground
  // reads as the page continuing off the top of the screen.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F3F3EE" },
    { media: "(prefers-color-scheme: dark)", color: "#141610" },
  ],
  width: "device-width",
  initialScale: 1,
  // Safe-area padding on the mobile tab bar needs viewport-fit=cover (G3).
  viewportFit: "cover",
};

export function RootDocument({
  children,
  locale = "en",
  marketing = false,
}: Readonly<{
  children: React.ReactNode;
  locale?: Locale;
  marketing?: boolean;
}>) {
  return (
    // suppressHydrationWarning: next-themes mutates <html class> before React
    // hydrates (class-strategy dark mode, G2).
    <html lang={locale} suppressHydrationWarning>
      {/* MarketingShell owns its fonts. A document-level Inter face can
          trigger a download in WebKit before any body text uses the font. */}
      <body className={marketing ? "antialiased" : `${inter.variable} font-sans antialiased`}>
        {/* Global providers = ThemeProvider only (app-providers.tsx carries the
            Query/tooltip/toaster/service-worker weight for signed-in routes). */}
        {/* #501: remembers ?ref= before the visitor walks away from the
            landing page. Renders nothing. */}
        <ReferralCapture />
        {/* #296: remembers which page the visitor FIRST landed on, so the
            trade and comparison pages can be told apart by what they
            produce. Renders nothing. */}
        <FirstTouchCapture />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

export function EnglishRootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <RootDocument>{children}</RootDocument>;
}
