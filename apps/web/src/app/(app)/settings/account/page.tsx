"use client";

import type { User } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";

import { AccountMethods } from "@/components/settings/account-methods";
import { ChangeEmailCard } from "@/components/settings/change-email-card";
import { ChangePasswordCard } from "@/components/settings/change-password-card";
import { TwoFactorCard } from "@/components/settings/two-factor-card";
import { DeleteAccountCard } from "@/components/settings/delete-account-card";
import { LeaveWorkspaceCard } from "@/components/settings/leave-workspace-card";
import { SettingsCard, SettingsPage } from "@/components/settings/section";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import { useMe } from "@/lib/api/me";
import { isOAuthOnly } from "@/lib/auth/identities";
import { getSupabaseBrowser } from "@/lib/supabase/browser";

type LoadState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; user: User };

/**
 * /settings/account (D18 / APP-FEATURES-V2 §1.5–1.8): change email, change or
 * set password, and see the linked sign-in methods (Google · Apple · Password).
 *
 * All auth state comes from Supabase directly (the D8 boundary — the Worker
 * never brokers login); Loonext reads email/identities from auth.users, so
 * there's no app-side mirror to reconcile after a change.
 */
export default function AccountSettingsPage() {
  const t = useT();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  // The password row cannot be read from the Supabase session (see
  // lib/auth/identities): the server is the only place that knows.
  const me = useMe();
  const hasPassword = me.data?.has_password;

  const load = useCallback(() => {
    setState({ status: "loading" });
    void getSupabaseBrowser()
      .auth.getUser()
      .then(({ data, error }) => {
        if (error || !data.user) {
          setState({ status: "error" });
          return;
        }
        setState({ status: "ready", user: data.user });
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <SettingsPage
      title={t("appShell.accountTitle")}
      description={t("appShell.accountDescription")}
    >
      {state.status === "loading" && (
        <div className="space-y-4" aria-label={t("appShell.accountLoading")}>
          <Skeleton className="h-32 w-full rounded-lg" />
          <Skeleton className="h-32 w-full rounded-lg" />
          <Skeleton className="h-40 w-full rounded-lg" />
        </div>
      )}

      {state.status === "error" && <LoadError onRetry={load} />}

      {state.status === "ready" && (
        <div className="space-y-6">
          <SettingsCard id="sign-in-methods"
            title={t("appShell.accountMethodsTitle")}
            description={t("appShell.accountMethodsDescription")}
          >
            <AccountMethods
              identities={state.user.identities}
              hasPassword={hasPassword}
            />
          </SettingsCard>

          <ChangeEmailCard email={state.user.email ?? null} />

          {/* OAuth-only accounts get "Set a password"; accounts that already
              have one get "Change password" (with reauth when the session is
              stale) — §1.6/§1.8. */}
          <ChangePasswordCard
            oauthOnly={isOAuthOnly(state.user.identities, hasPassword)}
          />

          {/* #314: directly under the password, because it is the same
              question — how somebody proves they are you. */}
          <TwoFactorCard />

          {/* #406: here because every role can open this page. Workspace
              settings are for owners and admins only. */}
          <LeaveWorkspaceCard />

          {/* #346: last on the page — leaving is not one of the everyday
              account settings and should not sit among them. */}
          <DeleteAccountCard />
        </div>
      )}
    </SettingsPage>
  );
}
