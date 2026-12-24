"use client";

import type { User } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";

import { ChangeEmailCard } from "@/components/settings/change-email-card";
import { ChangePasswordCard } from "@/components/settings/change-password-card";
import { TwoFactorCard } from "@/components/settings/two-factor-card";
import { DeleteAccountCard } from "@/components/settings/delete-account-card";
import { LeaveWorkspaceCard } from "@/components/settings/leave-workspace-card";
import { SettingsPage } from "@/components/settings/section";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import { useMe } from "@/lib/api/me";
import { getSupabaseBrowser } from "@/lib/supabase/browser";

type LoadState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; user: User };

/**
 * /settings/account: change email, and change or set the password.
 *
 * The email comes from Supabase directly rather than from the session, which still holds
 * the old one after a change is confirmed in another window.
 */
export default function AccountSettingsPage() {
  const t = useT();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const me = useMe();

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
          <ChangeEmailCard email={state.user.email ?? null} />

          <ChangePasswordCard
            hasPassword={me.data?.has_password ?? true}
            linkedAccounts={me.data?.linked_accounts ?? []}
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
