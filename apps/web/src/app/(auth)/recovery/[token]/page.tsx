import type { Metadata } from "next";
import { headers } from "next/headers";

import { RecoveryPage } from "@/components/auth/recovery-page";
import type { RecoveryLink } from "@/components/auth/recovery-page";
import { AUTH_LOCALE_HEADER } from "@/i18n/auth-locale";
import { publicPageLoader, publicPageMetadata } from "@/lib/public-page";

interface Props {
  params: Promise<{ token: string }>;
}

const readLink = publicPageLoader<RecoveryLink>("recovery", { throwsWhenDown: true });

export async function generateMetadata(): Promise<Metadata> {
  const locale = (await headers()).get(AUTH_LOCALE_HEADER);
  return publicPageMetadata(locale ?? undefined, "recovery.pageTitle");
}

export default async function Page({ params }: Props) {
  const { token } = await params;
  let link: RecoveryLink | null | "down";
  try {
    link = await readLink(token);
  } catch {
    link = "down";
  }
  return <RecoveryPage token={token} link={link} />;
}
