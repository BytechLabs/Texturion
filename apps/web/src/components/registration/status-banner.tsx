"use client";

import { useCanOpenSettings } from "@/components/settings/settings-link-guard";
import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { toast } from "sonner";

import { useT } from "@/i18n/provider";
import { useCompany } from "@/lib/api/companies";
import { useActiveCompany } from "@/lib/company/provider";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

import { needsYouWords, REGISTRATION_ANCHOR } from "./needs-you";
import { provisioningWaitCopy } from "./copy";
import { deriveRegistrationUiState } from './registration-ui-state';
import type { RegistrationUiState } from './registration-ui-state';

/**
 * WorkspaceStatusBanner (cross-track contract; DESIGN.md G7, SPEC §4.4): the
 * slim ambient amber strip mounted app-wide (in the shell, above every page).
 * Self-fetching (the registration + company hooks — the realtime provider
 * invalidates both on `registration.updated` / `number.updated`), links to the
 * fix surface, renders null when there's nothing to say, and fires the green
 * "You're live" toast on the observed approval transition (G7). It covers the
 * SPEC §4.4 provisioning/registration states AND the workspace-level billing
 * states (canceled / payment issue / unfinished-setup-for-members) so a
 * not-ready workspace is obvious on every page, not just the inbox.
 *
 * In Settings on a computer it sits over the page rather than over the list of pages, so opening
 * the page that fixes it doesn't move the list. SettingsShell mounts that one.
 */
