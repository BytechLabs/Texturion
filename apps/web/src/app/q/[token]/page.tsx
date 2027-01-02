import type { Metadata } from "next";
import type { ComponentProps } from "react";

import { PublicPageDown } from "@/components/public/public-page-down";
import { QuotePage } from "@/components/public/quote-page";
import { customerPageMetadata, publicPageLoader, readerLocale } from "@/lib/public-page";

interface Props {
  params: Promise<{ token: string }>;
}

const loadQuote = publicPageLoader<NonNullable<ComponentProps<typeof QuotePage>["quote"]>>("q");

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const quote = await loadQuote((await params).token);
  const named = quote && quote !== "down" && "business_name" in quote;
  return customerPageMetadata(
    (quote && quote !== "down" && quote.locale) || await readerLocale(),
    "quotes.customerPageTitle",
    named ? { title: "quotes.quoteFrom", business: quote.business_name } : null,
  );
}

export default async function Page({ params }: Props) {
  const { token } = await params;
  const quote = await loadQuote(token);
  if (quote === "down") return <PublicPageDown locale={await readerLocale()} />;
  return quote ? <QuotePage quote={quote} token={token} /> : <QuotePage notAvailable locale={await readerLocale()} />;
}
