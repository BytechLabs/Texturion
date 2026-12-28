import type { Metadata } from "next";

import { NotMePage } from "@/components/public/not-me-page";
import type { NotMeView } from "@/components/public/not-me-page";
import { publicPageLoader, publicPageMetadata } from "@/lib/public-page";

interface Props {
  params: Promise<{ token: string }>;
}

const readLink = publicPageLoader<NotMeView>("not-me", { throwsWhenDown: true });

async function loadLink(token: string): Promise<NotMeView | null | "down"> {
  try {
    return await readLink(token);
  } catch {
    return "down";
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const link = await loadLink((await params).token);
  return publicPageMetadata(link === "down" ? undefined : link?.locale, "notMe.pageTitle");
}

export default async function Page({ params }: Props) {
  const { token } = await params;
  return <NotMePage token={token} link={await loadLink(token)} />;
}
