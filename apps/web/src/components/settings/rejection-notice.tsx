"use client";

import { AlertTriangle, CircleAlert } from "lucide-react";
import { useCallback } from "react";

import { needsHumanHelp, readRejection, RESUBMISSION_WAIT_KEY } from '@loonext/shared';
import type { RejectionDomain } from '@loonext/shared';

import { ReportProblemButton } from "@/components/support/report-problem-button";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import { reducedMotionScrollBehavior } from "@/lib/motion";

/** What a carrier turned down and what to change, in plain words. A code is never shown. */
export function RejectionReason({
  domain,
  reason,
}: {
  domain: RejectionDomain;
  reason: string | null;
}) {
  const t = useT();
  const { known, said } = readRejection(domain, reason);
  return (
    <>
      {known.map((guidance) => (
        <div key={guidance.whatKey}>
          <p className="text-sm font-medium">{t(guidance.whatKey)}</p>
          <p className="text-sm text-muted-foreground">{t(guidance.fixKey)}</p>
        </div>
      ))}
      {known.length === 0 && (
        <div>
          <p className="text-sm font-medium">{t("settingsMore.rejectionUnknownWhat")}</p>
          <p className="text-sm text-muted-foreground">
            {t("settingsMore.rejectionUnknownFix")}
          </p>
        </div>
      )}
      {said !== null && (
        <p className="text-sm break-words text-muted-foreground">
          {t("settingsMore.rejectionCarrierSaid", { reason: said })}
        </p>
      )}
    </>
  );
}

/** The same with a sign beside it, where the page has none of its own. */
export function SignedReason(props: { domain: RejectionDomain; reason: string | null }) {
  return (
    <div className="flex items-start gap-2.5">
      <AlertTriangle
        className="mt-0.5 size-4 shrink-0 text-warning"
        strokeWidth={1.75}
        aria-hidden
      />
      <div className="min-w-0 space-y-3">
        <RejectionReason {...props} />
      </div>
    </div>
  );
}

/** What to do about a field or a file the carrier turned down, right under it. */
export function RefusedHelp({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <p id={id} className="flex items-start gap-1.5 text-[13px] text-destructive">
      <CircleAlert className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
      {children}
    </p>
  );
}

/**
 * What a rejected registration says above its form, and the one thing to do next: a
 * jump to the field that was wrong. The wait is stated, because a second one of unknown
 * length is where people give up, and the second refusal offers a person.
 */
export function RejectionNotice({
  reason,
  submissionCount,
  formRef,
}: {
  reason: string | null;
  submissionCount: number | null;
  /** The fix form, so a field can be focused without a global query. */
  formRef: React.RefObject<HTMLDivElement | null>;
}) {
  const t = useT();
  const field = readRejection("registration", reason).known.find(
    (guidance) => guidance.field,
  )?.field;
  const stuck = needsHumanHelp(submissionCount);

  const goToField = useCallback(() => {
    if (!field) return;
    const input = formRef.current?.querySelector<HTMLElement>(
      `[name="${CSS.escape(field)}"]`,
    );
    if (!input) return;
    // Centred rather than at the top: a focused input pinned under the card
    // header reads as "nothing happened" on a short viewport.
    input.scrollIntoView({
      behavior: reducedMotionScrollBehavior(),
      block: "center",
    });
    input.focus({ preventScroll: true });
  }, [field, formRef]);

  return (
    <div className="space-y-3">
      <SignedReason domain="registration" reason={reason} />

      <p className="text-[13px] text-muted-foreground">
        {t(RESUBMISSION_WAIT_KEY.registration)}
      </p>

      {(field || stuck) && (
        <div className="flex flex-wrap gap-2">
          {field ? (
            <Button size="sm" variant="secondary" onClick={goToField}>
              {t("settingsMore.rejectionTakeMeToIt")}
            </Button>
          ) : null}
          {stuck ? (
            // Second rejection. Offered alongside the form rather than instead
            // of it — somebody who now knows what to change should not have to
            // wait for us to reply before changing it.
            <ReportProblemButton
              about="registration_rejected"
              label={t("settingsMore.rejectionGetHelp")}
            />
          ) : null}
        </div>
      )}
    </div>
  );
}
