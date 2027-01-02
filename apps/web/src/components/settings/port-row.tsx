"use client";

import {
  carrierAsksByText,
  isPortDated,
  needsHumanHelp,
  PORT_DATED_ADVICE,
  readRejection,
  roleHasCapability,
} from "@loonext/shared";
import { AlertTriangle, Check, Circle, Clock } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { PORT_STEP_LABELS } from "@/components/porting/copy";
import { derivePortUiState } from "@/components/porting/port-ui-state";
import type { PortStep, PortUiState } from "@/components/porting/port-ui-state";
import { NEEDS_YOU_ANCHOR } from "@/components/registration/needs-you";
import { portNeedsSomebody } from "@/components/settings/number-list";
import { PortDocuments } from "@/components/settings/port-documents-form";
import type { SentDocuments } from "@/components/settings/port-documents-form";
import { PortFixDialog } from "@/components/settings/port-fix-form";
import { SignedReason } from "@/components/settings/rejection-notice";
import { ActionNeededBadge } from "@/components/settings/warn-badge";
import { ReportProblemDialog } from "@/components/support/report-problem-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ItemRow } from "@/components/ui/item-row";
import { useT } from "@/i18n/provider";
import type { MessageKey, Translate } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import {
  useCancelPortRequest,
  useSubmitPortRequest,
  useUploadPortDocuments,
} from "@/lib/api/porting";
import type { PortRequest } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";
import { formatPhone } from "@/lib/format/phone";
import { cn } from "@/lib/utils";

