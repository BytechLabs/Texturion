"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { trackSignupCompleted } from "@/lib/analytics/events";
import { useMyInvites } from "@/lib/api/team";
import { stashPlanIntentFromSearch } from "@/lib/marketing/plan-intent";
import { getSupabaseBrowser } from "@/lib/supabase/browser";

import { Invited } from "./invited";
import {
  pathForLocation,
  resolveOnboardingLocation,
} from "./steps";
import { StepError, StepLoading } from "./step-shell";
import { useOnboardingState } from "./use-onboarding-state";

/**
 * /onboarding — the resume dispatcher (G7: resumable, state from GET /v1/me +
 * GET /v1/registration). Computes where this account left off and replaces
 * the URL with that step / the setting-up screen / the inbox.
 */
export default function OnboardingDispatchPage() {
  const state = useOnboardingState();
  const router = useRouter();
  const hasNoCompany = state.status === "ready" && state.companyId === null;
  const isClosed = hasNoCompany && state.hasClosedWorkspace;
  const invites = useMyInvites(hasNoCompany && !isClosed);
  const pendingInvites = hasNoCompany ? (invites.data?.data ?? []) : [];

  // Both indirect auth paths (confirm-email link, OAuth callback `next`) land
  // here with the pricing-builder intent in the URL; the router.replace below
  // drops the query, so stash it FIRST (sessionStorage) for the plan step to
  // consume.
  useEffect(() => {
    stashPlanIntentFromSearch(window.location.search);
  }, []);

  useEffect(() => {
    if (state.status !== "ready") return;
    void getSupabaseBrowser()
      .auth.getSession()
      .then(({ data }) => {
        if (data.session) trackSignupCompleted(data.session.user);
      })
      .catch(() => undefined);
  }, [state.status]);

  // Port-in resume (PORTING.md §8.1): an in-progress port draft (mode "port"
  // with a confirmed number) that hasn't been submitted yet — and whose company
  // hasn't paid — belongs back in the port sub-wizard, not the standard machine.
  // The sub-wizard clears the draft when it creates the port row, so this only
  // fires mid-collection. resolveOnboardingLocation is untouched (its tests
  // never set mode "port").
  const paid =
    state.company !== null &&
    state.company.subscription_status !== "incomplete" &&
    state.company.subscription_status !== "incomplete_expired";
  const portResuming =
    state.status === "ready" &&
    !paid &&
    state.draft.mode === "port" &&
    Boolean(state.draft.port?.phoneE164);

  const target = portResuming
    ? "/onboarding/port/carrier"
    : (state.snapshot
      ? pathForLocation(resolveOnboardingLocation(state.snapshot))
      : null);

  const canContinue =
    !isClosed && !(hasNoCompany && invites.isPending) && pendingInvites.length === 0;

  useEffect(() => {
    if (isClosed) router.replace("/onboarding/closed");
  }, [isClosed, router]);

  useEffect(() => {
    if (target && canContinue) router.replace(target);
  }, [target, canContinue, router]);

  if (state.status === "error") return <StepError onRetry={state.handleRetry} />;
  if (target && pendingInvites.length > 0) {
    return <Invited invites={pendingInvites} setupHref={target} />;
  }
  return <StepLoading />;
}
