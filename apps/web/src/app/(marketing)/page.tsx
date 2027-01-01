import { formatMoney, PLAN_PRICE_CENTS, PLAN_SEATS } from "@loonext/shared";
import type { Metadata } from "next";

import { HomePageBody } from "@/components/marketing/home-page";
import { fill, homeEn } from "@/i18n/marketing/home";
import { buildMetadata } from "@/lib/marketing/seo";
import { absoluteUrl } from "@/lib/marketing/site";

const STARTER_USD = formatMoney(PLAN_PRICE_CENTS.usd.starter, "usd", "usd", "en");
const price = `${STARTER_USD} ${fill(homeEn.metaPrice, { seats: String(PLAN_SEATS.starter) })}`;
const description = `${homeEn.ogDescription} ${price}`;

export const metadata: Metadata = {
  ...buildMetadata({
    title: homeEn.metaTitle,
    description: `${homeEn.metaDescription} ${price}`,
    path: "/",
    absoluteTitle: true,
  }),
  openGraph: {
    type: "website",
    locale: "en_US",
    siteName: "Loonext",
    url: absoluteUrl("/"),
    title: homeEn.ogTitle,
    description,
  },
  twitter: {
    card: "summary_large_image",
    title: homeEn.ogTitle,
    description,
  },
};

export default function HomePage() {
  return <HomePageBody locale="en" />;
}
