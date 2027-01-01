"use client";

import { roleHasCapability } from "@loonext/shared";
import type { MemberRole } from "@loonext/shared";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { useMe } from "@/lib/api/me";
import {
  useOnboardingCompany,
  useOnboardingRegistration,
} from "@/lib/api/onboarding";
import { useSession } from "@/lib/auth/use-session-ready";
import type { CompanyView, RegistrationState } from "@/lib/api/types";
import {
  readCompanyCookie,
  resolveActiveCompanyId,
} from "@/lib/company/cookie";

import {
  clearOnboardingDraft,
  readOnboardingDraft,
  writeOnboardingDraft,
  writeOnboardingPortDraft,
} from "./local-draft";
import { pathForLocation, resolveOnboardingLocation, stepAllowed } from "./steps";
import type { OnboardingDraft, OnboardingSnapshot, PortDraft, WizardStep } from "./steps";

const EMPTY_DRAFT: OnboardingDraft = {};

export interface OnboardingState {
  /**
   * `signed-out` is a DEAD END, not a slow load (#257). The layout's
   * OnboardingSessionGate intercepts it before any step renders, so pages
   * never see it — but the hook must not report a session that will never
   * arrive as "loading", or the next caller inherits the same trap.
   */
  status: "loading" | "error" | "ready" | "signed-out";
  handleRetry: () => void;
  /** Active company id (memberships + persisted cookie), null pre-creation. */
  companyId: string | null;
  /** They belong to a workspace that is closed and not erased yet. */
  hasClosedWorkspace: boolean;
  company: CompanyView | null;
  registration: RegistrationState | null;
  /** #315: the shared union, so a new preset does not silently narrow here. */
  role: MemberRole | null;
  draft: OnboardingDraft;
  snapshot: OnboardingSnapshot | null;
  saveDraft: (patch: Partial<OnboardingDraft>) => void;
  savePortDraft: (patch: Partial<PortDraft>) => void;
  clearDraft: () => void;
}

/**
 * Assembles the wizard's resume state: GET /v1/me (memberships) →
 * GET /v1/company + GET /v1/registration for the active company, plus the
 * local pre-company draft. Runs outside CompanyProvider (which requires a
 * membership) — company id is resolved here the same way the provider does.
 */
export function useOnboardingState(): OnboardingState {
  // Gate /v1/me on the resolved session — a fresh OAuth signup lands here (not
  // in CompanyProvider), so without this the first /me fires tokenless and the
  // wizard shows "check your connection" until a refresh.
  const { state: sessionState, userId } = useSession();
  const me = useMe(userId !== null, userId ?? undefined);
  // localStorage is unavailable during SSR; both renders start as {} and the
  // client fills it in before anything user-visible depends on it (the pages
  // render a skeleton until `status === "ready"`).
  const [storedDraft, setStoredDraft] = useState<{
    userId: string;
    value: OnboardingDraft;
  } | null>(null);
  useEffect(() => {
    if (userId) setStoredDraft({ userId, value: readOnboardingDraft(userId) });
  }, [userId]);

  const currentDraft = storedDraft?.userId === userId ? storedDraft : null;
  const draft = currentDraft?.value ?? EMPTY_DRAFT;
  const memberships = userId ? me.data?.memberships ?? [] : [];
  const companyId = userId && me.data
    ? resolveActiveCompanyId(memberships, readCompanyCookie())
    : null;

  const company = useOnboardingCompany(companyId);
  const registration = useOnboardingRegistration(companyId);

  const role =
    memberships.find((m) => m.company_id === companyId)?.role ?? null;

  const loading =
    me.isPending ||
    currentDraft === null ||
    (companyId !== null && (company.isPending || registration.isPending));
  const error =
    me.isError ||
    (companyId !== null && (company.isError || registration.isError));

  const snapshot = useMemo<OnboardingSnapshot | null>(() => {
    if (loading || error) return null;
    return {
      company: company.data ?? null,
      registration: registration.data ?? null,
      canManageRegistration: role !== null && roleHasCapability(role, "numbers.manage"),
      draft,
    };
  }, [loading, error, company.data, registration.data, draft, role]);

  // Without a session /v1/me stays idle and the loading flag never clears.
  let status: OnboardingState["status"] = "ready";
  if (sessionState === "signed-out") status = "signed-out";
  else if (!userId) status = "loading";
  else if (error) status = "error";
  else if (loading) status = "loading";

  return {
    status,
    handleRetry: () => {
      if (me.isError) void me.refetch();
      if (company.isError) void company.refetch();
      if (registration.isError) void registration.refetch();
    },
    companyId,
    hasClosedWorkspace:
      [...(me.data?.closed_workspaces ?? []), ...(me.data?.locked_workspaces ?? [])].length > 0,
    company: company.data ?? null,
    registration: registration.data ?? null,
    role,
    draft,
    snapshot,
    saveDraft: (patch) => {
      if (userId) writeOnboardingDraft(userId, patch);
    },
    savePortDraft: (patch) => {
      if (userId) writeOnboardingPortDraft(userId, patch);
    },
    clearDraft: () => {
      if (userId) clearOnboardingDraft(userId);
    },
  };
}

/**
 * Step guard: while a step's prerequisites are unmet (deep link, stale tab)
 * it redirects to the resumable location instead of rendering a broken form.
 */
export function useWizardStepGuard(step: WizardStep): {
  state: OnboardingState;
  ready: boolean;
} {
  const state = useOnboardingState();
  const router = useRouter();

  const allowed =
    state.snapshot !== null && stepAllowed(step, state.snapshot);
  const redirectTo =
    state.snapshot !== null && !allowed
      ? pathForLocation(resolveOnboardingLocation(state.snapshot))
      : null;

  const stuck = redirectTo === pathForLocation({ kind: "step", step });
  useEffect(() => {
    if (redirectTo && !stuck) router.replace(redirectTo);
  }, [redirectTo, router, stuck]);

  if (stuck) {
    return {
      state: { ...state, status: "error", handleRetry: () => window.location.reload() },
      ready: false,
    };
  }
  return { state, ready: state.status === "ready" && allowed };
}
