import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { SwitchAccount } from "@/components/auth/switch-account";
import { HELD_SIGN_IN_COOKIE, readHeldSignIn } from "@/lib/auth/email-link";
import { getSupabaseServer } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Switch accounts?",
};

export default async function SwitchAccountPage() {
  const held = readHeldSignIn((await cookies()).get(HELD_SIGN_IN_COOKIE)?.value);
  if (!held) redirect("/for-you");
  return <SwitchAccount email={await signedInEmail()} linkEmail={held.email} />;
}

async function signedInEmail(): Promise<string> {
  try {
    const { data } = await (await getSupabaseServer()).auth.getClaims();
    return data?.claims.email ?? "";
  } catch {
    return "";
  }
}
