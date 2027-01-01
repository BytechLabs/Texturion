import { formatMoney, PLAN_PRICE_CENTS, PLAN_SEATS } from "@loonext/shared";
import { ImageResponse } from "next/og";

import type { MarketingLocale } from "@/i18n/marketing/footer";
import { fill, homeCopy } from "@/i18n/marketing/home";

import background from "../../../scripts/art-src/line-share.jpg.bin";
import font from "../../../scripts/fonts-src/marketing/HankenGrotesk-share.ttf.bin";

export const shareSize = { width: 1200, height: 630 };

// The Worker draws this card when it is asked for, so what it draws with is
// imported: there is no disk to read (see no-runtime-fs.test.ts). A card has no
// visitor country, so always identify the currency (#328).
export function homeShareImage(locale: MarketingLocale) {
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
    { ...shareSize, fonts: [{ name: "Hanken", data: Buffer.from(font, "base64"), style: "normal" }] },
  );
}
