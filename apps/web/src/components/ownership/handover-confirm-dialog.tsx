"use client";

import { HANDOVER_CODE_DESTINATION, HANDOVER_CONFIRM_FIELD, HANDOVER_CONFIRM_REJECTED, HANDOVER_CONFIRM_RESEND, HANDOVER_CONFIRM_RESENT, HANDOVER_CONFIRM_SUBMIT, HANDOVER_CONFIRM_SUBMITTING, HANDOVER_CONFIRM_TITLE, HANDOVER_CONFIRM_WHERE, isHandoverCode } from '@loonext/shared';
import { useCallback, useEffect, useRef, useState } from "react";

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
import { Label } from "@/components/ui/label";
import { sayWith, useT } from "@/i18n/provider";
import type { MessageKey } from "@/i18n/translate";
import { wayTo } from "@/lib/auth/second-step-ways";
import type { ActionConfirmation } from "@/lib/hooks/use-action-confirmation";
import { secondFactors } from "@/lib/supabase/second-factor";
import type { SecondFactors } from "@/lib/supabase/second-factor";

/**
 * #537 — the confirmation in front of a handover.
 *
 * ## Evaluation
 *
 * The server now refuses to move a business without proof it is really the owner
 * asking. Three demands answer that — use your authenticator, prove your factor
 * again because the last time was too long ago (#581/#7), or enter the code emailed
 * to the account — and without this dialog the refusal was a dead end: the action
 * failed with a message about a code nobody could enter.
 *
 * The first two are the same thing to the person, so they look the same: their
 * passkey if they have one, six digits from their app if not. The third asks for the
 * emailed digits. Where an answer GOES is `useActionConfirmation`'s business.
 *
 * ## What binds it
 *
 * *Zen of Clarity* — one field and one sentence. The sentence differs by mechanism,
 * because "enter your code" is useless to somebody who does not know which code,
 * and the two live in completely different places.
 *
 * *Smart Defaults* — the field is focused on open and accepts a pasted code with
 * the whitespace an email carries. Nobody should have to clean up a copy-paste to
 * confirm a handover.
 *
 * *Ethical Friction, deliberately* — this is the friction, and it belongs here.
 * Everything about the dialog is therefore about making the legitimate path fast
 * rather than making it feel weighty: no typed confirmation, no second checkbox,
 * no countdown.
 *
 * Resend appears only on the email path. There is nothing to resend to somebody
 * using an authenticator — the app generates the codes — and offering it would
 * imply we could send them one. Same for `reprove`, which is why the test is
 * `kind === "email"` rather than a list of the kinds that do not get it.
 */
