import type { Metadata } from "next";

import { SwitchAccount } from "@/components/auth/switch-account";
import { emailLinkQuery } from "@/lib/auth/email-link";
import { getSupabaseServer } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Open this link?",
  referrer: "no-referrer",
};

export default async function SwitchAccountPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const query = emailLinkQuery({
    get: (name) => {
      const value = params[name];
      return typeof value === "string" ? value : null;
    },
  });
  return <SwitchAccount email={await signedInEmail()} linkHref={`/auth/confirm${query}`} />;
}

async function signedInEmail(): Promise<string | null> {
  try {
    const { data } = await (await getSupabaseServer()).auth.getClaims();
    return data?.claims.email ?? null;
  } catch {
    return null;
  }
}
