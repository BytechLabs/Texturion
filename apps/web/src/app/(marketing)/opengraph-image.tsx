import { formatMoney, PLAN_PRICE_CENTS, PLAN_SEATS } from "@loonext/shared";
import { ImageResponse } from "next/og";

/**
 * Default OpenGraph image for the marketing route group, rebuilt for the
 * "Open all night" identity (design spec §1, §4; copy deck FINAL metadata):
 * 1200×630, olive dark ground #141610 (never neutral black, spec §9), ONE
 * amber-lit inbound bubble carrying the deck's verbatim bubble text, a petrol
 * reply on its way back (the alt text's promise), the Loonext wordmark, the
 * 9:04 PM clock stamp, and the footer line "One inbox. The whole crew. [price]
 * flat."
 *
 * Built with next/og's ImageResponse (Satori: inline flexbox only). We do NOT
 * set `runtime = 'edge'`. OpenNext forbids the Edge runtime (SPEC §3), so this
 * renders on the Node runtime. Satori cannot parse the self-hosted woff2 fonts
 * (Besley/Public Sans ship woff2-only), so it uses Satori's built-in font and
 * the card leans on color and composition: the lamp engine is recreated as
 * pre-painted layered radial gradients (Satori supports radial-gradient;
 * box-shadow is unreliable, so glows are gradient divs, exactly like the
 * page's own pre-rendered glow pseudos, spec §4).
 *
 * Individual pages may add their own opengraph-image to override this default.
 */

// Alt text verbatim from the copy deck FINAL metadata block.
export const alt =
  "A text message glowing warm out of a dark petrol screen at 9:04 pm, with a reply on its way back.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/**
 * #328 — the footer figure, pinned to USD and DERIVED rather than typed.
 *
 * This file renders to a PNG at build time. There is no request, no visitor and
 * no country: one image is baked and then served to every scraper, cached by
 * Facebook, Slack, iMessage and X, and re-fetched on their schedule rather than
 * ours. A country-aware price is not merely hard here, it is meaningless — the
 * card a Canadian sees in a Slack unfurl was rendered before anyone knew they
 * existed, and may have been rendered for somebody else entirely.
 *
 * So the card keeps the USD figure, which is what it always showed. What
 * changes is that it can no longer disagree with the price book: when the USD
 * Starter price moves, the next build moves this with it. That is the whole of
 * what #328 can buy on a static image, and it is worth buying — a stale share
 * card is the one price surface nobody thinks to re-check.
 */
const STARTER_USD = formatMoney(PLAN_PRICE_CENTS.usd.starter, "usd", "usd", "en");

