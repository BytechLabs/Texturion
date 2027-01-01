import { formatMoney, PLAN_PRICE_CENTS, PLAN_SEATS } from "@loonext/shared";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

import type { MarketingLocale } from "@/i18n/marketing/footer";
import { fill, homeCopy } from "@/i18n/marketing/home";

export const shareSize = { width: 1200, height: 630 };

// File-convention cards are rendered once at build time. Unlike the page,
// they have no visitor country, so always identify the currency (#328).
export async function homeShareImage(locale: MarketingLocale) {
  const [background, font] = await Promise.all([
    readFile(join(process.cwd(), "scripts/art-src/line-share.jpg"), "base64"),
    readFile(join(process.cwd(), "scripts/fonts-src/marketing/HankenGrotesk-share.ttf")),
  ]);
  const copy = homeCopy(locale);
  const amount = formatMoney(PLAN_PRICE_CENTS.usd.starter, "usd", "cad", locale);
  const monthly = fill(copy.monthly, { seats: String(PLAN_SEATS.starter) });

  return new ImageResponse(
    <div
      style={{
        ...shareSize,
        position: "relative",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        backgroundColor: "#f3f2ec",
        color: "#161712",
        padding: "218px 54px 65px",
        fontFamily: "Hanken",
        letterSpacing: "-0.02em",
      }}
    >
      {/* Satori renders embedded JPEGs into a static PNG outside the browser. */}
      {/* oxlint-disable-next-line next/no-img-element */}
      <img
        src={`data:image/jpeg;base64,${background}`}
        alt=""
        width={shareSize.width}
        height={shareSize.height}
        style={{ position: "absolute", left: 0, top: 0 }}
      />
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          fontSize: locale === "en" ? 126 : 112,
          lineHeight: 0.96,
          letterSpacing: "-0.062em",
        }}
      >
        <span>
          {copy.titleStart} {copy.titleEnd}
        </span>
        <span>
          {copy.callStart} {copy.callEnd}
        </span>
      </div>
      <div
        style={{ fontSize: 30, maxWidth: 742, letterSpacing: "-0.028em" }}
      >{`${copy.from} ${amount}${monthly}`}</div>
    </div>,
    { ...shareSize, fonts: [{ name: "Hanken", data: font, style: "normal" }] },
  );
}
