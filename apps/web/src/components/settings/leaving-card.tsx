"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { DeleteAccountRow } from "@/components/settings/delete-account-row";
import { LeaveWorkspaceRow } from "@/components/settings/leave-workspace-row";
import { SettingsCard } from "@/components/settings/section";
import { SettingRow } from "@/components/settings/setting-row";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import { endSessionOnThisDevice } from "@/lib/auth/end-session";
import { useActiveCompany } from "@/lib/company/provider";

/** The three ways out, from the everyday one to the final one. */
export function LeavingCard() {
  const t = useT();
  return (
    <SettingsCard id="sign-out" title={t("account.leavingTitle")}>
      <div className="divide-y divide-border-subtle">
        <SignOutRow />
        <LeaveWorkspaceRow />
        <DeleteAccountRow />
      </div>
    </SettingsCard>
  );
}

function SignOutRow() {
  const t = useT();
  const { companyId } = useActiveCompany();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    await endSessionOnThisDevice(companyId);
    queryClient.clear();
    router.push("/login");
  }

  return (
    <SettingRow
      label={t("account.thisBrowser")}
      control={
        <Button
          variant="outline"
          size="sm"
          disabled={signingOut}
          onClick={() => { void signOut(); }}
        >
          {signingOut ? t("account.signingOut") : t("account.signOut")}
        </Button>
      }
    />
  );
}
