"use client";

import { Check, Copy, Download, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { mfaSummaryKey, missingMfaFactorTypes, offersPasskeys } from "@loonext/shared";

import { SettingRow } from "@/components/settings/setting-row";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ItemRow } from "@/components/ui/item-row";
import { Label } from "@/components/ui/label";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import {
  useIssueRecoveryCodes,
  useMfa,
  useProveBeforeChange,
  useTurnOffTwoFactor,
} from "@/lib/api/mfa";
import { getSupabaseBrowser } from "@/lib/supabase/browser";
import { askForPasskey, knowsPasskeys } from "@/lib/supabase/second-factor";

/**
 * #314 — two-factor authentication, on Settings → Account beside the password.
 *
 * The flow is four steps and the LAST one is the one that matters. A person
 * who enrols and closes the tab before writing their recovery codes down has
 * armed a lock and thrown away the spare key — and this product's lock is
 * their business phone line. So:
 *
 *   * the codes step cannot be dismissed by clicking away or pressing escape,
 *   * it says plainly that this is the only time they will be shown,
 *   * and the button that closes it is labelled with what it asserts
 *     ("I've saved them"), not with "Done".
 *
 * Enrolment itself talks to GoTrue directly (the D8 boundary). The Worker is
 * asked only for the recovery codes, which Supabase does not issue.
 */

/**
 * GoTrue keeps a setup that was started and closed, and refuses a second one
 * with the same name.
 */
async function removeUnfinishedFactors() {
  const { mfa } = getSupabaseBrowser().auth;
  const { data, error } = await mfa.listFactors();
  if (error) throw error;
  for (const factor of data.all) {
    if (factor.status === "verified") continue;
    const { error: removeError } = await mfa.unenroll({ factorId: factor.id });
    if (removeError) throw removeError;
  }
}

type Step =
  | { kind: "idle" }
  | { kind: "scan"; factorId: string; qr: string; secret: string }
  | { kind: "codes"; codes: string[] };