export function WorkspaceStatusBanner({ isInSettings = false }: Readonly<{ isInSettings?: boolean }>) {
  // #515: before any early return — this component bails out for the happy
  // cases below, and a hook called after that runs in a different order on
  // different renders.
  const t = useT();
  const canOpen = useCanOpenSettings();
  const pathname = usePathname();
  const company = useCompany();
  const { role } = useActiveCompany();
  const now = useNow(); // ticks the progressive provisioning copy
  const completionStep = company.data?.registration.completion_step;

  const state: RegistrationUiState | null = company.data
    ? deriveRegistrationUiState({
        country: company.data.country,
        usTextingEnabled: company.data.us_texting_enabled,
        subscriptionStatus: company.data.subscription_status,
        role,
        numbers: company.data.numbers,
        brand: company.data.registration.brand,
        campaign: company.data.registration.campaign,
      })
    : null;

  // G7: approval swaps the banner for the green toast — fired only on an
  // observed transition (a session that loads already-approved never toasts;
  // the server-side email covered it).
  const previousKind = useRef<RegistrationUiState["kind"] | null>(null);
  const kind = state?.kind ?? null;
  useEffect(() => {
    if (kind === null || isInSettings) return;
    if (
      kind === "approved" &&
      previousKind.current !== null &&
      previousKind.current !== "approved" &&
      previousKind.current !== "none"
    ) {
      toast.success(t("shell.regApprovedToast"));
    }
    previousKind.current = kind;
    // `t` re-runs this on a language change and cannot double-toast: the guard
    // above needs the PREVIOUS kind to differ, and the line below has just set
    // it to this one.
  }, [isInSettings, kind, previousKind, t]);

  // The server's own answer for somebody who can act on it. An unpaid bill stops every text and
  // takes a minute to fix, so it goes first for whoever can pay it.
  const isPaymentFirst = kind === "payment_issue" && canOpen("billing");
  const needsYou = company.data?.needs_you && !completionStep && !isPaymentFirst
    ? needsYouWords(company.data.needs_you, t)
    : null;

  // Loading and errors stay silent — this is an ambient status strip; the
  // screens it links to carry the full states.
  if (!state || (!needsYou && (state.kind === "none" || state.kind === "approved"))) {
    return null;
  }

  let message;
  if (needsYou) {
    ({ message } = needsYou);
  } else if (completionStep) {
    message = t(completionStep === "business" ? "shell.regBusinessDetailsNeeded" : "shell.regTextingDetailsNeeded");
  } else if (state.kind === "setup_unfinished_member") {
    message = t("shell.regSetupUnfinishedMember");
  } else if (state.kind === "subscription_canceled") {
    message = t("shell.regSubscriptionCanceled");
  } else if (state.kind === "payment_issue") {
    message = t("shell.needsYouPaymentFailed");
  } else if (state.kind === "number_provisioning") {
    message = provisioningWaitCopy(state.createdAt, now, t);
  } else if (state.kind === "number_delayed") {
    message = t("shell.regNumberDelayed");
  } else if (state.kind === "number_action_needed") {
    message = t("shell.needsYouChooseNumber");
  } else if (state.kind === "number_hosted_review") {
    message = t("shell.regHostedReview");
  } else if (state.kind === "otp_pending") {
    message = t("shell.needsYouRegistrationCode");
  } else if (state.kind === "rejected") {
    message = t("shell.needsYouRegistrationRejected");
  } else if (state.kind === "suspended") {
    message = t("shell.needsYouRegistrationSuspended");
  } else {
    message = t("shell.regPending");
  }

  // Members of an unpaid workspace can't act — the strip is informational only.
  //
  // #515: and neither can anybody the destination is closed to. This banner is
  // mounted app-wide for every role, so an unfiltered action offers a member a
  // Billing button that now refuses them. The strip still SAYS what is wrong —
  // that part is everybody's business — it just stops handing out a door.
  const billing = "/settings/billing";
  const numbers = "/settings/numbers";
  let rawAction: { href: string; label: string } | null;
  if (needsYou) {
    rawAction = { href: needsYou.href, label: needsYou.action };
  } else if (completionStep) {
    rawAction = canOpen("numbers")
      ? { href: `/onboarding/${completionStep}`, label: t("shell.regFinishRegistration") }
      : null;
  } else if (state.kind === "setup_unfinished_member") {
    rawAction = null;
  } else if (state.kind === "subscription_canceled") {
    rawAction = { href: billing, label: t("shell.navBilling") };
  } else if (state.kind === "payment_issue") {
    rawAction = { href: billing, label: t("shell.needsYouUpdateCard") };
  } else if (state.kind === "otp_pending") {
    // Numbers has the box for the code. The setup page has one for whoever can't open Numbers.
    rawAction = {
      href: canOpen("numbers") ? `${numbers}#${REGISTRATION_ANCHOR}` : "/onboarding/setting-up",
      label: t("shell.needsYouEnterCode"),
    };
  } else if (state.kind === "rejected") {
    rawAction = { href: `${numbers}#${REGISTRATION_ANCHOR}`, label: t("shell.needsYouFix") };
  } else if (state.kind === "number_action_needed") {
    rawAction = { href: numbers, label: t("shell.regBannerChooseNumber") };
  } else {
    rawAction = { href: numbers, label: t("shell.regBannerDetails") };
  }

  // The page it leads to says the same thing, in full.
  if (rawAction?.href.split("#")[0] === pathname) return null;

  // Both destinations are Settings sections with a capability behind them.
  // Anything outside Settings (the onboarding code entry) is everybody's.
  let action;
  if (rawAction === null) {
    action = null;
  } else if (rawAction.href.startsWith("/settings/billing") && !canOpen("billing")) {
    action = null;
  } else if (rawAction.href.startsWith("/settings/numbers") && !canOpen("numbers")) {
    action = null;
  } else {
    action = rawAction;
  }

  return (
    <div
      role="status"
      className={cn(
        "shrink-0 items-center gap-2.5 border-warning/30 bg-warning/10 px-4 py-2",
        isInSettings ? "mb-6 hidden rounded-lg border lg:flex" : "flex border-b",
        !isInSettings && pathname.startsWith("/settings") && "lg:hidden",
      )}
    >
      <TriangleAlert
        className="size-4 shrink-0 text-warning"
        strokeWidth={1.75}
        aria-hidden
      />
      <p className="min-w-0 flex-1 line-clamp-2 text-[13px] leading-snug text-foreground/80">
        {message}
      </p>
      {action && (
        <Link
          href={action.href}
          className="tap-target shrink-0 rounded-full bg-foreground/10 px-3 py-1 text-[13px] font-medium text-foreground hover:bg-foreground/15"
        >
          {action.label}
        </Link>
      )}
    </div>
  );
}
