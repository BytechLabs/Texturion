"use client";

import { explainTextingFailure } from "@loonext/shared";
import { AlertTriangle } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { NEEDS_YOU_ANCHOR } from "@/components/registration/needs-you";
import { landlineNeedsSomebody } from "@/components/settings/number-list";
import { FileField } from "@/components/settings/port-documents-form";
import {
  deriveTextEnableUiState,
  validateHostedDocument,
} from "@/components/settings/text-enable-state";
import { ActionNeededBadge } from "@/components/settings/warn-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ItemRow } from "@/components/ui/item-row";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/provider";
import type { MessageKey, Translate } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import {
  useCancelTextEnablement,
  useRequestTextEnablementCode,
  useResubmitTextEnablement,
  useUploadTextEnablementDocs,
  useVerifyTextEnablementCode,
} from "@/lib/api/text-enablement";
import type {
  TextEnablement,
  TextEnablementVerificationMethod,
} from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";
import { formatPhone } from "@/lib/format/phone";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";

/** PDF only — the carrier's hosted-SMS document action accepts nothing else. */
const ACCEPT = ".pdf,application/pdf";

/** LOA + bill upload (PUT /v1/text-enablements/:id/documents). */
function LandlineDocuments({
  order,
  onChosen,
}: {
  order: TextEnablement;
  /** Whether a file is chosen and not sent yet. */
  onChosen: (isChosen: boolean) => void;
}) {
  const t = useT();
  const upload = useUploadTextEnablementDocs(order.id);
  const [loa, setLoa] = useState<File | null>(null);
  const [bill, setBill] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isChosen = loa !== null || bill !== null;
  // No tick on papers the carrier may have turned down.
  const isRefused = order.status !== "pending";

  useEffect(() => onChosen(isChosen), [isChosen, onChosen]);

  async function onUpload() {
    setError(null);
    if (!loa && !bill) {
      setError(t("settingsMore.portDocNothingChosen"));
      return;
    }
    const fileError =
      (loa ? validateHostedDocument(loa, t) : null) ??
      (bill ? validateHostedDocument(bill, t) : null);
    if (fileError) {
      setError(fileError);
      return;
    }
    try {
      await upload.mutateAsync({
        ...(loa ? { loa } : {}),
        ...(bill ? { bill } : {}),
      });
      setLoa(null);
      setBill(null);
      toast.success(t("settingsMore.portDocUploaded"));
    } catch (error_) {
      setError(
        error_ instanceof ApiError
          ? error_.message
          : t("settingsMore.portDocUploadFailed"),
      );
    }
  }

  return (
    <div className="space-y-4">
      <FileField
        id={`te-loa-${order.id}`}
        label={t("settingsMore.portDocLoaLabel")}
        hint={t("settingsMore.hostedLoaHint")}
        filename={loa?.name ?? (isRefused && order.has_loa ? t("settingsMore.portDocOnFile") : null)}
        uploaded={order.has_loa && !loa && !isRefused}
        onFile={setLoa}
        accept={ACCEPT}
      />
      <FileField
        id={`te-bill-${order.id}`}
        label={t("settingsMore.portDocInvoiceLabel")}
        hint={t("settingsMore.hostedBillHint")}
        filename={bill?.name ?? (isRefused && order.has_bill ? t("settingsMore.portDocOnFile") : null)}
        uploaded={order.has_bill && !bill && !isRefused}
        onFile={setBill}
        accept={ACCEPT}
      />
      <p className="text-[13px] text-muted-foreground">{t("settingsMore.hostedDocsNote")}</p>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {isChosen && (
        <Button type="button" onClick={() => void onUpload()} disabled={upload.isPending}>
          {upload.isPending
            ? t("settingsMore.portDocUploading")
            : t("settingsMore.portDocUploadAction")}
        </Button>
      )}
    </div>
  );
}

/**
 * The carrier's optional proof that the number is theirs: a one-time code sent to
 * the number itself, by text or by an automated call, and typed here. Nothing about
 * it is stored, so it never claims "verified" once it is closed.
 */