export function HandoverConfirmDialog({
  gate,
  pending: retrying = false,
  resent = false,
  deletes = false,
  email = null,
  onNoFactor,
}: {
  gate: Omit<ActionConfirmation, "demanded">;
  /** The action itself is running again. */
  pending?: boolean;
  /** A new code has just gone out. */
  resent?: boolean;
  /** What the right code does is delete, so the button says that. */
  deletes?: boolean;
  /** Where the code was emailed, when that is known here. */
  email?: string | null;
  /** The way on for somebody without what is asked for, and what the way back says. */
  onNoFactor?: (back: MessageKey) => void;
}) {
  const t = useT();
  const { kind, rejected } = gate;
  const pending = retrying || gate.requesting;
  // #228: the shared handover copy names catalogue keys, so this dialog says
  // them in the reader's language.
  const say = sayWith(t);
  const [code, setCode] = useState("");
  const field = useRef<HTMLInputElement>(null);

  // Cleared whenever the dialog opens for a new demand. Without this, a second
  // attempt starts pre-filled with the digits that were just refused — which
  // reads as though the app is retrying by itself.
  useEffect(() => {
    if (kind !== null) setCode("");
  }, [kind]);

  // And cleared when a code comes back refused, which is the case the sentence above
  // was actually written for and did not cover: a refusal does not change the KIND, so
  // nothing re-ran and the rejected digits sat there with Confirm still lit. An
  // authenticator code has rotated by then, so pressing it again was guaranteed to fail
  // — and on the emailed path it spent another of the five attempts doing so.
  useEffect(() => {
    if (!rejected || pending) return;
    setCode("");
    field.current?.focus();
  }, [rejected, pending]);

  // The next thing typed is the new code.
  useEffect(() => {
    if (resent) field.current?.focus();
  }, [resent]);

  // What they have to prove it with, once an emailed code isn't what is asked for.
  const [loaded, setLoaded] = useState<SecondFactors | "failed" | null>(null);
  const [wantsCode, setWantsCode] = useState(false);
  /** What was refused before they went to the other way isn't about this one. */
  const [isFresh, setIsFresh] = useState(false);
  useEffect(() => { if (pending) setIsFresh(false); }, [pending]);
  function askForCode(wanted: boolean) {
    setWantsCode(wanted);
    setIsFresh(true);
  }
  /** Counts the questions, so the answer to an older one isn't used. */
  const question = useRef(0);
  const loadFactors = useCallback(async () => {
    question.current += 1;
    const asked = question.current;
    const found = await secondFactors().catch(() => "failed" as const);
    if (question.current === asked) setLoaded(found);
  }, []);
  useEffect(() => {
    setLoaded(null);
    setWantsCode(false);
    if (kind === null || HANDOVER_CODE_DESTINATION[kind] === "api") return;
    void loadFactors();
    return () => { question.current += 1; };
  }, [kind, loadFactors]);
  const didLoadFail = loaded === "failed";
  const factors = didLoadFail ? null : loaded;

  // It opens once we know what to ask for, so the question never changes under a hand.
  const isWaiting = kind !== null && HANDOVER_CODE_DESTINATION[kind] !== "api" && loaded === null;
  const passkey = wantsCode ? undefined : factors?.passkey;
  const needsOtherBrowser = factors?.passkeyElsewhere === true && !factors.code;
  const asksForCode = !passkey && !didLoadFail && !needsOtherBrowser;
  const valid = isHandoverCode(code);

  function describe() {
    if (kind === null) return null;
    if (didLoadFail) return t("common.loadFailed");
    if (needsOtherBrowser) return t("onboarding.mfaPasskeyElsewhere");
    if (passkey) return t("onboarding.mfaPasskeyBody");
    return kind === "email" && email
      ? t("domain.handoverWhereEmailTo", { email })
      : say(HANDOVER_CONFIRM_WHERE[kind]);
  }

  /** The other ways on, under what is asked for. */
  function instead() {
    if (didLoadFail) return null;
    if (kind === "email") {
      return (
        <InsteadLink onClick={gate.handleResend} disabled={pending || resent}>
          {say(resent ? HANDOVER_CONFIRM_RESENT : HANDOVER_CONFIRM_RESEND)}
        </InsteadLink>
      );
    }
    if (passkey && factors?.code) {
      return (
        <InsteadLink onClick={() => askForCode(true)} disabled={pending}>
          {t(wayTo("code", "passkey"))}
        </InsteadLink>
      );
    }
    const hasPasskey = factors?.passkey !== undefined || needsOtherBrowser;
    return (
      <>
        {wantsCode && (
          <InsteadLink onClick={() => askForCode(false)} disabled={pending}>
            {t(wayTo("passkey", "code"))}
          </InsteadLink>
        )}
        {onNoFactor && (
          <InsteadLink
            onClick={() => onNoFactor(wayTo(hasPasskey ? "passkey" : "code", "recovery"))}
            disabled={pending}
          >
            {t(wayTo("recovery", asksForCode ? "code" : "passkey"))}
          </InsteadLink>
        )}
      </>
    );
  }

  return (
    <Dialog open={kind !== null && !isWaiting} onOpenChange={(open) => !open && gate.handleDismiss()}>
      <DialogContent className="sm:max-w-sm" asksForProof>
        <DialogHeader>
          <DialogTitle>
            {asksForCode ? kind && say(HANDOVER_CONFIRM_TITLE[kind]) : t("onboarding.mfaPasskeyTitle")}
          </DialogTitle>
          <DialogDescription>
            {describe()}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          {asksForCode && (
            <>
              <Label htmlFor="handover-code">{say(HANDOVER_CONFIRM_FIELD)}</Label>
              <Input
                id="handover-code"
                ref={field}
                // `text` with a numeric keypad rather than `number`: a number input
                // strips leading zeros, and a code beginning 0 is one in ten.
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                // oxlint-disable-next-line jsx-a11y/no-autofocus -- The confirmation dialog opens in response to an action.
                autoFocus
                maxLength={7}
                value={code}
                onChange={(event) => setCode(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && valid && !pending) gate.handleConfirm(code);
                }}
              />
            </>
          )}
          {/* The box empties after a wrong code. What is typed then is another one. */}
          {rejected && !isFresh && code === "" && (
            <p role="status" className="text-[12.5px] text-app-clay">
              {passkey ? t("onboarding.mfaPasskeyFailed") : say(HANDOVER_CONFIRM_REJECTED)}
            </p>
          )}
          {instead()}
        </div>

        <DialogFooter>
          {didLoadFail && (
            <Button onClick={() => { void loadFactors(); }}>{t("common.retry")}</Button>
          )}
          {passkey && (
            <Button disabled={pending} onClick={() => gate.handlePasskey(passkey)}>
              {pending ? say(HANDOVER_CONFIRM_SUBMITTING) : t("onboarding.mfaUsePasskey")}
            </Button>
          )}
          {asksForCode && (
            <Button
              variant={deletes ? "destructive" : "default"}
              disabled={!valid || pending}
              onClick={() => gate.handleConfirm(code)}
            >
              {deletes
                ? t("common.delete")
                : say(pending ? HANDOVER_CONFIRM_SUBMITTING : HANDOVER_CONFIRM_SUBMIT)}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Under the field: for somebody who can't type the code yet. */
export function InsteadLink({
  children, onClick, disabled,
}: { children: React.ReactNode; onClick: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      className="block py-1 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground disabled:no-underline"
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}