export function TwoFactorRow({
  isOnlyTask = false,
  onCodesOpenChange,
}: {
  /** On the screen that asks for two-factor, setting it up is the one thing to do. */
  isOnlyTask?: boolean;
  /** Tells a screen that would replace this card to wait until the codes are saved. */
  onCodesOpenChange?: (open: boolean) => void;
}) {
  const t = useT();
  const mfa = useMfa();
  const issueCodes = useIssueRecoveryCodes();
  const prove = useProveBeforeChange();
  const turnOffTwoFactor = useTurnOffTwoFactor();
  const [step, setStep] = useState<Step>({ kind: "idle" });
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);

  function showCodes(codes: string[]) {
    setChoosing(false);
    onCodesOpenChange?.(true);
    setStep({ kind: "codes", codes });
  }

  /**
   * Codes only after the new kind works, and before anything else: without them, a lost
   * phone is a lost account. Somebody who has some already keeps them, because a new set
   * would quietly end the one they saved.
   */
  async function finishEnrolment() {
    const now = await mfa.refetch();
    if (now.isSuccess && now.data.recovery_codes_remaining > 0) {
      setChoosing(false);
      setStep({ kind: "idle" });
      toast.success(t("settingsMore.tfaBothOn"));
      return;
    }
    const { codes } = await issueCodes.mutateAsync();
    showCodes(codes);
  }

  async function beginEnrolment() {
    setBusy(true);
    setError(null);
    try {
      await prove();
      await removeUnfinishedFactors();
      const { data, error: enrolError } = await getSupabaseBrowser().auth.mfa.enroll({
        factorType: "totp",
        friendlyName: t("settingsMore.tfaAuthenticatorFactorName", {
          date: new Date().toLocaleDateString(t.locale),
        }),
      });
      if (enrolError || !data) throw enrolError ?? new Error("enrol failed");
      setChoosing(false);
      setStep({
        kind: "scan",
        factorId: data.id,
        qr: data.totp.qr_code,
        secret: data.totp.secret,
      });
    } catch (error_) {
      setError(
        error_ instanceof Error
          ? error_.message
          : t("settingsMore.tfaStartFailed"),
      );
    } finally {
      setBusy(false);
    }
  }

  async function addPasskey() {
    setBusy(true);
    setError(null);
    try {
      await prove();
      await removeUnfinishedFactors();
      const { data, error: enrolError } = await getSupabaseBrowser().auth.mfa.enroll({
        factorType: "webauthn",
        friendlyName: t("settingsMore.tfaPasskeyFactorName", {
          date: new Date().toLocaleDateString(t.locale),
        }),
      });
      if (enrolError) throw enrolError;
      if (!(await askForPasskey(data.id))) {
        await removeUnfinishedFactors();
        return;
      }
      await finishEnrolment();
    } catch (error_) {
      setError(error_ instanceof ApiError ? error_.message : t("settingsMore.tfaPasskeyFailed"));
    } finally {
      setBusy(false);
    }
  }

  function closeScan() {
    setStep({ kind: "idle" });
    setCode("");
    setError(null);
  }

  async function verify(factorId: string) {
    setBusy(true);
    setError(null);
    try {
      const supabase = getSupabaseBrowser();
      const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
        factorId,
        code: code.replaceAll(/\D/g, ""),
      });
      if (verifyError) throw verifyError;

      await finishEnrolment();
      setCode("");
    } catch (error_) {
      setError(
        error_ instanceof ApiError
          ? error_.message
          : t("settingsMore.tfaCodeMismatch"),
      );
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    try {
      await turnOffTwoFactor.mutateAsync();
      setConfirmOff(false);
      toast.success(t("settingsMore.tfaTurnedOff"));
    } catch (error_) {
      toast.error(
        error_ instanceof Error
          ? error_.message
          : t("settingsMore.tfaTurnOffFailed"),
      );
    } finally {
      setBusy(false);
    }
  }

  async function regenerate() {
    try {
      const { codes } = await issueCodes.mutateAsync();
      showCodes(codes);
    } catch (error_) {
      toast.error(
        error_ instanceof ApiError
          ? error_.message
          : t("settingsMore.tfaIssueCodesFailed"),
      );
    }
  }

  const label = t("settingsMore.tfaTitle");

  if (mfa.isPending) {
    return isOnlyTask ? <Skeleton className="h-9 w-full" /> : (
      <div id="two-factor">
        <ItemRow title={label} value={<Skeleton className="h-4 w-8" />} />
      </div>
    );
  }
  if (!mfa.data) {
    return (
      <SettingRow id="two-factor" label={label}>
        <LoadError onRetry={() => { void mfa.refetch(); }} />
      </SettingRow>
    );
  }

  const { enrolled, factors, recovery_codes_remaining: codesLeft } = mfa.data;
  // The rule for naming what is on is shared, so all three apps say the same.
  const factorTypes = factors.map((factor) => factor.type);
  const missing = missingMfaFactorTypes(factorTypes);
  const offersPasskey = offersPasskeys() && knowsPasskeys();

  const problem = error && step.kind === "idle" && (
    <p role="alert" className="text-sm text-destructive">{error}</p>
  );

  return (
    <>
      {isOnlyTask && !enrolled ? (
        <div className="space-y-2 text-center">
          {offersPasskey && (
            <Button className="w-full" disabled={busy} onClick={() => { void addPasskey(); }}>
              {t("settingsMore.tfaUsePasskey")}
            </Button>
          )}
          <Button
            className="w-full"
            variant={offersPasskey ? "outline" : "default"}
            disabled={busy}
            onClick={() => { void beginEnrolment(); }}
          >
            {t("settingsMore.tfaUseAuthenticator")}
          </Button>
          {problem}
        </div>
      ) : (
        <div id="two-factor">
          <ItemRow
            title={label}
            detail={enrolled && codesLeft === 0 && t("settingsMore.tfaNoCodesLeft")}
            state={
              enrolled && codesLeft === 0 && (
                <TriangleAlert
                  className="size-4 text-app-amber-ink"
                  strokeWidth={1.75}
                  aria-hidden
                />
              )
            }
            value={t(enrolled ? "account.on" : "account.off")}
            onOpen={() => {
              setError(null);
              setChoosing(true);
            }}
          />
          {/* Somebody may close the dialog before the setup they started there fails. */}
          {!choosing && problem}
        </div>
      )}

      {/* Step 1: what can be done, which closes before the next step opens. */}
      <Dialog open={choosing} onOpenChange={setChoosing}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{label}</DialogTitle>
            <DialogDescription>
              {t(enrolled ? mfaSummaryKey(factorTypes) : "account.twoFactorHint")}
            </DialogDescription>
          </DialogHeader>
          {enrolled ? (
            <div className="divide-y divide-border-subtle">
              {missing.includes("webauthn") && offersPasskey && (
                <ItemRow
                  title={t("settingsMore.tfaAddPasskey")}
                  disabled={busy}
                  onOpen={() => { void addPasskey(); }}
                />
              )}
              {missing.includes("totp") && (
                <ItemRow
                  title={t("settingsMore.tfaAddAuthenticator")}
                  disabled={busy}
                  onOpen={() => { void beginEnrolment(); }}
                />
              )}
              <ItemRow
                title={t("settingsMore.tfaNewCodes")}
                detail={
                  codesLeft > 0
                    ? t(
                        codesLeft === 1
                          ? "settingsMore.tfaCodesLeftOne"
                          : "settingsMore.tfaCodesLeftMany",
                        { count: codesLeft },
                      )
                    : t("settingsMore.tfaNoCodesLeft")
                }
                disabled={issueCodes.isPending}
                onOpen={() => { void regenerate(); }}
              />
              <ItemRow
                title={t("settingsMore.offRampTurnOff")}
                onOpen={() => {
                  setChoosing(false);
                  setConfirmOff(true);
                }}
              />
            </div>
          ) : (
            <div className="divide-y divide-border-subtle">
              {offersPasskey && (
                <ItemRow
                  title={t("settingsMore.tfaUsePasskey")}
                  detail={t("account.passkeyHint")}
                  disabled={busy}
                  onOpen={() => { void addPasskey(); }}
                />
              )}
              <ItemRow
                title={t("settingsMore.tfaUseAuthenticator")}
                disabled={busy}
                onOpen={() => { void beginEnrolment(); }}
              />
            </div>
          )}
          {problem}
        </DialogContent>
      </Dialog>

      {/* Step 2: scan and prove it works. */}
      <Dialog
        open={step.kind === "scan"}
        onOpenChange={(open) => {
          if (!open) closeScan();
        }}
      >
        <DialogContent>
          {step.kind === "scan" && (
            <>
              <DialogHeader>
                <DialogTitle>{t("settingsMore.tfaScanTitle")}</DialogTitle>
                <DialogDescription>
                  {t("settingsMore.tfaScanBody")}
                </DialogDescription>
              </DialogHeader>
              <div className="flex flex-col items-center gap-4">
                {/* Supabase returns the QR as an SVG data URI. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={step.qr}
                  alt={t("settingsMore.tfaQrAlt")}
                  className="size-48 rounded-lg bg-white p-2"
                />
                <div className="w-full space-y-1">
                  <Label className="text-xs text-muted-foreground">
                    {t("settingsMore.tfaManualKey")}
                  </Label>
                  <code className="block w-full break-all rounded-md bg-muted px-3 py-2 text-xs">
                    {step.secret}
                  </code>
                </div>
                <div className="w-full space-y-1.5">
                  <Label htmlFor="mfa-code">
                    {t("settingsMore.tfaSixDigitCode")}
                  </Label>
                  <Input
                    id="mfa-code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={7}
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                  />
                  {error && <p className="text-sm text-destructive">{error}</p>}
                </div>
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  disabled={busy || code.replaceAll(/\D/g, "").length < 6}
                  onClick={() => void verify(step.factorId)}
                >
                  {busy
                    ? t("settingsMore.regOtpChecking")
                    : t("settingsMore.tfaTurnItOn")}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Step 3: the codes. The one screen in this flow that must not be
          dismissable by accident — see the note at the top of the file. */}
      <Dialog open={step.kind === "codes"}>
        <DialogContent
          showCloseButton={false}
          onPointerDownOutside={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => event.preventDefault()}
        >
          {step.kind === "codes" && (
            <>
              <DialogHeader>
                <DialogTitle>{t("settingsMore.tfaCodesTitle")}</DialogTitle>
                <DialogDescription>
                  {t("settingsMore.tfaCodesBody")}
                </DialogDescription>
              </DialogHeader>
              <ul className="grid grid-cols-2 gap-2 rounded-lg border bg-muted/40 p-3 font-mono text-sm">
                {step.codes.map((entry) => (
                  <li key={entry}>{entry}</li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    // Only a copy that landed lets them past the codes.
                    void navigator.clipboard
                      .writeText(step.codes.join("\n"))
                      .then(() => {
                        setCopied(true);
                        toast.success(t("settingsMore.tfaCopied"));
                      })
                      .catch(() => toast.error(t("thread.copyFailed")));
                  }}
                >
                  {copied ? (
                    <Check className="size-4" strokeWidth={1.75} aria-hidden />
                  ) : (
                    <Copy className="size-4" strokeWidth={1.75} aria-hidden />
                  )}
                  {t("settingsMore.tfaCopy")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const blob = new Blob(
                      [
                        `${t("settingsMore.tfaFileHeading")}\n\n`,
                        step.codes.join("\n"),
                        `\n\n${t("settingsMore.tfaFileFooter")}\n`,
                      ],
                      { type: "text/plain" },
                    );
                    const url = URL.createObjectURL(blob);
                    const link = document.createElement("a");
                    link.href = url;
                    link.download = "loonext-recovery-codes.txt";
                    link.click();
                    URL.revokeObjectURL(url);
                    setCopied(true);
                  }}
                >
                  <Download className="size-4" strokeWidth={1.75} aria-hidden />
                  {t("settingsMore.tfaDownload")}
                </Button>
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  // Not enabled until they have taken the codes somewhere. The
                  // friction is the feature: this is the step people skip and
                  // then need six months later.
                  disabled={!copied}
                  onClick={() => {
                    setStep({ kind: "idle" });
                    setCopied(false);
                    onCodesOpenChange?.(false);
                    void mfa.refetch();
                    toast.success(t("settingsMore.tfaOn"));
                  }}
                >
                  {t("settingsMore.tfaSavedThem")}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={confirmOff} onOpenChange={setConfirmOff}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{t("settingsMore.tfaTurnOffTitle")}</DialogTitle>
            <DialogDescription>
              {t("settingsMore.tfaTurnOffBody")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmOff(false)}
            >
              {t("settingsMore.tfaKeepItOn")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={busy}
              onClick={() => { void turnOff(); }}
            >
              {t("settingsMore.tfaTurnItOff")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