function LandlineCode({ order }: { order: TextEnablement }) {
  const t = useT();
  const requestCode = useRequestTextEnablementCode(order.id);
  const verify = useVerifyTextEnablementCode(order.id);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);
  const [sent, setSent] = useState(false);
  const display = formatPhone(order.phone_e164);

  if (verified) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("settingsMore.hostedVerified")}
      </p>
    );
  }

  function onRequest(method: TextEnablementVerificationMethod) {
    setError(null);
    requestCode.mutate(method, {
      onSuccess: () => {
        setSent(true);
        toast.success(
          method === "sms"
            ? t("settingsMore.hostedCodeTexted", { number: display })
            : t("settingsMore.hostedCodeCalling", { number: display }),
        );
      },
      onError: (cause) =>
        setError(
          cause instanceof ApiError
            ? cause.message
            : t("settingsMore.hostedCodeSendFailed"),
        ),
    });
  }

  function onVerify() {
    setError(null);
    verify.mutate(code.trim(), {
      onSuccess: () => {
        setVerified(true);
        setCode("");
        toast.success(t("settingsMore.hostedNumberVerified"));
      },
      onError: (cause) =>
        setError(
          cause instanceof ApiError
            ? cause.message
            : t("settingsMore.hostedCodeCheckFailed"),
        ),
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant={sent ? "outline" : "default"}
          disabled={requestCode.isPending}
          onClick={() => onRequest("call")}
        >
          {t("settingsMore.hostedCallWithCode")}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={requestCode.isPending}
          onClick={() => onRequest("sms")}
        >
          {t("settingsMore.hostedTextACode")}
        </Button>
      </div>
      {sent && (
        <div className="flex flex-wrap items-center gap-2">
          <Label htmlFor={`te-code-${order.id}`} className="sr-only">
            {t("settingsMore.regOtpLabel")}
          </Label>
          <Input
            id={`te-code-${order.id}`}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder={t("settingsMore.regOtpLabel")}
            className="w-44"
            inputMode="numeric"
            autoComplete="one-time-code"
          />
          <Button
            type="button"
            disabled={verify.isPending || code.trim() === ""}
            onClick={onVerify}
          >
            {verify.isPending
              ? t("settingsMore.hostedVerifying")
              : t("settingsMore.regOtpVerify")}
          </Button>
        </div>
      )}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

type Panel = "details" | "code" | "cancel";

/** The row's one line: what is wrong, what it needs, or what it waits for. */
function rowLine(order: TextEnablement, t: Translate): string {
  if (order.status === "failed") {
    const known = explainTextingFailure(order.last_error);
    return t(known?.whatKey ?? "settingsMore.hostedStateFailedFallback");
  }
  return t(
    landlineNeedsSomebody(order) ? "settingsMore.portRowDocuments" : "settingsMore.portRowWaiting",
  );
}

/**
 * Texting being added to a landline. Pressing it opens where it stands. Calls stay
 * with the current carrier, whose review reports no progress, so it says one thing
 * at a time. A finished one is a number like any other, with a row of its own.
 */
export function LandlineRow({
  order,
  isNamedByBanner = false,
}: {
  order: TextEnablement;
  /** The app's banner is about this one, so a link from there opens it. */
  isNamedByBanner?: boolean;
}) {
  const t = useT();
  const { role } = useActiveCompany();
  const [panel, setPanel] = useState<Panel | null>(null);
  const display = formatPhone(order.phone_e164);
  const canEdit = role === "owner" || role === "admin";
  // #722: the server's list says what this member may do to the order in its
  // state; an older server (no list) falls back to the role checks.
  const allows = (action: string, fallback: boolean) =>
    order.allowed_actions?.includes(action) ?? fallback;
  const canCancel = allows("cancel", role === "owner");
  const canVerify = canEdit && deriveTextEnableUiState(order, t).canVerify;

  useEffect(() => {
    if (!isNamedByBanner || window.location.hash !== `#${NEEDS_YOU_ANCHOR}`) return;
    // Taken off the address, or closing the dialog and reloading would open it again.
    window.history.replaceState(window.history.state, "", window.location.pathname);
    setPanel("details");
  }, [isNamedByBanner]);

  // One dialog at a time: opening the next one closes this one.
  const dialog = (which: Panel) => ({
    open: panel === which,
    onOpenChange: (open: boolean) => setPanel(open ? which : null),
  });

  return (
    <>
      <ItemRow
        title={<span className="tabular-nums">{display}</span>}
        detail={rowLine(order, t)}
        state={
          landlineNeedsSomebody(order) ? (
            <ActionNeededBadge />
          ) : (
            <Badge variant="secondary">{t("settingsMore.hostedAdding")}</Badge>
          )
        }
        onOpen={() => setPanel("details")}
      />
      <Dialog {...dialog("details")}>
        <DialogContent
          className="max-h-[85vh] overflow-y-auto sm:max-w-md"
          aria-describedby={undefined}
        >
          <DialogHeader>
            <DialogTitle>
              <CopyablePhoneNumber number={order.phone_e164} label={display} />
            </DialogTitle>
          </DialogHeader>
          <LandlineDetails
            order={order}
            canUpload={allows("upload_documents", canEdit)}
            canResubmit={allows("resubmit", canEdit)}
          />
          {(canVerify || canCancel) && (
            <div className="divide-y divide-border-subtle border-t border-border-subtle">
              {canVerify && (
                <ItemRow
                  title={t("settingsMore.hostedVerifyTitle")}
                  detail={t("settingsMore.hostedVerifyWhen")}
                  onOpen={() => setPanel("code")}
                />
              )}
              {canCancel && (
                <ItemRow
                  title={t("settingsMore.hostedCancelAction")}
                  onOpen={() => setPanel("cancel")}
                />
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
      {canVerify && (
        <Dialog {...dialog("code")}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{t("settingsMore.hostedVerifyTitle")}</DialogTitle>
              <DialogDescription>
                {t("settingsMore.hostedVerifyBody", { number: display })}
              </DialogDescription>
            </DialogHeader>
            <LandlineCode order={order} />
          </DialogContent>
        </Dialog>
      )}
      {canCancel && <CancelLandlineDialog order={order} {...dialog("cancel")} />}
    </>
  );
}

function LandlineDetails({
  order,
  canUpload,
  canResubmit,
}: {
  order: TextEnablement;
  canUpload: boolean;
  canResubmit: boolean;
}) {
  const t = useT();
  const resubmit = useResubmitTextEnablement(order.id);
  const [resubmitError, setResubmitError] = useState<string | null>(null);
  const [hasUnsentFile, setHasUnsentFile] = useState(false);
  const ui = deriveTextEnableUiState(order, t);

  let ownerLine: MessageKey | null = null;
  if (order.status === "failed" && !canResubmit) ownerLine = "settingsMore.hostedAskOwnerToFix";
  else if (ui.showDocumentsForm && ui.documentsPending && !canUpload) {
    ownerLine = "settingsMore.hostedOwnerUploads";
  }

  function onResubmit() {
    setResubmitError(null);
    resubmit.mutate(undefined, {
      onSuccess: () => toast.success(t("settingsMore.hostedResubmitted")),
      onError: (cause) =>
        setResubmitError(
          cause instanceof ApiError ? cause.message : t("settingsMore.regResubmitFailed"),
        ),
    });
  }

  return (
    <div className="space-y-5">
      <p className="flex items-start gap-2.5 text-sm">
        {ui.tone === "warning" && (
          <AlertTriangle
            className="mt-0.5 size-4 shrink-0 text-warning"
            strokeWidth={1.75}
            aria-hidden
          />
        )}
        {ui.statusLine}
      </p>
      {ui.showDocumentsForm && canUpload && (
        <LandlineDocuments order={order} onChosen={setHasUnsentFile} />
      )}
      {ownerLine && <p className="text-sm text-muted-foreground">{t(ownerLine)}</p>}
      {resubmitError && (
        <p role="alert" className="text-sm text-destructive">
          {resubmitError}
        </p>
      )}
      {/* A file that was chosen goes first, so the refusal isn't sent back without it. */}
      {ui.canResubmit && canResubmit && !hasUnsentFile && (
        <Button type="button" onClick={onResubmit} disabled={resubmit.isPending}>
          {resubmit.isPending
            ? t("settingsMore.portFixResubmitting")
            : t("settingsMore.hostedResubmit")}
        </Button>
      )}
    </div>
  );
}

/** Owner-only: the number never moved, so nothing changes but the texting. */
function CancelLandlineDialog({
  order,
  open,
  onOpenChange,
}: {
  order: TextEnablement;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const cancel = useCancelTextEnablement(order.id);
  const [error, setError] = useState<string | null>(null);

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("settingsMore.hostedCancelTitle", { number: formatPhone(order.phone_e164) })}
      description={t("settingsMore.hostedCancelBody")}
      cancelLabel={t("settingsMore.hostedKeepGoing")}
      confirmLabel={t("settingsMore.hostedCancelConfirm")}
      pendingLabel={t("settingsMore.portCancelling")}
      pending={cancel.isPending}
      onConfirm={() => {
        setError(null);
        cancel.mutate(undefined, {
          onSuccess: () => {
            onOpenChange(false);
            toast.success(t("settingsMore.hostedCancelled"));
          },
          onError: (cause) =>
            setError(
              cause instanceof ApiError ? cause.message : t("settingsMore.hostedCancelFailed"),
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
