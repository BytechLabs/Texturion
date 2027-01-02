"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import { trackOnboardingStepViewed } from "@/lib/analytics/events";
import type { OnboardingStep } from "@/lib/analytics/events";

import { ProgressDots } from "./progress-dots";

/**
 * One-question-per-screen frame (G7): back always available, progress dots,
 * big friendly heading, content below. Also exports the shared loading and
 * error states so every step handles them identically (G11: every state
 * designed; G1: no spinners without words).
 */
export function StepShell({
  backHref,
  step,
  index,
  total,
  title,
  subtitle,
  children,
}: {
  /** Previous step; omit on the first screen. */
  backHref?: string;
  step: OnboardingStep;
  index: number;
  total: number;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const t = useT();
  useEffect(() => {
    trackOnboardingStepViewed(step);
  }, [step]);
  return (
    <div className="space-y-8">
      <div className="flex min-h-9 items-center justify-between">
        {backHref ? (
          <Link
            href={backHref}
            className="-ml-2 inline-flex h-9 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground transition-colors duration-150 ease-out hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden />
            {t("common.back")}
          </Link>
        ) : (
          <span />
        )}
        <ProgressDots index={index} total={total} />
      </div>
      <div className="space-y-2.5">
        {/* §3.4 hero line — the one warm display moment per onboarding screen,
            via the tokens-track `.app-hero-line` utility (28–30px Inter, tight
            tracking, balanced wrap). Not the marketing .display-hero (§6). */}
        <h1 className="app-hero-line">{title}</h1>
        {subtitle ? (
          <p className="text-[15px] leading-relaxed text-muted-foreground">
            {subtitle}
          </p>
        ) : null}
      </div>
      {children}
    </div>
  );
}

/** For the steps after payment: the inbox is already open to them (D177). */
export function LaterLink() {
  const t = useT();
  return (
    <Button asChild variant="ghost" className="w-full text-muted-foreground">
      <Link href="/inbox">{t("onboarding.later")}</Link>
    </Button>
  );
}

/** Named skeleton while resume state loads (never a bare spinner — G1). */
export function StepLoading() {
  const t = useT();
  return (
    <div className="space-y-8" aria-busy="true">
      <div className="flex items-center justify-end">
        <Skeleton className="h-2 w-24" />
      </div>
      <div className="space-y-3">
        <Skeleton className="h-9 w-3/4" />
        <Skeleton className="h-4 w-1/2" />
      </div>
      <div className="space-y-4">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
      <p className="text-sm text-muted-foreground">{t("onboarding.resuming")}</p>
    </div>
  );
}

/** Shared retryable error state (G10: what happened + what to do). */
export function StepError({ onRetry }: { onRetry: () => void }) {
  const t = useT();
  return (
    <div className="flex flex-col items-center gap-4 py-16 text-center">
      <p className="text-sm text-muted-foreground">
        {t("onboarding.loadProgressFailed")}
      </p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        {t("common.retry")}
      </Button>
    </div>
  );
}
