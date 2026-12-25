"use client";

import {
  explainRejection,
  isBeforePortCutover,
  roleHasCapability,
} from "@loonext/shared";
import { AlertTriangle, Check, CircleDashed, Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  PORT_PRE_CUTOVER_CHECKLIST,
  PORT_STEP_LABELS,
  portVoiceExceptionCopy,
} from "@/components/porting/copy";
import { derivePortUiState } from '@/components/porting/port-ui-state';
import type { PortStep } from '@/components/porting/port-ui-state';
import { PortDocumentsForm } from "@/components/settings/port-documents-form";
import { PortFixForm } from "@/components/settings/port-fix-form";
import { RejectionNotice } from "@/components/settings/rejection-notice";
import { Button } from "@/components/ui/button";
import { sayWith, useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import { useCompany } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";
import {
  useCancelPortRequest,
  useSubmitPortRequest,
} from "@/lib/api/porting";
import type { Country, PortRequest } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";
import { formatPhone } from "@/lib/format/phone";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import { cn } from "@/lib/utils";

/** Human date for the confirmed switch-over (no time-of-day noise). */
function switchDate(iso: string | null, t: Translate): string {
  if (!iso) return t("settingsMore.portSwitchDateUnknown");
  return new Date(iso).toLocaleDateString(t.locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

/** One tracker step — mirrors the registration-section stepper visual (§8.2). */
function StepRow({
  step,
  last,
}: {
  step: PortStep;
  last: boolean;
}) {
  const t = useT();
  return (
    <li className="flex gap-3">
      <div className="flex flex-col items-center">
        <span
          className={cn(
            "flex size-6 shrink-0 items-center justify-center rounded-full border",
            step.state === "done" &&
              "border-transparent bg-success/15 text-success",
            step.state === "active" &&
              "border-primary/40 bg-primary/10 text-primary",
            step.state === "todo" && "border-border text-muted-foreground",
          )}
          aria-hidden
        >
          {step.state === "done" ? (
            <Check className="size-3.5" strokeWidth={2.5} />
          ) : (step.state === "active" ? (
            <Loader2 className="size-3.5 animate-spin" strokeWidth={2} />
          ) : (
            <CircleDashed className="size-3.5" strokeWidth={1.75} />
          ))}
        </span>
        {!last && <span className="w-px flex-1 bg-border" aria-hidden />}
      </div>
      <div className={cn("pb-4", last && "pb-0")}>
        <p
          className={cn(
            "text-sm font-medium",
            step.state === "todo" && "text-muted-foreground",
          )}
        >
          {t(PORT_STEP_LABELS[step.key])}
          <span className="sr-only">
            {step.state === "done"
              ? t("settingsMore.portStepDone")
              : (step.state === "active"
                ? t("settingsMore.portStepInProgress")
                : t("settingsMore.portStepUpcoming"))}
          </span>
        </p>
      </div>
    </li>
  );
}

/**
 * #319 — the short "do this before the switch" list, shown only while the
 * transfer is in flight.
 *
 * Until now this card told a customer who had just handed over the line their
 * business runs on that a transfer was in progress, and nothing else. The two
 * things that decide whether a port goes badly (don't cancel the old service,
 * export the history first) were written down only in a marketing post, which
 * is not a place anybody looks from inside the product.
 *
 * Deliberately quieter than the state banner above it: no tint, no icon, no
 * amber. Nothing has gone wrong here — an alert under a "locked in" banner
 * would read as a contradiction of it, and would out-shout the one line that
 * actually reports where the transfer is. What it borrows instead is the
 * tracker's own label/meaning pairing, so a skim catches the four bold leads
 * and can stop there.
 */
function PreCutoverChecklist() {
  // #228: the pre-cutover checklist names catalogue keys, so it is said in
  // the reader's language rather than in whichever one it was written in.
  const say = sayWith(useT());
  return (
    <div className="border-t border-border-subtle pt-4">
      <h3 className="text-sm font-medium">
        {say(PORT_PRE_CUTOVER_CHECKLIST.heading)}
      </h3>
      <ul className="mt-2 space-y-3">
        {PORT_PRE_CUTOVER_CHECKLIST.items.map((item) => (
          <li key={item.lead}>
            <p className="text-[13px] font-medium">{say(item.lead)}</p>
            <p className="text-[13px] text-muted-foreground">{say(item.detail)}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Owner-only cancel (PORTING.md §3.8) — abandon a pre-completion transfer. */
function CancelPortDialog({ port }: { port: PortRequest }) {
  const t = useT();
  const cancel = useCancelPortRequest(port.id);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const display = formatPhone(port.phone_e164);

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="text-destructive hover:text-destructive"
        onClick={() => setOpen(true)}
      >
        {t("settingsMore.portCancelAction")}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t("settingsMore.portCancelTitle", { number: display })}
        description={t("settingsMore.portCancelDescription")}
        cancelLabel={t("settingsMore.portKeepTransferring")}
        confirmLabel={t("settingsMore.portCancelConfirm")}
        pendingLabel={t("settingsMore.portCancelling")}
        pending={cancel.isPending}
        onConfirm={() => {
          setError(null);
          cancel.mutate(undefined, {
            onSuccess: () => {
              setOpen(false);
              toast.success(t("settingsMore.portCancelled"));
            },
            onError: (cause) =>
              setError(
                cause instanceof ApiError
                  ? cause.message
                  : t("settingsMore.portCancelFailed"),
              ),
          });
        }}
      >
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </ConfirmDialog>
    </>
  );
}

export function PortCard({
  port,
  country,
}: {
  port: PortRequest;
  country: Country;
}) {
  const t = useT();
  const { role, companyId, membership } = useActiveCompany();
  const company = useCompany().data;
  const submit = useSubmitPortRequest(port.id);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // The fix form below, so the rejection notice can focus the flagged field
  // without a global query (#319, same wiring as the registration surface).
  const fixFormRef = useRef<HTMLDivElement | null>(null);

  const ui = derivePortUiState(port);
  const canEdit = role === "owner" || role === "admin";
  // #722: the server's list says what this member may do to the port in its
  // state; an older server (no list) falls back to the role checks.
  const allows = (action: string, fallback: boolean) =>
    port.allowed_actions?.includes(action) ?? fallback;
  const canSubmitPort = allows("submit", canEdit);
  const canFixPort = allows("fix_and_resubmit", canEdit);
  // A port already winding down (cancel-pending) offers no second cancel here,
  // though the route would accept the retry.
  const canCancelPort =
    !ui.cancelled &&
    allows(
      "cancel",
      roleHasCapability(role, "workspace.own") && port.status !== "ported",
    );
  const display = formatPhone(port.phone_e164);
  // Null when the shared catalogue doesn't recognise the carrier's wording —
  // the raw banner below stays the honest answer for that case.
  const rejection = explainRejection("port", port.rejection_reason);
  // #319: the pre-cutover window — the request is with the carrier and the
  // number has not moved yet, which is the only stretch where the checklist is
  // still actionable. `in-process` belongs here too: it is the same "we've sent
  // it, the carrier is looking" state the banner below already folds into
  // `submitted`, so leaving it out would blank the guidance for the customers
  // most likely to be waiting. Excluded on purpose: `draft` (nothing is in
  // flight yet), `exception` (the rejection notice owns that screen and a
  // checklist under it would bury the fix), and everything from `ported`
  // onwards (too late to export, and moot once the switch has happened).
  // #248: the same four statuses, from the shared module, so a phone cannot show
  // this list at a different point in the transfer than the laptop does.
  const beforeCutover = isBeforePortCutover(port.status);

  function onSubmitPort() {
    setSubmitError(null);
    submit.mutate(undefined, {
      onSuccess: () => toast.success(t("settingsMore.portSubmitted")),
      onError: (cause) =>
        setSubmitError(
          cause instanceof ApiError
            ? cause.message
            : t("settingsMore.portSubmitFailed"),
        ),
    });
  }

  let portStatus;
  if (ui.exception === "voice" && rejection) {
    portStatus = (
      <RejectionNotice
        domain="port"
        reason={port.rejection_reason}
        submissionCount={port.submission_count}
        formRef={fixFormRef}
        company={{
          id: companyId,
          name: company?.name ?? membership.name,
          plan: company?.plan ?? null,
        }}
      />
    );
  } else if (ui.exception === "voice") {
    portStatus = (
      <div className="flex items-start gap-2.5 rounded-md bg-warning/10 px-3 py-2 text-sm">
        <AlertTriangle
          className="mt-0.5 size-4 shrink-0 text-amber-800 dark:text-warning"
          strokeWidth={1.75}
          aria-hidden
        />
        {/* rejection_reason is carrier-authored — break long tokens at 375px. */}
        <span className="min-w-0 break-words">
          {portVoiceExceptionCopy(port.rejection_reason, t)}
        </span>
      </div>
    );
  } else if (ui.exception === "messaging") {
    portStatus = (
      <p className="rounded-md bg-warning/10 px-3 py-2 text-sm">
        {t("settingsMore.portStateMessagingException")}
      </p>
    );
  } else if (port.status === "ported" && !ui.assignmentBlocked) {
    portStatus = (
      <p className="rounded-md bg-primary/5 px-3 py-2 text-sm text-muted-foreground">
        {t("settingsMore.portStateNumberSwitched")}
      </p>
    );
  } else if (port.status === "foc-date-confirmed" ||
          port.status === "activation-in-progress") {
    portStatus = (
      <p className="rounded-md bg-primary/5 px-3 py-2 text-sm text-muted-foreground">
        {t("settingsMore.portStateFocConfirmed", {
          date: switchDate(port.foc_date, t),
        })}
      </p>
    );
  } else if (port.status === "in-process" || port.status === "submitted") {
    portStatus = (
      <p className="rounded-md bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
        {t("settingsMore.portStateSubmitted")}
      </p>
    );
  } else if (ui.documentsPending && port.status === "draft") {
    portStatus = (
      <p className="rounded-md bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
        {t("settingsMore.portStateDocumentsPending")}
      </p>
    );
  } else {
    portStatus = null;
  }

  return (
    <div className="rounded-lg border bg-card px-5 py-5 sm:px-6">
      {/* Heading: the number + a one-line state summary (no jargon). */}
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="text-xl font-medium tabular-nums">
          <CopyablePhoneNumber number={port.phone_e164} label={display} />
        </p>
        <span className="text-[13px] text-muted-foreground">
          {t("settingsMore.portTransferring")}
        </span>
      </div>

      {/* The 4-step tracker (§8.2). */}
      <ol className="mt-5">
        {ui.steps.map((step, index) => (
          <StepRow
            key={step.key}
            step={step}
            last={index === ui.steps.length - 1}
          />
        ))}
      </ol>

      {/* One plain state banner (§9). */}
      <div className="mt-4 space-y-4">
        {portStatus}

        {/* D16: the opt-in temporary number is live — quiet good news
            alongside the state banner, so "you can text today" never gets
            lost while the real number is still transferring. */}
        {ui.bridge ? (
          <p className="rounded-md bg-primary/5 px-3 py-2 text-sm text-muted-foreground">
            {t("settingsMore.portStateBridgeAvailable", {
              bridge: formatPhone(ui.bridge),
            })}
            <CopyablePhoneNumber number={ui.bridge} iconOnly className="ms-2 align-middle" />
          </p>
        ) : null}

        {/* §8.2/§9: post-port 10DLC assignment blocked by the old provider's
            campaign — the one customer-actionable messaging holdup. Quiet
            amber (it's a to-do, not an alarm), alongside the state banner. */}
        {ui.assignmentBlocked ? (
          <div className="flex items-start gap-2.5 rounded-md bg-warning/10 px-3 py-2 text-sm">
            <AlertTriangle
              className="mt-0.5 size-4 shrink-0 text-amber-800 dark:text-warning"
              strokeWidth={1.75}
              aria-hidden
            />
            <span className="min-w-0 break-words">
              {t("settingsMore.portStateAssignmentBlocked", { number: display })}
            </span>
          </div>
        ) : null}

        {/* #319: what to do before the switch — under the state banner (which
            reports where the transfer *is*), above the cancel row. */}
        {beforeCutover ? <PreCutoverChecklist /> : null}

        {/* Draft: upload documents, then submit (documents-gated, §8.2). */}
        {port.status === "draft" && canSubmitPort ? (
          <div className="space-y-4">
            {ui.documentsPending ? (
              <PortDocumentsForm port={port} country={country} />
            ) : null}
            {submitError ? (
              <p role="alert" className="text-sm text-destructive">
                {submitError}
              </p>
            ) : null}
            <Button
              type="button"
              onClick={onSubmitPort}
              disabled={!ui.canSubmit || submit.isPending}
            >
              {submit.isPending
                ? t("settingsMore.portSending")
                : t("settingsMore.portSubmitAction")}
            </Button>
            {ui.documentsPending ? (
              <p className="text-[13px] text-muted-foreground">
                {t("settingsMore.portUploadThenSubmit")}
              </p>
            ) : null}
          </div>
        ) : (port.status === "draft" && !canSubmitPort ? (
          <p className="text-sm text-muted-foreground">
            {t("settingsMore.portOwnerSubmits")}
          </p>
        ) : null)}

        {/* Exception: fix-and-resubmit (§8.2). */}
        {ui.exception === "voice" && canFixPort ? (
          <div ref={fixFormRef} className="border-t border-border-subtle pt-4">
            <PortFixForm port={port} country={country} />
          </div>
        ) : (ui.exception === "voice" && !canFixPort ? (
          <p className="text-sm text-muted-foreground">
            {t("settingsMore.portAskOwnerToFix")}
          </p>
        ) : null)}

        {canCancelPort ? (
          <div className="border-t border-border-subtle pt-3">
            <CancelPortDialog port={port} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
