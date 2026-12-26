"use client";

import { Check, Copy, Download, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { mfaSummaryKey, missingMfaFactorTypes } from "@loonext/shared";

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
import { useIssueRecoveryCodes, useMfa } from "@/lib/api/mfa";
import { getSupabaseBrowser } from "@/lib/supabase/browser";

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
 * What `mfa.verify` wants for a passkey's `credential_response`.
 *
 * Named here because the SDK does not re-export the type and reaching into
 * `@supabase/auth-js` directly would depend on a package this app does not
 * declare. See the cast site for why an instance needs describing at all.
 */
type SdkCredentialResponse = Parameters<
  ReturnType<typeof getSupabaseBrowser>["auth"]["mfa"]["verify"]
> extends [infer P]
  ? P extends { webauthn: { credential_response: infer C } }
    ? C
    : never
  : never;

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

  async function beginEnrolment() {
    setBusy(true);
    setError(null);
    try {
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

  /**
   * #473 — enrol a passkey, which is the same protection without typing digits.
   *
   * #314 shipped codes from an authenticator app and said in its own words that
   * passkeys suit these users better. It is right: a tradesperson holds ONE
   * phone, and the authenticator sits on the same screen as the app asking for
   * the six digits. A passkey is Face ID or a fingerprint instead.
   *
   * A SECOND FACTOR AND NEVER THE PASSWORD (D125). The credential lives on the
   * device, so a phone in a skip would otherwise be an account nobody can reach
   * except through the recovery codes — which turns the last resort into the
   * primary key.
   *
   * Four steps against GoTrue. `challenge` hands back credential options with
   * real ArrayBuffers and `verify` serialises the authenticator's answer itself,
   * so there is no base64url plumbing here to get wrong — the two casts below are
   * a disagreement about type vintages, explained where they are. The vendor
   * marks these methods experimental, which is survivable for
   * an ADDITIONAL factor — a broken ceremony falls back to an authenticator app
   * or the codes — and is the second reason D125 refuses to let it stand alone.
   */
  async function beginPasskey() {
    setBusy(true);
    setError(null);
    try {
      await removeUnfinishedFactors();
      const supabase = getSupabaseBrowser();
      const { data: factor, error: enrolError } = await supabase.auth.mfa.enroll({
        factorType: "webauthn",
        friendlyName: t("settingsMore.tfaPasskeyFactorName", {
          date: new Date().toLocaleDateString(t.locale),
        }),
      });
      if (enrolError || !factor) throw enrolError ?? new Error("enrol failed");

      const { data: challenge, error: challengeError } =
        await supabase.auth.mfa.challenge({
          factorId: factor.id,
          webauthn: {
            rpId: window.location.hostname,
            rpOrigins: [window.location.origin],
          },
        });
      if (challengeError || !challenge) {
        throw challengeError ?? new Error("challenge failed");
      }
      if (challenge.webauthn.type !== "create") {
        // Enrolling a fresh factor can only be a creation ceremony. If the
        // server asks for an assertion instead, something is being replayed and
        // the honest move is to stop rather than sign whatever was sent.
        throw new Error(t("settingsMore.tfaUnexpectedStep"));
      }

      // TWO CASTS, ONE REASON, AND IT IS A TYPE VINTAGE RATHER THAN A DOUBT.
      //
      // The SDK models WebAuthn Level 3 (`…OptionsFuture`, credentials carrying
      // `parseCreationOptionsFromJSON`); the TypeScript DOM library we compile
      // against models Level 2. The RUNTIME values are exactly what each side
      // wants — the browser accepts the options the server sent, and the SDK
      // serialises the credential the browser returned — so the disagreement is
      // between two descriptions of the same object, one written later than the
      // other. Casting here, at the DOM boundary, is narrower and more honest
      // than widening either type or reaching for the SDK's undeclared
      // experimental wrapper.
      const credential = await navigator.credentials.create({
        publicKey: challenge.webauthn.credential_options
          .publicKey as unknown as PublicKeyCredentialCreationOptions,
      });
      if (!credential) {
        // The browser returns null when the person dismisses the sheet. Not an
        // error to shout about — they simply changed their mind.
        setStep({ kind: "idle" });
        return;
      }

      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId: factor.id,
        challengeId: challenge.id,
        webauthn: {
          rpId: window.location.hostname,
          rpOrigins: [window.location.origin],
          type: "create",
          // The other half, and its own flavour of the same thing: the SDK's
          // parameter names the credential CLASS, whose Level 3 typing carries
          // static `parse…FromJSON` helpers, where what it wants is an instance.
          // An instance therefore does not satisfy it, and no runtime difference
          // exists — this is the object the browser just produced.
          credential_response: credential as unknown as SdkCredentialResponse,
        },
      });
      if (verifyError) throw verifyError;

      // The SAME rule as the authenticator path, and it is the one that matters:
      // codes only after the factor is proven, and shown before anything else.
      // A passkey armed with no spare key is a lock on a business phone line
      // whose only key is inside a phone.
      const { codes } = await issueCodes.mutateAsync();
      showCodes(codes);
    } catch (error_) {
      setError(
        error_ instanceof Error
          ? // The browser's own message is better than ours here: "the operation
            // either timed out or was not allowed" is what a person needs to
            // read when their fingerprint was not recognised.
            error_.message
          : t("settingsMore.tfaPasskeyFailed"),
      );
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

      // Codes are issued only after the factor is verified — a set handed out
      // before the app is proven working would be recovery for a lock that
      // was never fitted.
      const { codes } = await issueCodes.mutateAsync();
      setCode("");
      showCodes(codes);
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
      const supabase = getSupabaseBrowser();
      for (const factor of mfa.data?.factors ?? []) {
        const { error: unenrolError } = await supabase.auth.mfa.unenroll({
          factorId: factor.id,
        });
        if (unenrolError) throw unenrolError;
      }
      setConfirmOff(false);
      await mfa.refetch();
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
    return (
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

  // A browser without passkeys would show a button that opens nothing.
  const passkeysAvailable =
    typeof window !== "undefined" &&
    typeof window.PublicKeyCredential === "function";

  const problem = error && step.kind === "idle" && (
    <p role="alert" className="text-sm text-destructive">{error}</p>
  );

  return (
    <>
      {isOnlyTask && !enrolled ? (
        <SettingRow
          label={label}
          hint={
            passkeysAvailable
              ? `${t("account.twoFactorHint")} ${t("account.passkeyHint")}`
              : t("account.twoFactorHint")
          }
        >
          <div className="flex flex-wrap gap-2">
            {passkeysAvailable && (
              <Button disabled={busy} onClick={() => { void beginPasskey(); }}>
                {t("settingsMore.tfaUsePasskey")}
              </Button>
            )}
            <Button
              variant={passkeysAvailable ? "outline" : "default"}
              disabled={busy}
              onClick={() => { void beginEnrolment(); }}
            >
              {t("settingsMore.tfaUseAuthenticator")}
            </Button>
          </div>
          {problem}
        </SettingRow>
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
              {/* #473: only the kind that is missing is offered. */}
              {missing.includes("webauthn") && passkeysAvailable && (
                <ItemRow
                  title={t("settingsMore.tfaAddPasskey")}
                  disabled={busy}
                  onOpen={() => { void beginPasskey(); }}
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
              {passkeysAvailable && (
                <ItemRow
                  title={t("settingsMore.tfaUsePasskey")}
                  detail={t("account.passkeyHint")}
                  disabled={busy}
                  onOpen={() => { void beginPasskey(); }}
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
                  variant="outline"
                  onClick={closeScan}
                >
                  {t("common.cancel")}
                </Button>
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
        <DialogContent>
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
