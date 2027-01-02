import type { Metadata } from "next";
import { headers } from "next/headers";

import { RecoveryPage } from "@/components/auth/recovery-page";
import type { RecoveryLink } from "@/components/auth/recovery-page";
import { AUTH_LOCALE_HEADER } from "@/i18n/auth-locale";
import { publicPageLoader, publicPageMetadata } from "@/lib/public-page";

interface Props {
  params: Promise<{ token: string }>;
}

const readLink = publicPageLoader<RecoveryLink>("recovery");

export async function generateMetadata(): Promise<Metadata> {
  const locale = (await headers()).get(AUTH_LOCALE_HEADER);
  return publicPageMetadata(locale ?? undefined, "recovery.pageTitle");
}

export default async function Page({ params }: Props) {
  const { token } = await params;
  return <RecoveryPage token={token} link={await readLink(token)} />;
}
