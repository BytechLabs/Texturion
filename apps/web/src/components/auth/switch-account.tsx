"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import { endSessionOnThisDevice } from "@/lib/auth/end-session";
import { readCompanyCookie } from "@/lib/company/cookie";

/**
 * An email link opened in a browser where somebody is already signed in. The
 * link is only spent once they are signed out, so staying leaves it usable.
 */
export function SwitchAccount({
  email,
  linkHref,
}: {
  /** Who is signed in; null when that could not be read. */
  email: string | null;
  linkHref: string;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);

  async function openLink() {
    setBusy(true);
    try {
      const { error } = await endSessionOnThisDevice(readCompanyCookie());
      if (error) throw error;
    } catch {
      toast.error(t("shell.signOutFailed"));
      setBusy(false);
      return;
    }
    // A full load, so nothing of the previous account stays in memory.
    window.location.replace(linkHref);
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("onboarding.switchAccountTitle")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {email
            ? t("onboarding.switchAccountBody", { email })
            : t("onboarding.switchAccountBodyNoEmail")}
        </p>
      </div>
      <div className="space-y-2">
        <Button className="w-full" disabled={busy} onClick={() => void openLink()}>
          {busy ? t("shell.signingOut") : t("onboarding.switchAccountContinue")}
        </Button>
        <Button asChild variant="outline" className="w-full">
          <Link href="/for-you">{t("onboarding.switchAccountStay")}</Link>
        </Button>
      </div>
    </div>
  );
}