// Night-act palette (hex literals: Satori doesn't evaluate CSS variables).
const INK_11PM = "#141610"; // #362: the olive dark ground
const INK_MIDNIGHT = "#0E0F0A"; // vignette edge: the ground, one step down
const CAB_PANEL = "#1F2218"; // raised surface: the inbound bubble (card)
const PETROL = "#3A430F"; // the product's own outbound bubble color
// #362: every colour here is a Paper & Olive member. This file had been
// carrying the retired v3 palette — #041F1C grounds, signal-aqua #3FD5C0 and
// porch-amber glows — two generations after they were dropped, on the image
// shown whenever the site is shared. fr-tokens.test.ts asserts those hexes are
// dead but only scanned globals.css, so it shipped under a green suite.
const MOONLIGHT = "#F0F1E5"; // text on dark grounds (paper)
// Brand identity on dark grounds (#206, brand/README.md): paper + lime.
const BRAND_PAPER = "#F0F1E5"; // first ring + wordmark letters
const BRAND_LIME = "#B9CF57"; // second ring + the wordmark's second o
const DUSK = "#8F927E"; // secondary text: the clock stamp (5.71:1 on ground)

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "60px 72px",
          position: "relative",
          backgroundColor: INK_11PM,
          // Pre-painted static vignette (spec §6 S1): one luminance step of
          // cab-panel at the lamp's center falling to midnight at the edges,
          // hue-locked petrol throughout so the ground never reads as black.
          backgroundImage: `radial-gradient(circle at 32% 38%, ${CAB_PANEL} 0%, ${INK_11PM} 52%, ${INK_MIDNIGHT} 100%)`,
        }}
      >
        {/* Lamp engine, wide amber spill: porch-amber falloff across the card
            so the darkness visibly carries the incoming light (spec §4). */}
        <div
          style={{
            position: "absolute",
            left: -260,
            top: -420,
            width: 1400,
            height: 1400,
            backgroundImage:
              "radial-gradient(circle, rgba(214,231,126,0.10) 0%, rgba(214,231,126,0.03) 38%, rgba(214,231,126,0) 60%)",
          }}
        />
        {/* Lamp engine, warm core: amber-core -> porch-amber 35% -> transparent,
            centered behind the inbound bubble (the spec §4 gradient recipe; the
            opaque bubble covers the hot center, edges halo around it). Kept
            tight so the ground stays visibly petrol, never olive (spec §1:
            the amber is lamplight around the message, not a wash). */}
        <div
          style={{
            position: "absolute",
            left: 100,
            top: -105,
            width: 720,
            height: 720,
            backgroundImage:
              "radial-gradient(circle, rgba(240,241,229,0.42) 0%, rgba(214,231,126,0.26) 32%, rgba(214,231,126,0) 66%)",
          }}
        />
        {/* Outbound cool glow: signal-aqua at low intensity behind the reply,
            "two kinds of light meeting in the dark" (spec §4). */}
        <div
          style={{
            position: "absolute",
            left: 784,
            top: 125,
            width: 560,
            height: 560,
            backgroundImage:
              "radial-gradient(circle, rgba(185,207,87,0.20) 0%, rgba(185,207,87,0) 60%)",
          }}
        />

        {/* Clock stamp: the page's eyebrow hour, dusk secondary text. */}
        <div
          style={{
            color: DUSK,
            fontSize: 27,
            letterSpacing: "0.08em",
          }}
        >
          9:04 PM
        </div>

        {/* The thread: one amber-lit inbound bubble, one reply on its way. */}
        <div style={{ display: "flex", flexDirection: "column", width: "100%" }}>
          {/* Inbound bubble: cab-panel surface, porch-amber rim (the lit-state
              1px rim of spec §4, drawn at 2px because this 1200px card is
              displayed at ~600px). Radius 24 = the product's real 12px bubble
              radius at the card's 2x scale. Bubble text verbatim from the deck. */}
          <div
            style={{
              alignSelf: "flex-start",
              maxWidth: 800,
              backgroundColor: CAB_PANEL,
              border: "2px solid rgba(214,231,126,0.65)",
              borderRadius: 24,
              padding: "30px 38px",
              color: MOONLIGHT,
              fontSize: 40,
              lineHeight: 1.35,
            }}
          >
            Water heater’s leaking into the garage. Too late to text?
          </div>
          {/* The reply on its way back (per the alt text): a petrol outbound
              bubble with a typing ellipsis. No text, no claim of delivery. */}
          <div
            style={{
              alignSelf: "flex-end",
              display: "flex",
              alignItems: "center",
              gap: 12,
              marginTop: 30,
              backgroundColor: PETROL,
              borderRadius: 24,
              padding: "26px 32px",
            }}
          >
            <div
              style={{
                width: 13,
                height: 13,
                borderRadius: 999,
                backgroundColor: "rgba(240,241,229,0.95)",
              }}
            />
            <div
              style={{
                width: 13,
                height: 13,
                borderRadius: 999,
                backgroundColor: "rgba(240,241,229,0.60)",
              }}
            />
            <div
              style={{
                width: 13,
                height: 13,
                borderRadius: 999,
                backgroundColor: "rgba(240,241,229,0.35)",
              }}
            />
          </div>
        </div>

        {/* Footer row: wordmark left, the deck's footer line right. */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          {/* The double-o mark + wordmark (#206, brand/README.md): dark
              contexts carry paper + lime rings, and the wordmark's SECOND o
              takes the lime accent — always the second o, spans not images. */}
          <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
            <svg width={60} height={60} viewBox="0 0 512 512">
              <circle
                cx="136"
                cy="256"
                r="86"
                fill="none"
                stroke={BRAND_PAPER}
                strokeWidth={52}
              />
              <circle
                cx="376"
                cy="256"
                r="86"
                fill="none"
                stroke={BRAND_LIME}
                strokeWidth={52}
              />
            </svg>
            <div style={{ display: "flex", fontSize: 38, fontWeight: 600 }}>
              <span style={{ color: BRAND_PAPER }}>Lo</span>
              <span style={{ color: BRAND_LIME }}>o</span>
              <span style={{ color: BRAND_PAPER }}>next</span>
            </div>
          </div>

          {/* Footer line verbatim from the copy deck's OG image copy; the
              figure comes from the shared price book (see STARTER_USD). */}
          <div style={{ color: MOONLIGHT, fontSize: 29 }}>
            {`One inbox. ${STARTER_USD} a month, up to ${PLAN_SEATS.starter} people.`}
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
