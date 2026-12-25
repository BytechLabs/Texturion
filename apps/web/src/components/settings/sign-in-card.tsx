"use client";

import type { User } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";

import { EmailRow } from "@/components/settings/email-row";
import { PasswordRow } from "@/components/settings/password-row";
import { SettingsCard } from "@/components/settings/section";
import { TwoFactorRow } from "@/components/settings/two-factor-row";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import { useMe } from "@/lib/api/me";
import { getSupabaseBrowser } from "@/lib/supabase/browser";

/**
 * How you prove it's you: email, password and the second step.
 *
 * The email is asked from Supabase because the session here still holds the old one
 * after a change is confirmed in another window.
 */
export function SignInCard() {
  const t = useT();
  const me = useMe();
  const [user, setUser] = useState<User | "loading" | "failed">("loading");

  const load = useCallback(() => {
    setUser("loading");
    void getSupabaseBrowser()
      .auth.getUser()
      .then(({ data, error }) => setUser(error || !data.user ? "failed" : data.user));
  }, []);

  useEffect(load, [load]);

  let rows;
  if (user === "loading" || me.isPending) {
    rows = (
      <div className="space-y-6" role="status" aria-label={t("misc.notifLoadingMore")}>
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  } else if (user === "failed") {
    rows = <LoadError variant="inline" onRetry={load} />;
  } else {
    const email = user.email ?? null;
    rows = (
      <div className="divide-y divide-border-subtle">
        <EmailRow email={email} />
        <PasswordRow
          email={email}
          hasPassword={me.data?.has_password ?? true}
          linkedAccounts={me.data?.linked_accounts ?? []}
        />
        <TwoFactorRow />
      </div>
    );
  }

  return (
    <SettingsCard id="change-email" title={t("account.signingInTitle")}>
      {rows}
    </SettingsCard>
  );
}
