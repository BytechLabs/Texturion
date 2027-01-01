"use client";

import { roleHasCapability } from "@loonext/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { MfaChallenge } from "@/components/auth/mfa-challenge";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import { useReopenWorkspace } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";
import { useMe } from "@/lib/api/me";
import { useMyInvites } from "@/lib/api/team";
import type { ClosedWorkspace } from "@/lib/api/types";
import { useSession } from "@/lib/auth/use-session-ready";
import { formatCalendarDate } from "@/lib/format/time";

import { StepError, StepLoading } from "../step-shell";

const WRAPPING_BUTTON = "h-auto min-h-11 w-full whitespace-normal py-2.5";

/** Until a closed workspace is erased, its owner can open it again here. A locked one only says so. */
export default function ClosedWorkspacePage() {
  const t = useT();
  const router = useRouter();
  const { userId } = useSession();
  const me = useMe(userId !== null, userId ?? undefined);
  const reopen = useReopenWorkspace();

  const closed = me.data?.closed_workspaces ?? [];
  const locked = me.data?.locked_workspaces ?? [];
  const active = me.data?.memberships[0];
  const hasNoWorkspace = me.isSuccess && active === undefined;
  const invites = useMyInvites(hasNoWorkspace);

  const isNothingHere = closed.length + locked.length === 0;
  const nothingClosed = me.isSuccess && isNothingHere && reopen.isIdle;
  useEffect(() => {
    if (nothingClosed) router.replace("/for-you");
  }, [nothingClosed, router]);

  function open(workspace: ClosedWorkspace) {
    reopen.mutate(workspace.company_id, {
      onSuccess: ({ plan_running }) =>
        router.replace(plan_running ? "/for-you" : "/settings/billing"),
    });
  }

  if (me.isError) return <StepError onRetry={() => void me.refetch()} />;
  if (isNothingHere || (hasNoWorkspace && invites.isPending)) return <StepLoading />;

  // Reopening waits for the second sign-in step, then carries on by itself.
  if (reopen.error instanceof ApiError && reopen.error.code === "mfa_challenge_required") {
    const waiting = closed.find((workspace) => workspace.company_id === reopen.variables);
    return (
      <div className="pt-9">
        <MfaChallenge
          onVerified={() => (waiting ? open(waiting) : reopen.reset())}
          footer={
            <button
              type="button"
              className="text-muted-foreground underline-offset-4 hover:underline"
              onClick={() => reopen.reset()}
            >
              {t("common.back")}
            </button>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-10 pt-9" data-help-follows>
      {locked.map(({ company_id, name }) => (
        <section key={company_id} className="space-y-2.5">
          <h1 className="app-hero-line">{t("onboarding.lockedTitle", { name })}</h1>
          <p className="text-[15px] leading-relaxed text-muted-foreground">{t("onboarding.lockedFor")}</p>
        </section>
      ))}
      {closed.map((workspace, index) => (
        <ClosedWorkspaceSection
          key={workspace.company_id}
          workspace={workspace}
          primary={index === 0}
          reopening={
            (reopen.isPending || reopen.isSuccess) && reopen.variables === workspace.company_id
          }
          disabled={reopen.isPending || reopen.isSuccess}
          error={reopen.variables === workspace.company_id ? reopen.error : null}
          onReopen={() => open(workspace)}
        />
      ))}
      <div className="flex flex-col gap-3">
        {active ? (
          <Button asChild size="lg" variant="outline" className={WRAPPING_BUTTON}>
            <Link href="/for-you">{t("onboarding.backToWorkspace", { name: active.name })}</Link>
          </Button>
        ) : (
          <>
            {invites.data?.data.map((invite) => (
              <Button key={invite.id} asChild size="lg" variant="outline" className={WRAPPING_BUTTON}>
                <Link href={`/invite/${invite.id}`}>
                  {t("onboarding.joinCompany", {
                    company: invite.company_name?.trim() || t("onboarding.aLoonextWorkspace"),
                  })}
                </Link>
              </Button>
            ))}
            {locked.length === 0 && (
              <Button asChild size="lg" variant="outline" className={WRAPPING_BUTTON}>
                <Link href="/onboarding/name">{t("onboarding.startNewWorkspace")}</Link>
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function ClosedWorkspaceSection({
  workspace,
  primary,
  reopening,
  disabled,
  error,
  onReopen,
}: {
  workspace: ClosedWorkspace;
  primary: boolean;
  reopening: boolean;
  disabled: boolean;
  error: Error | null;
  onReopen: () => void;
}) {
  const t = useT();
  const { name, role } = workspace;
  const isOwner = roleHasCapability(role, "workspace.own");
  const erasedOn = formatCalendarDate(workspace.erased_on, t.locale);

  return (
    <section className="space-y-6">
      <div className="space-y-2.5">
        <h1 className="app-hero-line">{t("onboarding.closedTitle", { name })}</h1>
        <p className="text-[15px] leading-relaxed text-muted-foreground">
          {t(isOwner ? "onboarding.closedForOwner" : "onboarding.closedForCrew", { date: erasedOn })}
        </p>
        {isOwner && workspace.plan_renews_on && (
          <p className="text-[15px] leading-relaxed text-muted-foreground">
            {t("onboarding.closedPlanRenews", {
              date: formatCalendarDate(workspace.plan_renews_on, t.locale),
            })}
          </p>
        )}
      </div>
      {isOwner && (
        <div className="space-y-2">
          <Button
            size="lg"
            variant={primary ? "default" : "outline"}
            className={WRAPPING_BUTTON}
            disabled={disabled}
            onClick={onReopen}
          >
            {reopening ? t("onboarding.reopening") : t("onboarding.reopenWorkspace", { name })}
          </Button>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error instanceof ApiError ? error.message : t("onboarding.reopenFailed")}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
