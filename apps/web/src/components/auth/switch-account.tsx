"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import { endSessionOnThisDevice } from "@/lib/auth/end-session";
import { readCompanyCookie } from "@/lib/company/cookie";

/**
 * An email link for one account, opened in a browser where another is signed
 * in. /auth/confirm holds the link's session until this says yes.
 */
export function SwitchAccount({ email, linkEmail }: { email: string; linkEmail: string }) {
  const t = useT();
  const [busy, setBusy] = useState(false);

  async function switchAccount() {
    setBusy(true);
    try {
      const { error } = await endSessionOnThisDevice(readCompanyCookie());
      if (error) throw error;
      const response = await fetch("/auth/confirm", { method: "POST" });
      if (!response.ok) throw new Error(`Switching accounts answered ${response.status}`);
      const { next } = (await response.json()) as { next: string };
      // A full load, so nothing of the previous account stays in memory.
      window.location.replace(next);
    } catch {
      toast.error(t("onboarding.switchAccountFailed"));
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("onboarding.switchAccountTitle")}
        </h1>
        <p className="text-sm break-words text-muted-foreground">
          {t("onboarding.switchAccountLinkFor", { email: linkEmail })}
          {email && ` ${t("onboarding.switchAccountSignedInAs", { email })}`}
        </p>
      </div>
      <div className="space-y-2">
        <Button type="button" className="w-full" disabled={busy} onClick={() => void switchAccount()}>
          {busy ? t("shell.signingOut") : t("onboarding.switchAccountContinue")}
        </Button>
        <Button asChild variant="outline" className="w-full">
          <Link href="/for-you">{t("onboarding.switchAccountStay")}</Link>
        </Button>
      </div>
    </div>
  );
}