/** The day the number moves, without a time of day. */
function switchDate(iso: string, t: Translate): string {
  return new Date(iso).toLocaleDateString(t.locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

/** The row's one line: what is wrong, the day it moves, or what it waits for. */
export function portRowLine(port: PortRequest, t: Translate): string {
  if (port.status === "exception") {
    const { known } = readRejection("port", port.rejection_reason);
    return known.length > 1
      ? t("settingsMore.portRowProblems", { count: known.length })
      : t(known[0]?.whatKey ?? "settingsMore.rejectionUnknownWhat");
  }
  if (port.status === "draft") {
    return t(
      port.has_loa && port.has_invoice
        ? "settingsMore.portRowReady"
        : "settingsMore.portRowDocuments",
    );
  }
  if (port.assignment_blocked) return t("settingsMore.portRowAssignmentBlocked");
  if (port.status === "ported") return t("settingsMore.portRowTexting");
  if (isPortDated(port.status)) {
    return port.foc_date
      ? t("settingsMore.portRowDate", { date: switchDate(port.foc_date, t) })
      : t(PORT_STEP_LABELS.date_confirmed);
  }
  return t(carrierAsksByText(port) ? "settingsMore.portRowAnswerText" : "settingsMore.portRowWaiting");
}

const STEP_WORDS = {
  done: "settingsMore.portStepDone",
  active: "settingsMore.portStepInProgress",
  todo: "settingsMore.portStepUpcoming",
} as const;

const STEP_ICONS = { done: Check, active: Clock, todo: Circle } as const;

function PortSteps({ steps }: { steps: readonly PortStep[] }) {
  const t = useT();
  return (
    <ol className="space-y-2.5">
      {steps.map((step) => {
        const Icon = STEP_ICONS[step.state];
        return (
          <li
            key={step.key}
            className={cn(
              "flex items-center gap-2.5 text-sm",
              step.state !== "done" && "text-muted-foreground",
            )}
          >
            <Icon
              className={cn("size-4 shrink-0", step.state === "done" && "text-success")}
              strokeWidth={1.75}
              aria-hidden
            />
            <span>
              {t(PORT_STEP_LABELS[step.key])}
              <span className="sr-only">{t(STEP_WORDS[step.state])}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** What is happening with the transfer now, in full. A refusal says it instead. */
function stateSentence(port: PortRequest, ui: PortUiState, t: Translate): string | null {
  if (port.status === "exception" || ui.assignmentBlocked) return null;
  if (ui.exception === "messaging") return t("settingsMore.portStateMessagingException");
  if (port.status === "ported") return t("settingsMore.portStateNumberSwitched");
  if (isPortDated(port.status)) {
    return t("settingsMore.portStateFocConfirmed", {
      date: port.foc_date
        ? switchDate(port.foc_date, t)
        : t("settingsMore.portSwitchDateUnknown"),
    });
  }
  if (port.status === "draft") {
    return ui.documentsPending ? t("settingsMore.portStateDocumentsPending") : null;
  }
  return carrierAsksByText(port)
    ? t("settingsMore.portStateSubmittedMobile", { number: formatPhone(port.phone_e164) })
    : t("settingsMore.portStateSubmitted");
}

type Panel = "details" | "fix" | "cancel" | "help";

/** A number on its way from another carrier. Pressing it opens where it stands. */
export function PortRow({
  port,
  isNamedByBanner = false,
}: {
  port: PortRequest;
  /** The app's banner is about this one, so a link from there opens it. */
  isNamedByBanner?: boolean;
}) {
  const t = useT();
  const { role } = useActiveCompany();
  const [panel, setPanel] = useState<Panel | null>(null);
  const display = formatPhone(port.phone_e164);

  useEffect(() => {
    if (!isNamedByBanner || window.location.hash !== `#${NEEDS_YOU_ANCHOR}`) return;
    // Taken off the address, or closing the dialog and reloading would open it again.
    window.history.replaceState(window.history.state, "", window.location.pathname);
    setPanel("details");
  }, [isNamedByBanner]);

  // #722: the server's list says what this member may do to the port in its
  // state; an older server (no list) falls back to the role checks.
  const allows = (action: string, fallback: boolean) =>
    port.allowed_actions?.includes(action) ?? fallback;
  const isEditor = role === "owner" || role === "admin";
  const canFix = port.status === "exception" && allows("fix_and_resubmit", isEditor);
  const canCancel = allows(
    "cancel",
    roleHasCapability(role, "workspace.own") && port.status !== "ported",
  );

  // One dialog at a time: opening the next one closes this one.
  const dialog = (which: Panel) => ({
    open: panel === which,
    onOpenChange: (open: boolean) => setPanel(open ? which : null),
  });

  return (
    <>
      <ItemRow
        title={<span className="tabular-nums">{display}</span>}
        detail={portRowLine(port, t)}
        state={
          portNeedsSomebody(port) ? (
            <ActionNeededBadge />
          ) : (
            <Badge variant="secondary">{t("settingsMore.portMoving")}</Badge>
          )
        }
        onOpen={() => setPanel("details")}
      />
      <Dialog {...dialog("details")}>
        <DialogContent
          className="sm:max-w-md"
          aria-describedby={undefined}
        >
          <DialogHeader>
            <DialogTitle>
              <CopyablePhoneNumber number={port.phone_e164} label={display} />
            </DialogTitle>
          </DialogHeader>
          <PortDetails
            port={port}
            canSubmit={port.status === "draft" && allows("submit", isEditor)}
            canFix={canFix}
            canCancel={canCancel}
            onOpen={setPanel}
          />
        </DialogContent>
      </Dialog>
      {canFix && <PortFixDialog port={port} {...dialog("fix")} />}
      {canCancel && <CancelPortDialog port={port} {...dialog("cancel")} />}
      <ReportProblemDialog
        about="port_rejected"
        label={t("settingsMore.rejectionGetHelp")}
        {...dialog("help")}
      />
    </>
  );
}

function PortDetails({
  port,
  canSubmit,
  canFix,
  canCancel,
  onOpen,
}: {
  port: PortRequest;
  canSubmit: boolean;
  canFix: boolean;
  canCancel: boolean;
  onOpen: (panel: Panel) => void;
}) {
  const t = useT();
  const submit = useSubmitPortRequest(port.id);
  const upload = useUploadPortDocuments(port.id);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<SentDocuments>({});
  const ui = derivePortUiState(port);
  const state = stateSentence(port, ui, t);
  const isRejected = port.status === "exception";
  // By the second refusal they can't tell what is wrong from what we have shown them.
  const offersHelp = isRejected && needsHumanHelp(port.submission_count);

  let ownerLine: MessageKey | null = null;
  if (isRejected && !canFix) ownerLine = "settingsMore.portAskOwnerToFix";
  if (port.status === "draft" && !canSubmit) ownerLine = "settingsMore.portOwnerSubmits";

  function onSubmit() {
    setError(null);
    submit.mutate(undefined, {
      onSuccess: () => toast.success(t("settingsMore.portSubmitted")),
      onError: (cause) =>
        setError(cause instanceof ApiError ? cause.message : t("settingsMore.portSubmitFailed")),
    });
  }

  return (
    <div className="space-y-5">
      <PortSteps steps={ui.steps} />
      {isRejected && <SignedReason domain="port" reason={port.rejection_reason} />}
      {ui.assignmentBlocked && (
        <p className="flex items-start gap-2.5 text-sm">
          <AlertTriangle
            className="mt-0.5 size-4 shrink-0 text-warning"
            strokeWidth={1.75}
            aria-hidden
          />
          {t("settingsMore.portStateAssignmentBlocked", {
            number: formatPhone(port.phone_e164),
          })}
        </p>
      )}
      {state && <p className="text-sm">{state}</p>}
      {isPortDated(port.status) && (
        <div className="space-y-2">
          {PORT_DATED_ADVICE.map((key) => (
            <p key={key} className="text-sm">
              {t(key)}
            </p>
          ))}
        </div>
      )}
      {ui.bridge && (
        <p className="text-sm text-muted-foreground">
          {t("settingsMore.portStateBridgeAvailable", { bridge: formatPhone(ui.bridge) })}
          <CopyablePhoneNumber number={ui.bridge} iconOnly className="ms-2 align-middle" />
        </p>
      )}
      {canSubmit && <PortDocuments port={port} upload={upload} sent={sent} onSent={setSent} />}
      {ownerLine && <p className="text-sm text-muted-foreground">{t(ownerLine)}</p>}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {canSubmit && (
        <Button
          type="button"
          onClick={onSubmit}
          disabled={!ui.canSubmit || submit.isPending || upload.isPending}
        >
          {submit.isPending ? t("settingsMore.portSending") : t("settingsMore.portSubmitAction")}
        </Button>
      )}
      {canFix && (
        <Button type="button" onClick={() => onOpen("fix")}>
          {t("settingsMore.portFixResubmitAction")}
        </Button>
      )}
      {(offersHelp || canCancel) && (
        <div className="divide-y divide-border-subtle border-t border-border-subtle">
          {offersHelp && (
            <ItemRow title={t("settingsMore.rejectionGetHelp")} onOpen={() => onOpen("help")} />
          )}
          {canCancel && (
            <ItemRow title={t("settingsMore.portCancelConfirm")} onOpen={() => onOpen("cancel")} />
          )}
        </div>
      )}
    </div>
  );
}

/** Owner-only cancel (PORTING.md §3.8): the number stays where it is. */
function CancelPortDialog({
  port,
  open,
  onOpenChange,
}: {
  port: PortRequest;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const cancel = useCancelPortRequest(port.id);
  const [error, setError] = useState<string | null>(null);

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("settingsMore.portCancelTitle", { number: formatPhone(port.phone_e164) })}
      description={t("settingsMore.portCancelDescription")}
      cancelLabel={t("settingsMore.portKeepTransferring")}
      confirmLabel={t("settingsMore.portCancelConfirm")}
      pendingLabel={t("settingsMore.portCancelling")}
      pending={cancel.isPending}
      onConfirm={() => {
        setError(null);
        cancel.mutate(undefined, {
          onSuccess: () => {
            onOpenChange(false);
            toast.success(t("settingsMore.portCancelled"));
          },
          onError: (cause) =>
            setError(
              cause instanceof ApiError ? cause.message : t("settingsMore.portCancelFailed"),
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
  );
}
