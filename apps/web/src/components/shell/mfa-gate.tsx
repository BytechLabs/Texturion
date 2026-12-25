"use client";

import { ShieldAlert } from "lucide-react";
import { useState } from "react";

import { MfaChallenge } from "@/components/auth/mfa-challenge";
import { SettingsCard } from "@/components/settings/section";
import { TwoFactorRow } from "@/components/settings/two-factor-row";
import { GateSignOut } from "@/components/shell/gate-escape";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import { useCompany } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";
import { useQueryClient } from "@tanstack/react-query";
import { keys } from "@/lib/api/keys";

/**
 * What has to be refetched once the challenge is satisfied, and why it is two
 * reads rather than one.
 *
 * `useCompany()` is what the wall is watching, so refetching it is what takes the
 * wall down. But `GET /v1/me` also carries the workspace — and since #581 it OMITS
 * it at aal1, because the exempt-route early return meant `/v1/me` was handing out
 * the whole payload `/v1/company` refuses. That read is hydrated and cached for a
 * minute with no refetch on focus, and `RealtimeProvider` mounts ABOVE this gate
 * and derives its per-number topics from it.
 *
 * So without invalidating it, somebody who satisfies the challenge inside that
 * minute keeps the company-less copy: the socket connects to the company topic
 * alone, and since #484 every number-scoped event — new messages, conversation
 * updates, delivery status, tasks, read state — rides `company:<id>:number:<id>`.
 * A green socket and nothing live on it, which is exactly the failure #483 was
 * filed for, and it would not arm the retry ladder either because the read
 * SUCCEEDED. The empty state also reads the missing company and tells a workspace
 * with a live number that its number is still being set up.
 */
function useSatisfied() {
  const company = useCompany();
  const queryClient = useQueryClient();
  return {
    company,
    onSatisfied: () => {
      void company.refetch();
      void queryClient.invalidateQueries({ queryKey: keys.me });
    },
  };
}

/**
 * The two MFA walls, which look alike and mean opposite things.
 *
 * #314 `mfa_required` — the WORKSPACE requires a second factor, the grace
 * window has passed, and this person has no factor at all. The remedy is to
 * enrol, and the setup runs on the wall itself: this gate covers every page,
 * Settings included, so a link to another page would only show the wall again.
 *
 * #496 `mfa_challenge_required` — this person HAS a factor and this session is
 * `aal1`. The remedy is a code, so this asks for one in place. Sending them to
 * the enrolment screen would be a dead end that invites a SECOND factor to fix
 * being asked for the first.
 *
 * Both watch `useCompany()` because that is the one company-scoped query the
 * shell always runs — /v1/me is company-exempt by design, so it never carries
 * either signal and the provider cannot see them.
 *
 * Sign-out stays reachable on both, as on every other gate in this app (#207):
 * a person who can satisfy neither must still be able to get out.
 */
export function MfaGate({ children }: { children: React.ReactNode }) {
  const t = useT();
  const { company, onSatisfied } = useSatisfied();
  // Issuing the codes already unlocks the workspace, and they are shown once.
  const [savingCodes, setSavingCodes] = useState(false);
  const code =
    company.isError && company.error instanceof ApiError
      ? company.error.code
      : null;

  if (code === "mfa_challenge_required") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center px-6">
        <div className="w-full max-w-sm">
          <MfaChallenge
            onVerified={onSatisfied}
            footer={<GateSignOut />}
          />
        </div>
      </div>
    );
  }

  if (code !== "mfa_required" && !savingCodes) return children;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 px-6 py-10">
      <div className="flex max-w-md flex-col items-center gap-3 text-center">
        <ShieldAlert
          className="size-8 text-amber-600 dark:text-amber-500"
          strokeWidth={1.5}
          aria-hidden
        />
        <h1 className="text-lg font-semibold">
          {t("shell.mfaRequiredTitle")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t("shell.mfaRequiredBody")}
        </p>
      </div>
      <div className="w-full max-w-md">
        <SettingsCard>
          <TwoFactorRow isOnlyTask onCodesOpenChange={setSavingCodes} />
        </SettingsCard>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button variant="ghost" size="sm" onClick={onSatisfied}>
          {t("shell.mfaDone")}
        </Button>
        <GateSignOut />
      </div>
    </div>
  );
}
