import type { Metadata } from "next";

import { NotMePage } from "@/components/public/not-me-page";
import type { NotMeView } from "@/components/public/not-me-page";
import { publicPageLoader, publicPageMetadata, readerLocale } from "@/lib/public-page";

interface Props {
  params: Promise<{ token: string }>;
}

const loadLink = publicPageLoader<NotMeView>("not-me");

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const link = await loadLink((await params).token);
  return publicPageMetadata(link && link !== "down" ? link.locale : await readerLocale(), "notMe.pageTitle");
}

export default async function Page({ params }: Props) {
  const { token } = await params;
  return <NotMePage token={token} link={await loadLink(token)} readerLocale={await readerLocale()} />;
}
